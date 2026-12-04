import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiFailure, errorOf } from "../api/errors";
import type { RulesState } from "../api/rules";
import { memoryStore } from "./storage";
import {
  forgetRulesOf,
  type AskRules,
  type RulesDeps,
  setRulesAsker,
  withRules,
} from "./rulesGate";

const inForce = (accepted: string | null, version = "2026-12-03"): RulesState => ({
  version,
  acceptedVersion: accepted,
  acceptedAt: accepted === null ? null : 5,
  required: true,
});

function deps(over: Pick<Partial<RulesDeps>, "load" | "currentUid"> = {}) {
  const store = memoryStore();
  const load = over.load ?? vi.fn<RulesDeps["load"]>(() => Promise.resolve(inForce(null)));
  const accept = vi.fn<RulesDeps["accept"]>((version) =>
    Promise.resolve(inForce(version, version)),
  );
  return { load, accept, currentUid: over.currentUid ?? (() => "me"), store };
}

/** A person who answers the rules with `answer`, accepting through the dialog. */
function person(answer: boolean): ReturnType<typeof vi.fn<AskRules>> {
  const ask = vi.fn<AskRules>(async (_rules, accept) => {
    if (!answer) return false;
    await accept();
    return true;
  });
  setRulesAsker(ask);
  return ask;
}

afterEach(() => setRulesAsker(null));

describe("the rules before a public contribution (audit WB10)", () => {
  it("sends at once for an account that accepted them, and asks the server only once", async () => {
    const ask = person(true);
    const gate = deps({ load: vi.fn(() => Promise.resolve(inForce("2026-12-03"))) });
    const send = vi.fn(() => Promise.resolve("sent"));
    await expect(withRules(send, gate)).resolves.toBe("sent");
    await expect(withRules(send, gate)).resolves.toBe("sent");
    expect(ask).not.toHaveBeenCalled();
    expect(gate.load).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("shows them first to one who has not, keeps the version they accepted, then sends", async () => {
    const ask = person(true);
    const gate = deps();
    const order: string[] = [];
    gate.accept.mockImplementation((version) => {
      order.push(`accept ${version}`);
      return Promise.resolve(inForce(version));
    });
    await withRules(() => Promise.resolve(order.push("send")), gate);
    expect(ask).toHaveBeenCalledWith(inForce(null), expect.any(Function));
    expect(order).toEqual(["accept 2026-12-03", "send"]);
    expect(gate.store.read("tyl:rules@me")).toBe("2026-12-03");
  });

  it("sends nothing when the person chooses not now, and says so", async () => {
    person(false);
    const gate = deps();
    const send = vi.fn(() => Promise.resolve("sent"));
    const failure = await withRules(send, gate).catch((reason: unknown) => reason);
    expect(errorOf(failure)).toEqual({ kind: "rulesNotAccepted", rules: inForce(null) });
    expect(send).not.toHaveBeenCalled();
    expect(gate.accept).not.toHaveBeenCalled();
    expect(gate.store.read("tyl:rules@me")).toBeNull();
  });

  it("asks when the server refuses for them, and sends again once accepted", async () => {
    const ask = person(true);
    const gate = deps();
    gate.store.write("tyl:rules@me", "2026-01-01");
    const newer = inForce("2026-01-01", "2026-12-03");
    const send = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new ApiFailure({ kind: "rulesNotAccepted", rules: newer }))
      .mockResolvedValueOnce("sent");
    await expect(withRules(send, gate)).resolves.toBe("sent");
    expect(ask).toHaveBeenCalledWith(newer, expect.any(Function));
    expect(gate.accept).toHaveBeenCalledWith("2026-12-03", undefined);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("accepts the version that came into force while the rules were read, on the next press", async () => {
    const changed = inForce(null, "2026-12-24");
    const gate = deps();
    gate.accept
      .mockRejectedValueOnce(new ApiFailure({ kind: "rulesChanged", rules: changed }))
      .mockImplementation((version) => Promise.resolve(inForce(version, version)));
    setRulesAsker(async (_rules, accept) => {
      await expect(accept()).rejects.toBeInstanceOf(ApiFailure);
      await accept();
      return true;
    });
    await expect(withRules(() => Promise.resolve("sent"), gate)).resolves.toBe("sent");
    expect(gate.accept.mock.calls.map(([version]) => version)).toEqual([
      "2026-12-03",
      "2026-12-24",
    ]);
    expect(gate.store.read("tyl:rules@me")).toBe("2026-12-24");
  });

  it("sends a guest's as it is, and waits for nothing on a server that does not say the rules", async () => {
    const ask = person(true);
    const guest = deps({ currentUid: () => null });
    await expect(withRules(() => Promise.resolve("sent"), guest)).resolves.toBe("sent");
    expect(guest.load).not.toHaveBeenCalled();
    const older = deps({ load: vi.fn(() => Promise.resolve(null)) });
    await expect(withRules(() => Promise.resolve("sent"), older)).resolves.toBe("sent");
    const unread = deps({
      load: vi.fn(() => Promise.reject(new ApiFailure({ kind: "notFound" }))),
    });
    await expect(withRules(() => Promise.resolve("sent"), unread)).resolves.toBe("sent");
    expect(ask).not.toHaveBeenCalled();
  });

  it("goes as the account that started it, and never asks first for what follows a rename", async () => {
    const ask = person(true);
    const gate = deps({ currentUid: () => "someone else" });
    const action = { uid: "me", isCurrent: () => true, idToken: () => Promise.resolve("t") };
    await withRules(() => Promise.resolve("sent"), gate, action);
    expect(gate.load).toHaveBeenCalledWith(action);
    expect(gate.accept).toHaveBeenCalledWith("2026-12-03", action);
    expect(gate.store.read("tyl:rules@me")).toBe("2026-12-03");

    ask.mockClear();
    const later = deps();
    await withRules(() => Promise.resolve("sent"), later, undefined, false);
    expect(later.load).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks before a contribution while the server does not require them yet, as the phone does (QA О1)", async () => {
    const ask = person(true);
    const optional = { ...inForce(null), required: false };
    const gate = deps({ load: vi.fn(() => Promise.resolve(optional)) });
    const send = vi.fn(() => Promise.resolve("sent"));
    await expect(withRules(send, gate)).resolves.toBe("sent");
    expect(ask).toHaveBeenCalledWith(optional, expect.any(Function));
    expect(gate.accept).toHaveBeenCalledWith("2026-12-03", undefined);
    expect(gate.store.read("tyl:rules@me")).toBe("2026-12-03");
    // Accepted once: the next contribution goes without asking or reading again.
    await expect(withRules(send, gate)).resolves.toBe("sent");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(gate.load).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("keeps the contribution back on Not now while the server does not require them yet, and asks again next time (QA О1)", async () => {
    const ask = person(false);
    const optional = { ...inForce(null), required: false };
    const gate = deps({ load: vi.fn(() => Promise.resolve(optional)) });
    const send = vi.fn(() => Promise.resolve("sent"));
    const failure = await withRules(send, gate).catch((reason: unknown) => reason);
    expect(errorOf(failure)).toEqual({ kind: "rulesNotAccepted", rules: optional });
    await withRules(send, gate).catch(() => undefined);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(send).not.toHaveBeenCalled();
    expect(gate.accept).not.toHaveBeenCalled();
  });

  it("does not ask an account that accepted the version in force while the server does not require them (QA О1)", async () => {
    const ask = person(true);
    const optional = { ...inForce("2026-12-03"), required: false };
    const gate = deps({ load: vi.fn(() => Promise.resolve(optional)) });
    await expect(withRules(() => Promise.resolve("sent"), gate)).resolves.toBe("sent");
    expect(ask).not.toHaveBeenCalled();
    expect(gate.store.read("tyl:rules@me")).toBe("2026-12-03");
  });

  it("forgets an account's acceptance with the account", () => {
    const store = memoryStore();
    store.write("tyl:rules@me", "2026-12-03");
    store.write("tyl:rules@other", "2026-12-03");
    forgetRulesOf("me", store);
    expect(store.read("tyl:rules@me")).toBeNull();
    expect(store.read("tyl:rules@other")).toBe("2026-12-03");
  });
});

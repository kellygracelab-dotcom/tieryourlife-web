import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../../api/errors";
import type { RulesState } from "../../api/rules";
import { memoryStore } from "../../lib/storage";
import { strings } from "../../strings";
import { RulesHost } from "./RulesDialog";
import { withRules } from "../../lib/rulesGate";

const rules: RulesState = {
  version: "2026-12-03",
  acceptedVersion: null,
  acceptedAt: null,
  required: true,
};

function gate(accept: (version: string) => Promise<RulesState | null>) {
  return {
    load: () => Promise.resolve(rules),
    accept: vi.fn(accept),
    currentUid: () => "me",
    store: memoryStore(),
  };
}

describe("the rules dialog (audit WB10)", () => {
  it("shows every rule, and sends once the person accepts them", async () => {
    const user = userEvent.setup();
    render(<RulesHost />);
    const deps = gate((version) => Promise.resolve({ ...rules, acceptedVersion: version }));
    const send = vi.fn(() => Promise.resolve("sent"));
    let sent: Promise<string> = Promise.resolve("");
    act(() => {
      sent = withRules(send, deps);
    });

    const dialog = await screen.findByRole("dialog", { name: strings.rules.title });
    expect(dialog).toHaveTextContent(strings.rules.rule1);
    expect(dialog).toHaveTextContent(strings.rules.rule7);
    expect(send).not.toHaveBeenCalled();
    // Accepting is no danger (designer's variant A, 03.12): the filled button, the rules unnumbered.
    expect(screen.getByRole("button", { name: strings.rules.accept })).toHaveClass("btn--filled");
    expect(screen.getByRole("button", { name: strings.rules.accept })).not.toHaveClass(
      "dialog__danger",
    );
    expect(dialog.querySelector("ol")).toBeNull();
    expect(dialog).toHaveTextContent(strings.rules.intro);
    await user.click(screen.getByRole("button", { name: strings.rules.accept }));
    await expect(sent).resolves.toBe("sent");
    expect(deps.accept).toHaveBeenCalledWith("2026-12-03", undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stays open with the trouble said when accepting fails, and sends nothing on Not now", async () => {
    const user = userEvent.setup();
    render(<RulesHost />);
    const deps = gate(() => Promise.reject(new ApiFailure({ kind: "offline" })));
    const send = vi.fn(() => Promise.resolve("sent"));
    let sent: Promise<unknown> = Promise.resolve();
    act(() => {
      sent = withRules(send, deps).catch((reason: unknown) => reason);
    });

    await user.click(await screen.findByRole("button", { name: strings.rules.accept }));
    expect(await screen.findByRole("alert")).toHaveTextContent(strings.rules.failed);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: strings.rules.notNow }));
    expect(await sent).toMatchObject({ error: { kind: "rulesNotAccepted" } });
    expect(send).not.toHaveBeenCalled();
    expect(deps.store.read("tyl:rules@me")).toBeNull();
  });
});

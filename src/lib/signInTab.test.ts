import { afterEach, expect, it, vi } from "vitest";
import { runSignInTab, signInInTab, type TabChoices } from "./signInTab";
import type { Account } from "./account";

const guest = (): Account => ({ kind: "guest", uid: "guest" });
const signed = (): Account => ({
  kind: "signedIn",
  uid: "member",
  displayName: null,
  photoUrl: null,
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

it("only finishes the action once Firebase in the board tab also sees the account", async () => {
  let who = guest();
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const outcome = signInInTab(vi.fn(), vi.fn(), () => who);
  const id = String(open.mock.calls[0]?.[0]).split("#")[1]!;
  expect(open.mock.calls[0]).toEqual(["/signin/desktop#" + id, "_blank", "noopener,noreferrer"]);
  const complete = vi.fn(async () => ({ kind: "signedIn", switched: true }) as const);
  const leave = vi.fn(async () => ({ kind: "redirecting" }) as const);
  await runSignInTab(id, leave, complete);
  expect(leave).toHaveBeenCalledOnce();
  await runSignInTab(id, leave, complete);
  const finished = vi.fn();
  void outcome.then(finished);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(finished).not.toHaveBeenCalled();
  who = signed();
  await expect(outcome).resolves.toEqual({ kind: "signedIn", switched: true });
  expect(complete).toHaveBeenCalledOnce();
});

it("offers the same attempt on repeated clicks and releases it on cancellation", async () => {
  const show = vi.fn<(choices: TabChoices | null) => void>();
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const redirect = vi.fn();
  const result = signInInTab(show, redirect, guest);
  expect(signInInTab(show, redirect, guest)).toBe(result);
  show.mock.calls[0]?.[0]?.cancel();
  await expect(result).resolves.toEqual({ kind: "cancelled" });
  expect(open).toHaveBeenCalledOnce();
  expect(redirect).not.toHaveBeenCalled();
  expect(show).toHaveBeenLastCalledWith(null);
});

it("uses the same-tab redirect when the browser has no cross-tab channel", async () => {
  vi.stubGlobal("BroadcastChannel", undefined);
  const redirect = vi.fn(async () => ({ kind: "redirecting" }) as const);
  const open = vi.spyOn(window, "open");
  await expect(signInInTab(vi.fn(), redirect, guest)).resolves.toEqual({ kind: "redirecting" });
  expect(open).not.toHaveBeenCalled();
});

it("does not start Google on an unrelated URL", async () => {
  const start = vi.fn();
  await runSignInTab("", start, vi.fn());
  expect(start).not.toHaveBeenCalled();
});

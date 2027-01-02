import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { ColourChoice, CornerChoice } from "../../api/settings";
import { GUEST, SessionContext, type Session } from "../../app/session";
import { chooseColour, readColour, useColourStoreForTests } from "../../lib/colourTheme";
import { COLOUR_KEY } from "../../lib/colourTheme";
import { memoryStore, type KeyValueStore } from "../../lib/storage";
import { chooseCorner, keepCorner, readCorner, useCornerStoreForTests } from "../../lib/noteCorner";
import { LookSync, RECHECK_GAP_MS, type LookApi } from "./LookSync";

vi.mock("../../lib/api", () => ({
  loadLook: vi.fn(),
  keepColourSetting: vi.fn(),
  keepCornerSetting: vi.fn(),
}));

const member: Session["account"] = {
  kind: "signedIn",
  uid: "u1",
  displayName: "Danylo",
  photoUrl: null,
};

function session(account: Session["account"]): Session {
  return {
    account,
    signIn: vi.fn(async () => ({ kind: "signedIn" as const, switched: false })),
    signOut: vi.fn(async () => undefined),
    refresh: vi.fn(),
  };
}

function api(theirs: ColourChoice | null, landed = true, kept: ColourChoice | null = null) {
  return {
    load: vi.fn(async () => ({
      colour: theirs as ColourChoice | null,
      noteCorner: null as CornerChoice | null,
    })),
    keepColour: vi.fn(async (choice: ColourChoice) => ({ kept: kept ?? choice, landed })),
    keepCorner: vi.fn(async (choice: CornerChoice) => ({
      kept: choice as CornerChoice | null,
      landed: true,
    })),
  } satisfies LookApi;
}

function renderSync(account: Session["account"], lookApi: LookApi) {
  return render(
    <SessionContext.Provider value={session(account)}>
      <LookSync api={lookApi} />
    </SessionContext.Provider>,
  );
}

let store: KeyValueStore;
beforeEach(() => {
  store = memoryStore();
  useColourStoreForTests(store);
  useCornerStoreForTests(store);
});
afterEach(() => {
  document.getElementById("tyl-colour")?.remove();
  useColourStoreForTests(null);
  useCornerStoreForTests(null);
});

const ours = (choice: ColourChoice) => store.write(COLOUR_KEY, JSON.stringify(choice));

describe("the colour following the account", () => {
  it("takes the account's choice when it is the later one", async () => {
    ours({ name: "sky", hue: null, changedAt: 10 });
    const remote = api({ name: "peach", hue: 30, changedAt: 20 });
    renderSync(member, remote);
    await waitFor(() => expect(readColour()).toEqual({ name: "peach", hue: 30, changedAt: 20 }));
    expect(remote.keepColour).not.toHaveBeenCalled();
  });

  it("keeps a name it does not know as it came, and draws Lavender", async () => {
    const remote = api({ name: "neon", hue: null, changedAt: 20 });
    renderSync(member, remote);
    await waitFor(() => expect(readColour()?.name).toBe("neon"));
    expect(document.getElementById("tyl-colour")).toBeNull();
    expect(remote.keepColour).not.toHaveBeenCalled();
  });

  it("writes this device's choice when it is the later one, or the account has none", async () => {
    ours({ name: "sky", hue: null, changedAt: 30 });
    const later = api({ name: "peach", hue: null, changedAt: 20 });
    const { unmount } = renderSync(member, later);
    await waitFor(() =>
      expect(later.keepColour).toHaveBeenCalledWith({ name: "sky", hue: null, changedAt: 30 }),
    );
    unmount();

    const none = api(null);
    renderSync(member, none);
    await waitFor(() =>
      expect(none.keepColour).toHaveBeenCalledWith({ name: "sky", hue: null, changedAt: 30 }),
    );
  });

  it("sends each choice made here, and takes what the account keeps when it had a later one", async () => {
    const kept = { name: "matcha", hue: null, changedAt: 99 };
    const remote = api(null, false, kept);
    renderSync(member, remote);
    await waitFor(() => expect(remote.load).toHaveBeenCalled());

    chooseColour("sky", null, 50);
    await waitFor(() =>
      expect(remote.keepColour).toHaveBeenCalledWith({ name: "sky", hue: null, changedAt: 50 }),
    );
    await waitFor(() => expect(readColour()).toEqual(kept));
  });

  it("sends one's own hue with a ready colour, so the account never loses it (QA 19.11, D3)", async () => {
    const remote = api(null);
    renderSync(member, remote);
    await waitFor(() => expect(remote.load).toHaveBeenCalled());
    chooseColour("custom", 264, 40);
    chooseColour("sky", null, 50);
    await waitFor(() =>
      expect(remote.keepColour).toHaveBeenLastCalledWith({ name: "sky", hue: 264, changedAt: 50 }),
    );
    expect(remote.keepColour).not.toHaveBeenCalledWith(expect.objectContaining({ hue: 220 }));
  });

  it("reads the account again on coming back to the tab, no oftener than the gap (QA 19.11, D4)", async () => {
    let now = 1_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    onTestFinished(() => clock.mockRestore());
    const remote = api(null);
    remote.load.mockResolvedValueOnce({ colour: null, noteCorner: null });
    renderSync(member, remote);
    await waitFor(() => expect(remote.load).toHaveBeenCalledTimes(1));

    // Back too soon: nothing asked.
    now += RECHECK_GAP_MS - 1;
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(remote.load).toHaveBeenCalledTimes(1);

    // Back later: the phone's Sky shows.
    now += 1;
    remote.load.mockResolvedValueOnce({
      colour: { name: "sky", hue: 264, changedAt: 70 },
      noteCorner: null,
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(readColour()).toEqual({ name: "sky", hue: 264, changedAt: 70 }));
    expect(remote.load).toHaveBeenCalledTimes(2);
  });

  it("leaves a guest's choice on the device", async () => {
    const remote = api({ name: "peach", hue: null, changedAt: 20 });
    renderSync(GUEST, remote);
    chooseColour("sky", null, 50);
    await Promise.resolve();
    expect(remote.load).not.toHaveBeenCalled();
    expect(remote.keepColour).not.toHaveBeenCalled();
    expect(readColour()?.name).toBe("sky");
  });
});

describe("the corner of cards with words following the account", () => {
  const off = (changedAt: number): CornerChoice => ({ shown: false, changedAt });

  it("takes the account's later choice, and draws it", async () => {
    keepCorner({ shown: true, changedAt: 10 });
    const remote = api(null);
    remote.load.mockResolvedValueOnce({ colour: null, noteCorner: off(20) });
    renderSync(member, remote);
    await waitFor(() => expect(readCorner()).toEqual(off(20)));
    expect(document.documentElement.dataset.noteCorner).toBe("off");
    expect(remote.keepCorner).not.toHaveBeenCalled();
  });

  it("writes this device's later one, and each choice made here", async () => {
    keepCorner(off(30));
    const remote = api(null);
    remote.load.mockResolvedValueOnce({
      colour: null,
      noteCorner: { shown: true, changedAt: 20 },
    });
    renderSync(member, remote);
    await waitFor(() => expect(remote.keepCorner).toHaveBeenCalledWith(off(30)));
    chooseCorner(true, 50);
    expect(remote.keepCorner).toHaveBeenLastCalledWith({ shown: true, changedAt: 50 });
    expect(document.documentElement.dataset.noteCorner).toBeUndefined();
  });

  it("takes what the account keeps when it had a later one", async () => {
    const remote = api(null);
    remote.keepCorner.mockResolvedValueOnce({ kept: off(99), landed: false });
    renderSync(member, remote);
    chooseCorner(true, 50);
    await waitFor(() => expect(readCorner()).toEqual(off(99)));
  });

  it("leaves a guest's on the device", () => {
    const remote = api(null);
    renderSync(GUEST, remote);
    chooseCorner(false, 50);
    expect(remote.keepCorner).not.toHaveBeenCalled();
    expect(readCorner()).toEqual(off(50));
  });
});

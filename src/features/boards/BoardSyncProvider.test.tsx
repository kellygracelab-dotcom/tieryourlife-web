import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import type { AccountAction } from "../../api/client";
import { StrictMode, useEffect, useState } from "react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { KeepBoardRequest, KeptBoard, Removal } from "../../api/boards";
import { GUEST, SessionContext, type Session } from "../../app/session";
import type { Account } from "../../lib/account";
import type { SignInOutcome } from "../../lib/signIn";
import { memoryStore } from "../../lib/storage";
import { boardOwners } from "./owners";
import { readBackUp } from "./syncRecords";
import { BoardSyncProvider } from "./BoardSyncProvider";
import { publishedEntryOf, useBoardSync } from "./boardSync";
import { addToPool, newBoard, type Board } from "./model";
import { boardsRepository } from "./repository";
import type { BoardsApi } from "./sync";
import { syncRecords } from "./syncRecords";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());
vi.mock("../../lib/firebase", () => ({ getFirebaseStorage: vi.fn() }));

const uids = () => {
  let n = 0;
  return () => `u${n++}`;
};

const signedIn: Account = { kind: "signedIn", uid: "me", displayName: "D", photoUrl: null };
const other: Account = { kind: "signedIn", uid: "other", displayName: "O", photoUrl: null };

/** A promise settled by hand: what a request looks like while the network thinks. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function fakeApi(
  theirs: KeptBoard[] = [],
  options: {
    pageSize?: number;
    holdKeeps?: boolean;
    holdForgets?: boolean;
    /** Index reads answered at once before the rest are held back. */
    holdIndexAfter?: number;
    refuseForget?: boolean;
  } = {},
) {
  const {
    pageSize = 50,
    holdKeeps = false,
    holdForgets = false,
    holdIndexAfter = Infinity,
    refuseForget = false,
  } = options;
  const kept = new Map(theirs.map((board) => [board.uid, board]));
  const keeps: { uid: string; request: KeepBoardRequest }[] = [];
  const forgotten: string[] = [];
  const removals: Removal[] = [];
  const indexReads: (string | null)[] = [];
  // Answers held back until the test lets them go, in the order they were asked.
  const held = {
    keeps: [] as (() => void)[],
    forgets: [] as (() => void)[],
    index: [] as (() => void)[],
  };
  const page = (after: string | null) => {
    const all = [...kept.values()];
    const start = after === null ? 0 : Number(after);
    const slice = all.slice(start, start + pageSize);
    return {
      boards: slice.map((board) => ({
        uid: board.uid,
        revision: board.revision,
        updatedAt: board.updatedAt,
        deviceName: board.deviceName,
        deleted: board.deleted,
        fingerprint: board.fingerprint,
        title: board.title,
        itemCount: board.items.length,
      })),
      next: start + pageSize < all.length ? String(start + pageSize) : null,
    };
  };
  const api: BoardsApi = {
    index: (after) => {
      indexReads.push(after);
      if (indexReads.length <= holdIndexAfter) return Promise.resolve(page(after));
      const gate = deferred<ReturnType<typeof page>>();
      held.index.push(() => gate.resolve(page(after)));
      return gate.promise;
    },
    board: (uid) => Promise.resolve(kept.get(uid)!),
    keep: (uid, request) => {
      keeps.push({ uid, request });
      const answer = () => {
        const revision = (kept.get(uid)?.revision ?? 0) + 1;
        kept.set(uid, { ...request, uid, revision, updatedAt: 1, deleted: false });
        return { uid, revision };
      };
      if (!holdKeeps) return Promise.resolve(answer());
      const gate = deferred<{ uid: string; revision: number }>();
      held.keeps.push(() => gate.resolve(answer()));
      return gate.promise;
    },
    forget: (uid, removal) => {
      if (refuseForget) return Promise.reject(new Error("the account would not"));
      const answer = () => {
        forgotten.push(uid);
        removals.push(removal);
        const was = kept.get(uid);
        if (was !== undefined) kept.set(uid, { ...was, deleted: true, revision: was.revision + 1 });
      };
      if (!holdForgets) {
        answer();
        return Promise.resolve();
      }
      const gate = deferred<void>();
      held.forgets.push(() => gate.resolve(answer()));
      return gate.promise;
    },
    published: () => Promise.resolve([]),
  };
  const release = (which: keyof typeof held) => () => {
    for (const go of held[which].splice(0)) go();
  };
  return {
    api,
    keeps,
    kept,
    forgotten,
    removals,
    indexReads,
    releaseKeeps: release("keeps"),
    releaseForgets: release("forgets"),
    releaseIndex: release("index"),
  };
}

const theirBoard = (uid: string, title: string): KeptBoard => ({
  ...newBoard(uid, title, 1, uids()),
  revision: 1,
  updatedAt: 1,
  deviceName: "Pixel 7",
  deleted: false,
  fingerprint: "theirs",
});

function Probe() {
  const sync = useBoardSync();
  const [failed, setFailed] = useState(false);
  return (
    <>
      <p data-testid="probe">
        {sync.signedIn ? "in" : "out"} {sync.status} - {sync.backUp ? "on" : "off"}
        {failed && " failed"}
      </p>
      <p data-testid="settled">{String(sync.settled)}</p>
      <button
        type="button"
        onClick={() => {
          setFailed(false);
          sync.setBackUp(false).catch(() => setFailed(true));
        }}
      >
        stop
      </button>
    </>
  );
}

const sessionOf = (account: Account | null): Session => ({
  account,
  signIn: () => new Promise<SignInOutcome>(() => undefined),
  signOut: () => Promise.resolve(),
  refresh: () => undefined,
});

const tree = (account: Account | null, deps: Parameters<typeof BoardSyncProvider>[0]) => (
  <SessionContext.Provider value={sessionOf(account)}>
    <BoardSyncProvider
      {...deps}
      syncAfterMs={10}
      resolvePicture={() => () => Promise.resolve(null)}
    >
      <Probe />
    </BoardSyncProvider>
  </SessionContext.Provider>
);

const show = (account: Account, deps: Parameters<typeof BoardSyncProvider>[0]) =>
  render(tree(account, deps));

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

describe("BoardSyncProvider", () => {
  it("does nothing for a guest", async () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    repository.save(newBoard("a", "A", 1, uids()));
    const { api, keeps } = fakeApi();
    show(GUEST, { children: null, repository, store, api });
    expect(screen.getByTestId("probe")).toHaveTextContent("out idle -");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(keeps).toEqual([]);
  });

  it("keeps the current screen through auth restoration and starts afresh on real account switches", () => {
    const deps = { children: null, store: memoryStore(), api: fakeApi().api };
    const view = render(tree(null, deps));
    const opening = screen.getByTestId("probe");
    view.rerender(tree(signedIn, deps));
    expect(screen.getByTestId("probe")).toBe(opening);
    expect(opening).toHaveTextContent("in");
    view.rerender(tree(other, deps));
    const next = screen.getByTestId("probe");
    expect(next).not.toBe(opening);
    view.rerender(tree(GUEST, deps));
    expect(screen.getByTestId("probe")).not.toBe(next);
    expect(screen.getByTestId("probe")).toHaveTextContent("out");
  });

  it("puts a list saved twice in the trash once the account's boards are here, and nothing else", async () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    const copyOf = (uid: string, listId: string): Board => ({
      ...newBoard(uid, "Eurovision", 1, uids()),
      takenFrom: listId,
    });
    repository.saveAll([
      copyOf("a", "euro"),
      copyOf("b", "euro"),
      copyOf("c", "other"),
      newBoard("own", "Own", 1, uids()),
    ]);
    const { api } = fakeApi();
    show(signedIn, { children: null, repository, store, api, now: () => 40 });
    await waitFor(() => expect(repository.get("b")?.deletedAt).toBe(40));
    expect(repository.get("a")?.deletedAt).toBeNull();
    expect(repository.get("c")?.deletedAt).toBeNull();
    expect(repository.get("own")?.deletedAt).toBeNull();
  });

  it("sends the boards up on sign-in, and again a moment after a change", async () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    repository.save(newBoard("a", "A", 1, uids()));
    const { api, keeps } = fakeApi();
    show(signedIn, { children: null, repository, store, api, deviceName: "Chrome on Linux" });
    await waitFor(() => expect(keeps).toHaveLength(1));
    expect(keeps[0]).toMatchObject({ uid: "a", request: { deviceName: "Chrome on Linux" } });
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("in idle -"));

    act(() => repository.save({ ...repository.get("a")!, title: "A2", editedAt: 5 }));
    await waitFor(() => expect(keeps).toHaveLength(2));
    expect(keeps[1]).toMatchObject({ uid: "a", request: { basedOn: 1, title: "A2" } });
  });

  it("brings the account's boards to a new device on sign-in when mounted twice, as StrictMode does", async () => {
    // StrictMode mounts, unmounts and mounts again: the first run is cancelled
    // with its mount, and the run the second mount asked for meanwhile must
    // still happen. It was dropped, and a second device came up empty.
    const store = memoryStore();
    const repository = boardsRepository(store);
    const { api, indexReads } = fakeApi([theirBoard("theirs", "Films")]);
    render(<StrictMode>{tree(signedIn, { children: null, repository, store, api })}</StrictMode>);
    await waitFor(() => expect(repository.get("theirs")?.title).toBe("Films"));
    expect(indexReads.length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("in idle -"));
  });

  it("says when a run of this visit has ended, not only that none is running", async () => {
    const store = memoryStore();
    // Synced on an earlier visit: that says nothing of what the account has now.
    syncRecords(store, "me").markSynced(5);
    const { api, releaseIndex } = fakeApi([theirBoard("theirs", "Films")], { holdIndexAfter: 0 });
    const repository = boardsRepository(store);
    render(<StrictMode>{tree(signedIn, { children: null, repository, store, api })}</StrictMode>);
    const settled = screen.getByTestId("settled");
    expect(settled).toHaveTextContent("false");
    await act(settle);
    expect(settled).toHaveTextContent("false");
    // The cancelled first mount's run, then the second's own.
    await waitFor(() => {
      releaseIndex();
      expect(settled).toHaveTextContent("true");
    });
    expect(repository.get("theirs")?.title).toBe("Films");
  });

  it("has settled when the run fails too, and starts over with another account", async () => {
    const { api } = fakeApi();
    let fail = true;
    const deps = {
      children: null,
      store: memoryStore(),
      api: {
        ...api,
        index: () =>
          fail ? Promise.reject(new Error("no network")) : new Promise<never>(() => undefined),
      },
    };
    const view = render(tree(signedIn, deps));
    expect(screen.getByTestId("settled")).toHaveTextContent("false");
    await waitFor(() => expect(screen.getByTestId("settled")).toHaveTextContent("true"));
    expect(screen.getByTestId("probe")).toHaveTextContent("in stuck");
    fail = false;
    view.rerender(tree(other, deps));
    expect(screen.getByTestId("settled")).toHaveTextContent("false");
    // A guest waits for no account.
    view.rerender(tree(GUEST, deps));
    expect(screen.getByTestId("settled")).toHaveTextContent("true");
  });

  it("lets a change to the game alone wait for the longer pause, an edit going up soon", async () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    repository.save(newBoard("a", "A", 1, uids()));
    const { api, keeps, indexReads, releaseIndex } = fakeApi([], { holdIndexAfter: 1 });
    render(
      <SessionContext.Provider value={sessionOf(signedIn)}>
        <BoardSyncProvider
          repository={repository}
          store={store}
          api={api}
          syncAfterMs={10}
          playSyncAfterMs={1000}
          resolvePicture={() => () => Promise.resolve(null)}
        >
          <Probe />
        </BoardSyncProvider>
      </SessionContext.Provider>,
    );
    await waitFor(() => expect(keeps).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("in idle -"));

    const play = {
      kind: "hill" as const,
      count: 3,
      seed: 1,
      refine: false,
      ids: ["x", "y", "z"],
      history: [[0, 1, 0] as [number, number, number | null]],
      round: 0,
      startedAt: 1,
    };
    const advance = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    const initialReads = indexReads.length;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      act(() => repository.save({ ...repository.get("a")!, play }));
      await advance(500);
      act(() => repository.save({ ...repository.get("a")!, play: { ...play, history: [] } }));
      await advance(499);
      expect(screen.getByTestId("probe")).toHaveTextContent("in idle -");
      expect(indexReads).toHaveLength(initialReads);
      await advance(1);
      expect(screen.getByTestId("probe")).toHaveTextContent("in syncing -");
    } finally {
      vi.useRealTimers();
    }
    // The debounce starts the run at this boundary. The module and cross-tab
    // lock are asynchronous; hold the index until that run reaches the network.
    await waitFor(() => expect(indexReads).toHaveLength(initialReads + 1));
    act(releaseIndex);
    await waitFor(() => expect(keeps).toHaveLength(2));
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("in idle -"));

    // Check when the edit starts a sync. Hashing and writing the payload can
    // complete later on a busy machine without changing the debounce.
    const beforeEdit = indexReads.length;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      act(() => repository.save({ ...repository.get("a")!, title: "A2", editedAt: 5 }));
      await advance(9);
      expect(screen.getByTestId("probe")).toHaveTextContent("in idle -");
      expect(indexReads).toHaveLength(beforeEdit);
      await advance(1);
      expect(screen.getByTestId("probe")).toHaveTextContent("in syncing -");
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(indexReads).toHaveLength(beforeEdit + 1));
    act(releaseIndex);
    await waitFor(() => expect(keeps).toHaveLength(3));
    expect(keeps[2]?.request.title).toBe("A2");
  });
  it("asks after signing into an account used before, and moves the boards made without one in", async () => {
    const store = memoryStore();
    const owners = boardOwners(store);
    owners.arrived({ owner: null, guestUid: "guest" });
    owners.boards.save(newBoard("mine", "Films", 1, uids()));
    owners.arrived({ owner: "me", guestUid: null });
    const { api, keeps } = fakeApi([theirBoard("theirs", "Films")]);
    show(signedIn, { children: null, owners, store, api });
    const dialog = await screen.findByRole("dialog", { name: "Lists made without an account" });
    expect(dialog).toHaveTextContent("This browser has 1 list made without an account");
    // Only the account's own boards go up meanwhile: none of them is the guest's.
    await waitFor(() => expect(owners.of("me").get("theirs")).not.toBeNull());
    expect(keeps).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Move them into your account" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // The clash of names is told apart, both go on living, and the moved one goes up.
    expect(owners.of(null).all()).toEqual([]);
    expect(owners.of("me").get("mine")?.title).toBe("Films (from this device)");
    await waitFor(() => expect(keeps.map((keep) => keep.uid)).toEqual(["mine"]));
  });

  it("keeps a moved board's mark within the length the account keeps", async () => {
    const store = memoryStore();
    const owners = boardOwners(store);
    const long = `${"Long title ".repeat(7)}end`.slice(0, 80);
    owners.arrived({ owner: null, guestUid: "guest" });
    owners.boards.save(newBoard("mine", long, 1, uids()));
    owners.arrived({ owner: "me", guestUid: null });
    const { api } = fakeApi([theirBoard("theirs", long)]);
    show(signedIn, { children: null, owners, store, api });
    await screen.findByRole("dialog");
    await waitFor(() => expect(owners.of("me").get("theirs")).not.toBeNull());

    await userEvent.click(screen.getByRole("button", { name: "Move them into your account" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const moved = owners.of("me").get("mine")?.title ?? "";
    expect(moved).toHaveLength(80);
    expect(moved.endsWith(" (from this device)")).toBe(true);
  });

  it("keeps the boards made without an account in this browser on request", async () => {
    const store = memoryStore();
    const owners = boardOwners(store);
    owners.arrived({ owner: null, guestUid: "guest" });
    owners.boards.save(newBoard("mine", "Films", 1, uids()));
    owners.arrived({ owner: "me", guestUid: null });
    const { api, keeps } = fakeApi();
    show(signedIn, { children: null, owners, store, api });
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "Keep them in this browser only" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(owners.of(null).get("mine")).not.toBeNull();
    expect(owners.of("me").all()).toEqual([]);
    await settle();
    expect(keeps).toEqual([]);
  });

  it("switching the back-up off forgets every page of the account's copies, then turns off", async () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    const { api, forgotten, removals, indexReads } = fakeApi(
      [theirBoard("a", "A"), theirBoard("b", "B"), theirBoard("c", "C")],
      { pageSize: 2 },
    );
    show(signedIn, { children: null, repository, store, api });
    await waitFor(() => expect(repository.all()).toHaveLength(3));
    // The boards coming down are changes too, and ask for one more run after
    // the debounce; it finds both sides agreeing. Only then are reads counted.
    await waitFor(() => expect(syncRecords(store, "me").all()).toHaveLength(3));
    await settle();
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("in idle"));
    indexReads.length = 0;

    await userEvent.click(screen.getByRole("button", { name: "stop" }));
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("off"));
    expect(forgotten.sort()).toEqual(["a", "b", "c"]);
    // Only the account's copies go: every other device keeps its boards.
    expect(removals).toEqual(["cloud", "cloud", "cloud"]);
    // One whole run first, to have every board here, then the copies to delete.
    expect(indexReads).toEqual([null, "2", null, "2"]);
    expect(readBackUp(store, "me")).toBe(false);
    expect(syncRecords(store, "me").all()).toEqual([]);
    // The boards themselves stay: off means the copy is gone, not the boards.
    expect(repository.all()).toHaveLength(3);
  });

  // Audit WB05/W05 (03.12): turnOffDuringFirstDownloadKeepsRecoverableCopy.
  it("switched off during the first download, deletes no copy before its board is on this browser's disk", async () => {
    const store = memoryStore();
    const cards = addToPool(
      newBoard("a", "A", 1, uids()),
      [
        { title: "X", imageUrl: null },
        { title: "Y", imageUrl: null },
      ],
      2,
      uids(),
    );
    const played: KeptBoard = {
      ...theirBoard("a", "A"),
      ...cards,
      play: {
        kind: "swiss",
        count: 2,
        seed: 7,
        refine: false,
        ids: cards.items.map((item) => item.uid),
        history: [[0, 1, 0]],
        round: 1,
        startedAt: 5,
      },
    };
    const { api, forgotten, kept, releaseIndex } = fakeApi([played], { holdIndexAfter: 0 });
    show(signedIn, { children: null, repository: boardsRepository(store), store, api });
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("in syncing"));

    // Off while the first download is still waiting for the account's index.
    await userEvent.click(screen.getByRole("button", { name: "stop" }));
    for (let i = 0; i < 5; i++) {
      act(releaseIndex);
      await settle();
    }
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("off"));
    expect(forgotten).toEqual(["a"]);
    expect(kept.get("a")?.deleted).toBe(true);
    // A cold start reads the board, its game too, from the disk alone.
    const cold = boardsRepository(store).get("a");
    expect(cold?.title).toBe("A");
    expect(cold?.play).toMatchObject({ kind: "swiss", history: [[0, 1, 0]] });
  });

  it("deletes nothing and stays on when a board of the account cannot be kept on this browser's disk", async () => {
    const disk = memoryStore();
    const held = new Map<string, string>();
    // The browser's disk is full for boards: kept for the visit only, gone with the tab.
    const store = {
      read: (key: string) => held.get(key) ?? disk.read(key),
      write: (key: string, value: string) => {
        if (key.startsWith("tyl:board:")) {
          held.set(key, value);
          return false;
        }
        return disk.write(key, value);
      },
      remove: (key: string) => {
        held.delete(key);
        disk.remove(key);
      },
      keys: () => [...new Set([...(disk.keys?.() ?? []), ...held.keys()])],
      heldOnly: (key: string) => held.has(key),
    };
    const { api, forgotten, kept } = fakeApi([theirBoard("a", "A")]);
    show(signedIn, { children: null, repository: boardsRepository(store), store, api });
    await waitFor(() => expect(boardsRepository(store).get("a")).not.toBeNull());

    await userEvent.click(screen.getByRole("button", { name: "stop" }));
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("failed"));
    expect(screen.getByTestId("probe")).toHaveTextContent("on");
    expect(forgotten).toEqual([]);
    expect(kept.get("a")?.deleted).toBe(false);
    expect(readBackUp(store, "me")).toBe(true);
  });

  // Audit WB05/W07 (03.12): backupOffIsRespectedAcrossTabs.
  it("a tab left open never backs up again what another tab of the browser switched off", async () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    const { api, keeps, kept } = fakeApi([theirBoard("a", "A")]);
    const deps = { children: null, repository, store, api };
    // Two tabs of one browser: one store, one account.
    const first = render(tree(signedIn, deps));
    const second = render(tree(signedIn, deps));
    await waitFor(() => expect(syncRecords(store, "me").all()).toHaveLength(1));
    await settle();
    const [one, two] = screen.getAllByTestId("probe");
    await waitFor(() => expect(two).toHaveTextContent("in idle - on"));
    const before = keeps.length;

    await userEvent.click(within(first.container).getByRole("button", { name: "stop" }));
    await waitFor(() => expect(one).toHaveTextContent("off"));
    expect(kept.get("a")?.deleted).toBe(true);

    // The second tab comes back online, and changes a board, with its switch as it last saw it.
    act(() => window.dispatchEvent(new Event("online")));
    act(() => repository.save({ ...repository.get("a")!, title: "A2", editedAt: 9 }));
    await settle();
    await settle();
    expect(keeps).toHaveLength(before);
    expect(kept.get("a")?.deleted).toBe(true);
    // The browser tells the other tabs that the switch moved; the second one shows it.
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: "tyl:backup@me" })));
    expect(two).toHaveTextContent("off");
    second.unmount();
  });

  it("a failed delete leaves the switch on, in the store and on screen, with the error to retry", async () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    const { api } = fakeApi([theirBoard("a", "A")], { refuseForget: true });
    show(signedIn, { children: null, repository, store, api });
    await waitFor(() => expect(repository.all()).toHaveLength(1));

    await userEvent.click(screen.getByRole("button", { name: "stop" }));
    // The board taken in starts a run of its own 10 ms later; on a slow
    // machine it may still be on its way as the delete fails (CI, 29.11).
    await waitFor(() => {
      expect(screen.getByTestId("probe")).toHaveTextContent("failed");
      expect(screen.getByTestId("probe")).toHaveTextContent("in idle - on");
    });
    expect(readBackUp(store, "me")).toBe(true);
    expect(syncRecords(store, "me").all()).toHaveLength(1);
  });

  it("a run in flight when the account signs out writes nothing more once its answer comes", async () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    repository.save(newBoard("a", "A", 1, uids()));
    const { api, keeps, releaseKeeps } = fakeApi([], { holdKeeps: true });
    const view = show(signedIn, { children: null, repository, store, api });
    await waitFor(() => expect(keeps).toHaveLength(1));
    expect(screen.getByTestId("probe")).toHaveTextContent("in syncing");

    // The account is gone before the account answers.
    view.rerender(tree(GUEST, { children: null, repository, store, api }));
    expect(screen.getByTestId("probe")).toHaveTextContent("out idle");
    act(releaseKeeps);
    await settle();
    // Nothing of that answer was written down, and nothing else went up.
    expect(syncRecords(store, "me").all()).toEqual([]);
    expect(syncRecords(store, "me").lastSyncedAt()).toBeNull();
    expect(keeps).toHaveLength(1);
  });

  it("a run in flight when another account signs in writes nothing of the first, and the second runs on its own", async () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    repository.save(newBoard("a", "A", 1, uids()));
    const { api, keeps, releaseKeeps } = fakeApi([], { holdKeeps: true });
    const view = show(signedIn, { children: null, repository, store, api });
    await waitFor(() => expect(keeps).toHaveLength(1));

    view.rerender(tree(other, { children: null, repository, store, api }));
    // The second account starts its own run over the same boards; both answers come back.
    await waitFor(() => expect(keeps).toHaveLength(2));
    act(releaseKeeps);
    await waitFor(() => expect(syncRecords(store, "other").all()).toHaveLength(1));
    expect(syncRecords(store, "me").all()).toEqual([]);
    expect(syncRecords(store, "me").lastSyncedAt()).toBeNull();
    expect(screen.getByTestId("probe")).toHaveTextContent("in idle - on");
  });

  // Audit WB02/W03 (03.12): the account's side of a run is made from the
  // sign-in of the account it runs for; with another one here, nothing is asked.
  it("makes each run's calls from the sign-in of its own account, and runs none without it", async () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    repository.save(newBoard("a", "A", 1, uids()));
    const { api, keeps } = fakeApi();
    const action: AccountAction = { uid: "me", isCurrent: () => true, idToken: async () => "t" };
    const captureAction = vi.fn((uid: string) => (uid === "me" ? action : null));
    const madeFor = vi.fn((_given: AccountAction) => api);
    show(signedIn, { children: null, repository, store, api: madeFor, captureAction });
    await waitFor(() => expect(keeps).toHaveLength(1));
    expect(captureAction).toHaveBeenCalledWith("me");
    expect(madeFor).toHaveBeenCalledWith(action);
    cleanup();

    // Signed in as somebody else by the time it would start: nothing goes out.
    const nobody = vi.fn((_uid: string) => null);
    const elsewhere = fakeApi();
    const made = vi.fn((_given: AccountAction) => elsewhere.api);
    show(signedIn, { children: null, repository, store, api: made, captureAction: nobody });
    await settle();
    expect(nobody).toHaveBeenCalledWith("me");
    expect(made).not.toHaveBeenCalled();
    expect(elsewhere.keeps).toEqual([]);
  });

  it("switching off stops after the answer in flight when another account signs in meanwhile", async () => {
    const store = memoryStore();
    // Each account has its own boards here: the second one's run fills its own.
    const owners = boardOwners(store);
    const repository = owners.of("me");
    const { api, forgotten, releaseForgets } = fakeApi(
      [theirBoard("a", "A"), theirBoard("b", "B"), theirBoard("c", "C")],
      { holdForgets: true },
    );
    const view = show(signedIn, { children: null, owners, store, api });
    await waitFor(() => expect(repository.all()).toHaveLength(3));

    await userEvent.click(screen.getByRole("button", { name: "stop" }));
    await settle();
    view.rerender(tree(other, { children: null, owners, store, api }));
    act(releaseForgets);
    await settle();
    // The first forget had gone out as the first account; its answer is written down for
    // that account, and nothing more is asked. The device's switch stays on.
    expect(forgotten).toEqual(["a"]);
    expect(
      syncRecords(store, "me")
        .all()
        .map((record) => record.uid),
    ).toEqual(["b", "c"]);
    expect(readBackUp(store, "me")).toBe(true);
    expect(repository.all()).toHaveLength(3);
  });

  it("switching off waits for the run in flight, and that run writes nothing once the switch moved", async () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    repository.save(newBoard("a", "A", 1, uids()));
    const { api, keeps, forgotten, releaseKeeps } = fakeApi([], { holdKeeps: true });
    show(signedIn, { children: null, repository, store, api });
    await waitFor(() => expect(keeps).toHaveLength(1));

    await userEvent.click(screen.getByRole("button", { name: "stop" }));
    await settle();
    // Nothing is forgotten while the keep is still in the air: the answer could land after.
    expect(forgotten).toEqual([]);
    expect(screen.getByTestId("probe")).toHaveTextContent("on");

    act(releaseKeeps);
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("off"));
    // The copy that keep made is gone with the rest, and the agreement was never written.
    expect(forgotten).toEqual(["a"]);
    expect(syncRecords(store, "me").all()).toEqual([]);
    expect(readBackUp(store, "me")).toBe(false);
    // A change now goes nowhere: the switch is off.
    act(() => repository.save({ ...repository.get("a")!, title: "A2", editedAt: 9 }));
    await settle();
    expect(keeps).toHaveLength(1);
  });

  it("a run asked for the moment switching off ends, before the page has drawn it, sends nothing back up", async () => {
    // The debounce's timer, or the connection coming back, calls the run the
    // page had before the switch moved. It fired between the end of switching
    // off and the next render, the copy just deleted went up again as a new
    // board, and the account had it back while the switch said off (e2e
    // account "takes a photo as the face", 1 in 30 in Safari, 25.11.2026).
    const store = memoryStore();
    const repository = boardsRepository(store);
    const { api, keeps, kept, forgotten } = fakeApi([theirBoard("a", "A")]);
    const seen: { current: ReturnType<typeof useBoardSync> | null } = { current: null };
    function Grab() {
      const sync = useBoardSync();
      useEffect(() => {
        seen.current = sync;
      });
      return null;
    }
    render(
      <SessionContext.Provider value={sessionOf(signedIn)}>
        <BoardSyncProvider
          repository={repository}
          store={store}
          api={api}
          syncAfterMs={10}
          resolvePicture={() => () => Promise.resolve(null)}
        >
          <Grab />
        </BoardSyncProvider>
      </SessionContext.Provider>,
    );
    await waitFor(() => expect(syncRecords(store, "me").all()).toHaveLength(1));
    await settle();
    await waitFor(() => expect(seen.current!.status).toBe("idle"));
    const before = keeps.length;

    // The run and the switch of one render, as a timer set before the switch holds them.
    const { syncNow, setBackUp } = seen.current!;
    await setBackUp(false).then(() => syncNow());
    await settle();
    expect(forgotten).toEqual(["a"]);
    expect(keeps).toHaveLength(before);
    expect(kept.get("a")?.deleted).toBe(true);
    expect(readBackUp(store, "me")).toBe(false);
  });
});

describe("publishedEntryOf", () => {
  const list = {
    id: "p-1",
    title: "Films",
    category: "film_tv",
    updatedAt: 800,
    boardUid: "a",
  } as Parameters<typeof publishedEntryOf>[0];

  it("carries the account's word that a list waits for a moderator, and no word as none", () => {
    expect(publishedEntryOf({ ...list, underReview: true })).toEqual({
      id: "p-1",
      boardUid: "a",
      updatedAt: 800,
      underReview: true,
      awaitingApproval: false,
      updateUnderReview: false,
    });
    expect(publishedEntryOf({ ...list, underReview: false }).underReview).toBe(false);
    expect(publishedEntryOf(list).underReview).toBe(false);
    expect(publishedEntryOf({ ...list, boardUid: "" }).boardUid).toBeNull();
  });

  it("carries the account's word that a new list waits for approval before the feed", () => {
    expect(publishedEntryOf({ ...list, awaitingApproval: true }).awaitingApproval).toBe(true);
    expect(publishedEntryOf(list).awaitingApproval).toBe(false);
  });

  it("carries the author's word that an Update waits for staff, or why staff refused it", () => {
    expect(publishedEntryOf({ ...list, updateUnderReview: true }).updateUnderReview).toBe(true);
    expect(publishedEntryOf(list).updateUnderReview).toBe(false);
    const refusal = { reason: "Gore", at: 5 };
    expect(publishedEntryOf({ ...list, updateRefused: refusal }).updateRefused).toEqual(refusal);
    expect("updateRefused" in publishedEntryOf(list)).toBe(false);
  });
});

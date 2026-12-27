import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../../api/errors";
import type { PublishedList } from "../../api/types";
import { localStorageStore, memoryStore } from "../../lib/storage";
import { writeKept } from "../ranking/kept";
import type { Arranged } from "../ranking/link";
import { arrangeItems, liveItems } from "./model";
import { boardFromList } from "./publish";
import { LINK_PAUSE_MS, linkKeeper, useLinkUpkeep } from "./useLinkUpkeep";

const mocks = vi.hoisted(() => ({ load: vi.fn(), refresh: vi.fn() }));
vi.mock("../../lib/api", async () => ({
  ...(await import("../../test/apiMock")).apiStubs(),
  loadListAsWritten: mocks.load,
}));
vi.mock("../ranking/link", async (original) => ({
  ...(await original<object>()),
  refreshLink: mocks.refresh,
}));

const source = {
  id: "animals",
  title: "Animals",
  category: "other",
  updatedAt: 7,
  tiers: ["S", "A"].map((label) => ({
    label,
    caption: null,
    colorLight: "#111111",
    colorDark: "#222222",
  })),
  items: ["Cat", "Dog", "Owl"].map((title) => ({ title, imageUrl: null, tierIndex: null })),
} as unknown as PublishedList;
let n = 0;
const board = boardFromList(source, null, 100, () => `u${n++}`);
const cards = liveItems(board).map((card) => card.uid);
const placed = (...at: number[]) => arrangeItems(board, [at.map((i) => cards[i]!), []], 200);
const link = { code: "made1234", claimToken: "secret", link: true as const };

let store = memoryStore();
const load = vi.fn(async () => source);
const send = vi.fn<(arranged: Arranged) => Promise<void>>(async () => undefined);
const sent = vi.fn();
const here = { version: "copy1", copy: "copy1" };
const keeper = (at = here) => linkKeeper("animals", null, at, sent, { store, load, send });
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  store = memoryStore();
  writeKept(store, "animals", link);
  [load, send, sent, mocks.load, mocks.refresh].forEach((one) => one.mockClear());
  mocks.load.mockResolvedValue(source);
  mocks.refresh.mockResolvedValue(undefined);
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("linkKeeper", () => {
  it("sends a run of moves as one, ten seconds after the last", async () => {
    const one = keeper();
    one.changed(placed(0));
    await vi.advanceTimersByTimeAsync(LINK_PAUSE_MS - 1000);
    one.changed(placed(1, 0));
    await vi.advanceTimersByTimeAsync(LINK_PAUSE_MS - 1);
    expect(send).not.toHaveBeenCalled();
    expect(one.unsent()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0].rows).toEqual([[1, 0], []]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it("sends at once as the page is left, and nothing with no link or no change", async () => {
    const one = keeper();
    one.flush();
    one.changed(placed(0));
    one.flush();
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(LINK_PAUSE_MS);
    expect(send).toHaveBeenCalledTimes(1);

    store = memoryStore();
    const none = keeper();
    none.changed(placed(0));
    none.flush();
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("reads the list again once the author changed it, and says nothing of a failure", async () => {
    send.mockRejectedValueOnce(new ApiFailure({ kind: "sourceChanged" }));
    const one = keeper();
    one.changed(placed(0));
    await vi.advanceTimersByTimeAsync(LINK_PAUSE_MS);
    expect(load).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(2);

    send.mockRejectedValueOnce(new ApiFailure({ kind: "offline" }));
    one.changed(placed(1));
    await vi.advanceTimersByTimeAsync(LINK_PAUSE_MS);
    expect(send).toHaveBeenCalledTimes(3);
    expect(one.unsent()).toBe(true);
  });

  it("says nothing of a version the link was not made from", async () => {
    writeKept(store, "animals", { ...link, from: "copy1", unsent: true });
    const draft = keeper({ version: "draft:old", copy: "copy1" });
    expect(draft.unsent()).toBe(false);
    draft.changed(placed(0));
    draft.flush();
    await settle();
    expect(send).not.toHaveBeenCalled();
    const copy = keeper();
    expect(copy.unsent()).toBe(true);
    copy.changed(placed(0));
    copy.flush();
    await settle();
    expect(send.mock.calls[0]![0]).toMatchObject({ from: "copy1" });
  });

  it("keeps the last ranking when the board is emptied", async () => {
    const one = keeper();
    one.changed(board);
    await vi.advanceTimersByTimeAsync(LINK_PAUSE_MS);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("useLinkUpkeep", () => {
  const open = (first = placed(0)) =>
    renderHook(({ board, at = here }) => useLinkUpkeep("animals", board, null, at, sent), {
      initialProps: { board: first } as { board: typeof first | null; at?: typeof here },
    });

  it("sends nothing for opening the page, and what is moved on it", async () => {
    writeKept(localStorageStore, "animals", link);
    const page = open();
    page.rerender({ board: { ...placed(0), title: "Renamed" } });
    await vi.advanceTimersByTimeAsync(LINK_PAUSE_MS);
    expect(mocks.refresh).not.toHaveBeenCalled();
    page.rerender({ board: placed(0, 1) });
    await vi.advanceTimersByTimeAsync(LINK_PAUSE_MS);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("sends at once when somebody else's version is looked at, and as the page goes", async () => {
    writeKept(localStorageStore, "animals", link);
    const page = open();
    page.rerender({ board: placed(1) });
    page.rerender({ board: null });
    await settle();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    page.rerender({ board: placed(1) });
    page.rerender({ board: placed(2) });
    page.unmount();
    await settle();
    expect(mocks.refresh).toHaveBeenCalledTimes(2);
  });

  it("sends at the next opening what did not go before", async () => {
    writeKept(localStorageStore, "animals", { ...link, unsent: true });
    open();
    await vi.advanceTimersByTimeAsync(LINK_PAUSE_MS);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("sends the change once the draft it was made in is saved over the link's copy", async () => {
    writeKept(localStorageStore, "animals", { ...link, from: "copy1" });
    const page = open();
    const draft = { version: "draft:one", copy: "copy1" };
    page.rerender({ board: placed(1), at: draft });
    page.rerender({ board: placed(1, 2), at: draft });
    await vi.advanceTimersByTimeAsync(LINK_PAUSE_MS);
    expect(mocks.refresh).not.toHaveBeenCalled();
    writeKept(localStorageStore, "animals", { ...link, from: "copy1", unsent: true });
    page.rerender({ board: placed(1, 2), at: here });
    await vi.advanceTimersByTimeAsync(LINK_PAUSE_MS);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });
});

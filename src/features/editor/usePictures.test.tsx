import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../../api/errors";
import type { FoundPicture, PictureScope } from "../../api/pictures";
import { BUSY_FALLBACK_MS, BUSY_TRIES, BUSY_WAIT_MAX_MS } from "./paste";
import { LOOKUP_DEBOUNCE_MS, usePictures, type FindPictures } from "./usePictures";

vi.mock("../../lib/api", () => ({ findPictures: vi.fn() }));

const picture = (id: string): FoundPicture => ({
  id,
  title: id,
  subtitle: null,
  imageUrl: `https://img.test/${id}.jpg`,
  thumbUrl: null,
  source: "tmdb",
  kind: "movie",
  credit: null,
  attribution: null,
});

function Probe({
  query,
  scope = "all",
  web = false,
  find,
}: {
  query: string;
  scope?: PictureScope;
  web?: boolean;
  find: FindPictures;
}) {
  const { state, more, retry } = usePictures(query, scope, web, find);
  return (
    <>
      <output>
        {state.status === "ready"
          ? `ready:${state.items.map((item) => item.id).join(",")}|next:${state.next ?? "-"}|${state.notices.join(",")}${state.more ? "|more" : ""}${state.filling ? "|filling" : ""}${state.unfinished === undefined ? "" : `|unfinished${state.unfinished.limit === undefined ? "" : `:limit:${state.unfinished.limit.retryAt ?? "-"}`}`}${state.moreLimit === undefined ? "" : `|moreLimit:${state.moreLimit.retryAt ?? "-"}`}`
          : state.status === "failed" && state.limit !== undefined
            ? `limited:${state.limit.retryAt ?? "-"}`
            : state.status === "failed" && state.busy !== undefined
              ? `busy:${state.busy.retryAt ?? "-"}`
              : state.status === "waiting"
                ? `waiting:${state.until}`
                : state.status}
      </output>
      <button type="button" onClick={more}>
        more
      </button>
      <button type="button" onClick={retry}>
        retry
      </button>
    </>
  );
}

const shown = () => screen.getByRole("status");
const settle = () =>
  act(async () => {
    vi.advanceTimersByTime(LOOKUP_DEBOUNCE_MS + 10);
  });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("usePictures", () => {
  it("gives up a search whose words were typed past", async () => {
    const signals: AbortSignal[] = [];
    const find = vi.fn<FindPictures>(
      (_ask, signal) =>
        new Promise((resolve) => {
          signals.push(signal!);
          setTimeout(() => resolve({ items: [], hasMore: false, notices: [], rest: false }), 5_000);
        }),
    );
    const { rerender } = render(<Probe query="bors" find={find} />);
    await settle();
    expect(signals).toHaveLength(1);
    expect(signals[0]!.aborted).toBe(false);
    rerender(<Probe query="borscht" find={find} />);
    expect(signals[0]!.aborted).toBe(true);
    await settle();
    expect(signals).toHaveLength(2);
    expect(signals[1]!.aborted).toBe(false);
  });

  it("asks nothing for one letter, then the scope given after a pause", async () => {
    const find = vi.fn<FindPictures>(async ({ q }) => ({
      items: [picture(q)],
      hasMore: false,
      notices: ["webDailyLimit"],
      rest: false,
    }));
    const { rerender } = render(<Probe query="a" find={find} />);
    expect(shown()).toHaveTextContent("idle");

    rerender(<Probe query="an" scope="anime" find={find} />);
    expect(shown()).toHaveTextContent("searching");
    await settle();
    expect(find).toHaveBeenCalledWith(
      {
        q: "an",
        scope: "anime",
        web: false,
        page: 1,
        quick: true,
      },
      expect.any(AbortSignal),
    );
    expect(shown()).toHaveTextContent("ready:an|next:-|webDailyLimit");

    // A few more letters keep the answer on screen; another scope does not.
    rerender(<Probe query="ani" scope="anime" find={find} />);
    expect(shown()).toHaveTextContent("ready:an");
    rerender(<Probe query="ani" scope="games" find={find} />);
    expect(shown()).toHaveTextContent("searching");
    await settle();
    expect(shown()).toHaveTextContent("ready:ani");

    rerender(<Probe query="ani" scope="games" web find={find} />);
    expect(shown()).toHaveTextContent("searching");
    await settle();
    expect(find).toHaveBeenLastCalledWith(
      {
        q: "ani",
        scope: "games",
        web: true,
        page: 1,
        quick: true,
      },
      expect.any(AbortSignal),
    );

    rerender(<Probe query="zebra" scope="games" web find={find} />);
    expect(shown()).toHaveTextContent("searching");
  });

  it("names a failure", async () => {
    const find = vi.fn<FindPictures>(async () => {
      throw new Error("down");
    });
    render(<Probe query="naruto" find={find} />);
    await settle();
    expect(shown()).toHaveTextContent("failed");
  });

  it("says when the searches start again, and asks no whole search after a refused quick one", async () => {
    const find = vi.fn<FindPictures>(async () => {
      throw new ApiFailure({ kind: "searchLimit", retryAt: 1_794_571_200_000 });
    });
    render(<Probe query="naruto" find={find} />);
    await settle();
    expect(shown()).toHaveTextContent("limited:1794571200000");
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("names the limit when the whole search is refused after a failed quick one", async () => {
    const find = vi.fn<FindPictures>(async ({ quick }) => {
      if (quick === true) throw new Error("slow");
      throw new ApiFailure({ kind: "searchLimit" });
    });
    render(<Probe query="naruto" find={find} />);
    await settle();
    expect(shown()).toHaveTextContent("limited:-");
    expect(find).toHaveBeenCalledTimes(2);
  });

  it("adds the next pages, each picture once, until there are no more", async () => {
    const pages: Record<number, { ids: string[]; hasMore: boolean }> = {
      1: { ids: ["a", "b"], hasMore: true },
      2: { ids: ["b", "c"], hasMore: true },
      3: { ids: ["d"], hasMore: false },
    };
    const find = vi.fn<FindPictures>(async ({ page }) => ({
      items: (pages[page]?.ids ?? []).map(picture),
      hasMore: pages[page]?.hasMore ?? false,
      notices: [],
      rest: false,
    }));
    render(<Probe query="naruto" find={find} />);
    await settle();
    expect(shown()).toHaveTextContent("ready:a,b|next:2");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "more" }));
    });
    expect(find).toHaveBeenLastCalledWith({ q: "naruto", scope: "all", web: false, page: 2 });
    expect(shown()).toHaveTextContent("ready:a,b,c|next:3");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "more" }));
    });
    expect(shown()).toHaveTextContent("ready:a,b,c,d|next:-");

    // Nothing more to ask for.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "more" }));
    });
    expect(find).toHaveBeenCalledTimes(3);
  });

  it("keeps the pages it has when the next will not come, and drops one meant for other words", async () => {
    let second: (value: Awaited<ReturnType<FindPictures>>) => void = () => undefined;
    const find = vi.fn<FindPictures>(async ({ q, page }) => {
      if (page === 1) return { items: [picture(`${q}1`)], hasMore: true, notices: [], rest: false };
      if (q === "naruto") throw new Error("down");
      return new Promise((resolve) => {
        second = resolve;
      });
    });
    const { rerender } = render(<Probe query="naruto" find={find} />);
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "more" }));
    });
    expect(shown()).toHaveTextContent("ready:naruto1|next:2");

    rerender(<Probe query="bleach" find={find} />);
    await settle();
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "more" }));
    });
    expect(shown()).toHaveTextContent("ready:bleach1|next:2||more");
    rerender(<Probe query="bleach" scope="anime" find={find} />);
    await settle();
    await act(async () => {
      second({ items: [picture("late")], hasMore: false, notices: [], rest: false });
    });
    expect(shown()).toHaveTextContent("ready:bleach1|next:2");
    expect(shown()).not.toHaveTextContent("late");
  });

  // Audit BU11: a next page refused, the searches used up, keeps the pages
  // shown and offers the same page again once the backend's time comes.
  it("nextPageQuotaKeepsResultsAndRetryTime", async () => {
    const retryAt = Date.now() + 5 * 60_000;
    let limited = true;
    const find = vi.fn<FindPictures>(async ({ page }) => {
      if (page === 1)
        return { items: [picture("a"), picture("b")], hasMore: true, notices: [], rest: false };
      if (limited) throw new ApiFailure({ kind: "searchLimit", retryAt });
      return { items: [picture("c")], hasMore: false, notices: [], rest: false };
    });
    render(<Probe query="naruto" find={find} />);
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "more" }));
    });
    expect(shown()).toHaveTextContent(`ready:a,b|next:2||moreLimit:${retryAt}`);
    expect(shown()).not.toHaveTextContent("|more|");

    // Asked for before its time, nothing is asked.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "more" }));
    });
    expect(find).toHaveBeenCalledTimes(2);

    // The time comes: the same page may be asked for again, and comes.
    limited = false;
    await act(async () => {
      vi.advanceTimersByTime(5 * 60_000 - 1_000);
    });
    expect(shown()).toHaveTextContent("moreLimit");
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    expect(shown()).toHaveTextContent("ready:a,b|next:2|");
    expect(shown()).not.toHaveTextContent("moreLimit");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "more" }));
    });
    expect(find).toHaveBeenCalledTimes(3);
    expect(find).toHaveBeenLastCalledWith({ q: "naruto", scope: "all", web: false, page: 2 });
    expect(shown()).toHaveTextContent("ready:a,b,c|next:-");
  });

  it("shows the quick answer first, then adds what the whole search found below it", async () => {
    let whole: (value: Awaited<ReturnType<FindPictures>>) => void = () => undefined;
    const find = vi.fn<FindPictures>(({ quick }) =>
      quick === true
        ? Promise.resolve({
            items: [picture("a"), picture("b")],
            hasMore: false,
            notices: [],
            rest: true,
          })
        : new Promise((resolve) => {
            whole = resolve;
          }),
    );
    render(<Probe query="dune" find={find} />);
    await settle();
    expect(find).toHaveBeenNthCalledWith(
      1,
      {
        q: "dune",
        scope: "all",
        web: false,
        page: 1,
        quick: true,
      },
      expect.any(AbortSignal),
    );
    expect(find).toHaveBeenNthCalledWith(
      2,
      { q: "dune", scope: "all", web: false, page: 1 },
      expect.any(AbortSignal),
    );
    // No next page until the whole search says there is one.
    expect(shown()).toHaveTextContent("ready:a,b|next:-||filling");

    await act(async () => {
      whole({
        items: [picture("b"), picture("book"), picture("a"), picture("web")],
        hasMore: true,
        notices: ["webDailyLimit"],
        rest: false,
      });
    });
    expect(shown()).toHaveTextContent("ready:a,b,book,web|next:2|webDailyLimit");
    expect(shown()).not.toHaveTextContent("filling");
  });

  it("asks once when the quick answer is all there is, and keeps it when the whole search fails", async () => {
    const once = vi.fn<FindPictures>(async () => ({
      items: [picture("a")],
      hasMore: true,
      notices: [],
      rest: false,
    }));
    const { unmount } = render(<Probe query="dune" find={once} />);
    await settle();
    expect(once).toHaveBeenCalledTimes(1);
    expect(shown()).toHaveTextContent("ready:a|next:2");
    unmount();

    const failing = vi.fn<FindPictures>(async ({ quick }) => {
      if (quick === true) return { items: [picture("a")], hasMore: false, notices: [], rest: true };
      throw new Error("slow catalogue down");
    });
    render(<Probe query="dune" find={failing} />);
    await settle();
    expect(failing).toHaveBeenCalledTimes(2);
    expect(shown()).toHaveTextContent("ready:a|next:-|");
    expect(shown()).not.toHaveTextContent("filling");
  });

  // Audit BU06: a quick answer marked `rest`, then the whole search failing,
  // is not a finished search that found nothing.
  it("failedFullSearchKeepsPartialState", async () => {
    let fails = true;
    const find = vi.fn<FindPictures>(async ({ quick }) => {
      if (quick === true) return { items: [], hasMore: false, notices: [], rest: true };
      if (fails) throw new Error("slow catalogue down");
      return { items: [picture("book")], hasMore: true, notices: [], rest: false };
    });
    const { unmount } = render(<Probe query="kamikakushi" find={find} />);
    await settle();
    expect(find).toHaveBeenCalledTimes(2);
    // Not over, not "nothing": the search may be asked to finish.
    expect(shown()).toHaveTextContent("ready:|next:-||unfinished");
    expect(shown()).not.toHaveTextContent("filling");

    // Try again asks for the whole search alone, the quick answer kept meanwhile.
    fails = false;
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "retry" }));
    });
    expect(shown()).toHaveTextContent("ready:|next:-||filling");
    await act(async () => {
      await Promise.resolve();
    });
    expect(find).toHaveBeenCalledTimes(3);
    expect(find).toHaveBeenLastCalledWith({ q: "kamikakushi", scope: "all", web: false, page: 1 });
    expect(shown()).toHaveTextContent("ready:book|next:2|");
    expect(shown()).not.toHaveTextContent("unfinished");
    unmount();

    // One quick picture: it stays, with the way to finish beside it, again and again.
    const once = vi.fn<FindPictures>(async ({ quick }) => {
      if (quick === true) return { items: [picture("a")], hasMore: false, notices: [], rest: true };
      throw new Error("slow catalogue down");
    });
    render(<Probe query="dune" find={once} />);
    await settle();
    expect(shown()).toHaveTextContent("ready:a|next:-||unfinished");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "retry" }));
    });
    expect(once).toHaveBeenCalledTimes(3);
    expect(shown()).toHaveTextContent("ready:a|next:-||unfinished");

    // Refused because the searches are used up: it says so, and still keeps what came.
    const refused = vi.fn<FindPictures>(async ({ quick }) => {
      if (quick === true) return { items: [picture("a")], hasMore: false, notices: [], rest: true };
      throw new ApiFailure({ kind: "searchLimit", retryAt: 1_794_571_200_000 });
    });
    render(<Probe query="dune" find={refused} />);
    await settle();
    expect(screen.getAllByRole("status")[1]).toHaveTextContent(
      "ready:a|next:-||unfinished:limit:1794571200000",
    );
  });

  it("asks for the whole search when the quick answer will not come", async () => {
    const find = vi.fn<FindPictures>(async ({ quick }) => {
      if (quick === true) throw new Error("timeout");
      return { items: [picture("a"), picture("web")], hasMore: false, notices: [], rest: false };
    });
    render(<Probe query="dune" find={find} />);
    await settle();
    expect(find).toHaveBeenCalledTimes(2);
    expect(shown()).toHaveTextContent("ready:a,web|next:-|");
    expect(shown()).not.toHaveTextContent("filling");

    const down = vi.fn<FindPictures>(async () => {
      throw new Error("down");
    });
    render(<Probe query="dune" find={down} />);
    await settle();
    expect(screen.getAllByRole("status")[1]).toHaveTextContent("failed");
  });
});

describe("usePictures, with a busy catalogue", () => {
  const START = 1_800_000_000_000;
  const busy = (retryAt?: number) =>
    new ApiFailure({
      kind: "sourceBusy",
      busy: ["anilist"],
      ...(retryAt === undefined ? {} : { retryAt }),
    });
  const page = (ids: string[], more: Partial<Awaited<ReturnType<FindPictures>>> = {}) => ({
    items: ids.map(picture),
    hasMore: false,
    notices: [],
    rest: false,
    ...more,
  });

  beforeEach(() => {
    vi.setSystemTime(START);
  });

  it("waits quietly when nothing was found while a catalogue was busy, then asks again by itself", async () => {
    const find = vi
      .fn<FindPictures>()
      .mockRejectedValueOnce(busy(START + 20_000))
      .mockResolvedValue(page(["naruto"]));
    render(<Probe query="naruto" scope="anime" find={find} />);
    await settle();
    // The whole search would find nothing more: only the quick one was asked.
    expect(find).toHaveBeenCalledTimes(1);
    expect(shown()).toHaveTextContent(`waiting:${START + 20_000}`);

    await act(async () => {
      vi.advanceTimersByTime(20_000 - LOOKUP_DEBOUNCE_MS - 20);
    });
    expect(find).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(20);
    });
    expect(find).toHaveBeenCalledTimes(2);
    expect(find).toHaveBeenLastCalledWith(
      {
        q: "naruto",
        scope: "anime",
        web: false,
        page: 1,
        quick: true,
      },
      expect.any(AbortSignal),
    );
    expect(shown()).toHaveTextContent("ready:naruto");
  });

  it("says the site is busy after a few tries, or at once when its time is too far off", async () => {
    const find = vi.fn<FindPictures>(async () => {
      throw busy(Date.now() + 1_000);
    });
    const { unmount } = render(<Probe query="naruto" find={find} />);
    await settle();
    for (let tries = 1; tries < BUSY_TRIES; tries++) {
      expect(shown()).toHaveTextContent("waiting:");
      await act(async () => {
        vi.advanceTimersByTime(1_000);
      });
    }
    expect(find).toHaveBeenCalledTimes(BUSY_TRIES);
    expect(shown()).toHaveTextContent(/^busy:\d+$/);
    expect(vi.getTimerCount()).toBe(0);
    unmount();

    const far = vi.fn<FindPictures>(async () => {
      throw busy(START + BUSY_WAIT_MAX_MS + 60_000);
    });
    render(<Probe query="naruto" find={far} />);
    await settle();
    expect(far).toHaveBeenCalledTimes(1);
    expect(shown()).toHaveTextContent(`busy:${START + BUSY_WAIT_MAX_MS + 60_000}`);
  });

  it("waits when the whole search finds nothing with a catalogue busy", async () => {
    const find = vi.fn<FindPictures>(async ({ quick }) => {
      if (quick === true) return page([], { rest: true });
      throw busy();
    });
    render(<Probe query="naruto" find={find} />);
    await settle();
    expect(find).toHaveBeenCalledTimes(2);
    expect(shown()).toHaveTextContent(`waiting:${Date.now() + BUSY_FALLBACK_MS}`);

    // The quick one failed, and the whole one found nothing while busy.
    const slow = vi.fn<FindPictures>(async ({ quick }) => {
      if (quick === true) throw new Error("timeout");
      throw busy(Date.now() + 5_000);
    });
    render(<Probe query="naruto" find={slow} />);
    await settle();
    expect(screen.getAllByRole("status")[1]).toHaveTextContent("waiting:");
  });

  it("stops waiting for words that changed, and when the box is gone", async () => {
    const find = vi.fn<FindPictures>(async ({ q }) => {
      if (q === "naruto") throw busy(Date.now() + 10_000);
      return page([q]);
    });
    const { rerender, unmount } = render(<Probe query="naruto" find={find} />);
    await settle();
    expect(shown()).toHaveTextContent("waiting:");

    // New words are not kept waiting by the old ones' wait.
    rerender(<Probe query="bleach" find={find} />);
    expect(shown()).toHaveTextContent("searching");
    await settle();
    expect(shown()).toHaveTextContent("ready:bleach");
    await act(async () => {
      vi.advanceTimersByTime(20_000);
    });
    expect(find.mock.calls.map(([ask]) => ask.q)).toEqual(["naruto", "bleach"]);

    rerender(<Probe query="naruto" find={find} />);
    await settle();
    expect(shown()).toHaveTextContent("waiting:");
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shows what was found, and asks once more for the busy catalogue's hits when it may", async () => {
    const find = vi
      .fn<FindPictures>()
      .mockResolvedValueOnce(page(["a"], { busy: ["anilist"], retryAt: START + 30_000 }))
      .mockResolvedValueOnce(
        page(["naruto", "a"], { busy: ["tmdb"], retryAt: START + 60_000, hasMore: true }),
      );
    render(<Probe query="naruto" scope="anime" find={find} />);
    await settle();
    expect(shown()).toHaveTextContent("ready:a|next:-|");

    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(find).toHaveBeenCalledTimes(2);
    expect(find).toHaveBeenLastCalledWith(
      { q: "naruto", scope: "anime", web: false, page: 1 },
      expect.any(AbortSignal),
    );
    expect(shown()).toHaveTextContent("ready:a,naruto|next:2|");

    // Once only, however busy the next answer says the catalogues are.
    await act(async () => {
      vi.advanceTimersByTime(120_000);
    });
    expect(find).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("asks nothing more for a busy catalogue whose time is too far off", async () => {
    const find = vi.fn<FindPictures>(async () =>
      page(["a"], { busy: ["anilist"], retryAt: START + BUSY_WAIT_MAX_MS + 1_000 }),
    );
    render(<Probe query="naruto" find={find} />);
    await settle();
    expect(shown()).toHaveTextContent("ready:a");
    expect(vi.getTimerCount()).toBe(0);
    expect(find).toHaveBeenCalledTimes(1);
  });
});

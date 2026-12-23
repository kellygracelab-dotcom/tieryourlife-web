import { act, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FoundPicture, PicturePage } from "../../api/pictures";
import { AddCardBox, type Upload } from "./AddCardBox";
import { LIMITS, type EditorAction, type EditorItem } from "./model";
import { ENTER_WAIT_MS } from "./enteredNames";
import { useNamesWait } from "./useEnteredNames";
import { LOOKUP_DEBOUNCE_MS, type FindPictures } from "./usePictures";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const game = (title: string, more: Partial<FoundPicture> = {}): FoundPicture => ({
  id: `igdb:${title}`,
  title,
  subtitle: "2020",
  imageUrl: `https://img.test/${title}.jpg`,
  thumbUrl: null,
  source: "igdb",
  kind: "game",
  credit: null,
  attribution: null,
  confidence: "high",
  ...more,
});
const page = (items: FoundPicture[], more: Partial<PicturePage> = {}): PicturePage => ({
  items,
  hasMore: false,
  notices: [],
  rest: false,
  ...more,
});

type AddItem = Extract<EditorAction, { type: "addItem" }>;
const added: { title: string; imageUrl: string | null }[] = [];

/** The box over a list that takes its cards, as the pages do. */
function Box({
  find,
  category,
  start,
}: {
  find: FindPictures;
  category: string | null;
  start: EditorItem[];
}) {
  const [items, setItems] = useState<EditorItem[]>(start);
  return (
    <AddCardBox
      items={items}
      category={category}
      find={find}
      upload={vi.fn<Upload>()}
      dispatch={(action) => {
        const { title, imageUrl, key } = action as AddItem;
        added.push({ title, imageUrl });
        setItems((now) => [
          { key: key ?? `n${now.length}`, title, imageUrl, pictureId: null },
          ...now,
        ]);
      }}
    />
  );
}

const setup = (find: FindPictures, category: string | null = "games", start: EditorItem[] = []) =>
  render(<Box find={find} category={category} start={start} />);

const field = () => screen.getByRole("textbox", { name: "Add a card" });
const type = (words: string) => fireEvent.change(field(), { target: { value: words } });
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const enter = () => fireEvent.submit(field().closest("form")!);
const line = () => document.querySelector(".cards__enter-line")?.textContent;
const marked = () => document.querySelector(".cards__pick--marked .cards__pick-title")?.textContent;

beforeEach(() => {
  added.length = 0;
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => vi.useRealTimers());

describe("Enter in the add box", () => {
  it("adds the marked find with its picture, as the line under the finds says, and empties the field", async () => {
    setup(async () => page([game("Hades"), game("Hades II")]));
    type("hades");
    expect(line()).toBe("Looking in the catalogue…");
    await pass(LOOKUP_DEBOUNCE_MS + 10);
    expect(marked()).toBe("Hades");
    expect(line()).toBe("Enter adds Hades · Game · 2020");
    enter();
    expect(added).toEqual([{ title: "Hades", imageUrl: "https://img.test/Hades.jpg" }]);
    expect(field()).toHaveValue("");
    expect(field()).toHaveFocus();
  });

  it("adds the name alone by its own row, and says so by Enter when nothing is found", async () => {
    setup(async ({ q }) => page(q === "hades" ? [game("Hades")] : []));
    type("hades");
    await pass(LOOKUP_DEBOUNCE_MS + 10);
    fireEvent.click(screen.getByRole("button", { name: "Add “hades” as text" }));
    expect(added).toEqual([{ title: "hades", imageUrl: null }]);

    type("My cat");
    await pass(LOOKUP_DEBOUNCE_MS + 10);
    expect(line()).toBe("Enter adds “My cat” as text");
    enter();
    expect(added.at(-1)).toEqual({ title: "My cat", imageUrl: null });
  });

  it("moves through the finds and the name's row with Down and Up, past the ones the list has", async () => {
    setup(async () => page([game("Hades"), game("Hades II"), game("Hades III")]), "games", [
      { key: "igdb:Hades II", title: "Hades II", imageUrl: null, pictureId: null },
    ]);
    type("hades");
    await pass(LOOKUP_DEBOUNCE_MS + 10);
    // Where the answers put it is said by the line; an active row is the arrows' doing.
    expect(field()).not.toHaveAttribute("aria-activedescendant");
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(marked()).toBe("Hades III");
    const active = () => document.getElementById(field().getAttribute("aria-activedescendant")!);
    expect(active()).toHaveAccessibleName(/^Hades III/);
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(marked()).toBeUndefined();
    expect(active()).toHaveAccessibleName("Add “hades” as text");
    expect(line()).toBe("Enter adds “hades” as text");
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(marked()).toBe("Hades");
    fireEvent.keyDown(field(), { key: "ArrowUp" });
    enter();
    expect(added).toEqual([{ title: "hades", imageUrl: null }]);
  });

  it("never adds a find of the words before: the name waits for its own answer", async () => {
    setup(async ({ q }) => page(q === "Hades" ? [game("Hades")] : [game("Hades II")]));
    type("Hades");
    await pass(LOOKUP_DEBOUNCE_MS + 10);
    // The answers to "Hades" are still on screen under the longer words.
    type("Hades II");
    expect(screen.getByRole("button", { name: /^Hades/ })).toBeInTheDocument();
    expect(marked()).toBeUndefined();
    expect(line()).toBe("Looking in the catalogue…");
    enter();
    expect(field()).toHaveValue("");
    await pass(10);
    expect(added).toEqual([{ title: "Hades II", imageUrl: "https://img.test/Hades II.jpg" }]);
  });

  it("loses none of ten names entered in a row, each with its own picture, in their order", async () => {
    const names = Array.from({ length: 10 }, (_, n) => `Game ${n}`);
    // The later the name, the sooner its answer.
    setup(({ q }) => {
      const n = names.indexOf(q);
      return new Promise((resolve) => {
        setTimeout(() => resolve(page(n % 3 === 2 ? [] : [game(q)])), 1000 - n * 90);
      });
    });
    for (const name of names) {
      type(name);
      enter();
    }
    expect(added).toEqual([]);
    expect(document.querySelectorAll(".cards__entered .cards__pill")).toHaveLength(10);
    await pass(1100);
    expect(added).toEqual(
      names.map((title, n) => ({
        title,
        imageUrl: n % 3 === 2 ? null : `https://img.test/${title}.jpg`,
      })),
    );
    expect(document.querySelector(".cards__entered")).toBeNull();
  });

  it("does not put one find on two cards when its name is entered twice", async () => {
    setup(async () => page([game("Hades")]));
    for (const name of ["hades", "hades"]) {
      type(name);
      enter();
    }
    await pass(10);
    expect(added).toEqual([
      { title: "Hades", imageUrl: "https://img.test/Hades.jpg" },
      { title: "hades", imageUrl: null },
    ]);
  });

  it("adds the name when its answer takes too long, fails, or the box goes away", async () => {
    const find = vi.fn<FindPictures>(({ q }) =>
      q === "Fails" ? Promise.reject(new Error("down")) : new Promise(() => undefined),
    );
    const { unmount } = setup(find);
    type("Fails");
    enter();
    await pass(10);
    expect(added).toEqual([{ title: "Fails", imageUrl: null }]);
    type("Slow");
    enter();
    await pass(ENTER_WAIT_MS - 100);
    expect(added).toHaveLength(1);
    await pass(200);
    expect(added.at(-1)).toEqual({ title: "Slow", imageUrl: null });
    type("Left");
    enter();
    unmount();
    expect(added.at(-1)).toEqual({ title: "Left", imageUrl: null });
  });

  it("asks the whole search when the quick one has nothing for it", async () => {
    setup(async ({ quick }) => (quick === true ? page([], { rest: true }) : page([game("Hades")])));
    type("hades");
    enter();
    await pass(10);
    expect(added).toEqual([{ title: "Hades", imageUrl: "https://img.test/Hades.jpg" }]);
  });

  it("keeps its find while slower catalogues add theirs below", async () => {
    let whole: (page: PicturePage) => void = () => undefined;
    const first = game("Hades", { id: "wikidata:Q1", source: "wikidata", kind: "thing" });
    const best = game("Hades", { popularity: 900 });
    setup(
      ({ quick }) =>
        quick === true
          ? Promise.resolve(page([first], { rest: true }))
          : new Promise((resolve) => (whole = resolve)),
      null,
    );
    type("hades");
    await pass(LOOKUP_DEBOUNCE_MS + 10);
    expect(document.querySelector(".cards__pick--marked")?.id).toContain("wikidata:Q1");
    await act(async () => whole(page([first, best])));
    expect(document.querySelectorAll(".cards__pick")).toHaveLength(2);
    expect(document.querySelector(".cards__pick--marked")?.id).toContain("wikidata:Q1");
  });

  it("passes by a find whose picture would not load", async () => {
    setup(async () => page([game("Hades"), game("Hades II")]));
    type("hades");
    await pass(LOOKUP_DEBOUNCE_MS + 10);
    fireEvent.error(document.querySelector(".cards__pick--marked img")!);
    expect(marked()).toBe("Hades II");
    expect(line()).toBe("Enter adds Hades II · Game · 2020");
  });

  it("adds nothing by the Enter that ends a composition", () => {
    setup(async () => page([]));
    type("ハデス");
    for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
      const press = createEvent.keyDown(field(), { key: "Enter", ...init });
      fireEvent(field(), press);
      // Stopped, so the browser submits no form by it.
      expect(press.defaultPrevented).toBe(true);
    }
    expect(added).toEqual([]);
  });

  it("brings the answers back before it adds from words whose answers were put away", async () => {
    setup(async () => page([game("Hades")]));
    type("hades");
    await pass(LOOKUP_DEBOUNCE_MS + 10);
    fireEvent.pointerDown(document.body);
    expect(line()).toBeUndefined();
    enter();
    expect(added).toEqual([]);
    expect(line()).toBe("Enter adds Hades · Game · 2020");
    enter();
    expect(added).toHaveLength(1);
  });

  it("counts the names on their way against the list's limit", async () => {
    const start = Array.from({ length: LIMITS.items - 1 }, (_, n) => ({
      key: `k${n}`,
      title: `Card ${n}`,
      imageUrl: null,
      pictureId: null,
    }));
    setup(() => new Promise(() => undefined), "games", start);
    type("First");
    enter();
    type("Second");
    enter();
    expect(screen.getByRole("alert")).toHaveTextContent("At most 2000 cards.");
    expect(field()).toHaveValue("Second");
  });
});

describe("names on their way while the board's page is open", () => {
  const BOARD = "board:b1";

  /** The board's page, whose box is taken away or drawn afresh under it. */
  function Page({
    find,
    box,
    start,
  }: {
    find: FindPictures;
    box: number | null;
    start: EditorItem[];
  }) {
    useNamesWait(BOARD);
    const [items, setItems] = useState<EditorItem[]>(start);
    return box === null ? null : (
      <AddCardBox
        key={box}
        board={BOARD}
        items={items}
        category="games"
        find={find}
        upload={vi.fn<Upload>()}
        dispatch={(action) => {
          const { title, imageUrl, key } = action as AddItem;
          added.push({ title, imageUrl });
          setItems((now) => [
            { key: key ?? `n${now.length}`, title, imageUrl, pictureId: null },
            ...now,
          ]);
        }}
      />
    );
  }
  const slow: FindPictures = ({ q }) =>
    new Promise((resolve) => setTimeout(() => resolve(page([game(q)])), q === "First" ? 900 : 300));
  const open = (find = slow, start: EditorItem[] = []) => {
    const at = (box: number | null) => <Page find={find} box={box} start={start} />;
    const { rerender, unmount } = render(at(1));
    return { show: (box: number | null) => rerender(at(box)), unmount };
  };
  const put = (...names: string[]) => {
    for (const name of names) {
      type(name);
      enter();
    }
  };
  const pictured = (title: string) => ({ title, imageUrl: `https://img.test/${title}.jpg` });
  const pills = () => [...document.querySelectorAll(".cards__pill")].map((one) => one.textContent);

  it("get their finds, in order, once the box is gone", async () => {
    const { show } = open();
    put("First", "Second");
    show(null);
    expect(added).toEqual([]);
    await pass(1000);
    expect(added).toEqual([pictured("First"), pictured("Second")]);
  });

  it("are shown by the box drawn meanwhile, and come once", async () => {
    const { show } = open();
    put("First", "Second");
    show(null);
    show(2);
    expect(pills()).toEqual(["First", "Second"]);
    put("Third");
    expect(pills()).toEqual(["First", "Second", "Third"]);
    await pass(ENTER_WAIT_MS + 100);
    expect(added).toEqual([pictured("First"), pictured("Second"), pictured("Third")]);
    expect(pills()).toEqual([]);
  });

  it("go in as text once their time is out, the box gone or not", async () => {
    const { show } = open(() => new Promise(() => undefined));
    put("First");
    show(null);
    await pass(ENTER_WAIT_MS + 10);
    expect(added).toEqual([{ title: "First", imageUrl: null }]);
  });

  it.each([true, false])(
    "go in as text when the page goes, once (its box drawn: %s)",
    async (drawn) => {
      const { show, unmount } = open();
      put("First", "Second");
      if (!drawn) show(null);
      unmount();
      const text = ["First", "Second"].map((title) => ({ title, imageUrl: null }));
      expect(added).toEqual(text);
      await pass(ENTER_WAIT_MS + 100);
      expect(added).toEqual(text);
    },
  );

  it("go in as text when the browser leaves the page with the box gone", async () => {
    const { show } = open();
    put("First");
    show(null);
    fireEvent(window, new Event("pagehide"));
    await pass(1000);
    expect(added).toEqual([{ title: "First", imageUrl: null }]);
  });

  it("keep their place under the list's limit in the box drawn meanwhile, for a pasted list too", async () => {
    const start = Array.from({ length: LIMITS.items - 1 }, (_, n) => ({
      key: `k${n}`,
      title: `Card ${n}`,
      imageUrl: null,
      pictureId: null,
    }));
    const { show } = open(slow, start);
    put("First");
    show(2);
    put("Second");
    expect(screen.getByRole("alert")).toHaveTextContent("At most 2000 cards.");
    fireEvent.click(screen.getByRole("button", { name: "Paste a list of names" }));
    expect(screen.queryByRole("textbox", { name: "Paste a list" })).toBeNull();
    await pass(1000);
    expect(added).toEqual([pictured("First")]);
  });
});

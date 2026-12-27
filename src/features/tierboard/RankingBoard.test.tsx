import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { tipWanted, useTipsStoreForTests } from "../../ui/tipMemory";
import { MemoryRouter } from "react-router";
import type { PublishedList } from "../../api/types";
import type { KeyValueStore } from "../../lib/storage";
import { BoardFrameContext } from "./boardFrame";
import { startedChanged } from "../../lib/startedChanges";
import { RankingBoard } from "./RankingBoard";

const list: PublishedList = {
  id: "abc",
  title: "Every A24 film, ranked",
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "film_tv",
  itemCount: 3,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 0,
  takeCount: 0,
  tiers: [
    { label: "S", caption: "Masterpiece", colorLight: "#b03a32", colorDark: "#f1948c" },
    { label: "A", caption: null, colorLight: "#c06a25", colorDark: "#e9a867" },
  ],
  items: [
    { title: "Ex Machina", imageUrl: "https://img/ex.jpg", tierIndex: 0 },
    { title: "The Witch", imageUrl: null, tierIndex: 1 },
    { title: "Climax", imageUrl: null, tierIndex: null },
  ],
};

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    read: (key) => data.get(key) ?? null,
    write: (key, value) => void data.set(key, value),
    remove: (key) => void data.delete(key),
  };
}

const tierList = (label: string) => screen.getByRole("list", { name: label });
const card = (title: string) => screen.getByRole("button", { name: title });
const progress = () => screen.getByText(/of 3 placed/);

describe("RankingBoard", () => {
  it("offers the newcomer's first tip on the first card while nothing is placed, and a card placed makes it pointless", async () => {
    const tips = memoryStore();
    useTipsStoreForTests(tips);
    onTestFinished(() => useTipsStoreForTests(null));
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    const first = document.querySelectorAll("[data-tip]");
    expect(first).toHaveLength(1);
    expect(first[0]).toHaveAttribute("data-tip", "place");
    expect(first[0]).toHaveAttribute("data-tip-keys", "1–2");
    expect(tipWanted("place")).toBe(true);
    card("Ex Machina").focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("1");
    expect(document.querySelector("[data-tip]")).toBeNull();
    expect(tipWanted("place")).toBe(false);
  });

  it("starts empty whatever the author did, with every card in the pool", () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    expect(progress()).toHaveTextContent("0 of 3 placed");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("3 cards left");
    expect(within(tierList("S")).queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Finish" })).toBeNull();
  });

  it("keeps a keyboard's place after a card moves, and says where it went", async () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    card("Ex Machina").focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("1");
    // Placed, it is drawn anew in S; focus goes on to the card picked next.
    expect(within(tierList("S")).getByRole("button", { name: "Ex Machina" })).toBeInTheDocument();
    expect(document.activeElement).toBe(card("The Witch"));
    expect(card("The Witch")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Ex Machina in S")).toBeInTheDocument();

    // A placed card moved to another tier keeps the focus, and the move is said too.
    card("Ex Machina").focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("2");
    expect(within(tierList("A")).getByRole("button", { name: "Ex Machina" })).toBeInTheDocument();
    expect(document.activeElement).toHaveAttribute("data-item");
    expect(document.activeElement).not.toBe(document.body);
    expect(screen.getByText("Ex Machina in A")).toBeInTheDocument();
  });

  it("places a card by tapping it and then a tier", async () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    await userEvent.click(card("Ex Machina"));
    expect(card("Ex Machina")).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByText("Click a tier to place Ex Machina, or press its number."),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: "Place Ex Machina in S · Masterpiece" }),
    );

    expect(within(tierList("S")).getByRole("button", { name: "Ex Machina" })).toBeInTheDocument();
    expect(progress()).toHaveTextContent("1 of 3 placed");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("2 cards left");
    // The next card is picked already; with nothing picked the hint asks for one.
    expect(
      screen.getByText("Click a tier to place The Witch, or press its number."),
    ).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByText("Pick a card, then tap a tier or press 1–2")).toBeInTheDocument();
  });

  it("names the one key of a board with one tier, not a range of it", () => {
    const tips = memoryStore();
    useTipsStoreForTests(tips);
    onTestFinished(() => useTipsStoreForTests(null));
    const one = { ...list, tiers: list.tiers.slice(0, 1) };
    render(
      <MemoryRouter>
        <RankingBoard list={one} />
      </MemoryRouter>,
    );
    expect(document.querySelector("[data-tip]")).toHaveAttribute("data-tip-keys", "1");
    expect(screen.getByText("Pick a card, then tap a tier or press 1")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain("1–1");
  });

  it("leaves a number key pressed on a link outside the board to that link", async () => {
    render(
      <MemoryRouter>
        <a href="/">Community</a>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    await userEvent.click(card("Ex Machina"));
    screen.getByRole("link", { name: "Community" }).focus();
    await userEvent.keyboard("1");
    expect(progress()).toHaveTextContent("0 of 3 placed");
    // On the page itself, as after a click Safari does not focus, it is the board's.
    screen.getByRole("link", { name: "Community" }).blur();
    await userEvent.keyboard("1");
    expect(progress()).toHaveTextContent("1 of 3 placed");
  });

  it("tells the page every arrangement as it is made", async () => {
    const onRows = vi.fn();
    render(
      <MemoryRouter>
        <RankingBoard list={list} onRows={onRows} />
      </MemoryRouter>,
    );
    await userEvent.click(card("The Witch"));
    await userEvent.keyboard("2");
    expect(onRows).toHaveBeenLastCalledWith([[], [1]]);
  });

  it("places the selected card with a number key and clears with Escape", async () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    await userEvent.click(card("The Witch"));
    await userEvent.keyboard("2");
    expect(within(tierList("A")).getByRole("button", { name: "The Witch" })).toBeInTheDocument();

    await userEvent.click(card("Climax"));
    await userEvent.keyboard("{Escape}");
    expect(card("Climax")).toHaveAttribute("aria-pressed", "false");
    await userEvent.keyboard("1");
    expect(progress()).toHaveTextContent("1 of 3 placed");
  });

  it("moves a placed card to another tier and undoes with the button or Ctrl+Z", async () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    await userEvent.click(card("Ex Machina"));
    await userEvent.keyboard("1");
    await userEvent.click(within(tierList("S")).getByRole("button", { name: "Ex Machina" }));
    await userEvent.keyboard("2");
    expect(within(tierList("A")).getByRole("button", { name: "Ex Machina" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(within(tierList("S")).getByRole("button", { name: "Ex Machina" })).toBeInTheDocument();

    await userEvent.keyboard("{Control>}z{/Control}");
    expect(progress()).toHaveTextContent("0 of 3 placed");
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });

  it("undoes with Ctrl+Z on a layout whose Z key types another letter", async () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    await userEvent.click(card("Ex Machina"));
    await userEvent.keyboard("1");
    expect(progress()).toHaveTextContent("1 of 3 placed");
    // Russian: the key at Z's place says "я".
    fireEvent.keyDown(window, { key: "я", code: "KeyZ", ctrlKey: true });
    expect(progress()).toHaveTextContent("0 of 3 placed");
  });

  it("draws the moves another tab makes on the same list, so neither writes over the other", async () => {
    const store = memoryStore();
    render(
      <MemoryRouter>
        <RankingBoard list={list} store={store} />
      </MemoryRouter>,
    );
    await userEvent.click(card("Ex Machina"));
    await userEvent.keyboard("1");
    // The other tab placed two cards; its draft is the device's now.
    const theirs = JSON.stringify({ listId: "abc", updatedAt: 0, itemCount: 3, rows: [[2], [1]] });
    store.write("tyl:draft:abc", theirs);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "tyl:draft:abc", newValue: theirs }));
    });
    expect(progress()).toHaveTextContent("2 of 3 placed");
    expect(within(tierList("S")).getByRole("button", { name: "Climax" })).toBeInTheDocument();
    expect(store.data.get("tyl:draft:abc")).toContain('"rows":[[2],[1]]');

    // Another list's draft, or one for another version of this list, is that tab's business.
    const other = JSON.stringify({ listId: "abc", updatedAt: 5, itemCount: 3, rows: [[0], []] });
    store.write("tyl:draft:abc", other);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "tyl:draft:abc", newValue: other }));
    });
    expect(progress()).toHaveTextContent("2 of 3 placed");
  });

  it("draws what Continue's sync brings down in this tab before the next move here (audit WB04: W09)", async () => {
    const store = memoryStore();
    render(
      <MemoryRouter>
        <RankingBoard list={list} store={store} />
      </MemoryRouter>,
    );
    await userEvent.click(card("Ex Machina"));
    await userEvent.keyboard("1");
    expect(progress()).toHaveTextContent("1 of 3 placed");

    // The phone's version comes down: Climax in S, the pool in its own order.
    // Same tab, so no storage event: only the sync's word that Continue changed.
    store.write(
      "tyl:draft:abc",
      JSON.stringify({
        listId: "abc",
        updatedAt: 0,
        itemCount: 3,
        poolOrder: [1, 0],
        rows: [[2], []],
      }),
    );
    act(() => startedChanged(false));
    expect(within(tierList("S")).getByRole("button", { name: "Climax" })).toBeInTheDocument();
    const tray = within(document.querySelector(".pool__items")!);
    expect(tray.getAllByRole("button").map((tile) => tile.getAttribute("aria-label"))).toEqual([
      "The Witch",
      "Ex Machina",
    ]);

    // The next move here stands on that version, not on the one drawn before it.
    await userEvent.click(card("Ex Machina"));
    await userEvent.keyboard("2");
    const kept = JSON.parse(store.data.get("tyl:draft:abc")!) as {
      rows: number[][];
      poolOrder?: number[];
    };
    expect(kept.rows).toEqual([[2], [0]]);
    expect(kept.poolOrder).toEqual([1, 0]);
  });

  it("moves a picked card along its row with the arrow keys", async () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    // Placing one picks the next by itself, so three presses fill the row.
    await userEvent.click(card("Ex Machina"));
    await userEvent.keyboard("111");
    const order = () =>
      within(tierList("S"))
        .getAllByRole("button")
        .map((tile) => tile.getAttribute("aria-label"));
    expect(order()).toEqual(["Ex Machina", "The Witch", "Climax"]);

    await userEvent.click(within(tierList("S")).getByRole("button", { name: "Ex Machina" }));
    await userEvent.keyboard("{ArrowRight}");
    expect(order()).toEqual(["The Witch", "Ex Machina", "Climax"]);
    // Still picked: the next press takes it further, and the end stops it.
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    expect(order()).toEqual(["The Witch", "Climax", "Ex Machina"]);
    await userEvent.keyboard("{ArrowLeft}");
    expect(order()).toEqual(["The Witch", "Ex Machina", "Climax"]);
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(order()).toEqual(["The Witch", "Climax", "Ex Machina"]);
  });

  it("moves the other way in Arabic, where the row starts on the right", async () => {
    render(
      <div dir="rtl" style={{ direction: "rtl" }}>
        <MemoryRouter>
          <RankingBoard list={list} />
        </MemoryRouter>
      </div>,
    );
    await userEvent.click(card("Ex Machina"));
    await userEvent.keyboard("11");
    const section = document.querySelector("section");
    if (section !== null) section.style.direction = "rtl";
    await userEvent.click(within(tierList("S")).getByRole("button", { name: "Ex Machina" }));
    await userEvent.keyboard("{ArrowLeft}");
    expect(
      within(tierList("S"))
        .getAllByRole("button")
        .map((tile) => tile.getAttribute("aria-label")),
    ).toEqual(["The Witch", "Ex Machina"]);
  });

  it("does not steal number keys from a text field", async () => {
    render(
      <>
        <input aria-label="note" />
        <RankingBoard list={list} />
      </>,
    );
    await userEvent.click(card("Climax"));
    await userEvent.click(screen.getByRole("textbox", { name: "note" }));
    await userEvent.keyboard("1");
    expect(progress()).toHaveTextContent("0 of 3 placed");
  });

  it("leaves its keys to a dialog or a menu over it, and to Alt or Ctrl with a number", async () => {
    render(
      <MemoryRouter>
        <div role="dialog" aria-modal="true">
          <button type="button">Inside</button>
        </div>
        <details className="menu">
          <summary>More</summary>
        </details>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    await userEvent.click(card("Ex Machina"));
    screen.getByRole("button", { name: "Inside" }).focus();
    await userEvent.keyboard("1");
    expect(progress()).toHaveTextContent("0 of 3 placed");

    // The dialog gone, a menu left open still keeps the number.
    screen.getByRole("dialog").setAttribute("aria-modal", "false");
    const menu = document.querySelector("details");
    if (menu !== null) menu.open = true;
    await userEvent.keyboard("1");
    expect(progress()).toHaveTextContent("0 of 3 placed");

    if (menu !== null) menu.open = false;
    // Back on the board, where its keys are its own.
    card("Ex Machina").focus();
    await userEvent.keyboard("{Alt>}1{/Alt}{Control>}1{/Control}");
    expect(progress()).toHaveTextContent("0 of 3 placed");
    await userEvent.keyboard("1");
    expect(progress()).toHaveTextContent("1 of 3 placed");
  });

  it("leaves Ctrl+Z to a dialog over it", async () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    await userEvent.click(card("Ex Machina"));
    await userEvent.keyboard("1");
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(dialog);
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(progress()).toHaveTextContent("1 of 3 placed");
    dialog.remove();
  });

  it("places a card by tapping anywhere on the tier row, and a row with nothing picked ignores the tap", async () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    await userEvent.click(tierList("A"));
    expect(progress()).toHaveTextContent("0 of 3 placed");

    await userEvent.click(card("Climax"));
    await userEvent.click(tierList("A"));
    expect(within(tierList("A")).getByRole("button", { name: "Climax" })).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    await userEvent.click(tierList("A"));
    expect(progress()).toHaveTextContent("1 of 3 placed");
  });

  it("picks the next card by itself, so the rest of the list is one tap a card", async () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Tap a card, then a tier")).toBeInTheDocument();
    await userEvent.click(card("Ex Machina"));
    expect(document.querySelector(".pool__hint--touch")).toHaveTextContent("Tap a tier");

    // The band's own button, the way a finger or a screen reader gets there.
    await userEvent.click(
      screen.getByRole("button", { name: "Place Ex Machina in S · Masterpiece" }),
    );
    expect(card("The Witch")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Place The Witch in A" }));
    expect(card("Climax")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(tierList("A"));
    expect(progress()).toHaveTextContent("3 of 3 placed");
    // No card is picked; the pool's place toggle is the only pressed button left.
    expect(
      screen.queryByRole("button", { name: /Ex Machina|The Witch|Climax/, pressed: true }),
    ).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(card("Climax")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("1 card left");
  });

  it("flies a tap-placed card from the tray to its row", async () => {
    const animate = vi.fn();
    const had = HTMLElement.prototype.animate;
    HTMLElement.prototype.animate = animate as unknown as HTMLElement["animate"];
    try {
      render(
        <MemoryRouter>
          <RankingBoard list={list} store={memoryStore()} />
        </MemoryRouter>,
      );
      await userEvent.click(card("Ex Machina"));
      await userEvent.click(
        screen.getByRole("button", { name: "Place Ex Machina in S · Masterpiece" }),
      );
      expect(animate).toHaveBeenCalledOnce();
      expect(animate.mock.calls[0]?.[1]).toMatchObject({ duration: 220 });
      // The tile in its row is what flies, not the one that left the tray.
      expect(animate.mock.contexts[0]).toBe(
        within(tierList("S")).getByRole("button", { name: "Ex Machina" }),
      );
    } finally {
      HTMLElement.prototype.animate = had;
    }
  });

  it("shows a dot per five cards in the tray, and none once five or fewer are left", () => {
    const long: PublishedList = {
      ...list,
      itemCount: 12,
      items: Array.from({ length: 12 }, (_, i) => ({
        title: `Film ${i + 1}`,
        imageUrl: null,
        tierIndex: null,
      })),
    };
    const { unmount } = render(
      <MemoryRouter>
        <RankingBoard list={long} store={memoryStore()} />
      </MemoryRouter>,
    );
    expect(document.querySelectorAll(".pool__dot")).toHaveLength(3);
    expect(document.querySelectorAll(".pool__dot--on")).toHaveLength(1);
    unmount();
    render(
      <MemoryRouter>
        <RankingBoard
          list={{ ...long, itemCount: 5, items: long.items.slice(0, 5) }}
          store={memoryStore()}
        />
      </MemoryRouter>,
    );
    expect(document.querySelector(".pool__dots")).toBeNull();
  });

  it("offers a search over a long pool, narrows the tray to the name typed, and / puts the cursor in it", async () => {
    const long: PublishedList = {
      ...list,
      itemCount: 30,
      items: Array.from({ length: 30 }, (_, i) => ({
        title: i === 7 ? "The Witch" : `Film ${i + 1}`,
        imageUrl: null,
        tierIndex: null,
      })),
    };
    render(
      <MemoryRouter>
        <RankingBoard list={long} store={memoryStore()} />
      </MemoryRouter>,
    );
    const tray = () => within(document.querySelector(".pool__items")!);
    const box = screen.getByRole("searchbox", { name: "Find a card" });
    expect(tray().getAllByRole("button")).toHaveLength(30);

    await userEvent.keyboard("/");
    expect(box).toHaveFocus();
    await userEvent.type(box, "witch");
    expect(tray().getAllByRole("button")).toHaveLength(1);
    expect(tray().getByRole("button", { name: "The Witch" })).toBeInTheDocument();

    await userEvent.clear(box);
    await userEvent.type(box, "zzz");
    expect(tray().queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText("No card by that name.")).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    expect(box).toHaveValue("");
    expect(box).not.toHaveFocus();
    expect(tray().getAllByRole("button")).toHaveLength(30);
  });

  it("picks the next card among those the search shows, never one it hides", async () => {
    const long: PublishedList = {
      ...list,
      itemCount: 40,
      items: Array.from({ length: 40 }, (_, i) => ({
        title: `Film ${i + 1}`,
        imageUrl: null,
        tierIndex: null,
      })),
    };
    render(
      <MemoryRouter>
        <RankingBoard list={long} store={memoryStore()} />
      </MemoryRouter>,
    );
    const tray = () => within(document.querySelector(".pool__items")!);
    await userEvent.type(screen.getByRole("searchbox", { name: "Find a card" }), "Film 3");
    expect(tray().getAllByRole("button")).toHaveLength(11);

    await userEvent.click(tray().getByRole("button", { name: "Film 3" }));
    await userEvent.keyboard("1");
    // Film 4 is next in the pool, but out of sight: Film 30 is picked instead.
    expect(tray().getByRole("button", { name: "Film 30" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.keyboard("1");
    expect(tierList("S")).toHaveTextContent("Film 3Film 30");
    expect(tierList("S")).not.toHaveTextContent("Film 4");
  });

  it("docks the pool under the board on a wide, tall window, and keeps the choice to put it beside", async () => {
    const had = { width: window.innerWidth, height: window.innerHeight };
    Object.assign(window, { innerWidth: 1600, innerHeight: 900 });
    try {
      const store = memoryStore();
      render(
        <MemoryRouter>
          <RankingBoard list={list} store={store} />
        </MemoryRouter>,
      );
      const board = () => document.querySelector(".ranking")!;
      expect(board()).toHaveClass("ranking--under");
      // The strip a drag resizes is a splitter the keyboard reaches too.
      const grip = screen.getByRole("separator", { name: "Rows of cards under the tiers" });
      expect(grip).toHaveAttribute("tabindex", "0");
      grip.focus();
      await userEvent.keyboard("{Home}");
      expect(grip).toHaveAttribute("aria-valuenow", "1");
      await userEvent.keyboard("{ArrowUp}");
      expect(grip).toHaveAttribute("aria-valuenow", "2");
      expect(screen.getByRole("button", { name: "Cards under the tiers" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );

      await userEvent.click(screen.getByRole("button", { name: "Cards beside the tiers" }));
      expect(board()).not.toHaveClass("ranking--under");
      expect(document.querySelector(".pool__grip")).toBeNull();
      expect(store.data.get("tyl:pool-dock")).toContain('"wide":{"dock":"beside"');
      // The picked card and the search survive the move.
      await userEvent.click(card("Ex Machina"));
      await userEvent.click(screen.getByRole("button", { name: "Cards under the tiers" }));
      expect(card("Ex Machina")).toHaveAttribute("aria-pressed", "true");
    } finally {
      Object.assign(window, { innerWidth: had.width, innerHeight: had.height });
    }
  });

  it("starts with one row on a laptop and uses the compact tray on a phone", () => {
    const had = { width: window.innerWidth, height: window.innerHeight };
    Object.assign(window, { innerWidth: 1280, innerHeight: 720 });
    try {
      const { unmount } = render(
        <MemoryRouter>
          <RankingBoard list={list} store={memoryStore()} />
        </MemoryRouter>,
      );
      expect(document.querySelector(".ranking")).toHaveClass("ranking--under");
      expect(document.querySelector(".pool")).toHaveClass("pool--single");
      expect(screen.getByRole("group", { name: "Where the cards sit" })).toBeInTheDocument();
      unmount();
      Object.assign(window, { innerWidth: 390, innerHeight: 800 });
      render(
        <MemoryRouter>
          <RankingBoard list={list} store={memoryStore()} />
        </MemoryRouter>,
      );
      // The toggle is in the tree for the stylesheet to hide; the board's shape is the phone's.
      expect(document.querySelector(".ranking")).not.toHaveClass("ranking--under");
    } finally {
      Object.assign(window, { innerWidth: had.width, innerHeight: had.height });
    }
  });

  it("offers no dock under the board to a phone on its side, whatever was chosen", () => {
    const had = { width: window.innerWidth, height: window.innerHeight };
    Object.assign(window, { innerWidth: 844, innerHeight: 390 });
    try {
      const store = memoryStore();
      store.write("tyl:pool-dock", JSON.stringify({ narrow: { dock: "under", rows: 1 } }));
      render(
        <MemoryRouter>
          <RankingBoard list={list} store={store} />
        </MemoryRouter>,
      );
      expect(document.querySelector(".ranking")).not.toHaveClass("ranking--under");
      expect(screen.queryByRole("group", { name: "Where the cards sit" })).toBeNull();
    } finally {
      Object.assign(window, { innerWidth: had.width, innerHeight: had.height });
    }
  });

  it("tells the page how tall its header is, for the pool's column to stick under it", () => {
    const had = { width: window.innerWidth, height: window.innerHeight };
    Object.assign(window, { innerWidth: 1024, innerHeight: 768 });
    const watched: Element[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        told: () => void;
        constructor(told: () => void) {
          this.told = told;
        }
        observe(target: Element) {
          watched.push(target);
          this.told();
        }
        disconnect() {}
      },
    );
    try {
      const head = document.createElement("header");
      head.className = "list-head";
      head.getBoundingClientRect = () => ({ height: 126.4 }) as DOMRect;
      const slot = document.createElement("span");
      head.append(slot);
      document.body.append(head);
      const { unmount } = render(
        <BoardFrameContext.Provider value={{ headSlot: slot, report: () => undefined }}>
          <MemoryRouter>
            <RankingBoard list={list} store={memoryStore()} />
          </MemoryRouter>
        </BoardFrameContext.Provider>,
      );
      expect(watched).toContain(head);
      const root = document.documentElement.style;
      expect(root.getPropertyValue("--list-head-h")).toBe("127px");
      unmount();
      expect(root.getPropertyValue("--list-head-h")).toBe("");
      head.remove();
    } finally {
      vi.unstubAllGlobals();
      Object.assign(window, { innerWidth: had.width, innerHeight: had.height });
    }
  });

  it("has no search over a pool short enough to scan", () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("takes a tap on a placed card as picking that card, not as placing the picked one on its row", async () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    await userEvent.click(card("Ex Machina"));
    await userEvent.keyboard("1");
    expect(card("The Witch")).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(within(tierList("S")).getByRole("button", { name: "Ex Machina" }));
    expect(progress()).toHaveTextContent("1 of 3 placed");
    expect(card("Ex Machina")).toHaveAttribute("aria-pressed", "true");
    expect(card("The Witch")).toHaveAttribute("aria-pressed", "false");
  });

  it("turns the pool into the way out once every card has a tier", async () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} store={memoryStore()} />
      </MemoryRouter>,
    );
    await userEvent.click(card("Ex Machina"));
    await userEvent.keyboard("112");
    expect(screen.getByText("All 3 placed")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    // On a wide screen the pool says so in one line and keeps its place toggle.
    // There is no Finish: what is on the board is kept as it is made.
    expect(screen.getByText("Drag a card to change your mind")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Where the cards sit" })).toBeInTheDocument();
    expect(document.querySelector(".pool .btn--filled")).toBeNull();
    expect(screen.queryByRole("button", { name: "Finish" })).toBeNull();
  });

  it("turns a game's result over with Undo: before the game, after it, and back again", async () => {
    const store = memoryStore();
    store.write(
      "tyl:draft:abc",
      JSON.stringify({ listId: "abc", updatedAt: 0, itemCount: 3, rows: [[0, 1], [2]] }),
    );
    render(
      <MemoryRouter>
        <RankingBoard list={list} store={store} undoTo={{ rows: [[], []] }} undoToggles />
      </MemoryRouter>,
    );
    expect(progress()).toHaveTextContent("3 of 3 placed");
    // A move made after the game is undone first, on its own.
    await userEvent.click(card("Climax"));
    await userEvent.keyboard("1");
    const undo = screen.getByRole("button", { name: "Undo" });
    await userEvent.click(undo);
    expect(within(tierList("A")).getByRole("button", { name: "Climax" })).toBeInTheDocument();
    // Then the game's step: every card it placed goes back to the pool…
    await userEvent.click(undo);
    expect(progress()).toHaveTextContent("0 of 3 placed");
    // …and Undo again brings the game's arrangement back, as often as it is pressed.
    expect(undo).toBeEnabled();
    await userEvent.click(undo);
    expect(progress()).toHaveTextContent("3 of 3 placed");
    expect(within(tierList("S")).getByRole("button", { name: "Ex Machina" })).toBeInTheDocument();
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(progress()).toHaveTextContent("0 of 3 placed");
  });

  it("keeps the placements in the store and picks them up again", async () => {
    const store = memoryStore();
    const { unmount } = render(
      <MemoryRouter>
        <RankingBoard list={list} store={store} />
      </MemoryRouter>,
    );
    await userEvent.click(card("Ex Machina"));
    await userEvent.keyboard("1");
    expect(store.data.get("tyl:draft:abc")).toContain('"rows":[[0],[]]');
    unmount();

    render(
      <MemoryRouter>
        <RankingBoard list={list} store={store} />
      </MemoryRouter>,
    );
    expect(progress()).toHaveTextContent("1 of 3 placed");
    expect(within(tierList("S")).getByRole("button", { name: "Ex Machina" })).toBeInTheDocument();
  });

  it("starts fresh when the stored draft is for another snapshot of the list", () => {
    const store = memoryStore();
    store.write(
      "tyl:draft:abc",
      JSON.stringify({ listId: "abc", updatedAt: 999, itemCount: 3, rows: [[0], [1]] }),
    );
    render(
      <MemoryRouter>
        <RankingBoard list={list} store={store} />
      </MemoryRouter>,
    );
    expect(progress()).toHaveTextContent("0 of 3 placed");
  });

  it("keeps number hints off the bands", () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} />
      </MemoryRouter>,
    );
    const s = tierList("S").parentElement!;
    expect(s.querySelector(".tier__key")).toBeNull();
  });

  it("turns the band's number into the row's own button while a card is picked, and no other", async () => {
    const tiers = Array.from({ length: 10 }, (_, i) => ({
      label: `T${i + 1}`,
      caption: i === 0 ? "Best" : null,
      colorLight: "#b03a32",
      colorDark: "#f1948c",
    }));
    render(
      <MemoryRouter>
        <RankingBoard list={{ ...list, tiers }} />
      </MemoryRouter>,
    );
    const row = (label: string) => tierList(label).parentElement!;
    // Nothing picked: no row is a button, and the band shows its key.
    expect(screen.queryByRole("button", { name: /^Place / })).toBeNull();
    expect(row("T1").querySelector(".tier__key")).toBeNull();

    await userEvent.click(card("Climax"));
    const first = screen.getByRole("button", { name: "Place Climax in T1 · Best" });
    expect(first).toHaveClass("tier__place");
    expect(first).toHaveAttribute("aria-keyshortcuts", "1");
    expect(first).toBeEmptyDOMElement();
    // The key became the pill; the pool's other cards step back.
    expect(row("T1").querySelector(".tier__key")).toBeNull();
    expect(row("T1")).toHaveClass("tier--armed");
    expect(screen.getByRole("heading", { level: 2 }).closest(".pool")).toHaveClass("pool--picked");
    // The tenth tier has no key: its pill is a plus alone.
    const tenth = screen.getByRole("button", { name: "Place Climax in T10" });
    expect(tenth.querySelector(".tier__place-key")).toBeNull();
    expect(tenth).toBeEmptyDOMElement();

    // In the tab order only while there is something to place.
    await userEvent.click(first);
    expect(within(tierList("T1")).getByRole("button", { name: "Climax" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: /^Place / })).toBeNull();

    // A placed card picked again: its own row is no target, every other is.
    await userEvent.click(within(tierList("T1")).getByRole("button", { name: "Climax" }));
    expect(row("T1")).not.toHaveClass("tier--armed");
    expect(screen.queryByRole("button", { name: /^Place Climax in T1( ·.*)?$/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Place Climax in T2" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2 }).closest(".pool")).not.toHaveClass(
      "pool--picked",
    );
  });
});

describe("RankingBoard, one card at a time", () => {
  const up = () => document.querySelector(".one__name");
  const panel = () => within(document.querySelector<HTMLElement>(".one")!);
  const draw = (device: KeyValueStore) =>
    render(
      <MemoryRouter>
        <RankingBoard list={list} store={memoryStore()} device={device} />
      </MemoryRouter>,
    );

  it("is the device's choice: a tier places the card up, Skip and Space come round, Backspace sends a placed card back", async () => {
    const device = memoryStore();
    const { unmount } = draw(device);
    await userEvent.click(screen.getByRole("button", { name: "One by one" }));
    expect(device.data.get("tyl.board.oneByOne")).toBe("1");
    expect(up()).toHaveTextContent("Ex Machina");

    await userEvent.click(panel().getByRole("button", { name: "Skip" }));
    expect(up()).toHaveTextContent("The Witch");
    await userEvent.keyboard(" ");
    expect(up()).toHaveTextContent("Climax");
    await userEvent.keyboard(" ");
    expect(up()).toHaveTextContent("Ex Machina");

    await userEvent.click(panel().getByRole("button", { name: "Place Ex Machina in A" }));
    expect(within(tierList("A")).getByRole("button", { name: "Ex Machina" })).toBeInTheDocument();
    expect(up()).toHaveTextContent("The Witch");

    // A card on the board, picked, comes up with its tier marked; Backspace sends it back.
    await userEvent.click(card("Ex Machina"));
    expect(up()).toHaveTextContent("Ex Machina");
    expect(panel().getByRole("button", { name: "Place Ex Machina in A" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(panel().getByRole("button", { name: "To Cards left" })).toBeInTheDocument();
    await userEvent.keyboard("{Backspace}");
    expect(within(tierList("A")).queryAllByRole("button")).toHaveLength(0);

    unmount();
    draw(device);
    expect(screen.getByRole("button", { name: "One by one" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(screen.getByRole("button", { name: "One by one" }));
    expect(device.data.get("tyl.board.oneByOne")).toBe("0");
    expect(document.querySelector(".one")).toBeNull();
  });
});

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishedList } from "../../api/types";
import type { KeyValueStore } from "../../lib/storage";
import { useTipsStoreForTests } from "../../ui/tipMemory";
import { TIP_DELAY_MS, TIP_RING, Tips } from "../../ui/Tips";
import { RankingBoard, type EditMode } from "./RankingBoard";

/*
 * The card the newcomer's first tip rings is the board's pick while the tip is
 * up (UX review 23.12, 15): a tier's press or its key places it, and with the
 * tip gone the press opens the tier again.
 */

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
    { label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" },
    { label: "A", caption: null, colorLight: "#c06a25", colorDark: "#e9a867" },
  ],
  items: ["Ex Machina", "The Witch", "Climax"].map((title) => ({
    title,
    imageUrl: null,
    tierIndex: null,
  })),
};

function memoryStore(): KeyValueStore {
  const data = new Map<string, string>();
  return {
    read: (key) => data.get(key) ?? null,
    write: (key, value) => void data.set(key, value),
    remove: (key) => void data.delete(key),
  };
}

beforeEach(() => {
  useTipsStoreForTests(memoryStore());
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  useTipsStoreForTests(null);
});

const later = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const card = (title: string) => screen.getByRole("button", { name: title });
const inTier = (label: string, title: string) =>
  within(screen.getByRole("list", { name: label })).queryByRole("button", { name: title });
const tip = () => document.querySelector(".tip");
const band = (label: string) =>
  screen.getByRole("list", { name: label }).closest(".tier")!.querySelector(".tier__band")!;
const undo = () => screen.getByRole("button", { name: "Undo" });

/** A mouse's press, whole, on whatever stands there when it lands. */
const press = (target: Element) => {
  fireEvent.pointerDown(target, { button: 0 });
  fireEvent.pointerUp(target, { button: 0 });
  if (target.isConnected) fireEvent.click(target, { detail: 1 });
};

/** Somebody else's list, its tiers opened by their letters. */
async function visiting() {
  const open = vi.fn();
  const onRows = vi.fn();
  render(
    <MemoryRouter>
      <input aria-label="elsewhere" />
      <RankingBoard
        list={list}
        store={memoryStore()}
        editableTiers={{ count: 2, open }}
        onRows={onRows}
      />
      <Tips />
    </MemoryRouter>,
  );
  await later(TIP_DELAY_MS + 10);
  expect(tip()).not.toBeNull();
  return { open, onRows };
}

/** One's own list, its tiers held by their bands. */
async function owning() {
  const open = vi.fn();
  const onChange = vi.fn();
  const pictures = vi.fn();
  const edit: EditMode = {
    rows: [[], []],
    save: () => Promise.resolve(),
    cancel: vi.fn(),
    owner: {
      live: true,
      canSave: false,
      onChange,
      remove: vi.fn(),
      tiers: { move: vi.fn(), open },
      pictures,
    },
  };
  render(
    <MemoryRouter>
      <RankingBoard list={list} store={memoryStore()} edit={edit} />
      <Tips />
    </MemoryRouter>,
  );
  await later(TIP_DELAY_MS + 10);
  expect(tip()).not.toBeNull();
  return { open, onChange, pictures };
}

describe("the card the first tip rings", () => {
  it("is picked while the tip is up, with no step taken, nothing told to the page and the focus left alone", async () => {
    const { onRows } = await visiting();
    expect(card("Ex Machina")).toHaveAttribute("aria-pressed", "true");
    expect(card("The Witch")).toHaveAttribute("aria-pressed", "false");
    // The tip's ring, and no second one under it.
    expect(card("Ex Machina")).toHaveClass(TIP_RING);
    expect(card("Ex Machina")).not.toHaveClass("tile--selected");
    expect(undo()).toBeDisabled();
    expect(onRows).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(document.body);
    // The board's own lines speak of a card picked by hand only.
    expect(screen.queryByText(/to place Ex Machina/)).toBeNull();
  });

  it("goes to the tier pressed, on its letter or its row, and the next card is picked", async () => {
    const { open } = await visiting();
    press(screen.getByRole("button", { name: "Place Ex Machina in S" }));
    expect(inTier("S", "Ex Machina")).not.toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(card("The Witch")).toHaveAttribute("aria-pressed", "true");
    await later(TIP_DELAY_MS);
    expect(tip()).toBeNull();
    // One step, and Undo takes it back with the card picked again, as after any other.
    fireEvent.click(undo());
    expect(inTier("S", "Ex Machina")).toBeNull();
    expect(undo()).toBeDisabled();
    expect(card("Ex Machina")).toHaveAttribute("aria-pressed", "true");
  });

  it("goes to the tier of the number key pressed, and not while something is being typed", async () => {
    await visiting();
    const field = screen.getByRole("textbox", { name: "elsewhere" });
    fireEvent.keyDown(field, { key: "2" });
    expect(inTier("A", "Ex Machina")).toBeNull();
    fireEvent.keyDown(document.body, { key: "2" });
    expect(inTier("A", "Ex Machina")).not.toBeNull();
  });

  it("is not moved along the pool by the arrows", async () => {
    await visiting();
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(undo()).toBeDisabled();
    expect(card("Ex Machina")).toHaveAttribute("aria-pressed", "true");
  });

  it.each([
    ["Got it", () => fireEvent.click(screen.getByRole("button", { name: "Got it" }))],
    ["No more tips", () => fireEvent.click(screen.getByRole("button", { name: "No more tips" }))],
    ["Escape", () => fireEvent.keyDown(document.body, { key: "Escape" })],
    ["a press elsewhere", () => press(document.body)],
  ])("is let go by %s, and the letter opens its tier again", async (_, away) => {
    const { open } = await visiting();
    away();
    expect(tip()).toBeNull();
    expect(card("Ex Machina")).toHaveAttribute("aria-pressed", "false");
    fireEvent.keyDown(document.body, { key: "1" });
    expect(inTier("S", "Ex Machina")).toBeNull();
    press(screen.getByRole("button", { name: "Edit tier S" }));
    expect(open).toHaveBeenCalledWith(0);
    expect(inTier("S", "Ex Machina")).toBeNull();
  });

  it("gives way to another card picked, and the keys place that one", async () => {
    await visiting();
    fireEvent.click(card("Climax"), { detail: 0 });
    await later(0);
    expect(tip()).toBeNull();
    expect(card("Climax")).toHaveAttribute("aria-pressed", "true");
    expect(card("Ex Machina")).toHaveAttribute("aria-pressed", "false");
    fireEvent.keyDown(document.body, { key: "1" });
    expect(inTier("S", "Climax")).not.toBeNull();
  });

  it("stays picked, by hand now, when it is itself pressed", async () => {
    await visiting();
    press(card("Ex Machina"));
    expect(tip()).toBeNull();
    expect(card("Ex Machina")).toHaveAttribute("aria-pressed", "true");
    expect(card("Ex Machina")).toHaveClass("tile--selected");
  });

  it("is let go by a press on a tier that turned into a scroll, or was not finished there", async () => {
    await visiting();
    const row = screen.getByRole("list", { name: "S" });
    fireEvent.pointerDown(row, { button: 0 });
    expect(tip()).toBeNull();
    expect(card("Ex Machina")).toHaveAttribute("aria-pressed", "true");
    fireEvent.pointerCancel(row);
    expect(card("Ex Machina")).toHaveAttribute("aria-pressed", "false");
    fireEvent.keyDown(document.body, { key: "1" });
    expect(inTier("S", "Ex Machina")).toBeNull();
  });

  it("keeps a letter's own button, and the focus on it, when the tip comes", async () => {
    const open = vi.fn();
    render(
      <MemoryRouter>
        <RankingBoard list={list} store={memoryStore()} editableTiers={{ count: 2, open }} />
        <Tips />
      </MemoryRouter>,
    );
    const edit = screen.getByRole("button", { name: "Edit tier S" });
    edit.focus();
    await later(TIP_DELAY_MS + 10);
    expect(tip()).not.toBeNull();
    expect(document.activeElement).toBe(edit);
  });

  it("goes to the letter pressed on one's own list too, and with no card picked the letter opens its tier", async () => {
    const { open, onChange } = await owning();
    expect(onChange).not.toHaveBeenCalled();
    press(band("S"));
    expect(inTier("S", "Ex Machina")).not.toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith([[0], []], [1, 2]);
    // The next card is picked, and the letter takes it as well, as on somebody else's list.
    press(band("A"));
    expect(inTier("A", "The Witch")).not.toBeNull();
    expect(open).not.toHaveBeenCalled();
    // Nothing picked: the letter is the tier's.
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(card("Climax")).toHaveAttribute("aria-pressed", "false");
    press(band("S"));
    expect(open).toHaveBeenCalledWith(0);
    expect(inTier("S", "Climax")).toBeNull();
  });

  it("does not take a pasted picture for its own", async () => {
    const { pictures } = await owning();
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", {
      value: {
        files: [],
        items: [],
        types: ["text/plain"],
        getData: (type: string) => (type === "text/plain" ? "https://img.test/new.jpg" : ""),
      },
    });
    act(() => void document.body.dispatchEvent(paste));
    expect(pictures).toHaveBeenCalledWith(expect.anything(), null);
  });
});

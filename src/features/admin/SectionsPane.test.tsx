import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminSections } from "../../api/admin";
import { ApiFailure } from "../../api/errors";
import type { SectionStats } from "../../api/sections";
import { memoryStore } from "../../lib/storage";
import type { EditorDeps } from "../sections/editorDeps";
import type { SectionWrites } from "./sectionWrites";
import { SectionsPane, type SectionsPaneDeps } from "./SectionsPane";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const stats = (id: string, more: Partial<SectionStats> = {}): SectionStats => ({
  id,
  listCount: 10,
  followerCount: 2,
  newThisWeek: 0,
  collage: [],
  following: false,
  status: "approved",
  ...more,
});

const answer: AdminSections = {
  sections: [
    stats("anime"),
    stats("games"),
    stats("food", { hidden: true }),
    stats("street-food", { name: "Street food", status: "pending" }),
    stats("other"),
  ],
  role: "owner",
  version: 7,
};

const deps = {
  load: vi.fn<SectionsPaneDeps["load"]>(),
  save: vi.fn<SectionsPaneDeps["save"]>(),
};

const writes = {
  create: vi.fn<SectionWrites["create"]>(),
  edit: vi.fn<SectionWrites["edit"]>(),
};

/** The section form without the network, canvas or storage. */
const editor: EditorDeps = {
  check: async () => ({ free: true }),
  upload: async () => ({ pictureId: "p", previewUrl: "https://p" }),
  crop: async () => new Blob(["webp"], { type: "image/webp" }),
  keep: memoryStore(),
};

function open(role: "owner" | "moderator" = "owner") {
  const router = createMemoryRouter(
    [
      {
        path: "/admin/sections",
        element: <SectionsPane adminRole={role} deps={deps} writes={writes} editor={editor} />,
      },
      { path: "/elsewhere", element: <h1>Elsewhere</h1> },
    ],
    { initialEntries: ["/admin/sections"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const rowNames = () =>
  within(screen.getByRole("list"))
    .getAllByRole("listitem")
    .map((row) => row.querySelector(".admin-order__name")?.textContent);

beforeEach(() => {
  deps.load.mockReset();
  deps.load.mockResolvedValue(answer);
  deps.save.mockReset();
  deps.save.mockResolvedValue({ version: 8 });
  writes.create.mockReset();
  writes.create.mockImplementation(async (draft) =>
    stats("street-food", { name: draft.name, icon: draft.icon }),
  );
  writes.edit.mockReset();
  writes.edit.mockImplementation(async (id, changes) => stats(id, { name: changes.name }));
});

describe("SectionsPane", () => {
  it("lists the approved sections in order, Other last and locked, the hidden ones marked", async () => {
    open();
    expect(await screen.findByText("4 sections · 1 hidden")).toBeInTheDocument();
    expect(rowNames()).toEqual(["Anime", "Games", "Food", "Other"]);
    expect(screen.getByText(/Hidden — not on the home page/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move Other" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Show Other" })).toBeNull();
  });

  // The backend puts the sections the reader follows first: a followed one
  // came back to the top after every Save.
  it("lists the order saved, by place, whatever the reader follows", async () => {
    deps.load.mockResolvedValue({
      ...answer,
      sections: [
        stats("games", { following: true, rank: 3 }),
        stats("anime", { rank: 1 }),
        stats("food", { rank: 2 }),
        stats("street-food", { name: "Street food" }),
        stats("other", { rank: 9 }),
      ],
    });
    open();
    expect(await screen.findByText("5 sections")).toBeInTheDocument();
    expect(rowNames()).toEqual(["Anime", "Food", "Games", "Street food", "Other"]);
  });

  it("stays empty while the sections are on the way, with no grey block", () => {
    deps.load.mockReturnValue(new Promise(() => {}));
    open();
    expect(document.querySelector(".skeleton")).toBeNull();
    expect(document.querySelector("[aria-busy='true']")).toBeEmptyDOMElement();
  });

  it("draws a section's own picture in its thumbnail, under the tile's scrim", async () => {
    deps.load.mockResolvedValue({
      ...answer,
      sections: [
        stats("ramen", { name: "Ramen", pictureUrl: "https://pictures.test/ramen.webp" }),
        stats("other"),
      ],
    });
    open();
    const row = (await screen.findByText("Ramen")).closest("li")!;
    const thumb = row.querySelector(".admin-order__thumb")!;
    expect(thumb).toHaveClass("admin-order__thumb--pictured");
    expect((thumb as HTMLElement).style.getPropertyValue("--section-picture")).toContain(
      "https://pictures.test/ramen.webp",
    );
    const other = screen.getByText("Other").closest("li")!;
    expect(other.querySelector(".admin-order__thumb")).not.toHaveClass(
      "admin-order__thumb--pictured",
    );
  });

  it("draws a picture with a focus cut by the thumbnail's frame", async () => {
    deps.load.mockResolvedValue({
      ...answer,
      sections: [
        stats("ramen", {
          name: "Ramen",
          pictureUrl: "https://pictures.test/ramen.webp",
          pictureFocus: { x: 0.2, y: 0.5, zoom: 1 },
        }),
        stats("other"),
      ],
    });
    open();
    const row = (await screen.findByText("Ramen")).closest("li")!;
    const thumb = row.querySelector<HTMLElement>(".admin-order__thumb")!;
    expect(thumb.style.getPropertyValue("--section-picture")).toBe("");
    expect(thumb.querySelector(".section-backdrop img")).toHaveAttribute(
      "src",
      expect.stringContaining("ramen.webp"),
    );
  });

  it("moves a row with Alt and the arrows, and saves the whole order with its version", async () => {
    open();
    await screen.findByText("4 sections · 1 hidden");
    screen.getByRole("button", { name: "Move Games" }).focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(rowNames()).toEqual(["Games", "Anime", "Food", "Other"]);
    expect(screen.getByText("Games, moved to position 1 of 4")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Unsaved changes" })).toHaveTextContent(
      "Unsaved changes · order",
    );

    await userEvent.click(screen.getByRole("switch", { name: "Show Food" }));
    expect(screen.getByRole("region", { name: "Unsaved changes" })).toHaveTextContent(
      "order and 1 section shown or hidden",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(deps.save).toHaveBeenCalledWith(["games", "anime", "food", "other"], [], 7);
    expect(
      await screen.findByText("Order saved. The site and the app show it now."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Unsaved changes" })).toBeNull();
  });

  it("picks a row up with Space, carries it with the arrows, and puts it back with Escape", async () => {
    open();
    await screen.findByText("4 sections · 1 hidden");
    screen.getByRole("button", { name: "Move Anime" }).focus();
    await userEvent.keyboard(" ");
    await userEvent.keyboard("{ArrowDown}");
    expect(rowNames()).toEqual(["Games", "Anime", "Food", "Other"]);
    screen.getByRole("button", { name: "Move Anime" }).focus();
    await userEvent.keyboard("{Escape}");
    expect(rowNames()).toEqual(["Anime", "Games", "Food", "Other"]);
  });

  it("moves only the lifted row, and puts it down when the keyboard leaves its handle", async () => {
    open();
    await screen.findByText("4 sections · 1 hidden");
    const anime = screen.getByRole("button", { name: "Move Anime" });
    anime.focus();
    await userEvent.keyboard(" ");
    expect(anime).toHaveAttribute("aria-pressed", "true");
    await userEvent.tab();
    expect(anime).toHaveAttribute("aria-pressed", "false");

    await userEvent.keyboard(" ");
    screen.getByRole("button", { name: "Move Games" }).focus();
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard("{Escape}");
    expect(rowNames()).toEqual(["Anime", "Games", "Food", "Other"]);
  });

  it("lifts the row whose handle has Space, never dropping another's lift instead", async () => {
    open();
    await screen.findByText("4 sections · 1 hidden");
    screen.getByRole("button", { name: "Move Anime" }).focus();
    await userEvent.keyboard(" ");
    fireEvent.keyDown(screen.getByRole("button", { name: "Move Games" }), { key: " " });
    expect(screen.getByRole("button", { name: "Move Games" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Move Anime" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("forgets a failed Save once its changes are discarded", async () => {
    deps.save.mockRejectedValueOnce(new ApiFailure({ kind: "unavailable" }));
    open();
    await screen.findByText("4 sections · 1 hidden");
    await userEvent.click(screen.getByRole("switch", { name: "Show Food" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Couldn’t save. Nothing was lost — try again.")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    await userEvent.click(screen.getByRole("switch", { name: "Show Games" }));
    expect(screen.getByRole("region", { name: "Unsaved changes" })).toHaveTextContent(
      "Unsaved changes · 1 section shown or hidden",
    );
  });

  it("refuses to overwrite somebody else's Save, and offers to reload", async () => {
    deps.save.mockRejectedValueOnce(new ApiFailure({ kind: "conflict" }));
    open();
    await screen.findByText("4 sections · 1 hidden");
    screen.getByRole("button", { name: "Move Games" }).focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone else changed the order.");
    await userEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(deps.load).toHaveBeenCalledTimes(2);
  });

  it("asks before leaving with changes, and stays on request", async () => {
    const router = open();
    await screen.findByText("4 sections · 1 hidden");
    screen.getByRole("button", { name: "Move Games" }).focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    void router.navigate("/elsewhere");
    const ask = await screen.findByRole("alertdialog", { name: "Leave without saving?" });
    expect(ask).toHaveAttribute("aria-modal", "true");
    // It takes the focus, keeps Tab in, and Escape stays.
    expect(screen.getByRole("button", { name: "Stay" })).toHaveFocus();
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Stay" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(router.state.location.pathname).toBe("/admin/sections");

    void router.navigate("/elsewhere");
    await screen.findByRole("alertdialog", { name: "Leave without saving?" });
    await userEvent.click(screen.getByRole("button", { name: "Stay" }));
    expect(router.state.location.pathname).toBe("/admin/sections");
  });

  it("says when the sections could not be read, and reads them again on Try again", async () => {
    deps.load.mockRejectedValueOnce(new ApiFailure({ kind: "unavailable" }));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load this.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("4 sections · 1 hidden")).toBeInTheDocument();
    expect(deps.load).toHaveBeenCalledTimes(2);
  });

  it("takes the keyboard into the question before leaving, and Escape stays", async () => {
    const router = open();
    await screen.findByText("4 sections · 1 hidden");
    screen.getByRole("button", { name: "Move Games" }).focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    void router.navigate("/elsewhere");
    const ask = await screen.findByRole("alertdialog", { name: "Leave without saving?" });
    expect(ask).toHaveAttribute("aria-modal", "true");
    // The focus moves in once the question is drawn, which a slow run can see a moment late.
    await waitFor(() => expect(within(ask).getByRole("button", { name: "Stay" })).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(router.state.location.pathname).toBe("/admin/sections");
  });

  // A browser lets go of a pointer when the node holding it is taken out of
  // the page, as React does with a row that moves down.
  it("drags a row down past several others", async () => {
    // At most one node holds the pointer.
    const holding = new Set<Element>();
    const holder = () => [...holding][0] ?? null;
    const watch = new MutationObserver((records) => {
      for (const record of records) {
        for (const gone of record.removedNodes) {
          const held = holder();
          if (held !== null && gone.contains(held)) holding.clear();
        }
      }
    });
    watch.observe(document.body, { childList: true, subtree: true });
    const row = 40;
    const at = (node: HTMLElement) => [...(node.parentElement?.children ?? [])].indexOf(node);
    // jsdom holds no pointers: these hold one the way a browser does.
    Object.defineProperty(Element.prototype, "setPointerCapture", {
      configurable: true,
      value: function (this: Element) {
        holding.clear();
        holding.add(this);
      },
    });
    Object.defineProperty(Element.prototype, "hasPointerCapture", {
      configurable: true,
      value: function (this: Element) {
        return holding.has(this);
      },
    });
    const layout = [
      vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.tagName === "LI" ? at(this) * row : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(row),
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.children.length * row;
      }),
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
        this: HTMLElement,
      ) {
        return { top: this.tagName === "LI" ? at(this) * row : 0 } as DOMRect;
      }),
    ];
    open();
    await screen.findByText("4 sections · 1 hidden");
    const handle = screen.getByRole("button", { name: "Move Anime" });
    const pointer = (type: string, target: Element, y: number) =>
      fireEvent(target, new MouseEvent(type, { bubbles: true, cancelable: true, clientY: y }));
    pointer("pointerdown", handle, 20);
    for (const y of [70, 110]) {
      pointer("pointermove", holder() ?? handle.closest("li")!, y);
      // The browser's word that the node went comes after the frame.
      await act(async () => undefined);
    }
    pointer("pointerup", holder() ?? handle.closest("li")!, 110);
    expect(rowNames()).toEqual(["Games", "Food", "Anime", "Other"]);
    watch.disconnect();
    layout.forEach((spy) => spy.mockRestore());
    delete (Element.prototype as Partial<Element>).setPointerCapture;
    delete (Element.prototype as Partial<Element>).hasPointerCapture;
  });

  it("shows a moderator the order without the means to change it", async () => {
    open("moderator");
    await screen.findByText("4 sections · 1 hidden");
    expect(
      screen.getByText("Only the owner changes the order and what is shown."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Move/ })).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: "New section" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
  });

  describe("New section and Edit", () => {
    const withStreetFood: AdminSections = {
      ...answer,
      sections: [
        ...answer.sections.filter((one) => one.id !== "other"),
        stats("street-food", { name: "Street food", status: "approved" }),
        stats("other"),
      ],
      version: 8,
    };

    it("makes a new section with the proposal's form, and reads the order back with it before Other", async () => {
      open();
      await screen.findByText("4 sections · 1 hidden");
      deps.load.mockResolvedValue(withStreetFood);
      await userEvent.click(screen.getByRole("button", { name: "New section" }));
      const form = screen.getByRole("dialog", { name: "New section" });
      expect(within(form).queryByRole("combobox")).toBeNull();
      expect(within(form).getByRole("group", { name: "Translations" })).toBeInTheDocument();
      await userEvent.type(within(form).getByRole("textbox", { name: "Name" }), "Street food");
      await userEvent.click(within(form).getByRole("button", { name: "Create" }));
      expect(writes.create).toHaveBeenCalledWith({ name: "Street food", icon: "category" });
      expect(await screen.findByText("Street food created")).toBeInTheDocument();
      expect(rowNames()).toEqual(["Anime", "Games", "Food", "Street food", "Other"]);
      expect(deps.load).toHaveBeenCalledTimes(2);
      // No Save is needed for it.
      expect(screen.queryByRole("region", { name: "Unsaved changes" })).toBeNull();
    });

    it("keeps an order not yet saved over the reload a new section brings", async () => {
      open();
      await screen.findByText("4 sections · 1 hidden");
      screen.getByRole("button", { name: "Move Games" }).focus();
      await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
      deps.load.mockResolvedValue(withStreetFood);
      await userEvent.click(screen.getByRole("button", { name: "New section" }));
      await userEvent.type(screen.getByRole("textbox", { name: "Name" }), "Street food");
      await userEvent.click(screen.getByRole("button", { name: "Create" }));
      await screen.findByText("Street food created");
      expect(rowNames()).toEqual(["Games", "Anime", "Food", "Street food", "Other"]);
      expect(screen.getByRole("region", { name: "Unsaved changes" })).toHaveTextContent("order");
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(deps.save).toHaveBeenLastCalledWith(
        ["games", "anime", "food", "street-food", "other"],
        ["food"],
        8,
      );
    });

    it("edits a row in a side sheet, sends only what changed, and shows it at once", async () => {
      open();
      await screen.findByText("4 sections · 1 hidden");
      await userEvent.click(screen.getByRole("button", { name: "Edit Games" }));
      const sheet = screen.getByRole("dialog", { name: "Edit section" });
      // A built-in without a picture of its own has none to replace yet.
      expect(within(sheet).queryByRole("button", { name: "Replace" })).toBeNull();
      expect(within(sheet).getByText("Picture")).toBeInTheDocument();
      const name = within(sheet).getByRole("textbox", { name: "Name" });
      await userEvent.clear(name);
      await userEvent.type(name, "Video games");
      await userEvent.click(within(sheet).getByRole("button", { name: "Save" }));
      expect(writes.edit).toHaveBeenCalledWith("games", { name: "Video games" });
      expect(await screen.findByText("Video games saved")).toBeInTheDocument();
      expect(rowNames()).toEqual(["Anime", "Video games", "Food", "Other"]);
    });

    it("saves the order after an edit with the version the edit moved on to", async () => {
      open();
      await screen.findByText("4 sections · 1 hidden");
      // The backend counts the edit as a change of the order's version.
      deps.load.mockResolvedValue({ ...answer, version: 8 });
      await userEvent.click(screen.getByRole("button", { name: "Edit Games" }));
      const name = screen.getByRole("textbox", { name: "Name" });
      await userEvent.clear(name);
      await userEvent.type(name, "Video games");
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText("Video games saved")).toBeInTheDocument();
      expect(deps.load).toHaveBeenCalledTimes(2);
      screen.getByRole("button", { name: "Move Video games" }).focus();
      await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(deps.save).toHaveBeenLastCalledWith(["games", "anime", "food", "other"], ["food"], 8);
    });

    // QA W41: a Save pressed before the quiet read was back sent the old version.
    it("waits for the version the edit moved on to when Save comes before it", async () => {
      open();
      await screen.findByText("4 sections · 1 hidden");
      let answerRead: (value: AdminSections) => void = () => undefined;
      deps.load.mockReturnValue(
        new Promise<AdminSections>((resolve) => {
          answerRead = resolve;
        }),
      );
      await userEvent.click(screen.getByRole("button", { name: "Edit Games" }));
      const name = screen.getByRole("textbox", { name: "Name" });
      await userEvent.clear(name);
      await userEvent.type(name, "Video games");
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText("Video games saved")).toBeInTheDocument();
      screen.getByRole("button", { name: "Move Video games" }).focus();
      await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(deps.save).not.toHaveBeenCalled();
      await act(async () => answerRead({ ...answer, version: 8 }));
      await waitFor(() =>
        expect(deps.save).toHaveBeenLastCalledWith(
          ["games", "anime", "food", "other"],
          ["food"],
          8,
        ),
      );
    });

    // QA W53: a failed quiet read left the old version, and Save said somebody
    // else had changed the order when only this admin had.
    it("reads the version before saving when the quiet read after an edit failed", async () => {
      open();
      await screen.findByText("4 sections · 1 hidden");
      deps.load.mockRejectedValueOnce(new ApiFailure({ kind: "unavailable" }));
      await userEvent.click(screen.getByRole("button", { name: "Edit Games" }));
      const name = screen.getByRole("textbox", { name: "Name" });
      await userEvent.clear(name);
      await userEvent.type(name, "Video games");
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText("Video games saved")).toBeInTheDocument();
      await waitFor(() => expect(deps.load).toHaveBeenCalledTimes(2));
      screen.getByRole("button", { name: "Move Video games" }).focus();
      await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");

      // The read before the Save fails too: the Save did not go, nobody else is blamed.
      deps.load.mockRejectedValueOnce(new ApiFailure({ kind: "unavailable" }));
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(deps.load).toHaveBeenCalledTimes(3));
      expect(deps.save).not.toHaveBeenCalled();
      expect(await screen.findByText(/Couldn.t save/)).toBeInTheDocument();
      expect(screen.queryByText(/Someone else changed the order/)).toBeNull();

      // Read this time: the edit's version goes with the Save.
      deps.load.mockResolvedValue({ ...answer, version: 8 });
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() =>
        expect(deps.save).toHaveBeenLastCalledWith(
          ["games", "anime", "food", "other"],
          ["food"],
          8,
        ),
      );
      expect(screen.queryByText(/Someone else changed the order/)).toBeNull();
    });

    it("keeps the old version after an edit when somebody else changed the order meanwhile", async () => {
      open();
      await screen.findByText("4 sections · 1 hidden");
      const [anime, games, ...rest] = answer.sections;
      deps.load.mockResolvedValue({ ...answer, sections: [games!, anime!, ...rest], version: 9 });
      await userEvent.click(screen.getByRole("button", { name: "Edit Games" }));
      const name = screen.getByRole("textbox", { name: "Name" });
      await userEvent.clear(name);
      await userEvent.type(name, "Video games");
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText("Video games saved")).toBeInTheDocument();
      expect(deps.load).toHaveBeenCalledTimes(2);
      screen.getByRole("button", { name: "Move Video games" }).focus();
      await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(deps.save).toHaveBeenLastCalledWith(["games", "anime", "food", "other"], ["food"], 7);
    });

    it("closes the sheet with nothing changed", async () => {
      open();
      await screen.findByText("4 sections · 1 hidden");
      await userEvent.click(screen.getByRole("button", { name: "Edit Other" }));
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "New section" }));
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });
});

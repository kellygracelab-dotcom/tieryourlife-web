import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../../api/errors";
import type { PushAudience, PushPerson, PushPreview, PushSend } from "../../api/push";
import { NotificationsPane, type NotificationsDeps } from "./NotificationsPane";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const NOW = Date.UTC(2026, 11, 11, 18);
const LIMITS = { titleMax: 40, bodyMax: 120, maxDevices: 4000 };

const ANN: PushPerson = { uid: "ann", name: "Ann", photoUrl: null, phones: 0 };
const BOB: PushPerson = { uid: "bob", name: "Bob", photoUrl: null, phones: 3 };

function previewOf(audience: PushAudience, devices: number, extra: Partial<PushPreview> = {}) {
  return {
    to: audience.to,
    lang: audience.to === "everyone" ? audience.lang : null,
    devices,
    nextAllowedAtMs: NOW,
    limits: LIMITS,
    ...(audience.to === "everyone" ? { previewId: "prev-1", expiresAtMs: NOW + 600_000 } : {}),
    ...extra,
  } satisfies PushPreview;
}

function depsWith(overrides: Partial<NotificationsDeps> = {}) {
  const deps = {
    people: vi.fn(async (ask: { q: string } | { uid: string }) =>
      "uid" in ask ? [ask.uid === "bob" ? BOB : ANN] : [ANN, BOB],
    ),
    preview: vi.fn(async (audience: PushAudience) =>
      previewOf(audience, audience.to === "me" ? 2 : audience.to === "person" ? 3 : 1200),
    ),
    send: vi.fn(async (audience: PushAudience) => ({
      id: "p1",
      type: audience.to === "everyone" ? "news" : "personal",
      to: audience.to,
      devices: 2,
      sent: 2,
      failed: 0,
      removed: 0,
    })),
    history: vi.fn(async (): Promise<PushSend[]> => []),
    ...overrides,
  };
  return deps;
}

function open(deps: NotificationsDeps, path = "/admin/notifications") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <NotificationsPane deps={deps} now={() => NOW} />
    </MemoryRouter>,
  );
}

async function write(title: string, text: string) {
  await userEvent.type(screen.getByRole("textbox", { name: "Title" }), title);
  await userEvent.type(screen.getByRole("textbox", { name: "Text" }), text);
}

const audience = () => screen.getByRole("radiogroup", { name: "To" });

describe("NotificationsPane", () => {
  it("sends to Me without asking, with the admin among what it may open, and shows it as a phone would", async () => {
    const deps = depsWith();
    open(deps);
    expect(within(audience()).getByRole("radio", { name: "Me" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(await screen.findByText("Goes to about 2 phones")).toBeInTheDocument();
    expect(deps.preview).toHaveBeenCalledWith({ to: "me" });
    // Me has no "Send to me first", and no language.
    expect(screen.queryByRole("button", { name: "Send to me first" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Language" })).toBeNull();
    expect(screen.getByRole("button", { name: "Send…" })).toBeDisabled();

    await write("Look at this", "Two lines\nof text");
    const preview = screen.getByRole("figure", { name: "Preview" });
    expect(preview).toHaveTextContent("TierYourLife · now");
    expect(preview).toHaveTextContent("Look at this");
    expect(screen.getByText("12 / 40")).toBeInTheDocument();
    await userEvent.click(
      within(screen.getByRole("radiogroup", { name: "Opens" })).getByRole("radio", {
        name: "Admin",
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Send…" }));
    await waitFor(() =>
      expect(deps.send).toHaveBeenCalledWith(
        { to: "me" },
        { title: "Look at this", body: "Two lines\nof text", opens: "admin" },
        null,
      ),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await screen.findByText("Sent to 2 phones")).toBeInTheDocument();
    // The history is read again with the new one in it.
    expect(deps.history).toHaveBeenCalledTimes(2);
  });

  it("finds one person, says when none of their phones takes it, and asks before sending", async () => {
    const deps = depsWith();
    open(deps);
    await userEvent.click(within(audience()).getByRole("radio", { name: "One person" }));
    // Only a push to oneself opens the admin.
    expect(screen.queryByRole("radio", { name: "Admin" })).toBeNull();
    await userEvent.type(screen.getByRole("searchbox", { name: "Find a person" }), "an");
    const found = await screen.findByRole("list", { name: "Find a person" });
    expect(deps.people).toHaveBeenCalledWith({ q: "an" });
    expect(within(found).getByRole("button", { name: /Ann/ })).toHaveTextContent(
      "No phones with notifications on",
    );
    await userEvent.click(within(found).getByRole("button", { name: /Ann/ }));
    await write("Hi Ann", "We made your list");
    expect(await screen.findAllByText("No phones with notifications on")).not.toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: "Change" }));
    await userEvent.type(screen.getByRole("searchbox", { name: "Find a person" }), "bo");
    await userEvent.click(
      within(await screen.findByRole("list", { name: "Find a person" })).getByRole("button", {
        name: /Bob/,
      }),
    );
    expect(await screen.findByText("Goes to about 3 phones")).toBeInTheDocument();
    expect(deps.preview).toHaveBeenLastCalledWith({ to: "person", uid: "bob" });
    await userEvent.click(screen.getByRole("button", { name: "Send…" }));
    const dialog = screen.getByRole("dialog", { name: "Send to Bob?" });
    expect(dialog).toHaveTextContent("It can’t be taken back.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(deps.send).toHaveBeenCalledWith(
        { to: "person", uid: "bob" },
        { title: "Hi Ann", body: "We made your list", opens: "home" },
        null,
      ),
    );
  });

  it("keeps Send away from a person with no phones", async () => {
    const deps = depsWith({
      preview: vi.fn(async (asked: PushAudience) => previewOf(asked, 0)),
    });
    open(deps, "/admin/notifications?uid=ann");
    expect(await screen.findByText("Ann")).toBeInTheDocument();
    await write("Hi", "Text");
    await waitFor(() => expect(deps.preview).toHaveBeenCalledWith({ to: "person", uid: "ann" }));
    expect(screen.getAllByText("No phones with notifications on")).not.toHaveLength(0);
    expect(screen.getByRole("button", { name: "Send…" })).toBeDisabled();
  });

  it("takes a person from a pasted profile link", async () => {
    const deps = depsWith();
    open(deps);
    await userEvent.click(within(audience()).getByRole("radio", { name: "One person" }));
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Find a person" }),
      "https://tieryourlife.com/u/bob",
    );
    expect(await screen.findByText("3 phones")).toBeInTheDocument();
    expect(deps.people).toHaveBeenCalledWith({ uid: "bob" });
  });

  it("opens with the person a Send a notification link names", async () => {
    const deps = depsWith();
    open(deps, "/admin/notifications?uid=bob");
    expect(within(audience()).getByRole("radio", { name: "One person" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(await screen.findByText("Bob")).toBeInTheDocument();
    expect(deps.people).toHaveBeenCalledWith({ uid: "bob" });
    expect(await screen.findByText("Goes to about 3 phones")).toBeInTheDocument();
  });

  it("counts everybody of one language, sends to me first, then asks before everybody", async () => {
    const deps = depsWith();
    open(deps);
    await userEvent.click(within(audience()).getByRole("radio", { name: "Everyone on Android" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Language" }), "uk");
    await waitFor(() =>
      expect(deps.preview).toHaveBeenLastCalledWith({ to: "everyone", lang: "uk" }),
    );
    expect(await screen.findByText("Goes to about 1,200 phones")).toBeInTheDocument();
    await write("Новини", "Нові списки");

    await userEvent.click(screen.getByRole("button", { name: "Send to me first" }));
    await waitFor(() =>
      expect(deps.send).toHaveBeenCalledWith(
        { to: "me" },
        { title: "Новини", body: "Нові списки", opens: "home" },
        null,
      ),
    );
    // The words stay for the real sending.
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Новини");

    await userEvent.click(screen.getByRole("button", { name: "Send…" }));
    let dialog = screen.getByRole("dialog", { name: "Send to 1,200 phones?" });
    expect(dialog).toHaveTextContent("It can’t be taken back.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(deps.send).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "Send…" }));
    dialog = screen.getByRole("dialog", { name: "Send to 1,200 phones?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(deps.send).toHaveBeenLastCalledWith(
        { to: "everyone", lang: "uk" },
        { title: "Новини", body: "Нові списки", opens: "home" },
        "prev-1",
      ),
    );
    // A sending to everybody uses its count up: counted again (Me, all languages, uk, uk again).
    await waitFor(() => expect(deps.preview).toHaveBeenCalledTimes(4));
  });

  it("says plainly that sending is not switched on yet", async () => {
    const deps = depsWith({
      send: vi.fn(async () => {
        throw new ApiFailure({ kind: "pushNotAllowed" });
      }),
    });
    open(deps);
    await screen.findByText("Goes to about 2 phones");
    await write("Test", "Test");
    await userEvent.click(screen.getByRole("button", { name: "Send…" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Sending isn’t switched on yet. Nothing was sent.",
    );
    // Nothing went: the words stay.
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Test");
  });

  it("says when the next one to everybody may go, and holds Send until then", async () => {
    const deps = depsWith({
      preview: vi.fn(async (asked: PushAudience) =>
        previewOf(asked, 1200, { nextAllowedAtMs: NOW + 3_600_000 }),
      ),
    });
    open(deps);
    await userEvent.click(within(audience()).getByRole("radio", { name: "Everyone on Android" }));
    expect(await screen.findByText(/The next one can go/)).toBeInTheDocument();
    await write("Hi", "There");
    expect(screen.getByRole("button", { name: "Send…" })).toBeDisabled();
  });

  it("needs a list to open a list", async () => {
    const deps = depsWith({
      lists: {
        find: vi.fn(async () => [{ id: "L1", title: "GTA cars", coverImageUrl: null }]),
        byId: vi.fn(),
      },
    });
    open(deps);
    await screen.findByText("Goes to about 2 phones");
    await write("Made", "Your list");
    await userEvent.click(screen.getByRole("radio", { name: "A list" }));
    expect(screen.getByRole("button", { name: "Send…" })).toBeDisabled();
    await userEvent.type(screen.getByRole("searchbox", { name: "List" }), "gta");
    await userEvent.click(
      within(await screen.findByRole("list", { name: "Find a list" })).getByRole("button", {
        name: "GTA cars",
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Send…" }));
    await waitFor(() =>
      expect(deps.send).toHaveBeenCalledWith(
        { to: "me" },
        { title: "Made", body: "Your list", opens: "list", listId: "L1" },
        null,
      ),
    );
  });

  it("lists the last sendings: when, to whom, what and how many", async () => {
    const at = Date.UTC(2026, 11, 10, 9, 30);
    const deps = depsWith({
      history: vi.fn(async (): Promise<PushSend[]> => [
        { id: "1", atMs: at, type: "personal", to: "me", title: "Mine", devices: 1, sent: 1 },
        {
          id: "2",
          atMs: at,
          type: "personal",
          to: "person",
          toUid: "bob",
          toName: "Bob",
          title: "For Bob",
          devices: 3,
          sent: 3,
        },
        {
          id: "3",
          atMs: at,
          type: "news",
          to: "everyone",
          lang: "de",
          title: "Neu",
          devices: 40,
          sent: 38,
        },
        {
          id: "4",
          atMs: at,
          type: "search-ready",
          to: "searchers",
          title: null,
          people: 5,
          devices: 4,
          sent: 4,
        },
      ]),
    });
    open(deps);
    const history = await screen.findByRole("region", { name: "Sent before" });
    const rows = await within(history).findAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^Mine.* · Me · Sent to 1 phone$/),
      expect.stringMatching(/^For Bob.* · Bob · Sent to 3 phones$/),
      expect.stringMatching(/^Neu.* · Everyone · Deutsch · Sent to 38 phones$/),
      expect.stringMatching(
        /^In each phone’s own language.* · 5 people who searched · Sent to 4 phones$/,
      ),
    ]);
  });

  it("says when nothing was sent yet", async () => {
    open(depsWith());
    expect(await screen.findByText("Nothing sent yet.")).toBeInTheDocument();
  });
});

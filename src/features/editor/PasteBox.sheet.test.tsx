import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GUEST, SessionContext } from "../../app/session";
import type { Account } from "../../lib/account";
import type { LinkedPicture } from "../../lib/linkPictures";
import { SheetNamesContext, type SheetNames } from "../tierboard/sheetNames";
import { AddCardBox, type LinkKeep, type Upload } from "./AddCardBox";
import { LIMITS, type EditorAction, type EditorItem } from "./model";
import type { FindPictures } from "./usePictures";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const FOURTEEN = Array.from({ length: 14 }, (_, n) => `Film ${n + 1}`);
const ME: Account = { kind: "signedIn", uid: "u1", displayName: null, photoUrl: null };
const added: { title: string; imageUrl: string | null }[] = [];
const closed = vi.fn();
const find = vi.fn<FindPictures>(async ({ q }) => ({
  items: [
    {
      id: `tmdb:${q}`,
      title: q,
      subtitle: null,
      imageUrl: `https://img.test/${q}.jpg`,
      thumbUrl: null,
      source: "tmdb",
      kind: "movie",
      credit: null,
      attribution: null,
    },
  ],
  hasMore: false,
  notices: [],
  rest: false,
}));

/** The phone's window with its top button, as RankingBoard draws it. */
function Sheet({ start, link, guest }: { start: EditorItem[]; link?: LinkKeep; guest: boolean }) {
  const [names, setNames] = useState<SheetNames | null>(null);
  return (
    <SessionContext.Provider
      value={{
        account: guest ? GUEST : ME,
        signIn: async () => ({ kind: "failed", code: "test" }),
        signOut: async () => undefined,
        refresh: () => undefined,
      }}
    >
      <button
        type="button"
        disabled={names?.busy === true}
        onClick={() => (names === null ? closed() : names.add(closed))}
      >
        {names === null ? "Top: Done" : `Top: ${names.count}`}
      </button>
      <SheetNamesContext.Provider value={setNames}>
        <AddCardBox
          inSheet
          items={start}
          category="film_tv"
          find={find}
          {...(link === undefined ? {} : { link })}
          upload={vi.fn<Upload>()}
          dispatch={(action) => {
            const { title, imageUrl } = action as Extract<EditorAction, { type: "addItem" }>;
            added.push({ title, imageUrl });
          }}
        />
      </SheetNamesContext.Provider>
    </SessionContext.Provider>
  );
}

function setup({
  start = [],
  link,
  guest = false,
}: { start?: EditorItem[]; link?: LinkKeep; guest?: boolean } = {}) {
  render(<Sheet start={start} guest={guest} {...(link === undefined ? {} : { link })} />);
  fireEvent.click(screen.getByRole("button", { name: "Paste a list of names" }));
}
const names = () => screen.getByRole("textbox", { name: "Paste a list" });
const write = (text: string) => fireEvent.change(names(), { target: { value: text } });
const top = () => screen.getByRole("button", { name: /^Top/ });

beforeEach(() => {
  added.length = 0;
  closed.mockClear();
  find.mockClear();
});

describe("the phone window's top button while names are pasted", () => {
  it("adds the names at once, by the paste's own rules, and closes", () => {
    setup();
    expect(top()).toHaveTextContent("Top: Done");
    write(["1. Film 1", "", ...FOURTEEN, "film 3", "Dune (2021)"].join("\n"));
    expect(top()).toHaveTextContent("Top: 15");
    fireEvent.click(top());
    expect(added).toEqual([...FOURTEEN, "Dune"].map((title) => ({ title, imageUrl: null })));
    expect(find).not.toHaveBeenCalled();
    expect(closed).toHaveBeenCalledTimes(1);
    // The box is empty again, and Done is Done.
    expect(screen.queryByRole("textbox", { name: "Paste a list" })).toBeNull();
    expect(top()).toHaveTextContent("Top: Done");
  });

  it("is Done again once the names are taken out", () => {
    setup();
    write("Film 1");
    expect(top()).toHaveTextContent("Top: 1");
    write("  \n ");
    expect(top()).toHaveTextContent("Top: Done");
    fireEvent.click(top());
    expect(closed).toHaveBeenCalledTimes(1);
    expect(added).toEqual([]);
  });

  it("adds none past the list's limit, says so, and keeps the names", () => {
    setup({
      start: Array.from({ length: LIMITS.items - 13 }, (_, n) => ({
        key: `k${n}`,
        title: `Card ${n}`,
        imageUrl: null,
        pictureId: null,
      })),
    });
    write(FOURTEEN.join("\n"));
    expect(top()).toHaveTextContent("Top: 14");
    fireEvent.click(top());
    expect(screen.getByRole("alert")).toHaveTextContent("At most 2000 cards.");
    expect(names()).toHaveValue(FOURTEEN.join("\n"));
    expect(added).toEqual([]);
    expect(closed).not.toHaveBeenCalled();
    // One name fewer fits, and the warning goes with the change.
    write(FOURTEEN.slice(1).join("\n"));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(top());
    expect(added).toHaveLength(13);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("adds the names with the pictures found once they are being checked", async () => {
    setup();
    write("Film 1\nFilm 2");
    fireEvent.click(screen.getByRole("button", { name: "Find pictures for 2 names" }));
    await screen.findByRole("heading", { name: "Check the pictures" });
    expect(top()).toHaveTextContent("Top: 2");
    fireEvent.click(top());
    expect(added).toEqual([
      { title: "Film 1", imageUrl: "https://img.test/Film 1.jpg" },
      { title: "Film 2", imageUrl: "https://img.test/Film 2.jpg" },
    ]);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("keeps a line's own picture, waiting for it, and stays open to say which did not come", async () => {
    let keep: (picture: LinkedPicture) => void = () => undefined;
    const link = vi.fn<LinkKeep>(({ url }) =>
      url.endsWith("good.jpg")
        ? new Promise((resolve) => (keep = resolve))
        : Promise.reject(new Error("gone")),
    );
    setup({ link });
    write("Plain\nGood https://a.test/good.jpg\nBad https://a.test/bad.jpg");
    fireEvent.click(top());
    expect(top()).toBeDisabled();
    expect(added).toEqual([]);
    await act(async () =>
      keep({
        imageUrl: "https://ours.test/good.jpg",
        pictureId: "p1",
        attribution: null,
        credit: null,
        quota: null,
      }),
    );
    await waitFor(() => expect(added).toHaveLength(3));
    expect(added).toEqual([
      { title: "Plain", imageUrl: null },
      { title: "Good", imageUrl: "https://ours.test/good.jpg" },
      { title: "Bad", imageUrl: null },
    ]);
    expect(find).not.toHaveBeenCalled();
    expect(closed).not.toHaveBeenCalled();
    expect(document.querySelector(".cards__paste-missing-name")).toHaveTextContent("Bad");
    expect(top()).toHaveTextContent("Top: Done");
    expect(top()).toBeEnabled();
  });

  it("tells a guest that a line's own picture waits for the sign-in", () => {
    setup({ guest: true });
    write("Good https://a.test/good.jpg");
    fireEvent.click(top());
    expect(added).toEqual([{ title: "Good", imageUrl: null }]);
    expect(closed).not.toHaveBeenCalled();
    expect(document.querySelector(".cards__paste-missing-name")).toHaveTextContent("Good");
  });
});

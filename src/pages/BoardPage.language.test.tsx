import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import type { PublishedList } from "../api/types";
import { boardFromList } from "../features/boards/publish";
import { boardsRepository } from "../features/boards/repository";
import { listIn, readerSpeaks } from "../lib/translated";
import { memoryStore } from "../lib/storage";
import { BoardPage } from "./BoardPage";
import { BoardsPage } from "./BoardsPage";

const mocks = vi.hoisted(() => ({ loadStarterList: vi.fn() }));
vi.mock("../lib/api", async () => ({
  ...(await import("../test/apiMock")).apiStubs(),
  ...mocks,
}));

const list = {
  id: "dogs",
  title: "Dog breeds",
  names: { uk: "Породи собак" },
  authorUid: "a",
  authorName: "TierYourLife",
  authorPhotoUrl: null,
  category: "animals",
  itemCount: 2,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 10,
  takeCount: 0,
  tiers: [{ label: "Fine", caption: null, colorLight: "#aa0000", colorDark: "#aa0000" }],
  items: [
    { title: "Husky", imageUrl: null, credit: null, tierIndex: null },
    { title: "Pug", imageUrl: null, credit: null, tierIndex: null },
  ],
  translations: { uk: { Husky: "Хаскі", Pug: "Мопс", Fine: "Нормально" } },
} as unknown as PublishedList;

let repository: ReturnType<typeof boardsRepository>;
const share = vi.fn(() => Promise.resolve());
let uid: string;
const open = (path: string) => {
  const router = createMemoryRouter(
    [
      { path: "/b", element: <BoardsPage repository={repository} fewLists={0} /> },
      { path: "/b/:uid", element: <BoardPage repository={repository} share={share} /> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
};

beforeEach(() => {
  localStorage.clear();
  mocks.loadStarterList.mockReset().mockResolvedValue(list);
  repository = boardsRepository(memoryStore());
  let n = 0;
  // Saved while the site spoke Ukrainian; read in English.
  const board = boardFromList(listIn(list, "uk"), [[0]], 100, () => `u${n++}`);
  uid = board.uid;
  repository.save(board);
});

it("reads a copy saved in another language in one's own, and keeps what was saved", async () => {
  const before = repository.get(uid);
  open(`/b/${uid}`);
  await screen.findByRole("heading", { level: 1, name: "Dog breeds" });
  expect(screen.getByRole("list", { name: "Fine" })).toBeInTheDocument();
  expect(screen.getAllByText("Husky").length).toBeGreaterThan(0);
  expect(document.body.textContent).not.toMatch(/Хаскі|Мопс|Нормально|Породи/);
  // The name on screen is the one offered to edit; left as it is, nothing is written.
  await userEvent.click(screen.getByRole("button", { name: "Edit list name" }));
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Dog breeds");
  await userEvent.keyboard("{Enter}");
  expect(repository.get(uid)).toBe(before);
});

it("keeps the author's words in a copy for a reader of their language", async () => {
  readerSpeaks("fa");
  mocks.loadStarterList.mockResolvedValue({
    ...list,
    names: { en: "Dogs in English" },
    translations: { en: { Husky: "Husky (en)", Pug: "Pug (en)", Fine: "Good" } },
    language: "fa",
  });
  let n = 0;
  const board = boardFromList(list, [[0]], 100, () => `own${n++}`);
  repository.save(board);
  open(`/b/${board.uid}`);
  await screen.findByRole("heading", { level: 1, name: "Dog breeds" });
  await waitFor(() => expect(mocks.loadStarterList).toHaveBeenCalled());
  expect(screen.getByRole("list", { name: "Fine" })).toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/in English|\(en\)/);
  readerSpeaks(null);
});

it("keeps a name the person gives", async () => {
  open(`/b/${uid}`);
  await screen.findByRole("heading", { level: 1, name: "Dog breeds" });
  await userEvent.click(screen.getByRole("button", { name: "Edit list name" }));
  await userEvent.keyboard("My dogs{Enter}");
  await screen.findByRole("heading", { level: 1, name: "My dogs" });
  expect(repository.get(uid)?.title).toBe("My dogs");
  expect(repository.get(uid)?.items.map((item) => item.title)).toEqual(["Хаскі", "Мопс"]);
});

it("shows the copy as saved when its list is gone, and as last read once it was", async () => {
  mocks.loadStarterList.mockRejectedValue(new Error("gone"));
  open(`/b/${uid}`);
  await screen.findByRole("heading", { level: 1, name: "Породи собак" });
  expect(screen.queryByRole("alert")).toBeNull();
});

it("finds it in Your lists by the name it is read by", async () => {
  const router = open(`/b/${uid}`);
  await screen.findByRole("heading", { level: 1, name: "Dog breeds" });
  await router.navigate("/b");
  await screen.findByRole("link", { name: /^Open Dog breeds/ });
  await userEvent.type(screen.getByRole("searchbox"), "dog");
  await waitFor(() => expect(screen.getByRole("link", { name: /^Open Dog breeds/ })).toBeVisible());
  await userEvent.clear(screen.getByRole("searchbox"));
  await userEvent.type(screen.getByRole("searchbox"), "породи");
  await waitFor(() => expect(screen.queryByRole("link", { name: /^Open Dog/ })).toBeNull());
});

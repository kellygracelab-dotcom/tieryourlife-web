import { act, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishedList } from "../api/types";
import { routes } from "../app/routes";
import { forgetListEndsForTests } from "../lib/listEnd";
import { PRELOAD_ID, resetPreloadForTests } from "../lib/preload";
import { loadStrings } from "../strings";

const mocks = vi.hoisted(() => ({ loadList: vi.fn<(id: string) => Promise<PublishedList>>() }));
vi.mock("../lib/api", async () => ({
  ...(await import("../test/apiMock")).apiStubs(),
  loadList: mocks.loadList,
}));

const house: PublishedList = {
  id: "soups",
  title: "Soups",
  authorUid: "tyl-editorial",
  authorName: "TierYourLife",
  authorPhotoUrl: null,
  category: "food",
  itemCount: 1,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 0,
  takeCount: 0,
  tiers: [{ label: "S", caption: "", colorLight: "#b03a32", colorDark: "#f1948c" }],
  items: [{ title: "Borscht", imageUrl: null, tierIndex: 0 }],
};
const like = (count: number) =>
  Array.from({ length: count }, (_, at) => ({
    ...house,
    id: `like${at}`,
    title: `Like ${at}`,
    names: { uk: `Схожий ${at}` },
  }));

const asked = vi.fn<typeof fetch>();
const answers = (body: unknown, status = 200) =>
  asked.mockImplementation(async () => new Response(JSON.stringify(body), { status }));
const similarAsked = () =>
  asked.mock.calls.map(([url]) => String(url)).filter((url) => url.includes("/api/similar/"));

const open = (id = "soups") => {
  const router = createMemoryRouter(routes, { initialEntries: [`/l/${id}`] });
  render(<RouterProvider router={router} />);
  return router;
};

beforeEach(() => {
  localStorage.clear();
  forgetListEndsForTests();
  resetPreloadForTests();
  asked.mockReset();
  vi.stubGlobal("fetch", asked);
  mocks.loadList.mockResolvedValue(house);
});

afterEach(async () => {
  document.getElementById(PRELOAD_ID)?.remove();
  vi.unstubAllGlobals();
  await loadStrings("en");
});

describe("under a house list's board", () => {
  it("stand a few words about it and lists like it, asked for once in the visit", async () => {
    answers({ locale: "en", text: "Hot and cold.", lists: like(8) });
    const router = open();
    const block = await screen.findByTestId("list-end");
    expect(within(block).getByText("Hot and cold.")).toBeInTheDocument();
    const lists = within(block).getByRole("region", { name: "Similar lists" });
    // Nothing is laid out here: two columns, six lists.
    expect(within(lists).getAllByRole("listitem")).toHaveLength(6);
    expect(within(lists).getByRole("link", { name: "Like 0" })).toHaveAttribute("href", "/l/like0");
    expect(similarAsked()).toEqual(["/api/similar/soups?hl=en"]);
    await router.navigate("/about");
    await waitFor(() => expect(screen.queryByTestId("list-end")).toBeNull());
    await router.navigate(-1);
    expect(await screen.findByTestId("list-end")).toBeInTheDocument();
    expect(similarAsked()).toHaveLength(1);
  });

  it("come with the page, and only in the language it came in", async () => {
    answers({ locale: "uk", text: null, lists: like(4) });
    const script = document.createElement("script");
    script.id = PRELOAD_ID;
    script.type = "application/json";
    script.textContent = JSON.stringify({
      kind: "list",
      list: house,
      end: { locale: "en", text: "From the page.", lists: like(2) },
    });
    document.head.append(script);
    open();
    expect(await screen.findByText("From the page.")).toBeInTheDocument();
    expect(similarAsked()).toEqual([]);
  });

  it("are asked for in the reader's language when the page came in another", async () => {
    await loadStrings("uk");
    answers({ locale: "uk", text: null, lists: like(4) });
    open();
    const block = await screen.findByTestId("list-end");
    expect(within(block).getByRole("heading", { name: "Схожі списки" })).toBeInTheDocument();
    expect(within(block).getByText("Схожий 0")).toBeInTheDocument();
    expect(similarAsked()).toEqual(["/api/similar/soups?hl=uk"]);
  });

  it("is no heading without a whole row, and nothing when there is no answer", async () => {
    answers({ locale: "en", text: "Hot and cold.", lists: like(1) });
    open();
    const block = await screen.findByTestId("list-end");
    expect(within(block).queryByRole("heading")).toBeNull();
    expect(within(block).queryAllByRole("listitem")).toHaveLength(0);
  });

  it("is asked for once its place is a screen away, not when the list opens", async () => {
    let told: (near: boolean) => void = () => undefined;
    let margin: string | undefined;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          if (options?.rootMargin !== "0px 0px 100% 0px") return;
          margin = options.rootMargin;
          told = (isIntersecting) =>
            callback([{ isIntersecting } as IntersectionObserverEntry], this as never);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    answers({ locale: "en", text: "Hot and cold.", lists: like(4) });
    open();
    expect(await screen.findByRole("heading", { level: 1, name: "Soups" })).toBeInTheDocument();
    await waitFor(() => expect(margin).toBeDefined());
    act(() => told(false));
    expect(similarAsked()).toEqual([]);
    act(() => told(true));
    expect(await screen.findByText("Hot and cold.")).toBeInTheDocument();
    expect(similarAsked()).toHaveLength(1);
  });

  it("is not there when the function says no", async () => {
    answers({ code: "NOT_FOUND" }, 404);
    open();
    expect(await screen.findByRole("heading", { level: 1, name: "Soups" })).toBeInTheDocument();
    await waitFor(() => expect(similarAsked()).toHaveLength(1));
    expect(screen.queryByTestId("list-end")).toBeNull();
  });

  it("is not under a person's list, nor asked for", async () => {
    answers({ locale: "en", text: "No.", lists: like(4) });
    mocks.loadList.mockResolvedValue({ ...house, authorUid: "u1", authorName: "Ann" });
    open();
    expect(await screen.findByRole("heading", { level: 1, name: "Soups" })).toBeInTheDocument();
    expect(similarAsked()).toEqual([]);
    expect(screen.queryByTestId("list-end")).toBeNull();
  });
});

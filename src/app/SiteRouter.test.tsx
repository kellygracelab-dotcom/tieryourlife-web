import { act, render, screen } from "@testing-library/react";
import { lazy, Suspense } from "react";
import { createMemoryRouter, Link, Outlet } from "react-router";
import { describe, expect, it } from "vitest";
import { SiteRouter } from "./SiteRouter";

// A page whose piece never comes: what a page too busy to finish was to the router.
const Never = lazy(() => new Promise<never>(() => undefined));

const routes = [
  {
    path: "/",
    element: (
      <Suspense fallback={<p>Opening</p>}>
        <Outlet />
      </Suspense>
    ),
    children: [
      { index: true, element: <h1>Home</h1> },
      { path: "stuck", element: <Never /> },
      { path: "b", element: <h1>Your lists</h1> },
    ],
  },
];

describe("SiteRouter", () => {
  it("never lets a page that does not finish keep the next move and Back from being drawn", async () => {
    const router = createMemoryRouter(routes);
    render(<SiteRouter router={router} />);
    expect(screen.getByRole("heading", { name: "Home" })).toBeTruthy();

    await act(() => router.navigate("/stuck"));
    // Its placeholder, not the page left behind as though nothing happened.
    expect(screen.getByText("Opening")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Home" })).toBeNull();

    await act(() => router.navigate("/b"));
    expect(screen.getByRole("heading", { name: "Your lists" })).toBeTruthy();
    await act(() => router.navigate(-1));
    expect(screen.getByText("Opening")).toBeTruthy();
    await act(() => router.navigate(-1));
    expect(screen.getByRole("heading", { name: "Home" })).toBeTruthy();
  });

  it("draws a link's page", async () => {
    const router = createMemoryRouter([
      { path: "/", element: <Link to="/b">Your lists</Link> },
      { path: "/b", element: <h1>Your lists</h1> },
    ]);
    render(<SiteRouter router={router} />);
    await act(async () => screen.getByRole("link", { name: "Your lists" }).click());
    expect(screen.getByRole("heading", { name: "Your lists" })).toBeTruthy();
  });
});

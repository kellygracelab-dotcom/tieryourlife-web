import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { playUrl } from "../../lib/links";
import { memoryStore } from "../../lib/storage";
import { appStripOn, AppStrip, HIDE_FOR_MS } from "./AppStrip";

const PIXEL =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const COMPUTER =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

const NOW = Date.UTC(2026, 11, 25);
const PAGES: [string, boolean][] = [
  ["/", true],
  ["/l/a1", true],
  ["/r/abc", true],
  ["/following", false],
  ["/b", false],
  ["/b/mine", false],
  ["/b/new", false],
  ["/s/films", false],
  ["/search", false],
  ["/u/a1", false],
  ["/settings", false],
  ["/about", false],
  ["/l/", false],
];

describe("AppStrip", () => {
  beforeEach(() => void vi.spyOn(navigator, "userAgent", "get").mockReturnValue(PIXEL));
  afterEach(() => void vi.restoreAllMocks());

  it("leads to Google Play from its own place, name and button one link", () => {
    render(<AppStrip pathname="/" store={memoryStore()} />);
    const strip = screen.getByRole("complementary", { name: "TierYourLife for Android" });
    const link = screen.getByRole("link", { name: "TierYourLife for Android Google Play" });
    expect(strip).toContainElement(link);
    expect(link).toHaveAttribute("href", playUrl("strip"));
    expect(link.getAttribute("href")).toContain("utm_medium%3Dstrip");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener");
  });

  it.each(PAGES)("on %s is shown: %s", (pathname, shown) => {
    render(<AppStrip pathname={pathname} store={memoryStore()} />);
    expect(screen.queryAllByRole("complementary")).toHaveLength(shown ? 1 : 0);
  });

  it.each([IPHONE, COMPUTER])("is not shown away from Android: %s", (agent) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent);
    const { container } = render(<AppStrip pathname="/" store={memoryStore()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("goes for 90 days when closed, on every page, and comes back after", async () => {
    const store = memoryStore();
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    const { rerender } = render(<AppStrip pathname="/" store={store} />);
    await userEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("complementary")).toBeNull();
    // The key of the card it took the place of: closed there is closed here.
    expect(store.read("tyl.appCard.hiddenUntil")).toBe(String(NOW + HIDE_FOR_MS));
    rerender(<AppStrip pathname="/l/a1" store={store} />);
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(appStripOn("/", store, NOW + HIDE_FOR_MS - 1)).toBe(false);
    expect(appStripOn("/", store, NOW + HIDE_FOR_MS)).toBe(true);
  });

  it("hands the focus to what follows once closed, not to the page", async () => {
    render(
      <>
        <AppStrip pathname="/" store={memoryStore()} />
        <button type="button">Next</button>
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.getByRole("button", { name: "Next" })).toHaveFocus();
  });
});

import { render, screen } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { playUrl } from "../lib/links";
import { strings } from "../strings";
import { AboutPage } from "./AboutPage";

describe("AboutPage", () => {
  it("leads to the Android app, and tells a computer to install it from there", () => {
    render(<AboutPage />);
    const app = screen.getByRole("link", { name: "Get it on Google Play" });
    expect(app).toHaveAttribute("href", playUrl("about"));
    expect(app).toHaveAttribute("target", "_blank");
    expect(screen.getByText(strings.android.aboutComputer)).toBeInTheDocument();
    expect(screen.queryByText(strings.android.aboutTesting)).toBeNull();
  });

  it("describes the app on an iPhone too, with no way to get it", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS)");
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    render(<AboutPage />);
    expect(screen.getByText(strings.android.aboutBody)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Get it on Google Play" })).toBeNull();
    expect(screen.queryByText(strings.android.aboutComputer)).toBeNull();
  });

  it("marks TMDB's sentence as English, read left to right whatever the page's language", () => {
    render(<AboutPage />);
    const notice = screen.getByText(strings.about.tmdb);
    expect(notice).toHaveAttribute("lang", "en");
    expect(notice).toHaveAttribute("dir", "ltr");
  });

  it("credits IGDB for games, IGDB.com a link to its site", () => {
    render(<AboutPage />);
    const igdb = screen.getByRole("link", { name: "IGDB.com" });
    expect(igdb).toHaveAttribute("href", "https://www.igdb.com");
    expect(igdb).toHaveAttribute("rel", "noopener");
    expect(igdb.parentElement).toHaveTextContent("Games metadata is powered by IGDB.com");
    expect(igdb.parentElement).toHaveAttribute("lang", "en");
  });
});

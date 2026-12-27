import { afterEach, describe, expect, it } from "vitest";
import shell from "../../index.html?raw";
import { LOCALES } from "./locale";
import { homeAddress, homeWords, pageHead, SITE_DESCRIPTION } from "./pageHead";

/** A page's head as the server writes it for a list opened by its link (functions/src/og.ts). */
const LIST_HEAD = `
  <meta name="description" content="25 items to rank · Music" />
  <meta name="theme-color" content="#fbf8ff" />
  <meta property="og:title" content="Eurovision winners since 2000" />
  <meta property="og:description" content="25 items to rank · Music" />
  <meta property="og:url" content="https://tieryourlife.com/l/abc12345?hl=uk" />
  <meta property="og:image" content="https://tieryourlife.com/og/l/abc12345.png?v=1.7&amp;hl=uk" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="robots" content="noindex" />
`;

const description = () =>
  document.head.querySelector<HTMLMetaElement>('meta[name="description"]')?.content;
const pageTags = () =>
  [...document.head.querySelectorAll('meta[property^="og:"], meta[name^="twitter:"]')].map(
    (tag) => tag.getAttribute("property") ?? tag.getAttribute("name"),
  );

afterEach(() => {
  document.head.innerHTML = "";
});

describe("pageHead (audit WB29)", () => {
  it("says what index.html says of every other page", () => {
    expect(shell).toContain(`content="${SITE_DESCRIPTION}"`);
  });

  it("leaves no tag of the list behind on another page, and gives them back on the list", () => {
    document.head.innerHTML = LIST_HEAD;
    const head = pageHead();
    head.show(true);
    expect(description()).toBe("25 items to rank · Music");
    expect(pageTags()).toEqual([
      "og:title",
      "og:description",
      "og:url",
      "og:image",
      "twitter:card",
    ]);

    head.show(false);
    expect(description()).toBe(SITE_DESCRIPTION);
    expect(pageTags()).toEqual([]);
    // What is not one page's stays where it was.
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
      "noindex",
    );
    expect(document.head.querySelector('meta[name="theme-color"]')).not.toBeNull();

    head.show(true);
    expect(description()).toBe("25 items to rank · Music");
    expect(document.head.querySelector('meta[property="og:title"]')?.getAttribute("content")).toBe(
      "Eurovision winners since 2000",
    );
    expect(pageTags()).toHaveLength(5);
    // Never twice, however often the app comes back.
    head.show(true);
    expect(pageTags()).toHaveLength(5);
  });

  it("gives the front page its own words in the reader's language, and its address", () => {
    document.head.innerHTML =
      `<meta name="description" content="English" />` +
      `<link rel="canonical" href="https://tieryourlife.com/uk" />` +
      `<link rel="alternate" hreflang="en" href="https://tieryourlife.com/" />` +
      `<script type="application/ld+json">{}</script>`;
    const head = pageHead();
    head.show(true, { locale: "uk", pathname: "/uk" });
    expect(description()).toBe(homeWords("uk").description);
    const canonical = () => document.head.querySelectorAll<HTMLLinkElement>("link[rel=canonical]");
    expect([...canonical()].map((one) => one.href)).toEqual(["https://tieryourlife.com/uk"]);
    expect(document.head.querySelectorAll("[hreflang], script")).toHaveLength(2);
    head.show(false);
    expect(canonical()).toHaveLength(0);
    expect(document.head.querySelectorAll("[hreflang], script")).toHaveLength(0);
  });

  it("names one address a language for the front page", () => {
    for (const path of ["/", "/en", "/xx", "/toString", "/UK"]) {
      expect(homeAddress(path)).toBe("https://tieryourlife.com/");
    }
    expect(homeAddress("/pt-BR")).toBe("https://tieryourlife.com/pt-BR");
    for (const locale of LOCALES) expect(homeWords(locale).title).not.toBe("");
  });

  it("keeps the site's own head on a page that came without a list's", () => {
    document.head.innerHTML = `<meta name="description" content="${SITE_DESCRIPTION}" />`;
    const head = pageHead();
    head.show(true);
    head.show(false);
    expect(description()).toBe(SITE_DESCRIPTION);
    expect(pageTags()).toEqual([]);
  });
});

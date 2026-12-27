import { beforeEach, describe, expect, it, vi } from "vitest";
import { drawLinkPicture, drawRankingPicture, forgetLinkPicturesForTests } from "./linkPicture";

const page = (image: string) =>
  new Response(`<head><meta property="og:image" content="${image}" /></head>`);
const picture = "https://tieryourlife.com/og/l/abc.png?v=17.10&amp;hl=uk";

const asking = (html: () => Response) =>
  vi.fn<typeof fetch>(async (to) => (String(to).startsWith("/og/") ? new Response("") : html()));

describe("drawLinkPicture", () => {
  beforeEach(forgetLinkPicturesForTests);

  it("asks for the page as a chat would, then for the picture it names, on this site", async () => {
    const ask = asking(() => page(picture));
    await drawLinkPicture("https://tieryourlife.com/l/abc", ask);
    expect(ask.mock.calls.map(([to]) => to)).toEqual(["/l/abc", "/og/l/abc.png?v=17.10&hl=uk"]);
    expect(ask.mock.calls[0]![1]).toMatchObject({
      credentials: "omit",
      headers: { "Accept-Language": "en" },
    });
  });

  it("asks once for presses in a row, and again a minute later: an Update has a new picture", async () => {
    const ask = asking(() => page(picture));
    let time = 0;
    const now = () => time;
    await drawLinkPicture("/l/abc", ask, now);
    time = 59_000;
    await drawLinkPicture("https://tieryourlife.com/l/abc", ask, now);
    expect(ask).toHaveBeenCalledTimes(2);
    time = 60_000;
    await drawLinkPicture("/l/abc", ask, now);
    expect(ask).toHaveBeenCalledTimes(4);
  });

  it("asks for no picture but a link's own", async () => {
    const ask = asking(() => page("https://elsewhere.test/cover.png"));
    await drawLinkPicture("/l/abc", ask);
    expect(ask).toHaveBeenCalledOnce();
  });

  it("is quiet when nothing answers", async () => {
    const gone = vi.fn<typeof fetch>(async () => new Response("", { status: 404 }));
    await expect(drawLinkPicture("/l/gone", gone)).resolves.toBeUndefined();
    expect(gone).toHaveBeenCalledOnce();
    const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline"));
    await expect(drawLinkPicture("/l/abc", offline)).resolves.toBeUndefined();
  });
});

describe("drawRankingPicture", () => {
  const asked = (ask: ReturnType<typeof asking>) => ask.mock.calls.map(([to]) => to);

  it("asks for the picture itself, in English and in the person's language, under a new address", async () => {
    const ask = asking(() => page(picture));
    await drawRankingPicture("abcdefgh", "uk", ask, 1);
    await drawRankingPicture("abcdefgh", "uk", ask, 2);
    expect(asked(ask)).toEqual([
      "/og/r/abcdefgh.png?drawn=1&hl=en",
      "/og/r/abcdefgh.png?drawn=1&hl=uk",
      "/og/r/abcdefgh.png?drawn=2&hl=en",
      "/og/r/abcdefgh.png?drawn=2&hl=uk",
    ]);
  });

  it("asks once in English", async () => {
    const ask = asking(() => page(picture));
    await drawRankingPicture("abcdefgh", "en", ask, 1);
    expect(asked(ask)).toEqual(["/og/r/abcdefgh.png?drawn=1&hl=en"]);
  });

  it("is quiet when nothing answers", async () => {
    const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline"));
    await expect(drawRankingPicture("abcdefgh", "uk", offline)).resolves.toBeUndefined();
  });
});

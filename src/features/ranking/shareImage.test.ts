import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { PublishedList, PublishedTier } from "../../api/types";
import { setStrings } from "../../strings";
import ru from "../../strings/locales/ru";
import { planShort, planWhole } from "./picturePlan";
import type { Cover, LoadCover } from "./shareCovers";
import {
  drawCover,
  drawPicture,
  layPicture,
  pictureOf,
  titleLines,
  type Paint,
  type PictureData,
  type Tile,
} from "./shareImage";

const tiers: PublishedTier[] = [
  { label: "S", caption: "best", colorLight: "#ff7043", colorDark: "#bf360c" },
  { label: "A", caption: null, colorLight: "#ffa726", colorDark: "#e65100" },
  { label: "B", caption: null, colorLight: "#000000", colorDark: "not-a-colour" },
];

const item = (n: number, imageUrl: string | null = `https://img/${n}.jpg`) => ({
  title: `Film ${n}`,
  imageUrl,
});

/** A context that writes down what it is told; a letter is half its size wide. */
function recorder() {
  const calls: string[] = [];
  const fonts = new Map<string, string>();
  const ways = new Map<string, CanvasDirection>();
  const size = () => Number(/([\d.]+)px/.exec(paint.font)?.[1] ?? 0);
  const gradient = { addColorStop: () => undefined } as unknown as CanvasGradient;
  const paint: Paint = {
    fillStyle: "",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    direction: "ltr",
    fillRect: (x, y, w, h) => void calls.push(`rect ${x},${y} ${w}x${h} ${paint.fillStyle}`),
    fillText: (text) => {
      calls.push(`text ${text}`);
      fonts.set(text, paint.font);
      ways.set(text, paint.direction);
    },
    measureText: (text) => ({ width: Array.from(text).length * size() * 0.5 }) as TextMetrics,
    beginPath: () => undefined,
    roundRect: (x, y, w, h) => void calls.push(`round ${x},${y} ${w}x${h} ${paint.fillStyle}`),
    fill: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    clip: () => undefined,
    drawImage: (_image: CanvasImageSource, ...at: number[]) =>
      void calls.push(`image ${at.join(",")}`),
    arc: () => undefined,
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
  };
  const texts = () => calls.filter((c) => c.startsWith("text ")).map((c) => c.slice(5));
  return { paint, calls, texts, fonts, ways };
}

const data: PictureData = {
  title: "Oscar films 2025",
  author: "Mia",
  mine: false,
  tiers,
  items: [item(0), item(1, null), item(2)],
  rows: [[0, 1], [], [2]],
  address: "tieryourlife.com/l/L1",
  names: true,
};

const words = (over: Partial<PictureData> = {}, kind: "whole" | "short" = "whole") => {
  const on = recorder();
  layPicture(on.paint, { ...data, ...over }, kind).draw();
  return on;
};

afterEach(() => vi.unstubAllGlobals());

describe("pictureOf", () => {
  const list = {
    id: "L1",
    title: "Films",
    authorName: "Mia",
    tiers,
    items: [item(0)],
  } as PublishedList;
  const site = "https://tieryourlife.com";

  it("names the author and the address of a list that has one", () => {
    const of = { list, rows: [[0]], address: `${site}/l/L1`, mine: false };
    expect(pictureOf(of)).toMatchObject({
      author: "Mia",
      address: "tieryourlife.com/l/L1",
      // A row for every tier, whether the ranking has one or not.
      rows: [[0], [], []],
      names: true,
    });
  });

  it("leads to the site alone from a list that is not out, and from one's own rows on somebody's", () => {
    const shared = { list, rows: [[0]], mine: false };
    expect(pictureOf({ ...shared, address: site })).toMatchObject({ author: null, address: null });
    expect(pictureOf({ ...shared, address: `${site}/l/L1`, mine: true })).toMatchObject({
      author: null,
      address: null,
      mine: true,
    });
    // Nobody types a ranking's code off a picture.
    expect(pictureOf({ ...shared, address: `${site}/r/abcdefgh` }).address).toBeNull();
  });

  it("names nobody where the author gave no name", () => {
    const unnamed = { ...list, authorName: "" };
    const of = { list: unnamed, rows: [], address: `${site}/l/L1`, mine: false };
    expect(pictureOf(of).author).toBeNull();
  });
});

describe("the whole list's picture", () => {
  it("has a place for every card, each inside the picture and over no other", () => {
    const rows = [13, 29, 34, 19, 12].map((cards, tier, all) =>
      Array.from({ length: cards }, (_, at) => all.slice(0, tier).reduce((a, b) => a + b, 0) + at),
    );
    const five = rows.map((_, at) => ({ ...tiers[0]!, label: `T${at}` }));
    const items = Array.from({ length: 107 }, (_, n) => item(n));
    const { paint } = recorder();
    const laid = layPicture(paint, { ...data, tiers: five, items, rows }, "whole");
    expect(laid.height).toBe(planWhole([13, 29, 34, 19, 12], 1)!.height);
    expect(laid.tiles.map((tile) => tile.item)).toEqual(items.map((_, n) => n));
    for (const [at, one] of laid.tiles.entries()) {
      expect(one.x + one.width).toBeLessThanOrEqual(1080 - 44);
      expect(one.y + one.height).toBeLessThanOrEqual(laid.height - 44 - 60);
      for (const two of laid.tiles.slice(at + 1)) {
        const apart =
          one.x + one.width <= two.x ||
          two.x + two.width <= one.x ||
          one.y + one.height <= two.y ||
          two.y + two.height <= one.y;
        expect(apart).toBe(true);
      }
    }
  });

  it("says the name, whose it is and how many cards are ranked, every tier, and the address", () => {
    const { texts, fonts, calls } = words();
    expect(texts()).toEqual([
      "Oscar films 2025",
      "by ",
      "Mia",
      " · 3 cards ranked",
      "S",
      "A",
      "B",
      "TierYourLife",
      "tieryourlife.com/l/L1",
    ]);
    expect(fonts.get("Mia")).toMatch(/^700 30px /);
    expect(fonts.get("by ")).toMatch(/^400 30px /);
    // The bands in the tiers' dark colours, a plain one where it is no colour.
    const bands = calls.filter((call) => / 72x[\d.]+ /.test(call));
    expect(bands.map((call) => call.split(" ").at(-1))).toEqual(["#bf360c", "#e65100", "#2a3140"]);
  });

  it("says My ranking on one's own rows, and where to rank it", () => {
    const { texts } = words({ mine: true, author: null, address: null });
    expect(texts()).toContain("My ranking · 3 cards");
    expect(texts().at(-1)).toBe("Rank it yourself · tieryourlife.com");
  });

  it("gives an address too long for its pill up for the site's, rather than cut it", () => {
    const { texts } = words({ address: `tieryourlife.com/l/${"x".repeat(60)}` });
    expect(texts().at(-1)).toBe("Rank it yourself · tieryourlife.com");
    expect(texts().some((text) => text.includes("xxx"))).toBe(false);
  });

  it("writes Arabic from right to left, and the site's own name not", () => {
    const { ways } = words({ title: "أفضل الأفلام", author: null });
    expect(ways.get("أفضل الأفلام")).toBe("rtl");
    expect(ways.get("TierYourLife")).toBe("ltr");
  });

  it("is the short one where no whole one would fit", () => {
    const { paint } = recorder();
    const row = Array.from({ length: 5000 }, (_, n) => n);
    const items = row.map((n) => item(n));
    expect(layPicture(paint, { ...data, items, rows: [row, [], []] }, "whole").height).toBe(1350);
  });
});

describe("the short picture", () => {
  const items = Array.from({ length: 50 }, (_, n) => item(n));
  const at = (from: number, cards: number) => Array.from({ length: cards }, (_, n) => from + n);
  const rows = [at(0, 9), at(9, 1), at(10, 40)];

  it("draws the first tiers large and counts the rest on the last tile and under them", () => {
    const { paint, texts } = recorder();
    const laid = layPicture(paint, { ...data, items, rows }, "short");
    laid.draw();
    const plan = planShort([9, 1, 40], 1);
    expect(laid.tiles).toHaveLength(plan.rows.reduce((sum, row) => sum + row.shown, 0));
    expect(texts()).toEqual(expect.arrayContaining(["+5", "Open the list to see all 50"]));
  });

  it("says a tier with nothing in it has nothing, and how many are in one not drawn", () => {
    const { texts } = words({ items, rows: [at(0, 20), [], at(20, 30)] }, "short");
    expect(texts()).toContain("nothing here yet");
    const four = [...tiers, { ...tiers[1]!, label: "C" }];
    const many = [at(0, 12), at(12, 12), at(24, 12), at(36, 14)];
    expect(words({ items, tiers: four, rows: many }, "short").texts()).toContain("14 cards");
  });

  it("counts in the reader's language", () => {
    setStrings("ru", ru);
    onTestFinished(() => setStrings("en", null));
    expect(words({ author: null }).texts()).toContain("3 карточки в рейтинге");
  });
});

describe("titleLines", () => {
  const { paint } = recorder();

  it("sets a long name on two lines, smaller before anything is cut", () => {
    const name = "Every breakfast cereal I have eaten since I turned seven, in order";
    const set = titleLines(paint, name, 960, 58, 42);
    expect(set.size).toBeLessThan(58);
    expect(set.lines).toHaveLength(2);
    expect(set.lines.join(" ")).toBe(name);
    const cut = titleLines(paint, `${name} `.repeat(4), 960, 58, 42);
    expect(cut.size).toBe(42);
    expect(cut.lines).toHaveLength(2);
    expect(cut.lines[1]).toMatch(/…$/);
  });

  it("breaks a name with no spaces between its characters, without a hyphen in Japanese", () => {
    const wide = recorder().paint;
    wide.measureText = (text) => ({ width: Array.from(text).length * 40 }) as TextMetrics;
    const name = "これまでに食べたすべての朝食用シリアルの決定版ランキングと理由";
    const { lines } = titleLines(wide, name, 984, 54, 54);
    expect(lines).toHaveLength(2);
    expect(lines.join("")).toBe(name);
  });
});

describe("drawCover", () => {
  const tile: Tile = { item: 0, x: 10, y: 20, width: 55, height: 80, radius: 5, named: false };
  const photo = (width: number, height: number): Cover => ({
    image: {} as CanvasImageSource,
    size: { width, height },
    done: () => undefined,
  });
  /** The part of the photo drawn, and the box it went to. */
  const drawn = (cover: Cover, focus?: { x: number; y: number; zoom: number }) => {
    const { paint, calls } = recorder();
    drawCover(paint, tile, cover, focus, "Film");
    const at = calls.find((call) => call.startsWith("image "))!;
    return at.slice(6).split(",").map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
  };

  it.each([
    ["square", 1200, 1200],
    ["wide", 1600, 900],
    ["tall", 900, 2000],
    ["upright, a little wider than the tile", 600, 800],
  ])("crops a photo and never squeezes it: %s", (_name, width, height) => {
    const [sx, sy, sw, sh, x, y, w, h] = drawn(photo(width, height));
    expect([x, y, w, h]).toEqual([10, 20, 55, 80]);
    // As much larger across as down: a circle stays a circle.
    expect(w / sw).toBeCloseTo(h / sh, 6);
    expect(Math.min(sx, sy)).toBeGreaterThanOrEqual(0);
    expect(Math.min(width - sw, height - sh)).toBeCloseTo(0, 6);
    expect(sx).toBeCloseTo((width - sw) / 2, 6);
  });

  it("shows a tall one high, as the board does, and any one where its own framing says", () => {
    const [, sy, , sh] = drawn(photo(900, 2000));
    expect(sy).toBeLessThan((2000 - sh) / 2);
    const [fx, , fw, fh] = drawn(photo(1600, 900), { x: 0.9, y: 0.5, zoom: 2 });
    expect(fh).toBeCloseTo(450, 6);
    expect(fx + fw / 2).toBeCloseTo(0.9 * 1600, 6);
  });

  it("puts one cut to its tile where it is", () => {
    expect(drawn({ ...photo(1, 1), size: null })).toEqual([10, 20, 55, 80]);
  });
});

describe("drawPicture", () => {
  const canvasOf = (context: Paint | null, blob: Blob | null = new Blob(["it"])) => {
    const toBlob = vi.fn((done: BlobCallback, _type?: string, _quality?: number) => done(blob));
    const canvas = { width: 0, height: 0, getContext: () => context, toBlob };
    return { toBlob, canvas: canvas as unknown as HTMLCanvasElement };
  };
  const done = vi.fn();
  const cover: Cover = { image: {} as CanvasImageSource, size: null, done };

  it("draws the words at once and each cover as it comes, and says how far it is", async () => {
    const { paint, texts, calls } = recorder();
    const { canvas, toBlob } = canvasOf(paint);
    const steps: string[] = [];
    let answer: (one: Cover | null) => void = () => undefined;
    const load = vi.fn<LoadCover>((url) =>
      url.includes("/0.") ? Promise.resolve(cover) : new Promise((go) => (answer = go)),
    );
    const making = drawPicture(
      canvas,
      data,
      "whole",
      ({ come, all, height }) => steps.push(`${come}/${all} ${height}`),
      undefined,
      load,
    );
    await vi.waitFor(() => expect(steps).toHaveLength(2));
    expect([canvas.width, canvas.height]).toEqual([1080, 1080]);
    // A card with no picture has its name already; one on its way has a place.
    expect(texts()).toEqual(expect.arrayContaining(["Oscar films 2025", "Film 1"]));
    expect(calls.filter((call) => call.startsWith("image "))).toHaveLength(1);
    expect(done).toHaveBeenCalledTimes(1);
    expect(toBlob).not.toHaveBeenCalled();

    // One that does not come is its name as well.
    answer(null);
    const picture = await making;
    expect(texts()).toContain("Film 2");
    expect(steps).toEqual(["0/2 1080", "1/2 1080", "2/2 1080"]);
    expect(toBlob.mock.calls.map((call) => call.slice(1))).toEqual([["image/jpeg", 0.92]]);
    await picture.png();
    expect(toBlob.mock.calls[1]![1]).toBe("image/png");
  });

  it("writes the file at once where the browser puts it off", async () => {
    vi.useFakeTimers();
    try {
      const { canvas, toBlob } = canvasOf(recorder().paint);
      toBlob.mockImplementation(() => undefined);
      const toDataURL = vi.fn((type: string) => `data:${type};base64,${btoa("written")}`);
      Object.assign(canvas, { toDataURL });
      const making = drawPicture(canvas, data, "whole", undefined, undefined, async () => null);
      await vi.advanceTimersByTimeAsync(3_000);
      const { jpeg } = await making;
      expect(toDataURL).toHaveBeenCalledWith("image/jpeg", 0.92);
      expect([jpeg.type, jpeg.size]).toEqual(["image/jpeg", 7]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("makes no file once the window is gone", async () => {
    const { canvas, toBlob } = canvasOf(recorder().paint);
    const gone = new AbortController();
    const load: LoadCover = async () => {
      gone.abort();
      return null;
    };
    await expect(
      drawPicture(canvas, data, "whole", undefined, gone.signal, load),
    ).rejects.toThrow();
    expect(toBlob).not.toHaveBeenCalled();
  });

  it("fails plainly without a context or a picture", async () => {
    const none: LoadCover = async () => null;
    const draw = (canvas: HTMLCanvasElement) =>
      drawPicture(canvas, data, "whole", undefined, undefined, none);
    await expect(draw(canvasOf(null).canvas)).rejects.toThrow("no 2d context");
    await expect(draw(canvasOf(recorder().paint, null).canvas)).rejects.toThrow("no image");
  });
});

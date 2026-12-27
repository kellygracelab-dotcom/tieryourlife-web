/*
 * WB29 follow-up: Arabic previews. The site's Arabic words drawn with real
 * letters and every mark where its font puts it, and a person's Arabic,
 * Persian or Hebrew title or name in the order it is read, numbers and Latin
 * words inside it kept left to right.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { turnMarkHeights } from "../src/fontMarks";
import { languageCopies, listCard, listMeta } from "../src/pages";
import { rasterType } from "../src/pictures";
import { wordsFor } from "../src/previewWords";
import {
  MARKED_LOOK,
  RANKING_LOOK,
  SHARE_LOOK,
  shareCardOf,
  shareImagePath,
  shareImageUrl,
  shareLookOf,
  textDirection,
  type Node,
  type ShareList,
  type ShareRanking,
} from "../src/share";
import { BUNDLED_FONTS, resetAssetsForTests } from "../src/shareFonts";
import { renderShareImage, renderShareSvg, type Fetcher } from "../src/shareImage";

/** Beside lib-test/test/ when the tests run, as the renderer finds them. */
const FONTS = path.join(__dirname, "..", "..", "assets", "fonts");
const fontFile = (file: string): Buffer => readFileSync(path.join(FONTS, file));

/** The code points a font has a glyph for, from its cmap (formats 4 and 12). */
function cmapOf(font: Buffer): Set<number> {
  let cmap = -1;
  for (let i = 0; i < font.readUInt16BE(4); i++) {
    const record = 12 + 16 * i;
    if (font.toString("latin1", record, record + 4) === "cmap")
      cmap = font.readUInt32BE(record + 8);
  }
  assert.ok(cmap > 0, "no cmap");
  const points = new Set<number>();
  for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
    const record = cmap + 4 + 8 * i;
    const at = cmap + font.readUInt32BE(record + 4);
    const format = font.readUInt16BE(at);
    if (format === 4) {
      const segments = font.readUInt16BE(at + 6) / 2;
      const ends = at + 14;
      const starts = ends + 2 * segments + 2;
      const deltas = starts + 2 * segments;
      const ranges = deltas + 2 * segments;
      for (let s = 0; s < segments; s++) {
        const end = font.readUInt16BE(ends + 2 * s);
        const start = font.readUInt16BE(starts + 2 * s);
        const delta = font.readInt16BE(deltas + 2 * s);
        const range = font.readUInt16BE(ranges + 2 * s);
        for (let c = start; c <= end && c !== 0xffff; c++) {
          const indexed =
            range === 0 ? c : font.readUInt16BE(ranges + 2 * s + range + 2 * (c - start));
          if (range !== 0 && indexed === 0) continue;
          if (((indexed + delta) & 0xffff) !== 0) points.add(c);
        }
      }
    } else if (format === 12) {
      for (let g = 0; g < font.readUInt32BE(at + 12); g++) {
        const group = at + 16 + 12 * g;
        const start = font.readUInt32BE(group);
        const end = font.readUInt32BE(group + 4);
        const first = font.readUInt32BE(group + 8);
        for (let c = start; c <= end; c++) if (first + (c - start) !== 0) points.add(c);
      }
    }
  }
  return points;
}

/** Every string in the site's words for a language, however deep. */
function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value !== null && typeof value === "object") return Object.values(value).flatMap(stringsOf);
  return [];
}

const offline: Fetcher = async () => {
  throw new Error("offline");
};

/** The words of one line of a card drawn as text, left to right: those of [size] px. */
async function wordsAcross(card: ShareList | ShareRanking, size: number): Promise<string[]> {
  const svg = await renderShareSvg(card, new Map(), offline, true);
  return [...svg.matchAll(/<text x="([-\d.e]+)" y="[-\d.e]+"[^>]*font-size="(\d+)"[^>]*>([^<]*)</g)]
    .filter(([, , at, text]) => Number(at) === size && (text ?? "").trim() !== "")
    .map(([, x, , text]) => ({ x: Number(x), text: text ?? "" }))
    .sort((a, b) => a.x - b.x)
    .map((piece) => piece.text);
}

/** Every node of a card's tree. */
function nodesOf(node: Node | string): Node[] {
  if (typeof node === "string") return [];
  const children = node.props.children;
  const list = children === undefined ? [] : Array.isArray(children) ? children : [children];
  return [node, ...list.flatMap(nodesOf)];
}

/** The node whose only child is [text]. */
const nodeWith = (tree: Node, text: string): Node | undefined =>
  nodesOf(tree).find((node) => node.props.children === text);

const tiers = [
  { label: "S", caption: null, colorLight: "#b03a32" },
  { label: "A", caption: null, colorLight: "#c27c1e" },
];

const listOf = (title: string, locale = "en", authorName = "Danylo"): ShareList => ({
  kind: "list",
  title,
  editorial: true,
  authorName,
  category: "games",
  itemCount: 2,
  tiers,
  items: [
    { title: "Elden Ring", imageUrl: null },
    { title: "Hades", imageUrl: null },
  ],
  locale,
});

const arabicRanking: ShareRanking = {
  kind: "ranking",
  title: "أفضل ألعاب الفيديو",
  authorName: "أحمد",
  category: "games",
  tiers,
  items: [
    { title: "لعبة 1", imageUrl: null },
    { title: "لعبة 2", imageUrl: null },
  ],
  rows: [[0], [1]],
  locale: "ar",
};

describe("the fonts the function brings", () => {
  const regular = new Set([
    ...cmapOf(fontFile("Roboto-Regular.ttf")),
    ...cmapOf(fontFile("NotoSansArabic-Regular.ttf")),
  ]);
  const medium = new Set([
    ...cmapOf(fontFile("Roboto-Medium.ttf")),
    ...cmapOf(fontFile("NotoSansArabic-Medium.ttf")),
  ]);

  it("are the files beside the function, each with its licence", () => {
    for (const { file } of BUNDLED_FONTS) assert.ok(fontFile(file).length > 10_000, file);
    const ofl = readFileSync(path.join(FONTS, "OFL.txt"), "utf8");
    assert.match(ofl, /SIL OPEN FONT LICENSE Version 1\.1/);
    assert.match(ofl, /notofonts\/arabic/);
    assert.match(ofl, /notofonts\/hebrew/);
  });

  it("have a letter for every character of the site's Arabic words, in both weights", () => {
    const words = stringsOf(wordsFor("ar"));
    assert.ok(words.length > 30);
    // A damma, a shadda and a hamza among them: "وُضع" was drawn with a box.
    assert.ok(words.some((text) => text.includes("ُ")));
    // Numbers as Intl writes them for Arabic, whichever digits its data picks.
    const numbers = ["ar", "ar-EG", "ar-SA"].map((locale) =>
      new Intl.NumberFormat(locale).format(1234567.5),
    );
    for (const text of [...words, ...numbers, "٠١٢٣٤٥٦٧٨٩٫٬،؛؟"]) {
      for (const char of text) {
        const point = char.codePointAt(0) ?? 0;
        const hex = point.toString(16);
        assert.ok(regular.has(point), `U+${hex} of "${text}" in no regular font`);
        assert.ok(medium.has(point), `U+${hex} of "${text}" in no medium font`);
      }
    }
  });

  it("cover the Arabic letters and marks people write, Persian's and Urdu's among them, and Hebrew's", () => {
    const arabic = [
      ...Array.from({ length: 0x64a - 0x621 + 1 }, (_, i) => 0x621 + i),
      ...Array.from({ length: 0x652 - 0x64b + 1 }, (_, i) => 0x64b + i),
      0x670,
      ...[
        0x67e, 0x686, 0x698, 0x6a9, 0x6af, 0x6cc, 0x679, 0x688, 0x691, 0x6ba, 0x6be, 0x6c1, 0x6d2,
      ],
      ...Array.from({ length: 10 }, (_, i) => 0x6f0 + i),
      0x200c,
    ];
    for (const point of arabic) {
      assert.ok(regular.has(point), `U+${point.toString(16)}`);
    }
    const hebrew = new Set([
      ...cmapOf(fontFile("NotoSansHebrew-Regular.ttf")),
      ...cmapOf(fontFile("NotoSansHebrew-Medium.ttf")),
    ]);
    const letters = Array.from({ length: 0x5ea - 0x5d0 + 1 }, (_, i) => 0x5d0 + i);
    const points = Array.from({ length: 0x5bc - 0x5b0 + 1 }, (_, i) => 0x5b0 + i);
    for (const point of [...letters, ...points, 0x5c1, 0x5c2, 0x5be]) {
      assert.ok(hebrew.has(point), `U+${point.toString(16)}`);
    }
  });
});

describe("a font's mark heights, turned for satori", () => {
  it("turns every vertical placement once, and back again the second time", () => {
    for (const { file } of BUNDLED_FONTS) {
      const font = fontFile(file);
      const turned = turnMarkHeights(font);
      assert.notDeepEqual(turned, font, file);
      assert.equal(turned.length, font.length, file);
      assert.deepEqual(turnMarkHeights(turned), font, file);
    }
  });

  it("leaves what is not a font, or a font without GPOS, as it was", () => {
    const junk = Buffer.from("not a font at all");
    assert.deepEqual(turnMarkHeights(junk), junk);
    const font = fontFile("Roboto-Regular.ttf");
    // The same font with its GPOS renamed: nothing to turn.
    const none = Buffer.from(font);
    for (let i = 0; i < none.readUInt16BE(4); i++) {
      const record = 12 + 16 * i;
      if (none.toString("latin1", record, record + 4) === "GPOS")
        none.write("XPOS", record, "latin1");
    }
    assert.deepEqual(turnMarkHeights(none), none);
  });

  /** How far below the top of the picture a text's lowest outline goes. */
  async function lowest(text: string, font: Buffer): Promise<number> {
    const satori = (await import("satori")).default as unknown as (
      element: unknown,
      options: unknown,
    ) => Promise<string>;
    const svg = await satori(
      { type: "div", props: { style: { display: "flex", fontSize: 100 }, children: text } },
      {
        width: 300,
        height: 200,
        fonts: [{ name: "Noto Sans Arabic", data: font, weight: 400, style: "normal" }],
      },
    );
    const ys = [...svg.matchAll(/ d="([^"]+)"/g)].flatMap(([, d]) =>
      [...(d ?? "").matchAll(/-?[\d.]+/g)].map(Number).filter((_, i) => i % 2 === 1),
    );
    return Math.max(...ys);
  }

  // If the second check fails, satori places marks the right way now: drop fontMarks.ts.
  it("puts ي's dots under it, where satori on its own drew them inside ى", async () => {
    const font = fontFile("NotoSansArabic-Regular.ttf");
    const turned = turnMarkHeights(font);
    assert.ok((await lowest("ي", turned)) > (await lowest("ى", turned)) + 10);
    assert.ok(Math.abs((await lowest("ي", font)) - (await lowest("ى", font))) < 10);
  });
});

describe("the direction of a person's own words", () => {
  it("is that of the first letter, past digits, spaces and signs, as dir=auto takes it", () => {
    assert.equal(textDirection("أفضل ألعاب الفيديو"), "rtl");
    assert.equal(textDirection("2026: أفضل الألعاب"), "rtl");
    assert.equal(textDirection("أفضل 10 games 2026"), "rtl");
    assert.equal(textDirection("Top 10 أفضل"), "ltr");
    assert.equal(textDirection("הסרטים הטובים של 2024"), "rtl");
    assert.equal(textDirection("بهترین فیلم‌های ۱۴۰۲"), "rtl");
    assert.equal(textDirection("ܟܬܒܐ"), "rtl");
    assert.equal(textDirection("Best games of 2026"), "ltr");
    assert.equal(textDirection("Кириллица"), "ltr");
    assert.equal(textDirection("進撃の巨人"), "ltr");
    assert.equal(textDirection("‏ABC"), "rtl");
    assert.equal(textDirection(""), null);
    assert.equal(textDirection("2026 — 10!"), null);
  });

  it("orders an Arabic title with a number and Latin words in it as it is read, from the right", async () => {
    // Read from the right: أفضل, 10, then "games 2026" left to right.
    assert.deepEqual(await wordsAcross(listOf("أفضل 10 games 2026"), 56), [
      "games",
      "2026",
      "10",
      "أفضل",
    ]);
    assert.deepEqual(await wordsAcross(listOf("أفضل ألعاب الفيديو", "ar"), 56), [
      "الفيديو",
      "ألعاب",
      "أفضل",
    ]);
  });

  it("orders a Hebrew or Persian title from the right, its number at the end on the left", async () => {
    assert.deepEqual(await wordsAcross(listOf("הסרטים של 2024"), 56), ["2024", "של", "הסרטים"]);
    assert.deepEqual(await wordsAcross(listOf("بهترین فیلم‌های ۱۴۰۲"), 56), [
      "۱۴۰۲",
      "فیلم‌های",
      "بهترین",
    ]);
  });

  it("leaves an English title and every line of an English card as they were", async () => {
    const card = listOf("Best games of 2026");
    assert.deepEqual(await wordsAcross(card, 56), ["Best", "games", "of", "2026"]);
    assert.ok(!JSON.stringify(shareCardOf(card, new Map())).includes("direction"));
    // A Latin title with an Arabic word in it stays left to right.
    assert.deepEqual(await wordsAcross(listOf("Top 10 أفضل"), 56), ["Top", "10", "أفضل"]);
  });

  it("lays an Arabic name out from the right inside an English line, and starts the line where it did", () => {
    const card: ShareList = { ...listOf("Games", "en", "سارة Sara 7"), editorial: false };
    const tree = shareCardOf(card, new Map());
    assert.equal(nodeWith(tree, "سارة Sara 7")?.props.style?.direction, "rtl");
    assert.equal(nodeWith(tree, "سارة Sara 7")?.props.style?.textAlign, "left");
    assert.equal(nodeWith(tree, "Games")?.props.style?.direction, undefined);
  });

  it("gives an Arabic tier, card or next-tier name its direction, centred as before", () => {
    const card: ShareList = {
      ...listOf("Games"),
      editorial: false,
      tiers: [{ label: "الأفضل", caption: "تحفة", colorLight: "#b03a32" }, ...tiers],
      items: [
        { title: "لعبة رائعة", imageUrl: null, tierIndex: 0 },
        { title: "Hades", imageUrl: null, tierIndex: 1 },
        { title: "لعبة أخرى", imageUrl: null, tierIndex: 1 },
      ],
    };
    const tree = shareCardOf(card, new Map());
    for (const text of ["الأفضل", "لعبة رائعة"]) {
      assert.equal(nodeWith(tree, text)?.props.style?.direction, "rtl", text);
      assert.equal(nodeWith(tree, text)?.props.style?.textAlign, "center", text);
    }
    // The strip's names start with a Latin one: left to right, as written.
    assert.equal(nodeWith(tree, "Hades, لعبة أخرى")?.props.style?.direction, undefined);
    // A tier's name is written on a ranking's strips too, a card's name on a list's own tile.
    const ranked = shareCardOf({ ...arabicRanking, tiers: card.tiers, locale: "en" }, new Map());
    assert.equal(nodeWith(ranked, "الأفضل")?.props.style?.direction, "rtl");
    const house = shareCardOf({ ...card, editorial: true }, new Map());
    assert.equal(nodeWith(house, "لعبة رائعة")?.props.style?.direction, "rtl");
  });
});

describe("an Arabic card", () => {
  it("is drawn with the fonts the function brings, asking the network for none", async () => {
    resetAssetsForTests();
    const asked: string[] = [];
    const recording: Fetcher = async (url) => {
      asked.push(url);
      throw new Error("offline");
    };
    const words = wordsFor("ar");
    const everyWord: ShareList = {
      ...listOf(stringsOf(words).join(" ").slice(0, 400), "ar", "مريم الشامي"),
      editorial: false,
      items: [{ title: "شَهْرُ رَمَضَانَ ئ ؤ إ آ", imageUrl: null, tierIndex: 0 }],
    };
    for (const card of [arabicRanking, everyWord, listOf("הסרטים של 2024 שָׁלוֹם")]) {
      const png = await renderShareImage(card, new Map(), recording);
      // A list nobody placed is a JPEG, the others are PNGs (shareImage.test.ts).
      assert.match(rasterType(png) ?? "", /^image\/(png|jpeg)$/);
      assert.ok(png.length > 5000);
    }
    assert.deepEqual(asked, []);
  });
});

describe("the look a card is kept under", () => {
  it("moves to 8 only for a card drawn differently: right to left, or with a combining mark", () => {
    // A person's own ranking; a list nobody placed has a look of its own (share.test.ts).
    const rankedOf = (...given: Parameters<typeof listOf>): ShareList => {
      const card = listOf(...given);
      return {
        ...card,
        editorial: false,
        items: card.items.map((item) => ({ ...item, tierIndex: 0 })),
      };
    };
    assert.equal(SHARE_LOOK, 16);
    assert.equal(MARKED_LOOK, 17);
    assert.equal(shareLookOf(rankedOf("Best games of 2026")), SHARE_LOOK);
    assert.equal(shareLookOf(rankedOf("進撃の巨人 🍕️")), SHARE_LOOK);
    assert.equal(shareLookOf(rankedOf("Best games", "ar")), MARKED_LOOK);
    // A visitor's ranking has one look in any letters.
    assert.equal(shareLookOf(arabicRanking), RANKING_LOOK);
    assert.equal(shareLookOf(rankedOf("أفضل 10 games 2026")), MARKED_LOOK);
    assert.equal(shareLookOf(rankedOf("Games", "en", "דנה")), MARKED_LOOK);
    assert.equal(shareLookOf(rankedOf("Café games")), MARKED_LOOK);
    const tier = { ...rankedOf("Games"), tiers: [{ ...tiers[0]!, caption: "ممتاز" }] };
    assert.equal(shareLookOf(tier), MARKED_LOOK);
    const item = { ...rankedOf("Games"), items: [{ title: "סרט", imageUrl: null, tierIndex: 0 }] };
    assert.equal(shareLookOf(item), MARKED_LOOK);
  });

  it("names the look in the copy's path and the picture's address", () => {
    assert.equal(shareImagePath("l", "abc", 17), "share/l/abc/17.16.png");
    assert.equal(shareImagePath("l", "abc", "17-ar", MARKED_LOOK), "share/l/abc/17-ar.17.png");
    assert.equal(
      shareImageUrl("tieryourlife.com", "r", "abc", "5", "ar", MARKED_LOOK),
      "https://tieryourlife.com/og/r/abc.png?v=5.17&hl=ar",
    );
  });

  it("gives a page's picture and its kept copies in every language each their own look", () => {
    const stored = {
      title: "أفضل 10 games 2026",
      authorUid: "u1",
      authorName: "Mira",
      category: "games",
      updatedAt: { toMillis: () => 17 } as never,
      tiers,
      items: [{ title: "Hades", imageUrl: null, tierIndex: 0 }],
    };
    assert.equal(
      listMeta("tieryourlife.com", "abc12345", stored, "en", null).image,
      "https://tieryourlife.com/og/l/abc12345.png?v=17.17",
    );
    const english = { ...stored, title: "Best games" };
    assert.equal(
      listMeta("tieryourlife.com", "abc12345", english, "de", null).image,
      "https://tieryourlife.com/og/l/abc12345.png?v=17.16&hl=de",
    );
    assert.equal(
      listMeta("tieryourlife.com", "abc12345", english, "ar", null).image,
      "https://tieryourlife.com/og/l/abc12345.png?v=17.17&hl=ar",
    );
    const copies = languageCopies("l", "abc12345", 17, (locale) =>
      shareLookOf(listCard(english, locale, null)),
    );
    assert.ok(copies.includes("share/l/abc12345/17.16.png"));
    assert.ok(copies.includes("share/l/abc12345/17-de.16.png"));
    assert.ok(copies.includes("share/l/abc12345/17-ar.17.png"));
    assert.ok(!copies.includes("share/l/abc12345/17-ar.16.png"));
  });
});

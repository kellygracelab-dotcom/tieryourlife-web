import { SITE_LOGO_SRC } from "../src/siteLogo";
import { PREVIEW_LOCALES } from "../src/previewWords";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderShareSvg } from "../src/shareImage";
import { LINK_TILES, textWidth } from "../src/linkGrid";
import {
  askText,
  authorTop,
  cellLabel,
  nameFit,
  tierFit,
  rankingTiles,
  NARROWEST,
  LINK_LOOK,
  RANKING_LOOK,
  picturesWanted,
  rankedCount,
  rankingPictures,
  rankingPlan,
  rankingShape,
  SHARE_TIERS,
  shareCardOf,
  shareImageFolder,
  shareImagePath,
  shareImageUrl,
  shareLookOf,
  tileSizeOf,
  TOP_TILES,
  type Node,
  type ShareList,
  type ShareRanking,
} from "../src/share";

const tiers = ["S", "A", "B", "C", "D", "E", "F"].map((label) => ({
  label,
  caption: label === "S" ? "Masterpiece" : null,
  colorLight: "#b03a32",
}));

const items = Array.from({ length: 30 }, (_, i) => ({
  title: `Film ${i}`,
  imageUrl: i % 3 === 2 ? null : `https://image.tmdb.org/t/p/w500/${i}.jpg`,
}));

const list: ShareList = {
  kind: "list",
  title: "Every A24 film, ranked",
  authorName: "Danylo",
  category: "film_tv",
  itemCount: 30,
  tiers,
  items,
};

const ranking: ShareRanking = {
  kind: "ranking",
  title: "Every A24 film, ranked",
  authorName: "Danylo",
  category: "film_tv",
  tiers,
  items,
  rows: [Array.from({ length: 12 }, (_, i) => i), [12, 13], [], [14], [15, 16, 17], [18], [19]],
};

/** Every string inside a tree, in order. */
function textOf(node: Node | string): string[] {
  if (typeof node === "string") return [node];
  const children = node.props.children;
  if (children === undefined) return [];
  return (Array.isArray(children) ? children : [children]).flatMap(textOf);
}

/** How many nodes of a type; for "img", the pictures, the site's icon left out. */
function count(node: Node | string, type: string): number {
  if (typeof node === "string") return 0;
  const children = node.props.children;
  const logo = (node.props as { src?: unknown }).src === SITE_LOGO_SRC;
  const own = node.type === type && !logo ? 1 : 0;
  if (children === undefined) return own;
  return (
    own + (Array.isArray(children) ? children : [children]).reduce((n, c) => n + count(c, type), 0)
  );
}

describe("picturesWanted", () => {
  it("asks for the list's first pictures, and for a ranking the pictures of the drawn rows", () => {
    const forList = picturesWanted(list);
    assert.equal(forList.length, LINK_TILES);
    assert.ok(forList.every((url) => url.startsWith("https://")));

    const forRanking = picturesWanted(ranking);
    // Seven of the twelve in S, then A, C, D and E whole: B is empty, and F is past five tiers.
    const drawn = [0, 1, 3, 4, 6, 12, 13, 15, 16, 18].map((i) => items[i]!.imageUrl);
    assert.deepEqual(
      forRanking,
      drawn.filter((url) => url !== null),
    );
  });

  it("asks for every picture it draws, and never twice for one address", () => {
    const same = {
      ...list,
      items: Array.from({ length: 40 }, () => ({ title: "x", imageUrl: "https://a/1.jpg" })),
    };
    assert.deepEqual(picturesWanted(same), ["https://a/1.jpg"]);
    const many: ShareRanking = {
      ...ranking,
      items: Array.from({ length: 60 }, (_, i) => ({
        title: `${i}`,
        imageUrl: `https://a/${i}.jpg`,
      })),
      rows: [0, 1, 2, 3, 4].map((t) => Array.from({ length: 12 }, (_, i) => t * 12 + i)),
    };
    // A link with 31 cards had seven of them drawn as words (27.12.2026): one for every tile.
    const tiles = rankingPlan(many, NARROWEST).flat();
    assert.equal(
      picturesWanted(many).length,
      tiles.reduce((sum, strip) => sum + strip.shown, 0),
    );
  });
});

describe("shareCardOf", () => {
  /** The list with its pictures, each of [shape]. */
  const drawn = (card: ShareList, shape = 2 / 3) =>
    shareCardOf(
      card,
      new Map(
        picturesWanted(card).map((url) => [url, { src: "data:image/jpeg;base64,AA==", shape }]),
      ),
    );

  it("draws a list to rank: its line, its pictures large, the question and the address", () => {
    const tree = drawn(list);
    const text = textOf(tree).join(" | ");
    assert.match(text, /Every A24 film, ranked/);
    assert.match(textOf(tree).join(""), /by Danylo · 30 cards · Film & TV/);
    // No count of rankings: the card is kept until the list changes, and the count would freeze.
    assert.ok(!text.includes("ranking"));
    // The name is laid out on its own, so a right-to-left one keeps its place.
    assert.match(text, /by  \| Danylo \|  · 30 cards/);
    // Six posters in a row, the last under the count of all not clearly seen.
    assert.equal(count(tree, "img"), 6);
    assert.match(text, /\+25 \| What’s your S tier\?/);
    // The tiers stand after the question, seven at most, and a caption is not for here.
    assert.match(text, /tier\? \| S \| A \| B \| C \| D \| E \| F \| tieryourlife\.com$/);
    assert.ok(!text.includes("Masterpiece"));
    assert.ok(JSON.stringify(tree).includes(SITE_LOGO_SRC));
  });

  it("puts the cards with a picture first and names the others", () => {
    const five = { ...list, items: items.slice(0, 5), itemCount: 5 };
    const text = textOf(drawn(five));
    assert.equal(count(drawn(five), "img"), 4);
    assert.ok(text.includes("Film 2"));
    assert.ok(!text.some((part) => part.startsWith("+")));
  });

  it("asks 'Rank it yourself' where the first tier has a long name, and writes no letters then", () => {
    const named = (label: string) => [{ ...tiers[0]!, label }, ...tiers.slice(1)];
    assert.equal(askText(named("Must play")), "What’s your Must play tier?");
    assert.equal(askText(named("Absolutely divine")), "Rank it yourself");
    assert.equal(askText([]), "Rank it yourself");
    const text = textOf(drawn({ ...list, tiers: named("Must play") }));
    assert.ok(!text.includes("A") && !text.includes("B"));
  });

  it("keeps the question, seven tiers and the address in one line in every language", () => {
    for (const locale of PREVIEW_LOCALES) {
      for (const label of ["S", "Обязательно", "WWWWWWWWWWWW"]) {
        const seven = tiers.map((tier, at) => (at === 0 ? { ...tier, label } : tier));
        const chips = label === "S" ? 7 * 42 + 6 * 5 : 7 * 30 + 6 * 5;
        const taken = textWidth(askText(seven, locale), 23) + 44 + 20 + chips + 50 + 200;
        assert.ok(taken <= 1096, `${locale} ${label}: ${taken}`);
      }
    }
  });

  it("is kept under a look of its own, a ranked card under the one it had", () => {
    assert.equal(shareLookOf(list), LINK_LOOK);
    assert.equal(shareLookOf({ ...list, locale: "ar" }), LINK_LOOK);
    const ranked = { ...list, items: items.map((item) => ({ ...item, tierIndex: 0 })) };
    assert.equal(shareLookOf(ranked), 7);
    assert.equal(shareLookOf({ ...ranked, editorial: true }), LINK_LOOK);
    assert.equal(shareLookOf(ranking), RANKING_LOOK);
  });

  it("draws a ranking row by row, with a +N tile and the tiers it left out", () => {
    const pictures = new Map(
      picturesWanted(ranking).map((url) => [url, "data:image/png;base64,AA=="]),
    );
    const tree = shareCardOf(ranking, pictures);
    const text = textOf(tree).join(" | ");
    assert.match(
      textOf(tree).join(""),
      /ranked by a visitor · 20 of 30 cards placed · Danylo’s list/,
    );
    // "’احمدs list" came of one run of text: the name now stands apart from the English.
    assert.match(text, /placed · {2}\| Danylo \| ’s list/);
    // Seven of S's twelve, the last counting itself with the five behind it.
    assert.match(text, /\+6/);
    // Six tiers have cards; the empty one is not counted, nor drawn.
    assert.match(text, /and 1 more tier( |$)/);
    assert.ok(!text.includes(" | B | "));
    assert.equal(count(tree, "img"), 10);
    assert.ok(text.includes("Film 2"));
    assert.match(text, /My S tier\. What’s yours\?/);
  });

  it("draws a ranking with nothing in it, its cards having been somebody's own and gone", async () => {
    const offline = () => Promise.reject(new Error("offline"));
    for (const items of [ranking.items, []]) {
      const bare = { ...ranking, rows: ranking.rows.map(() => []), items };
      assert.deepEqual(picturesWanted(bare), []);
      assert.match(await renderShareSvg(bare, new Map(), offline), /^<svg width="1200"/);
    }
  });

  it("names nobody on an editorial list's card, nor on a ranking made from it", () => {
    const ofList = textOf(shareCardOf({ ...list, editorial: true }, new Map())).join(" | ");
    assert.match(ofList, /\| 30 cards · Film & TV/);
    assert.ok(!ofList.includes("Danylo"));
    assert.ok(!ofList.includes("by "));

    const ofRanking = textOf(shareCardOf({ ...ranking, editorial: true }, new Map())).join(" | ");
    assert.match(ofRanking, /ranked by a visitor · 20 of 30 cards placed( \||$)/);
    assert.ok(!ofRanking.includes("Danylo"));
  });

  it("names a card without a picture and a list without a title", () => {
    const tree = shareCardOf(
      { ...list, title: "  ", items: [{ title: "Only words", imageUrl: null }] },
      new Map(),
    );
    const text = textOf(tree).join(" | ");
    assert.match(text, /Untitled list/);
    assert.match(text, /Only words/);
    assert.equal(count(tree, "img"), 0);
  });

  it("names a newer section by the name it was read under, and none rather than 'Other'", () => {
    const named = textOf(shareCardOf({ ...list, category: "cars", section: "Cars" }, new Map()));
    assert.match(named.join(""), /30 cards · Cars/);
    const unread = textOf(shareCardOf({ ...list, category: "cars", section: null }, new Map()));
    assert.ok(!unread.join("").includes("Other"));
  });

  it("draws a house list's card in its reader's language", () => {
    const ru = { ...list, editorial: true, locale: "ru", section: "Кино и сериалы", title: "" };
    const text = textOf(shareCardOf(ru, new Map())).join(" | ");
    assert.match(text, /30 карточек · Кино и сериалы/);
    assert.match(text, /Список без названия/);

    const ranked = textOf(shareCardOf({ ...ranking, editorial: true, locale: "ru" }, new Map()));
    assert.match(ranked.join(""), /разложил посетитель · Разложено 20 из 30/);
    assert.match(ranked.join(" | "), /и ещё 1 уровень/);
  });
});

describe("a ranking's strips", () => {
  /** A ranking with this many cards in each tier. */
  const placed = (counts: number[], title = "Films") => {
    let next = 0;
    const rows = counts.map((n) => Array.from({ length: n }, () => next++));
    const card: ShareRanking = {
      ...ranking,
      title,
      rows,
      items: Array.from({ length: next }, (_, i) => ({
        title: `${i}`,
        imageUrl: `https://a/${i}.jpg`,
      })),
    };
    return card;
  };
  const LONG = "Every single film by one studio, from the very first to the last, ranked";
  const tiersOf = (card: ShareRanking, shape: number) =>
    rankingPlan(card, shape).map((row) => row.map((strip) => strip.tier));

  it("fill the card's width and stay inside it at any count of tiers and cards, any shape", () => {
    const cases = [
      [5, 8, 8, 5, 3],
      [4, 8, 9, 6, 3],
      [2, 6, 9, 5, 4, 7, 1],
      [1, 1, 1, 1, 1],
      [12, 10, 7],
      [4, 9],
      [2, 3],
      [3],
      [40],
      [0, 3, 0, 9],
      [200, 200, 200, 200, 200, 200, 200],
    ];
    for (const counts of cases) {
      for (const title of ["Films", LONG]) {
        for (const shape of [NARROWEST, 0.8, 0.9, 1]) {
          const card = placed(counts, title);
          const plan = rankingPlan(card, shape);
          const at = `${counts} ${title.length} ${shape}`;
          for (const row of plan) {
            const width = row.reduce((sum, strip) => sum + strip.width, 10 * (row.length - 1));
            assert.equal(width, 1096, at);
            for (const { tile, shown, more, tier, label, ...strip } of row) {
              assert.ok(shown >= 1 && shown + more === counts[tier], at);
              const tiles = label + 20 + shown * (tile.width + 8) - 8;
              assert.ok(tiles <= strip.width, `${at}: ${tiles} in ${strip.width}`);
              assert.equal(tile.height, strip.height - 20, at);
              assert.ok(tile.height >= 40, at);
            }
          }
          const high = plan.reduce((sum, row) => sum + row[0]!.height, 10 * (plan.length - 1));
          assert.ok(high <= (title === LONG ? 332 : 385), `${at}: ${high}`);
          const boxes = rankingTiles(card);
          for (const { tile, tier } of plan.flat()) {
            const box = boxes.get(tier)!;
            assert.ok(tile.width <= box.width && tile.height <= box.height, at);
          }
        }
      }
    }
  });

  it("put the next tier beside a short first one, and the rest whole or in pairs", () => {
    assert.deepEqual(tiersOf(placed([5, 8, 8, 5, 3]), 1), [[0], [1, 2], [3, 4]]);
    assert.deepEqual(tiersOf(placed([4, 8, 9, 6, 3]), NARROWEST), [[0, 1], [2, 3], [4]]);
    assert.deepEqual(tiersOf(placed([12, 10, 7]), 1), [[0], [1], [2]]);
    assert.deepEqual(tiersOf(placed([2, 3]), NARROWEST), [[0, 1]]);
    assert.deepEqual(tiersOf(placed([4, 9]), 1), [[0], [1]]);
    assert.deepEqual(tiersOf(placed([0, 3, 0, 9, 1]), NARROWEST)[0]![0], 1);
    assert.deepEqual(rankingPlan(placed([]), 1), []);
    assert.equal(tiersOf(placed([1, 1, 1, 1, 1, 1, 1]), 1).flat().length, SHARE_TIERS);
  });

  it("ask for what wider tiles draw besides, once the first pictures have said their shape", () => {
    // With posters A stands beside S and shows few; with squares it has a row of its own.
    const card = placed([4, 12, 3, 3, 3]);
    const first = picturesWanted(card);
    const came = (shape: number) => new Map(first.map((url) => [url, { src: "data:,", shape }]));
    assert.deepEqual([...rankingPictures(card, came(2 / 3))], first);
    const square = [...rankingPictures(card, came(1))];
    assert.ok(square.some((url) => !first.includes(url)));
    const tree = shareCardOf(
      card,
      new Map(square.map((url) => [url, { src: "data:,", shape: 1 }])),
    );
    assert.equal(count(tree, "img"), square.length);
  });

  it("are square where no card has a picture, so the names have room", () => {
    const card = placed([5, 8, 8, 5, 3]);
    const bare = { ...card, items: card.items.map((item) => ({ ...item, imageUrl: null })) };
    assert.equal(rankingShape(bare, new Map()), 1);
    assert.equal(rankingShape(card, new Map()), NARROWEST);
  });

  it("write each tier's name at a size of its own, whole, and on one line while that is large", () => {
    const low = (name: string) => tierFit(name, 136, 88);
    // A short name keeps its size beside a long one (QA, Q19).
    assert.deepEqual(low("Fine"), { size: 24, lines: 1 });
    assert.deepEqual(low("Sehr gut"), { size: 24, lines: 1 });
    assert.deepEqual(low("Disappointing"), { size: 17, lines: 1 });
    assert.deepEqual(low("Durchschnittlich"), { size: 15, lines: 1 });
    assert.deepEqual(low("Дуже добре"), { size: 24, lines: 2 });
    assert.equal(tierFit("Шедевр на все часи", 152, 188).lines, 3);
    // A letter or two stand larger than any word.
    assert.equal(tierFit("Ні", 136, 88).size, 34);
    assert.equal(tierFit("S", 92, 188).size, 64);
    // "№" is as wide as two letters: "№1" in the first tier's square lost its figure (QA, 27.12.2026).
    assert.ok(tierFit("№1", 92, 188).size * 1.589 < 76);
    // "Щ" is the widest letter there is: 0.97 of the size, and "о" 0.57.
    assert.ok(tierFit("Що", 92, 188).size * 1.54 <= 80);
    assert.equal(tierFit("Love", 120, 188).size, 40);
    assert.equal(tierFit(" ", 92, 188).lines, 1);
    // The author's own list keeps the size it had, and so its copies.
    assert.equal(cellLabel("Можна", 92, 188, 64).size, 26);
  });

  const named = (card: ShareRanking, ...labels: string[]): ShareRanking => ({
    ...card,
    tiers: card.tiers.slice(0, labels.length).map((tier, at) => ({ ...tier, label: labels[at]! })),
  });

  it("widen the square of a tier named in words, and leave a letter's as it was", () => {
    const five = placed([3, 6, 8, 5, 2]);
    const cells = (...labels: string[]) =>
      rankingPlan(named(five, ...labels), 1)
        .flat()
        .map(({ label }) => label);
    assert.deepEqual(cells("S", "A", "B", "C", "D"), [92, 72, 72, 72, 72]);
    // One width for the low ones, by the longest of them.
    assert.deepEqual(cells("S", "Fine", "B", "C", "D"), [92, 72, 72, 72, 72]);
    assert.deepEqual(cells("S", "Fine", "Слабко", "C", "D"), [92, 104, 104, 104, 104]);
    assert.deepEqual(
      cells("Шедевр", "Fine", "Disappointing", "C", "Ні"),
      [152, 136, 136, 136, 136],
    );
    // A Japanese letter is a square, half as wide again as ours.
    for (const { tier, label, height } of rankingPlan(
      named(five, "最高傑作", "とても良い", "ふつう", "いまいち", "🔥🔥🔥"),
      1,
    ).flat()) {
      const letters = [4, 5, 3, 4, 3][tier]!;
      const { size, lines } = tierFit(
        ["最高傑作", "とても良い", "ふつう", "いまいち", "🔥🔥🔥"][tier]!,
        label,
        height,
      );
      assert.ok(lines === 1 && size * letters <= label - 12, `${size} in ${label}`);
    }
  });

  it("leave every tier room for a card, whichever of them is named in words", () => {
    const names = ["S", "Чудово", "Durchschnittlich", "Absolutely incredible things", "ضعيف"];
    for (const first of names)
      for (const second of names)
        for (const counts of [
          [1, 1],
          [3, 1],
          [4, 1],
          [5, 1],
          [1, 5],
          [3, 2, 1],
          [4, 1, 9, 2, 3],
        ])
          for (const shape of [NARROWEST, 0.8, 0.9, 1]) {
            const card = named(placed(counts), first, second, "B", "C", "D");
            for (const row of rankingPlan(card, shape)) {
              const at = `${first}, ${second}, ${counts} at ${shape}`;
              const width = row.reduce((sum, one) => sum + one.width, 10 * (row.length - 1));
              assert.equal(width, 1096, at);
              for (const { label, tile, shown, width: whole } of row) {
                assert.ok(shown >= 1, at);
                assert.ok(label + 20 + shown * (tile.width + 8) - 8 <= whole, at);
              }
            }
          }
  });

  it("write a card's name with its words whole, smaller, or cut at the end of one", () => {
    assert.deepEqual(nameFit("Devon Rex", 62, 12, 10), { size: 12, text: "Devon Rex" });
    assert.deepEqual(nameFit("Єгипетська мау", 62, 12, 10), { size: 10, text: "Єгипетська мау" });
    // As many letters, and narrow enough or not: they are counted by their own widths.
    for (const whole of ["Norwegische", "Бенгальська"])
      assert.deepEqual(nameFit(whole, 62, 12, 10), { size: 10, text: whole });
    for (const wide of ["Mammutbaum", "Маршмеллоу"])
      assert.match(nameFit(wide, 62, 12, 10).text, /^\p{L}{6,8}…$/u);
    assert.match(nameFit("Норвезька короткошерста", 62, 12, 10).text, /^Норвезька короткош?е?…$/);
    // A line may end after a hyphen, so the parts are counted apart (QA, Q20).
    assert.deepEqual(nameFit("Ragdoll-Katze", 62, 12, 10), { size: 12, text: "Ragdoll-Katze" });
    assert.deepEqual(nameFit("Gato-de-bengala", 62, 12, 10), { size: 12, text: "Gato-de-bengala" });
    // Nothing comes after a part cut short, and no line ends before a figure.
    assert.match(nameFit("Rindfleischetikett-Katze", 62, 12, 10).text, /^Rindfleisch?…$/);
    assert.match(nameFit("Ragdoll-Rindfleischetikett", 62, 12, 10).text, /^Ragdoll-Rindfleisch?…$/);
    assert.match(nameFit("Weltmeister-2026", 62, 12, 10).text, /^Weltmeist?e?r?…$/);
    // On a large tile no smaller than 14: "Donaudampfschifffahrt" would stand whole only at 13.
    const long = nameFit("Donaudampfschifffahrt", 140, 18, 14);
    assert.equal(long.size, 14);
    assert.match(long.text, /^Donaudampfschiff?f?…$/);
    // Japanese has no spaces to break at, and breaks anywhere.
    assert.equal(nameFit("ノルウェージャンフォレストキャット", 62, 12, 10).size, 12);
    assert.doesNotMatch(nameFit("ノルウェージャンフォレストキャット", 62, 12, 10).text, /…/);
    assert.deepEqual(nameFit("  ", 62, 12, 10), { size: 12, text: "" });
  });

  it("are drawn inside the card with a long title, names, Arabic words, or no pictures at all", async () => {
    const offline = () => Promise.reject(new Error("offline"));
    const words = placed([5, 8, 8, 5, 3, 2, 1], LONG);
    for (const card of [
      words,
      { ...words, authorName: "A very long name of a person who made this list ".repeat(3) },
      { ...words, title: "مائدة رأس السنة الأوكرانية", authorName: "أحمد", locale: "ar" },
      {
        ...words,
        tiers: tiers.map((tier) => ({ ...tier, label: "Absolutely incredible things" })),
      },
    ]) {
      const svg = await renderShareSvg(card, new Map(), offline);
      assert.match(svg, /^<svg width="1200" height="630"/);
    }
  });
});

describe("addresses", () => {
  it("points a chat at a versioned picture and keeps one copy per version", () => {
    assert.equal(
      shareImageUrl("tieryourlife.web.app", "l", "abc def", 17),
      "https://tieryourlife.web.app/og/l/abc%20def.png?v=17.7",
    );
    // A house list's picture in its reader's language is asked for in that language.
    assert.equal(
      shareImageUrl("tieryourlife.web.app", "l", "abc", "17", "pt-BR"),
      "https://tieryourlife.web.app/og/l/abc.png?v=17.7&hl=pt-BR",
    );
    assert.equal(shareImagePath("r", "xfruzbap", 0), "share/r/xfruzbap/0.7.png");
    // A ranking whose list is gone is kept and fetched apart from the one with the name.
    assert.equal(shareImagePath("r", "xfruzbap", "0-gone"), "share/r/xfruzbap/0-gone.7.png");
    // The folder ends in a slash, or tidying `abc` would reach into `abcd`.
    assert.equal(shareImageFolder("r", "xfruzbap"), "share/r/xfruzbap/");
    assert.ok(shareImagePath("l", "abc", 5).startsWith(shareImageFolder("l", "abc")));
    assert.equal(
      tileSizeOf("https://image.tmdb.org/t/p/w500/a.jpg"),
      "https://image.tmdb.org/t/p/w185/a.jpg",
    );
    assert.equal(tileSizeOf("https://img/a.jpg"), "https://img/a.jpg");
  });
});

describe("a person's list card", () => {
  const dark = ["#F1948C", "#E9A867", "#D8C05A", "#7FC393", "#86B8DE"];
  const ranked = (places: (number | null)[], more: Partial<ShareList> = {}): ShareList => ({
    kind: "list",
    title: "Video games I've played: my tier list",
    authorName: "Danylo Petrov",
    category: "games",
    section: "Games",
    itemCount: places.length,
    tiers: ["S", "A", "B", "C", "D"].map((label, i) => ({
      label,
      caption: null,
      colorLight: "#b03a32",
      colorDark: dark[i]!,
    })),
    items: places.map((tierIndex, i) => ({
      title: `Game ${i}`,
      imageUrl: i === 1 ? null : `https://image.tmdb.org/t/p/w500/${i}.jpg`,
      tierIndex,
    })),
    ...more,
  });
  const drawn = (card: ShareList) => {
    const pictures = new Map(
      picturesWanted(card).map((url) => [url, "data:image/png;base64,AA=="]),
    );
    const tree = shareCardOf(card, pictures);
    return { tree, text: textOf(tree).join(" | "), json: JSON.stringify(tree) };
  };

  it("draws the author's S row on the dark page, with the author and the ranked count", () => {
    // Three in S, two in A, one unplaced.
    const card = ranked([0, 0, 1, 0, 1, null]);
    const { tree, text, json } = drawn(card);
    assert.deepEqual(authorTop(card), {
      row: { tier: 0, items: [0, 1, 3] },
      next: { tier: 1, items: [2, 4] },
    });
    assert.match(text, /Video games I've played: my tier list/);
    assert.match(textOf(tree).join(""), /by Danylo Petrov · 5 games ranked/);
    assert.ok(json.includes('"backgroundColor":"#12151c"'));
    assert.ok(json.includes("radial-gradient(circle at 100% 0%"));
    // The S cell in its dark colour, with dark letters.
    assert.ok(json.includes('"background":"#F1948C","color":"#12151c"'));
    // Two pictures and one card named on its cell: no picture of A is asked for.
    assert.deepEqual(picturesWanted(card), [
      "https://image.tmdb.org/t/p/w500/0.jpg",
      "https://image.tmdb.org/t/p/w500/3.jpg",
    ]);
    assert.equal(count(tree, "img"), 2);
    assert.match(text, /Game 1/);
    assert.match(text, /My S tier\. What’s yours\?/);
    assert.match(text, /tieryourlife\.com/);
  });

  it("takes the first tier with cards when S is empty, and names it on the pill", () => {
    const card = ranked([null, 2, 2, 4]);
    assert.deepEqual(authorTop(card), {
      row: { tier: 2, items: [1, 2] },
      next: { tier: 4, items: [3] },
    });
    const { text, json } = drawn(card);
    assert.match(text, /My B tier\. What’s yours\?/);
    assert.ok(!text.includes("My S tier"));
    assert.ok(json.includes('"background":"#D8C05A"'));
    // D's cell on the strip.
    assert.ok(json.includes('"background":"#86B8DE"'));
  });

  it("shows six and a +N cell beyond seven, and asks for those six pictures only", () => {
    const seven = ranked(Array.from({ length: 7 }, () => 0));
    assert.ok(!drawn(seven).text.includes("+"));
    assert.equal(picturesWanted(seven).length, 6); // Game 1 has no picture.

    const twenty = ranked(Array.from({ length: 20 }, () => 0));
    const { tree, text } = drawn(twenty);
    assert.match(text, /\+14/);
    assert.equal(picturesWanted(twenty).length, TOP_TILES - 2);
    assert.equal(count(tree, "img"), TOP_TILES - 2);
    assert.ok(!text.includes("Game 6"));
  });

  it("names the next tier's first four on the strip, or only invites without one", () => {
    const card = ranked([0, 1, 1, 1, 1, 1, 1, 3]);
    assert.match(
      drawn(card).text,
      /Game 1, Game 2, Game 3, Game 4 \|  — open the list to see all 8/,
    );
    const alone = drawn(ranked([0, 0, null]));
    assert.match(alone.text, /open the list to see all 3/);
    assert.ok(!alone.text.includes("—"));
  });

  it("keeps a house list, and a list that places nothing, a list to rank", () => {
    const house = drawn(ranked([0, 0, 1], { editorial: true }));
    assert.equal(authorTop(ranked([0, 0, 1], { editorial: true })), null);
    assert.match(house.text, /\| 3 cards · Games/);
    assert.match(house.text, /What’s your S tier\?/);
    assert.ok(!house.text.includes("What’s yours"));
    const unplaced = ranked([null, null]);
    assert.equal(authorTop(unplaced), null);
    assert.match(drawn(unplaced).text, /by  \| Danylo Petrov \|  · 2 cards · Games/);
    // A tier the list does not have places nothing.
    assert.equal(authorTop(ranked([9, null])), null);
  });

  it("lays a link's card out inside 1200×630 with many tiers, in the longest languages too", async () => {
    const offline = () => Promise.reject(new Error("offline"));
    const labels = ["S", "A", "B", "C", "D", "E", "F", "G"];
    for (const locale of ["en", "de", "ru", "ar"]) {
      const card: ShareList = {
        ...ranked(Array.from({ length: 20 }, () => null)),
        locale,
        tiers: labels.map((label) => ({ label, caption: null, colorLight: "#b03a32" })),
      };
      const svg = await renderShareSvg(card, new Map(), offline);
      const boxes = [
        ...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g),
      ].filter(([, , , w]) => w !== "1200");
      assert.ok(boxes.length > 10, locale);
      for (const [, x, y, w, h] of boxes) {
        assert.ok(Number(x) + Number(w) <= 1148.5, `${locale}: ${x} + ${w}`);
        // The Arabic font's own line is 3 px higher than the pill it is centred in.
        assert.ok(Number(y) + Number(h) <= 603, `${locale}: ${y} + ${h}`);
      }
    }
  });

  it("lays the dark card out inside 1200×630, the footer and the row's last cell included", async () => {
    const offline = () => Promise.reject(new Error("offline"));
    const card = ranked(Array.from({ length: 20 }, (_, i) => (i < 12 ? 0 : 1)));
    const svg = await renderShareSvg(card, new Map(), offline);
    assert.match(svg, /^<svg[^>]*width="1200"[^>]*height="630"/);
    // Every box but the page's own ends inside its 52 px margins: the +N cell too.
    const boxes = [
      ...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g),
    ].filter(([, , , w]) => w !== "1200");
    assert.ok(boxes.length > 10);
    for (const [, x, y, w, h] of boxes) {
      const right = Number(x) + Number(w);
      const bottom = Number(y) + Number(h);
      assert.ok(right <= 1148.5 && bottom <= 600.5, `${right},${bottom}`);
    }
  });

  it("counts by the section's own noun, cards when it has none", () => {
    assert.equal(rankedCount("games", "Games", 149), "149 games");
    assert.equal(rankedCount("books", "Books", 1), "1 book");
    assert.equal(rankedCount("film_tv", "Film & TV", 12), "12 films & shows");
    assert.equal(rankedCount("cars", "Cars", 3), "3 cars");
    assert.equal(rankedCount("x1", "Albums", 2), "2 albums");
    assert.equal(rankedCount("food", "Food", 2400), "2,400 cards");
    assert.equal(rankedCount("x2", null, 1), "1 card");
  });
});

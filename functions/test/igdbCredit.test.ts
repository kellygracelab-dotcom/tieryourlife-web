import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fromIgdb, igdbCreditPaint, showsIgdb } from "../src/igdbCredit";
import { listPageHtml } from "../src/pages";
import { snapshotOf } from "../src/ranking";
import { headPaint } from "../src/sectionPaint";

const SHELL =
  '<html lang="en"><head><title>T</title></head><body><div id="root"></div></body></html>';
const LINE =
  '<p class="igdb-credit"><a href="https://www.igdb.com" target="_blank" rel="noopener" lang="en" dir="ltr">' +
  "Games metadata is powered by <span>IGDB.com</span></a></p>";

const card = (more: object = {}) => ({ title: "Hades", imageUrl: null, tierIndex: 0, ...more });
const game = card({ attribution: { source: "igdb", id: "igdb:113112" } });

describe("IGDB's line", () => {
  it("is for a card from IGDB, whatever picture it has now", () => {
    assert.equal(fromIgdb(game), true);
    assert.equal(fromIgdb(card({ source: "igdb" })), true);
    assert.equal(fromIgdb(card({ uid: "igdb:113112" })), true);
    assert.equal(fromIgdb(card({ attribution: { source: "web", id: "igdb:113112" } })), true);
    assert.equal(fromIgdb(card({ imageUrl: "https://images.igdb.com/a/co1.jpg" })), true);
    for (const other of [
      card(),
      card({ attribution: { source: "steam", id: "steam:1145360" } }),
      card({ attribution: { source: "web", link: "https://www.igdb.com.example/x" } }),
      null,
      "igdb",
    ])
      assert.equal(fromIgdb(other), false);
  });

  it("is in a list's page under its board, in the same words in every language", () => {
    const page = (items: unknown[], hl?: string) =>
      listPageHtml(
        SHELL,
        "abc12345",
        {
          title: "Roguelikes",
          authorUid: "u1",
          authorName: "Mira",
          category: "games",
          tiers: [{ label: "S", colorLight: "#b03a32", colorDark: "#f1948c" }],
          items,
        },
        hl === undefined ? {} : { hl },
        null,
        "",
      );
    for (const hl of [undefined, "uk", "ar"]) {
      const html = page([card(), game], hl);
      assert.equal(html.split(LINE).length, 2);
      // The last of the board's own, after its rows.
      assert.ok(html.includes(`</div>${LINE}</div></div>`));
    }
    assert.ok(!page([card()]).includes("igdb"));
  });

  it("is in the page of a section or a topic with games alone", () => {
    const head = (games: boolean) => headPaint({}, null, "Games", [], games);
    assert.ok(head(true).includes(LINE));
    assert.ok(!head(false).includes("igdb"));
    assert.equal(igdbCreditPaint(false), "");
  });

  it("goes with a ranking's cards, and no other source does", () => {
    const { items } = snapshotOf({
      title: "Mixed",
      tiers: [],
      items: [game, card({ attribution: { source: "tmdb" } })],
    });
    assert.deepEqual(
      items.map((item) => item.source),
      ["igdb", undefined],
    );
    assert.ok(!("source" in items[1]!));
  });

  it("tells an older ranking's games by the same picture or name on its list", () => {
    const old = (title: string, imageUrl: string | null) => [{ title, imageUrl }];
    const listed = { ...game, title: "Hades", imageUrl: "https://x.test/1" };
    assert.equal(showsIgdb(old("Hades", null), [listed]), true);
    assert.equal(showsIgdb(old("Аїд", "https://x.test/1"), [listed]), true);
    assert.equal(showsIgdb(old("Chess", "https://x.test/2"), [listed]), false);
    // No name and no picture are no likeness.
    assert.equal(showsIgdb(old("", null), [{ ...game, title: "" }]), false);
    assert.equal(showsIgdb(old("Hades", null), undefined), false);
  });
});

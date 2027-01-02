import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  cardPreloads,
  PRELOAD_SIZES,
  PRELOADED_CARDS,
  hiddenForGood,
  movedPage,
  sendMoved,
  listCard,
  listMeta,
  listPayload,
  loadShell,
  rankingCard,
  rankingCardVersion,
  rankingMeta,
  rankingVersion,
  resetShellForTests,
  stepTimes,
  EMULATOR_SHELL,
  SHELL_TIMEOUT_MS,
} from "../src/pages";
import type { StoredRanking } from "../src/ranking";
import {
  PICTURES_ORIGIN,
  PICTURES_SITE,
  mediaSrc,
  onPicturesSite,
  srcSetOnPicturesSite,
} from "../src/publicMedia";

const asked = (forwarded: string | undefined, originalUrl: string) =>
  ({
    originalUrl,
    header: (name: string) => (name === "x-forwarded-host" ? forwarded : undefined),
  }) as never;

// tieryourlife.com is the one address (Danylo, 20.11.2026).
describe("movedPage", () => {
  it("moves a page on Firebase's hosts and www to the same address on the site's own", () => {
    assert.equal(
      movedPage(asked("tieryourlife.web.app", "/l/abc12345?hl=de&x=1")),
      "https://tieryourlife.com/l/abc12345?hl=de&x=1",
    );
    assert.equal(
      movedPage(asked("tieryourlife.firebaseapp.com", "/r/abcdefgh")),
      "https://tieryourlife.com/r/abcdefgh",
    );
    assert.equal(
      movedPage(asked("WWW.tieryourlife.com, proxy", "/l/x")),
      "https://tieryourlife.com/l/x",
    );
    // Whatever follows stays on the site's own host.
    assert.equal(
      movedPage(asked("tieryourlife.web.app", "//evil.example/l")),
      "https://tieryourlife.com//evil.example/l",
    );
  });

  it("leaves the site's own address, the emulators and strangers where they are", () => {
    assert.equal(movedPage(asked("tieryourlife.com", "/l/abc")), null);
    assert.equal(movedPage(asked("127.0.0.1:5000", "/l/abc")), null);
    assert.equal(movedPage(asked("tieryourlife-web.web.app", "/l/abc")), null);
    assert.equal(movedPage(asked(undefined, "/l/abc")), null);
  });

  it("answers 301, kept by no cache", () => {
    const headers: Record<string, string> = {};
    let status = 0;
    const response = {
      setHeader: (name: string, value: string) => (headers[name] = value),
      status: (code: number) => {
        status = code;
        return { send: () => undefined };
      },
    } as never;
    sendMoved(response, "https://tieryourlife.com/l/abc");
    assert.equal(status, 301);
    assert.equal(headers.Location, "https://tieryourlife.com/l/abc");
    assert.equal(headers["Cache-Control"], "no-store");
  });
});

describe("hiddenForGood", () => {
  it("keeps a gone list hidden after a takedown or a withdrawal while hidden, and nothing else", () => {
    assert.equal(hiddenForGood("report.takedown"), true);
    assert.equal(hiddenForGood("list.withdrawn_hidden"), true);
    assert.equal(hiddenForGood("list.move"), false);
    assert.equal(hiddenForGood("report.dismiss"), false);
    assert.equal(hiddenForGood(undefined), false);
  });
});

describe("loadShell", () => {
  beforeEach(() => resetShellForTests());

  /** Hosting as it answers: the shell with its tag, or "not modified" to that tag. */
  const fetching = (html: string, ok = true) => {
    const site = { html, etag: '"one"' };
    const calls: string[] = [];
    const tags: (string | undefined)[] = [];
    const signals: unknown[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push(url);
      signals.push(init?.signal);
      const asked = (init?.headers as Record<string, string> | undefined)?.["If-None-Match"];
      tags.push(asked);
      if (!ok) return new Response("", { status: 503 });
      if (asked === site.etag) return new Response(null, { status: 304 });
      return new Response(site.html, { status: 200, headers: { etag: site.etag } });
    }) as unknown as typeof fetch;
    return { fetchImpl, calls, tags, signals, site };
  };

  it("fetches the site's own app.html, then asks only whether it changed", async () => {
    const { fetchImpl, calls, tags } = fetching("<html>one</html>");
    assert.equal(await loadShell("tieryourlife.web.app", fetchImpl), "<html>one</html>");
    assert.equal(await loadShell("tieryourlife.web.app", fetchImpl), "<html>one</html>");
    assert.deepEqual(calls, [
      "https://tieryourlife.web.app/app.html",
      "https://tieryourlife.web.app/app.html",
    ]);
    assert.deepEqual(tags, [undefined, '"one"']);
  });

  // A shell kept for a minute named the script of the deploy before, which
  // was gone: every shared link was a white page until it expired.
  it("hands out a new deploy's shell on the very next page", async () => {
    const { fetchImpl, site } = fetching('<script src="/assets/index-OLD.js"></script>');
    await loadShell("tieryourlife.web.app", fetchImpl);
    site.html = '<script src="/assets/index-NEW.js"></script>';
    site.etag = '"two"';
    assert.match(await loadShell("tieryourlife.web.app", fetchImpl), /index-NEW/);
  });

  it("gives hosting a few seconds, not the function's whole timeout", async () => {
    const { fetchImpl, signals } = fetching("<html/>");
    await loadShell("tieryourlife.web.app", fetchImpl);
    assert.ok(signals[0] instanceof AbortSignal);
    assert.equal(SHELL_TIMEOUT_MS, 5_000);
  });

  it("does not hand one site's shell to another", async () => {
    const { fetchImpl, tags } = fetching("<html/>");
    await loadShell("tieryourlife.firebaseapp.com", fetchImpl);
    await loadShell("tieryourlife.web.app", fetchImpl);
    assert.deepEqual(tags, [undefined, undefined]);
  });

  it("reads the local emulator build in the emulators of a demo project, never the real site", async () => {
    const { fetchImpl, calls } = fetching("<html>production</html>");
    const emulated = {
      FUNCTIONS_EMULATOR: "true",
      GCLOUD_PROJECT: "demo-tieryourlife",
      FIREBASE_CONFIG: '{"projectId":"demo-tieryourlife"}',
    };
    const local = async () => "<html>emulator</html>";
    assert.equal(
      await loadShell("tieryourlife.web.app", fetchImpl, emulated, local),
      "<html>emulator</html>",
    );
    // No local build: no page, rather than production's.
    const missing = async () => {
      throw new Error("ENOENT");
    };
    await assert.rejects(loadShell("tieryourlife.web.app", fetchImpl, emulated, missing));
    assert.deepEqual(calls, []);
    // A deployed function, even one run with the flag by mistake, asks hosting.
    const real = { FUNCTIONS_EMULATOR: "true", GCLOUD_PROJECT: "tieryourlife" };
    assert.equal(
      await loadShell("tieryourlife.web.app", fetchImpl, real, local),
      "<html>production</html>",
    );
    assert.equal(EMULATOR_SHELL.replaceAll("\\", "/").endsWith("/dist-emulator/app.html"), true);
  });

  it("throws when the shell cannot be fetched, and keeps the last one when hosting fails later", async () => {
    await assert.rejects(loadShell("tieryourlife.web.app", fetching("", false).fetchImpl), /503/);
    await loadShell("tieryourlife.web.app", fetching("<html>kept</html>").fetchImpl);
    assert.equal(
      await loadShell("tieryourlife.web.app", fetching("", false).fetchImpl),
      "<html>kept</html>",
    );
  });
});

// A list opened by its link is read from this snapshot, not from the proxy.
// With the uid blanked, "by …" led to /u/ and an author was treated as a visitor.
describe("listPayload", () => {
  it("carries the author's uid, the address of their page and what tells them from a visitor", () => {
    const payload = listPayload("abc12345", {
      title: "Films",
      authorUid: "u1",
      authorName: "danylo",
    });
    assert.equal(payload.authorUid, "u1");
    assert.equal(payload.id, "abc12345");
    assert.equal(payload.authorName, "danylo");
  });

  it("names nobody for a list published without its author's name", () => {
    const payload = listPayload("abc12345", {
      title: "Films",
      authorUid: "u1",
      authorName: "danylo",
      authorPhotoUrl: "https://faces.test/u1.webp",
      anonymous: true,
    });
    assert.equal(payload.authorUid, "");
    assert.equal(payload.authorName, "");
    assert.equal(payload.authorPhotoUrl, null);
    assert.equal(payload.anonymous, true);
    assert.equal(JSON.stringify(payload).includes("u1"), false);
    assert.equal(JSON.stringify(payload).includes("danylo"), false);
  });

  it("says an author gave no name only when the proxy marked it", () => {
    const missing = listPayload("abc12345", {
      authorUid: "u1",
      authorName: "Anonymous",
      authorNameMissing: true,
    });
    assert.equal(missing.authorName, "Anonymous");
    assert.equal(missing.authorNameMissing, true);
    // A person really called Anonymous, or a list kept before the mark: as it is.
    const chosen = listPayload("abc12345", { authorUid: "u1", authorName: "Anonymous" });
    assert.equal("authorNameMissing" in chosen, false);
    const nobody = listPayload("abc12345", { anonymous: true, authorNameMissing: true });
    assert.equal("authorNameMissing" in nobody, false);
  });

  it("carries a house list's translations and a copy's credit, as the proxy answers them", () => {
    const payload = listPayload("abc12345", {
      title: "Films",
      translations: { ru: { Films: "Фильмы" } },
      basedOn: { id: "src12345", title: "Movies", authorUid: "u2", authorName: "Olena", extra: 1 },
    });
    assert.deepEqual(payload.translations, { ru: { Films: "Фильмы" } });
    assert.deepEqual(payload.basedOn, {
      id: "src12345",
      title: "Movies",
      authorUid: "u2",
      authorName: "Olena",
    });
    assert.deepEqual(listPayload("abc12345", {}).translations, {});
    assert.equal(listPayload("abc12345", { basedOn: { title: "no id" } }).basedOn, null);
  });

  it("carries a house list's source, and none of another shape", () => {
    const listSource = { label: "Nix's fruit stream", url: "https://www.twitch.tv/videos/1" };
    assert.deepEqual(
      listPayload("abc12345", { listSource: { ...listSource, extra: 1 } }).listSource,
      listSource,
    );
    assert.equal("listSource" in listPayload("abc12345", {}), false);
    assert.equal(
      "listSource" in listPayload("abc12345", { listSource: { label: "x", url: "http://a" } }),
      false,
    );
  });

  // The author's words on the cards (the proxy's CONTRACT, 02.01.2027).
  it("says which cards show their author's words, and neither the words nor the choice", () => {
    const shown = listPayload("abc12345", {
      cardNotes: { version: 3, show: true, cards: [0, 4], texts: ["zqxwords"] },
    });
    assert.deepEqual(shown.notes, { version: 3, cards: [0, 4] });
    assert.equal(JSON.stringify(shown).includes("zqxwords"), false);
    for (const cardNotes of [
      undefined,
      null,
      { version: 3, show: false, cards: [] },
      { version: 1, show: null, cards: [] },
      { version: "3", cards: [0] },
      { version: 3, cards: "0" },
    ]) {
      assert.equal("notes" in listPayload("abc12345", { cardNotes }), false);
    }
  });

  it("carries how many readers' rankings the list keeps, which its menu says", () => {
    assert.equal(listPayload("abc12345", { takeCount: 40, rankingCount: 3 }).rankingCount, 3);
    assert.equal(listPayload("abc12345", {}).rankingCount, 0);
  });

  // An Update held for staff marks the document; only the proxy tells its
  // author, never a page anybody may load (CONTRACT, Updates held for staff).
  it("leaves out a held Update's mark and a refusal's reason", () => {
    const payload = listPayload("abc12345", {
      title: "Pizza styles",
      pendingUpdate: { revision: 4, submittedAt: 9 },
      updateRefused: { reason: "Secret staff words", at: 9 },
    } as never);
    assert.equal(payload.title, "Pizza styles");
    assert.equal("pendingUpdate" in payload, false);
    assert.equal("updateRefused" in payload, false);
    assert.equal("updateUnderReview" in payload, false);
    assert.equal(JSON.stringify(payload).includes("Secret staff words"), false);
  });

  // The chip under the title (Proxy c863890 staffPickShown): a person's list, not kept off the home page.
  it("says Staff pick as the proxy does, and never the marks staff alone see", () => {
    const pick = listPayload("abc12345", {
      authorUid: "u1",
      staffPick: true,
      offNew: true,
    } as never);
    assert.equal(pick.staffPick, true);
    assert.equal("offNew" in pick || "offHome" in pick, false);
    for (const over of [
      { authorUid: "u1" },
      { authorUid: "u1", staffPick: false },
      { authorUid: "u1", staffPick: true, offHome: true },
      { authorUid: "tyl-editorial", staffPick: true },
    ]) {
      assert.equal("staffPick" in listPayload("abc12345", over), false, JSON.stringify(over));
    }
    // An anonymous person's list keeps it, as the proxy's does.
    assert.equal(
      listPayload("abc12345", { authorUid: "u1", anonymous: true, staffPick: true }).staffPick,
      true,
    );
  });

  it("survives a document without one", () => {
    assert.equal(listPayload("abc12345", {}).authorUid, "");
    assert.equal(listPayload("abc12345", { authorUid: 5 as never }).authorUid, "");
  });
});

describe("rankingVersion", () => {
  const at = (ms: number) => ({ toMillis: () => ms });
  const ranking = (fields: Partial<StoredRanking>) =>
    ({ listId: "L1", snapshot: {}, rows: [], ...fields }) as StoredRanking;

  it("moves on when the list changes, so a card kept with the author's name is never sent again", () => {
    const stored = ranking({ createdAt: at(5000) });
    assert.equal(rankingVersion(stored, 1000), 5000);
    // The author made the list anonymous afterwards.
    assert.equal(rankingVersion(stored, 9000), 9000);
  });

  it("follows the ranking's own edit, and stands at nothing for a list gone", () => {
    assert.equal(rankingVersion(ranking({ createdAt: at(5000), updatedAt: at(7000) }), 0), 7000);
    assert.equal(rankingVersion(ranking({}), 0), 0);
  });

  // The list went, and its author's name with it: the card kept with the
  // name must not be the one fetched again under the same address.
  it("gives the card a version of its own once the list is gone", () => {
    const stored = ranking({ createdAt: at(5000) });
    assert.equal(rankingCardVersion(stored, 1000), "5000");
    assert.equal(rankingCardVersion(stored, 9000), "9000");
    assert.equal(rankingCardVersion(stored, null), "5000-gone");
  });
});

// A house list is read in its reader's language on the site; its link's
// preview speaks it too, and a newer section is named as its document names it.
describe("a link's preview", () => {
  const HOUSE = "tyl-editorial";
  const house = {
    title: "Best sci-fi films",
    authorUid: HOUSE,
    authorName: "Danylo Petrov",
    category: "cars",
    updatedAt: { toMillis: () => 17 } as never,
    tiers: [{ label: "S", caption: "Masterpiece", colorLight: "#f00" }],
    items: [{ title: "Arrival", imageUrl: null }],
    translations: { ru: { "Best sci-fi films": "Лучшая фантастика", Arrival: "Прибытие" } },
  };
  const cars = { name: "Cars", names: { ru: "Машины" } };

  it("keeps a house list's title as written in a language it has no words in, the site's own words in that language", () => {
    const meta = listMeta("tieryourlife.com", "abc12345", house, "de", cars);
    assert.equal(meta.title, "Best sci-fi films");
    assert.equal(meta.description, "1 Karte zum Einstufen · Cars");
    assert.equal(meta.locale, "de_DE");
    assert.ok(meta.image?.endsWith("&hl=de"));
  });

  it("gives a house list's title, line, picture and language in Russian", () => {
    const meta = listMeta("tieryourlife.web.app", "abc12345", house, "ru", cars);
    assert.equal(meta.title, "Лучшая фантастика");
    assert.equal(meta.description, "1 карточка, чтобы разложить · Машины");
    assert.equal(meta.locale, "ru_RU");
    assert.ok(meta.image?.endsWith("&hl=ru"));

    const card = listCard(house, "ru", cars);
    assert.equal(card.title, "Лучшая фантастика");
    assert.deepEqual(
      card.items.map((item) => item.title),
      ["Прибытие"],
    );
    assert.equal(card.kind === "list" ? card.section : undefined, "Машины");
  });

  it("names a newer section in English as written, and never 'Other'", () => {
    const meta = listMeta("tieryourlife.web.app", "abc12345", house, "en", cars);
    assert.equal(meta.title, "Best sci-fi films");
    assert.equal(meta.description, "1 item to rank · Cars");
    assert.equal(meta.locale, "en_US");
    const unread = listMeta("tieryourlife.web.app", "abc12345", house, "en", null);
    assert.equal(unread.description, "1 item to rank");
  });

  it("hands a person's card the author's tiers and dark colours, at an address that changes with an update", () => {
    const own = {
      ...house,
      authorUid: "u1",
      category: "games",
      tiers: [
        { label: "S", caption: null, colorLight: "#B03A32", colorDark: "#F1948C" },
        { label: "A", caption: null, colorLight: "#C06A25" },
      ],
      items: [
        { title: "Elden Ring", imageUrl: "https://img/e.jpg", tierIndex: 0 },
        { title: "Prey", imageUrl: null, tierIndex: 1 },
        { title: "Odd", imageUrl: null, tierIndex: -1 },
        { title: "Loose", imageUrl: null },
      ],
    };
    const card = listCard(own, "en", null);
    assert.ok(card.kind === "list" && card.editorial === false);
    assert.deepEqual(
      card.items.map((item) => item.tierIndex),
      [0, 1, null, null],
    );
    assert.equal(card.tiers[0]?.colorDark, "#F1948C");
    assert.equal(card.tiers[1]?.colorDark, undefined);
    // The picture's address carries the list's updatedAt: a chat fetches it again after an Update.
    const meta = listMeta("tieryourlife.com", "abc12345", own, "en", null);
    assert.equal(meta.image, "https://tieryourlife.com/og/l/abc12345.png?v=17.16");
    const updated = { ...own, updatedAt: { toMillis: () => 18 } as never };
    assert.equal(
      listMeta("tieryourlife.com", "abc12345", updated, "en", null).image,
      "https://tieryourlife.com/og/l/abc12345.png?v=18.16",
    );
  });

  it("gives a ranking of a house list in the language its list was read in", () => {
    const stored = {
      listId: "abc12345",
      snapshot: {
        title: "Best sci-fi films",
        editorial: true,
        authorName: "",
        authorPhotoUrl: null,
        category: "cars",
        tiers: [{ label: "S", caption: null, colorLight: "#f00", colorDark: "#a00" }],
        items: [{ title: "Arrival", imageUrl: null, tierIndex: null }],
        translations: { ru: { "Best sci-fi films": "Лучшая фантастика", Arrival: "Прибытие" } },
      },
      rows: [{ items: [0] }],
      createdAt: { toMillis: () => 5 },
    } as StoredRanking;
    const meta = rankingMeta(
      "tieryourlife.web.app",
      "abcdefgh",
      stored,
      stored.snapshot,
      1,
      "ru",
      cars,
    );
    assert.equal(meta.title, "Лучшая фантастика");
    assert.equal(meta.description, "Посетитель разложил 1 из 1 карточки · Машины");
    const card = rankingCard(stored, stored.snapshot, "ru");
    assert.equal(card.title, "Лучшая фантастика");
    assert.deepEqual(
      card.items.map((item) => item.title),
      ["Прибытие"],
    );
  });
});

// The first cards' pictures come with the page (Danylo, 28.11: as fast as it can be).
describe("cardPreloads", () => {
  const site = (name: string) => `https://tieryourlife.com/img/original/published/abc12345/${name}`;
  const storage = (name: string) =>
    `https://firebasestorage.googleapis.com/v0/b/tieryourlife.firebasestorage.app/o/published%2Fabc12345%2F${name}?alt=media`;

  it("asks the pictures' own site for them on the site's own host, as the tiles do (QA N1, 29.11)", () => {
    // Tests and the emulators ask where the page is.
    assert.equal(PICTURES_ORIGIN, "");
    assert.equal(mediaSrc("/img/200/published/a/b?v=3"), "/img/200/published/a/b?v=3");
    const [link] = cardPreloads([{ imageUrl: storage("w-1") }], PICTURES_SITE);
    assert.ok(
      link?.includes(`imagesrcset="${PICTURES_SITE}/img/200/published/abc12345/w-1?v=3 200w, `),
    );
    assert.ok(!link?.includes('"/img/') && !link?.includes(" /img/"));
    for (const [url, moved] of [
      ["/img/collage/l1.webp?v=5", `${PICTURES_SITE}/img/collage/l1.webp?v=5`],
      [
        "https://tieryourlife.com/img/collage/l1.webp?v=5",
        `${PICTURES_SITE}/img/collage/l1.webp?v=5`,
      ],
      [
        "https://www.tieryourlife.com/img/480/sections/s/p",
        `${PICTURES_SITE}/img/480/sections/s/p`,
      ],
      ["https://image.tmdb.org/t/p/w500/x.jpg", "https://image.tmdb.org/t/p/w500/x.jpg?cors=1"],
      [
        "https://image.tmdb.org/t/p/w500/x.jpg?cors=1",
        "https://image.tmdb.org/t/p/w500/x.jpg?cors=1",
      ],
      ["/assets/logo.svg", "/assets/logo.svg"],
    ])
      assert.equal(onPicturesSite(url!, PICTURES_SITE), moved);
    assert.equal(
      srcSetOnPicturesSite("/img/a.webp 480w, /img/a.webp?s=2 960w", PICTURES_SITE),
      `${PICTURES_SITE}/img/a.webp 480w, ${PICTURES_SITE}/img/a.webp?s=2 960w`,
    );
  });

  it("asks for a card's picture with the tile's own srcset and no href", () => {
    const [link] = cardPreloads([{ imageUrl: storage("w-1") }]);
    assert.equal(
      link,
      '<link rel="preload" as="image" imagesrcset="' +
        "/img/200/published/abc12345/w-1?v=3 200w, /img/400/published/abc12345/w-1?v=3 400w, " +
        "/img/800/published/abc12345/w-1?v=3 800w, /img/1200/published/abc12345/w-1?v=3 1200w, " +
        "/img/original/published/abc12345/w-1?v=3 2000w" +
        '" imagesizes="(max-width: 1199px) 52px, 64px" crossorigin="anonymous" />',
    );
  });

  it("takes the first cards in the list's order, each picture once, only the list's own copies", () => {
    const links = cardPreloads([
      { imageUrl: null },
      { imageUrl: site("a") },
      { imageUrl: "https://image.tmdb.org/t/p/w500/x.jpg" },
      { imageUrl: site("a") },
      { imageUrl: "https://tieryourlife.com/img/original/avatars/u1/p" },
      { imageUrl: storage("b") },
      {},
    ]);
    assert.equal(links.length, 2);
    assert.match(links[0]!, /published\/abc12345\/a\?v=3 200w/);
    assert.match(links[1]!, /published\/abc12345\/b\?v=3 200w/);
  });

  it("stops at the first screen's worth", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ imageUrl: site(`p${i}`) }));
    const links = cardPreloads(many);
    assert.equal(links.length, PRELOADED_CARDS);
    assert.ok(links.at(-1)!.includes(`/p${PRELOADED_CARDS - 1}?v=3 200w`));
  });

  /*
   * The copy a browser takes: the narrowest at least as wide as the drawn
   * width times the screen's density. The tiles' widths as a live page
   * measured them on 28.11 (a 1366 desktop 64, a 1440 one 88 beside the tray,
   * a laptop and phones 52).
   */
  const copyFor = (cssWidth: number, density: number) =>
    [200, 400, 800, 1200, 2000].find((w) => w >= cssWidth * density) ?? 2000;
  const preloadWidth = (window: number) => {
    const [, edge, small, wide] = /^\(max-width: (\d+)px\) (\d+)px, (\d+)px$/.exec(PRELOAD_SIZES)!;
    return window <= Number(edge) ? Number(small) : Number(wide);
  };

  it("makes a browser take the copy for the preload that the tile then asks for", () => {
    for (const [window, tile, densities] of [
      [360, 52, [2, 2.625, 3, 3.5]],
      [412, 52, [2.625, 3]],
      [1000, 52, [1, 1.25, 1.5, 2]],
      [1366, 64, [1, 1.25, 1.5, 2]],
      [1440, 88, [1, 1.25, 1.5, 2]],
    ] as const) {
      for (const density of densities)
        assert.equal(
          copyFor(preloadWidth(window), density),
          copyFor(tile, density),
          `${window} px at ${density}x`,
        );
    }
  });
});

// Coordinator, 29.11: a list's page took 3 s after a quiet while; its steps
// go out with it, to be read from the browser.
describe("stepTimes", () => {
  it("tells how long each step took from the start, and the whole, as Server-Timing", async () => {
    let at = 1_000;
    const timing = stepTimes(() => at);
    let finish!: () => void;
    const slow = new Promise<void>((resolve) => (finish = resolve));
    const shell = timing.step("shell", slow);
    at = 1_040.4;
    await timing.step("list", Promise.resolve("doc"));
    at = 1_300;
    finish();
    await shell;
    // A step that failed is timed too, and its failure is still the caller's.
    await assert.rejects(timing.step("section", Promise.reject(new Error("down"))));
    at = 1_310;
    const headers: Record<string, string> = {};
    timing.tell({ setHeader: (name: string, value: string) => (headers[name] = value) } as never);
    assert.equal(
      headers["Server-Timing"],
      "list;dur=40, shell;dur=300, section;dur=300, total;dur=310",
    );
  });
});

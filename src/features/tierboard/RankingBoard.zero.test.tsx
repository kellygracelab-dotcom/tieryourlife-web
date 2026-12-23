import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import type { PublishedList } from "../../api/types";
import type { Locale } from "../../lib/locale";
import { memoryStore } from "../../lib/storage";
import { plural, setStrings, strings, type Translation } from "../../strings";
import fr from "../../strings/locales/fr";
import ptBR from "../../strings/locales/pt-BR";
import ru from "../../strings/locales/ru";
import uk from "../../strings/locales/uk";
import { RankingBoard } from "./RankingBoard";

// 0, 1, 2 and 21 cards in the four languages whose plurals the audit counted
// (WB25): French and Portuguese call 0 "one", Russian and Ukrainian have a
// form for 21 of its own. An empty board says it has no card yet, with no
// check mark (Designer D03).
const LANGUAGES: [Locale, Translation][] = [
  ["fr", fr],
  ["pt-BR", ptBR],
  ["ru", ru],
  ["uk", uk],
];

const listOf = (count: number): PublishedList => ({
  id: "zero",
  title: "Nothing yet",
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "other",
  itemCount: count,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 0,
  takeCount: 0,
  tiers: [
    { label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" },
    { label: "A", caption: null, colorLight: "#c06a25", colorDark: "#e9a867" },
  ],
  items: Array.from({ length: count }, (_, i) => ({
    title: `Card ${i + 1}`,
    imageUrl: null,
    tierIndex: null,
  })),
});

/** Every card already in S, as this device kept it. */
function allPlacedStore(count: number) {
  const store = memoryStore();
  store.write(
    "tyl:draft:zero",
    JSON.stringify({
      listId: "zero",
      updatedAt: 0,
      itemCount: count,
      rows: [Array.from({ length: count }, (_, i) => i), []],
    }),
  );
  return store;
}

function renderAt(width: number, count: number) {
  Object.assign(window, { innerWidth: width, innerHeight: 800 });
  return render(
    <MemoryRouter>
      <RankingBoard list={listOf(count)} store={allPlacedStore(count)} />
    </MemoryRouter>,
  );
}

const had = { width: window.innerWidth, height: window.innerHeight };
afterEach(() => {
  Object.assign(window, { innerWidth: had.width, innerHeight: had.height });
  setStrings("en", null);
});

describe("an empty board in French, Portuguese, Russian and Ukrainian", () => {
  for (const [locale, translation] of LANGUAGES) {
    for (const [device, width] of [
      ["phone", 390],
      ["wide window", 1280],
    ] as const) {
      it(`says ${locale} has no card yet on a ${device}, with no check mark`, () => {
        setStrings(locale, translation);
        const { unmount } = renderAt(width, 0);
        expect(screen.getByText(strings.rank.noCards)).toBeInTheDocument();
        expect(document.querySelector(".pool__done-icon")).toBeNull();
        for (const n of [0, 1, 2]) {
          expect(screen.queryByText(plural(strings.rank.allPlaced, n))).toBeNull();
        }
        expect(screen.queryByText(strings.rank.allPlacedHint)).toBeNull();
        expect(screen.queryByText(strings.rank.trayAllPlaced)).toBeNull();
        unmount();
      });
    }
  }

  it("still says every card is placed, with its check mark, from one card on", () => {
    for (const [locale, translation] of LANGUAGES) {
      setStrings(locale, translation);
      for (const n of [1, 2, 21]) {
        for (const width of [390, 1280]) {
          const { unmount } = renderAt(width, n);
          // A phone's tray is one line, with no number (UX review of 23.12, item 7).
          const said =
            width === 390 ? strings.rank.trayAllPlaced : plural(strings.rank.allPlaced, n);
          expect(document.querySelector(".pool__done-title")).toHaveTextContent(said);
          expect(document.querySelector(".pool__done-icon")).not.toBeNull();
          expect(screen.queryByText(strings.rank.noCards)).toBeNull();
          unmount();
        }
      }
    }
  });
});

describe("the counts of placed cards and of cards to add", () => {
  it("says 1, 2 and 21 the way each language does", () => {
    const said = (locale: Locale, translation: Translation) => {
      setStrings(locale, translation);
      return [1, 2, 21].map((n) => plural(strings.rank.allPlaced, n));
    };
    expect(said("fr", fr)).toEqual([
      "La carte est placée",
      "Les 2 cartes sont placées",
      "Les 21 cartes sont placées",
    ]);
    expect(said("pt-BR", ptBR)).toEqual([
      "O cartão está colocado",
      "Os 2 cartões estão colocados",
      "Os 21 cartões estão colocados",
    ]);
  });

  // «Добавить карточек: 1» read like a form's field; the button now counts as speech does.
  it("adds 0, 1, 2, 5 and 21 cards in Russian and Ukrainian as people say it", () => {
    setStrings("ru", ru);
    expect([0, 1, 2, 5, 21].map((n) => plural(strings.new.pasteAdd, n))).toEqual([
      "Добавить 0 карточек",
      "Добавить 1 карточку",
      "Добавить 2 карточки",
      "Добавить 5 карточек",
      "Добавить 21 карточку",
    ]);
    setStrings("uk", uk);
    expect([0, 1, 2, 5, 21].map((n) => plural(strings.new.pasteAdd, n))).toEqual([
      "Додати 0 карток",
      "Додати 1 картку",
      "Додати 2 картки",
      "Додати 5 карток",
      "Додати 21 картку",
    ]);
  });
});

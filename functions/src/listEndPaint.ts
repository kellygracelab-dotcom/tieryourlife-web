import { escapeHtml } from "./og";
import { translatorFor } from "./previewWords";

/** What listEnd.ts gives, as far as it is drawn here. */
interface PaintedEnd {
  locale: string;
  text: string | null;
  lists: readonly { id: string; title?: string; names: Record<string, string> }[];
}

/** The heading over the lists, as the app says it (tests/config/list-end.test.ts holds the two together). */
export const SIMILAR_HEADING: Readonly<Record<string, string>> = {
  en: "Similar lists",
  uk: "Схожі списки",
  ru: "Похожие списки",
  de: "Ähnliche Listen",
  es: "Listas parecidas",
  fr: "Listes similaires",
  "pt-BR": "Listas parecidas",
  pl: "Podobne listy",
  tr: "Benzer listeler",
  ja: "似たリスト",
  ar: "قوائم مشابهة",
};

/** The same in the page itself, in the app's own classes; [query] keeps the page's language in its links. */
export function listEndPaint(end: PaintedEnd | null, query = ""): string {
  if (end === null) return "";
  const text = end.text === null ? "" : `<p class="list-end__about">${escapeHtml(end.text)}</p>`;
  const cards = end.lists.map((list) => {
    const name = translatorFor(null, list.names, end.locale).title(list.title ?? "");
    return (
      `<li><article class="list-card list-card--authorless">` +
      `<a class="list-card__main" href="/l/${encodeURIComponent(list.id)}${escapeHtml(query)}"><span class="art"></span>` +
      `<span class="list-card__text"><bdi class="list-card__title">${escapeHtml(name)}</bdi></span></a>` +
      `<span class="list-card__body" aria-hidden="true"><span class="list-card__count">&nbsp;</span></span></article></li>`
    );
  });
  // One list alone is a row at no width.
  const similar =
    cards.length < 2
      ? ""
      : `<section class="list-end__similar"><h2 class="list-end__heading">${escapeHtml(SIMILAR_HEADING[end.locale] ?? SIMILAR_HEADING.en!)}</h2>` +
        `<ul class="feed">${cards.join("")}</ul></section>`;
  return text === "" && similar === "" ? "" : `<div class="list-end">${text}${similar}</div>`;
}

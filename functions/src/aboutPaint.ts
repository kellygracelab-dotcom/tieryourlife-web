import { ABOUT_WORDS, TMDB_NOTICE } from "./aboutWords";
import { held, pageFirstPaint } from "./firstPaint";
import { IGDB_CREDIT } from "./igdbCredit";
import { escapeHtml, SITE_NAME } from "./og";

/** The app's page on Google Play, as AboutPage links to it (tests/config/about-words.test.ts holds the two together). */
export const PLAY_URL =
  "https://play.google.com/store/apps/details?id=com.artiuillab.tieryourlife&referrer=utm_source%3Dweb%26utm_medium%3Dabout";

const text = (words: string, more = ""): string =>
  `<p class="about__text${more}">${escapeHtml(words)}</p>`;

const row = (href: string, words: string, more = ""): string =>
  `<a class="about__row${more}" href="${escapeHtml(href)}" target="_blank" rel="noopener">` +
  `<span>${escapeHtml(words)}</span><span class="ms about__row-icon"></span></a>`;

const card = (title: string, inside: string): string =>
  `<section class="about__card"><h2 class="about__title">${escapeHtml(title)}</h2>${inside}</section>`;

/**
 * /about as the app draws it (src/pages/AboutPage.tsx), in the page itself: a
 * reader has its words before the scripts, and one without scripts at all.
 * The way to Google Play has a mark of its own: an iPhone is not offered it
 * (public/app-strip.js), as in the app.
 */
export function aboutPaint(locale: string): string {
  const words = ABOUT_WORDS[locale] ?? ABOUT_WORDS.en!;
  return pageFirstPaint(
    "about",
    `<div class="about"><h1 class="about__heading">${escapeHtml(words.title)}</h1>` +
      `<section class="about__card"><h2 class="about__title about__title--brand" translate="no">` +
      `<img src="/mark.png" alt="" width="40" height="40" />${SITE_NAME}</h2>${text(words.what)}</section>` +
      card(
        words.app,
        text(words.appBody) +
          row(PLAY_URL, words.get, " about__play") +
          text(words.computer, " about__text--quiet about__computer about__play"),
      ) +
      card(
        words.creditsTitle,
        text(words.catalogue) +
          text(words.otherSources) +
          `<p class="about__text"><span lang="en" dir="ltr">${IGDB_CREDIT.before}` +
          `<a href="${IGDB_CREDIT.url}" target="_blank" rel="noopener">${IGDB_CREDIT.name}</a></span></p>` +
          // The logo comes with the app; its room is kept.
          held("span", "about__tmdb", `<span style="width: 123px; height: 16px"></span>`) +
          `<p class="about__notice" lang="en" dir="ltr">${escapeHtml(TMDB_NOTICE)}</p>`,
      ) +
      card(
        words.dataTitle,
        row("/privacy.html", words.privacy) + row("/delete-account.html", words.deleteAccount),
      ) +
      `</div>`,
  );
}

import { held, pageFirstPaint } from "./firstPaint";
import { igdbCreditPaint } from "./igdbCredit";
import { escapeHtml, PRELOAD_ID, scriptJson } from "./og";

/*
 * What a section's or a topic's page carries besides the site's own (audit
 * WB30): its head, drawn before the scripts, and its data for the app. Pure:
 * searchPages.ts reads the documents, and the smokes make the page with this.
 */

const COLOUR = /^#[0-9a-f]{6}$/i;
/** The colours of a section without its own (src/features/sections/model.ts, Other's). */
const PLAIN_TINT = { light: "#55566A", dark: "#454656" };

function tintOf(section: { tint?: unknown }): { light: string; dark: string } {
  const tint = section.tint as { light?: unknown; dark?: unknown } | undefined;
  const { light, dark } = tint ?? {};
  return typeof light === "string" &&
    typeof dark === "string" &&
    COLOUR.test(light) &&
    COLOUR.test(dark)
    ? { light, dark }
    : PLAIN_TINT;
}

/**
 * The head of a section's or a topic's page as the app draws it, in the
 * section's colours, until the app takes over; and under it, unseen, the
 * links to what the page holds: the app draws them as cards and tiles, and a
 * reader of the page's own words alone finds them here.
 */
export function headPaint(
  section: { tint?: unknown },
  over: string | null,
  name: string,
  links: readonly { path: string; name: string }[],
  /** Whether games are seen on it: IGDB is then named under them. */
  games = false,
): string {
  const tint = tintOf(section);
  return pageFirstPaint(
    "section",
    `<section class="section-page"><header class="section-head">` +
      `<div class="section-head__art section-head__art--own" style="--tint-light: ${tint.light}; --tint-dark: ${tint.dark}"></div>` +
      `<div class="section-head__text">` +
      (over === null
        ? ""
        : `<span class="section-head__over"><span class="ms"></span>${escapeHtml(over)}</span>`) +
      `<h1 class="section-head__name">` +
      (over === null ? `<span class="ms section-head__icon"></span>` : "") +
      `${escapeHtml(name)}</h1>` +
      held("span", "btn follow follow--profile") +
      `</div></header>` +
      `<ul class="visually-hidden">${links
        .map(
          (link) =>
            `<li><a href="${escapeHtml(link.path)}" dir="auto">${escapeHtml(link.name)}</a></li>`,
        )
        .join("")}</ul>${igdbCreditPaint(games)}</section>`,
  );
}

/** The page's data for the app, as a list's page has its list (og.ts renderPage). */
export const withPreload = (html: string, preload: unknown): string =>
  html.replace(
    "</head>",
    () =>
      `    <script id="${PRELOAD_ID}" type="application/json">${scriptJson(preload)}</script>\n  </head>`,
  );

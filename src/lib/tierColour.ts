/**
 * B's light colour before 18.11.2026 (artboard 54): olive, now gold. Lists
 * keep the colour they were saved with; the old default is drawn as the new
 * one wherever a tier's colour is shown, as the app does. The dark B stays.
 */
export const OLD_B_LIGHT = "#A98B1F";
export const B_LIGHT = "#B88A00";

/** A tier's light colour as it is drawn: the old B as the new, anything else as it is. */
export const shownLight = (hex: string): string =>
  hex.trim().toLowerCase() === OLD_B_LIGHT.toLowerCase() ? B_LIGHT : hex;

/**
 * A box filled with a colour twice, by its background and by a shadow of the
 * same: Samsung's browser in its dark mode spares only the second (tokens.css,
 * --band-fill).
 */
export const painted = (colour: string) => ({
  backgroundColor: colour,
  boxShadow: `inset 0 0 0 100vmax ${colour}`,
});

/** The letter on a band in the light theme: white (tokens.css, --on-band). */
export const ON_BAND = "#FFFFFF";

/** The letter on a band in the dark theme: the app's near-black (tokens.css, .band's --on-band). */
export const DARK_LETTER = "#121318";

/**
 * WCAG AA for text below the large sizes: a band's caption, the ranked list's
 * badge, the tier editor's preview. A lone letter on a band is large and
 * needs only 3 to 1.
 */
export const SMALL_TEXT_FROM = 4.5;

function luminanceOf(hex: string): number | null {
  const digits = /^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1];
  if (digits === undefined) return null;
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((at) => {
    const c = parseInt(digits.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast between two "#RRGGBB" colours, 1 to 21; 1 for anything that is not one. */
export function contrastRatio(foreground: string, background: string): number {
  const a = luminanceOf(foreground);
  const b = luminanceOf(background);
  if (a === null || b === null) return 1;
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * The colour of small words on a band, as the phone chooses it (Codex AU13,
 * Android AD25): the theme's letter where it reads at 4.5 to 1; where it falls
 * short, as white does on A's orange (3.94) and B's gold (3.15), the other
 * letter, the dark theme's near-black or white, if that one reads better. The
 * band keeps the author's colour. The light theme's ordinary text, #1B1B21,
 * would reach only 4.35 on A, so it is not taken.
 */
export function smallTextOn(band: string, letter: string): string {
  const now = contrastRatio(letter, band);
  if (now >= SMALL_TEXT_FROM) return letter;
  const other = (luminanceOf(letter) ?? 0) >= 0.5 ? DARK_LETTER : ON_BAND;
  return contrastRatio(other, band) > now ? other : letter;
}

/**
 * A band's small words in each theme, as CSS custom properties beside its
 * --band-light and --band-dark: --words-light and --words-dark, which
 * tokens.css turns into the band's --band-words. A band with a caption takes
 * them for its letter too, as the phone does; one with only its letter, large,
 * is given none and keeps the theme's.
 */
export function smallWordsOn(colorLight: string, colorDark: string): Record<string, string> {
  const light = shownLight(colorLight);
  return {
    "--words-light": smallTextOn(light, ON_BAND),
    "--words-dark": smallTextOn(colorDark || light, DARK_LETTER),
  };
}

/** Whether a tier's caption has anything to show. */
export const hasCaption = (caption: string | null | undefined): boolean =>
  (caption ?? "").trim().length > 0;

import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * The longer hint when the field holds it whole, else the short one: a hint
 * cut in the middle of a word read as broken (Designer's audit 66, 13.12.2026:
 * "Search lists — anime, games, film" at 320 px). `width` measures a text in
 * the field's font; null while nothing can measure, and the long hint stays.
 */
export function fittedPlaceholder(
  long: string,
  short: string,
  room: number,
  width: (text: string) => number | null,
): string {
  const needed = width(long);
  return needed === null || room <= 0 || needed <= room ? long : short;
}

let canvas: HTMLCanvasElement | null = null;

/** A text's width in an element's own font, or null where the page cannot draw. */
function measureIn(element: HTMLElement): (text: string) => number | null {
  return (text) => {
    canvas ??= document.createElement("canvas");
    let context: CanvasRenderingContext2D | null = null;
    try {
      context = canvas.getContext("2d");
    } catch {
      return null;
    }
    if (context === null) return null;
    const style = getComputedStyle(element);
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return context.measureText(text).width;
  };
}

/** The room for text inside a field: its width less its padding. */
function roomIn(element: HTMLElement): number {
  const style = getComputedStyle(element);
  return (
    element.clientWidth -
    (parseFloat(style.paddingLeft) || 0) -
    (parseFloat(style.paddingRight) || 0)
  );
}

/**
 * The field's hint, long or short by the room it has, again whenever the
 * field's width changes (a phone turned, a scope chip beside it, the fonts
 * come).
 */
export function useFittedPlaceholder(
  field: RefObject<HTMLInputElement | null>,
  long: string,
  short: string,
): string {
  const [hint, setHint] = useState(long);
  useLayoutEffect(() => {
    const element = field.current;
    if (element === null) return;
    const fit = () => setHint(fittedPlaceholder(long, short, roomIn(element), measureIn(element)));
    fit();
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    void fonts?.ready.then(fit);
    if (typeof ResizeObserver === "undefined") return;
    const watcher = new ResizeObserver(fit);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [field, long, short]);
  return hint;
}

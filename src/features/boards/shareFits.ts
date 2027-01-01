import { useLayoutEffect, useState, type RefObject } from "react";

/** Share and the space after it, in a phone's head (boards.css). */
const SHARE = 52;
/** The space between two of the head's buttons. */
const GAP = 4;

/**
 * Whether a phone's head has no room for Share: on 320 px Publish in Russian
 * or German leaves none, and Share pushed ⋮ off the screen (Designer,
 * 01.01.2027). It is ⋮'s first item there. Measured by the words as they are
 * drawn, Share's own room counted whether or not it is shown, so the answer
 * does not change with it. Where nothing is laid out (jsdom) it fits.
 */
export function useShareInMenu(
  head: RefObject<HTMLElement | null>,
  /** Only where nothing in the row gives way. */
  asked: boolean,
  /** Anything that may change the row's words. */
  words: string,
): boolean {
  const [full, setFull] = useState(false);
  useLayoutEffect(() => {
    const row = head.current;
    if (!asked || row === null) return;
    const check = () => {
      const room = row.clientWidth;
      if (room === 0) return;
      const buttons = [
        ...row.querySelectorAll<HTMLElement>(
          ":scope > .list-head__back, .list-head__tools > .publish-button, .list-head__tools > .play-button, .list-head__tools > .menu:last-child",
        ),
      ];
      const taken = buttons.reduce((sum, button) => {
        const { marginInlineStart, marginInlineEnd } = getComputedStyle(button);
        return (
          sum +
          button.offsetWidth +
          (parseFloat(marginInlineStart) || 0) +
          (parseFloat(marginInlineEnd) || 0) +
          GAP
        );
      }, SHARE);
      setFull(taken > room);
    };
    check();
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    sizes?.observe(row);
    // The words may be drawn anew once their font is here.
    void document.fonts?.ready.then(check);
    return () => sizes?.disconnect();
  }, [head, asked, words]);
  return asked && full;
}

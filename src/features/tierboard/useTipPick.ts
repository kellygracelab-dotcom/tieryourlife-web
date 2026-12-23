import { useCallback, useEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { shownTip, subscribeToShownTip } from "../../ui/tipShown";

/** A finger's click comes a moment after it is let go; the pick waits that long for it. */
const CLICK_MS = 300;

/**
 * The card the newcomer's first tip rings on this board, picked while the tip
 * is up (UX review 23.12, 15): a tier's press or its number key places it. It
 * comes from the tip alone and is not the board's own pick, so it is no step
 * of the board's and goes with the tip. A press closes the tip as it lands:
 * one that lands on a tier keeps the pick until it is over, and places it.
 */
export function useTipPick(board: RefObject<HTMLElement | null>): number | null {
  const ringed = useSyncExternalStore(
    subscribeToShownTip,
    useCallback(() => {
      const tip = shownTip();
      if (tip === null || tip.id !== "place" || !board.current?.contains(tip.at)) return null;
      return Number(tip.at.dataset.item);
    }, [board]),
  );
  const [pressed, setPressed] = useState<number | null>(null);

  useEffect(() => {
    if (ringed === null) return;
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      const tier = event.target.closest("[data-drop^='tier:']");
      if (tier !== null && board.current?.contains(tier)) setPressed(ringed);
    };
    // On the window, so before the tip hears the press and goes.
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [board, ringed]);

  useEffect(() => {
    if (pressed === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const over = () => setPressed(null);
    const onUp = () => {
      clearTimeout(timer);
      timer = setTimeout(over, CLICK_MS);
    };
    window.addEventListener("pointerup", onUp);
    // The finger was scrolling the page.
    window.addEventListener("pointercancel", over);
    window.addEventListener("blur", over);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", over);
      window.removeEventListener("blur", over);
    };
  }, [pressed]);

  return ringed ?? pressed;
}

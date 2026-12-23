import { useLayoutEffect, useState, type RefObject } from "react";

interface CardBox {
  width: number;
  height: number;
}

/**
 * A game's cards' size as drawn on `stage`, in whole pixels, which every
 * card's picture is picked for; null until one is there. `turn` is whatever
 * brings another card element: it is found again when that changes.
 */
export function useCardBox(stage: RefObject<HTMLElement | null>, turn: unknown): CardBox | null {
  const [cardBox, setCardBox] = useState<CardBox | null>(null);
  useLayoutEffect(() => {
    const card = stage.current?.querySelector<HTMLElement>(".duel-card") ?? null;
    if (card === null) return;
    const measure = () => {
      // As laid out, not as drawn: a card is measured while it still rises.
      const width = Math.round(card.offsetWidth);
      const height = Math.round(card.offsetHeight);
      if (width > 0 && height > 0)
        setCardBox((was) =>
          was !== null && was.width === width && was.height === height ? was : { width, height },
        );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, [stage, turn]);
  return cardBox;
}

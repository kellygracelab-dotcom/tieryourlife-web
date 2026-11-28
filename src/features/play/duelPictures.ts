import { useEffect, useRef } from "react";
import { longerSide, sizedFor, type Box } from "../../lib/pictureSize";
import { privatePicturePath } from "../../lib/privatePictureRef";
import { cardOf, type PlayBoard } from "./board";
import { currentPair, pick, skip, type Game } from "./game";

/**
 * The one address a duel card's picture is asked by: the copy that covers the
 * card's longer side on this screen, picked here, not by the browser
 * (Danylo, 29.11: "the picture is blurry first, sharp half a second later",
 * and quality comes first). With srcset and a measured `sizes` a browser took
 * a small copy, learnt the picture's shape when it came and took a larger
 * one; one address is asked for once, so the next pairs can be fetched ahead
 * and the card shows them sharp at once.
 */
export function duelPictureUrl(url: string, box: Box, density: number): string {
  const sized = sizedFor(url, box);
  if (sized.srcSet === undefined) return sized.src;
  const offers = sized.srcSet.split(", ").map((offer) => {
    const at = offer.lastIndexOf(" ");
    const size = offer.slice(at + 1);
    return { src: offer.slice(0, at), value: Number(size.slice(0, -1)), unit: size.slice(-1) };
  });
  const needed = offers[0]?.unit === "w" ? Math.ceil(longerSide(box)) * density : density;
  const fits = [...offers].sort((a, b) => a.value - b.value);
  return (fits.find((offer) => offer.value >= needed - 1e-9) ?? fits.at(-1))?.src ?? sized.src;
}

/** How many answers ahead the next cards' pictures are fetched, and how many cards at most. */
export const AHEAD = 2;
export const AHEAD_CARDS = 10;

/**
 * The cards of the pairs that can come next, nearest first: after either pick
 * or a skip, and after those again (Danylo, 29.11: after each choice the cards
 * were grey before their pictures came). Those on screen are left out.
 */
export function upcomingCards(game: Game, depth = AHEAD, limit = AHEAD_CARDS): string[] {
  const now = currentPair(game);
  const onScreen = new Set(now === null ? [] : now.map((card) => game.ids[card]));
  const found: string[] = [];
  let level: Game[] = [game];
  for (let step = 0; step < depth && found.length < limit; step++) {
    const next: Game[] = [];
    for (const from of level) {
      const pair = currentPair(from);
      if (pair === null) continue;
      for (const after of [pick(from, pair[0]), pick(from, pair[1]), skip(from)]) {
        next.push(after);
        const coming = currentPair(after);
        for (const card of coming ?? []) {
          const id = after.ids[card];
          if (id === undefined || onScreen.has(id) || found.includes(id)) continue;
          found.push(id);
        }
      }
    }
    level = next;
  }
  return found.slice(0, limit);
}

/**
 * Fetches the coming cards' pictures, at the address their card will ask for,
 * and decodes them, so a card that rises shows its picture at once. Kept while
 * they may still come; a private picture is read by its card, as before.
 */
export function useDuelAhead(board: PlayBoard, game: Game, box: Box | null, density: number): void {
  const kept = useRef(new Map<string, HTMLImageElement>());
  useEffect(() => {
    if (box === null || typeof Image === "undefined") return;
    const wanted = new Set<string>();
    for (const id of upcomingCards(game)) {
      const url = cardOf(board, id).imageUrl;
      if (url === null || privatePicturePath(url) !== null) continue;
      const src = duelPictureUrl(url, box, density);
      wanted.add(src);
      if (kept.current.has(src)) continue;
      const image = new Image();
      image.decoding = "async";
      image.src = src;
      void image.decode().catch(() => undefined);
      kept.current.set(src, image);
    }
    // The ones no pair can bring any more are let go: the browser's cache keeps them.
    for (const src of [...kept.current.keys()]) if (!wanted.has(src)) kept.current.delete(src);
  }, [board, game, box, density]);
}

import { useEffect, useRef } from "react";
import { isReadable, mediaSrc } from "../../../functions/src/publicMedia";
import { longerSide, sizedFor, type Box } from "../../lib/pictureSize";
import { privatePicturePath } from "../../lib/privatePictureRef";
import { cardOf, type PlayBoard } from "./board";
import { currentPair, pick, skip, type Game } from "./game";
import { cardToSort, comingToSort } from "./quickGame";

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

/** A card's picture on its way, asked for as the card itself asks (MediaImage.tsx): otherwise Safari asks twice. */
function askedAhead(src: string): HTMLImageElement {
  const image = new Image();
  const address = mediaSrc(src);
  if (isReadable(address)) image.crossOrigin = "anonymous";
  image.decoding = "async";
  image.src = address;
  return image;
}

/** How many answers ahead the next cards' pictures are fetched, and how many cards at most. */
export const AHEAD = 2;
export const AHEAD_CARDS = 10;
/**
 * How long the next cards wait at most for the pair on the screen: fetched
 * together, the first pair came last of six and stayed grey 0.66-0.79 s
 * instead of 0.42-0.50 (QA, after #308, 29.11).
 */
export const PAIR_FIRST_MS = 1_500;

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

/** Which cards a screen shows of a game, and which come next, nearest first, by id. */
export interface CardsAhead {
  onScreen: (game: Game) => string[];
  coming: (game: Game) => string[];
}

export const DUEL_CARDS: CardsAhead = {
  onScreen: (game) => (currentPair(game) ?? []).flatMap((card) => game.ids[card] ?? []),
  coming: (game) => upcomingCards(game),
};

/** How many cards ahead Quick sort fetches: a tap takes a second, a picture may take one too. */
const SORT_AHEAD = 4;

export const SORT_CARDS: CardsAhead = {
  onScreen: (game) => {
    const card = cardToSort(game);
    return card === null ? [] : [game.ids[card] ?? ""];
  },
  coming: (game) => comingToSort(game, SORT_AHEAD),
};

/**
 * Fetches the coming cards' pictures, at the address their card will ask for,
 * and decodes them, so a card that rises shows its picture at once. They are
 * asked for once the cards on the screen have come (or PAIR_FIRST_MS has
 * passed), not beside them. Kept while they may still come; a private picture
 * is read by its card, as before.
 */
export function usePicturesAhead(
  board: PlayBoard,
  game: Game,
  box: Box | null,
  density: number,
  cards: CardsAhead,
): void {
  const kept = useRef(new Map<string, HTMLImageElement>());
  useEffect(() => {
    if (box === null || typeof Image === "undefined") return;
    const addressOf = (id: string): string | null => {
      const url = cardOf(board, id).imageUrl;
      return url === null || privatePicturePath(url) !== null
        ? null
        : duelPictureUrl(url, box, density);
    };
    // The cards on the screen, by the same addresses they ask themselves: one request each.
    const onScreen = cards
      .onScreen(game)
      .map(addressOf)
      .filter((src): src is string => src !== null);
    let active = true;
    const fetchAhead = () => {
      if (!active) return;
      const wanted = new Set<string>(onScreen);
      for (const id of cards.coming(game)) {
        const src = addressOf(id);
        if (src === null) continue;
        wanted.add(src);
        if (kept.current.has(src)) continue;
        const image = askedAhead(src);
        void image.decode().catch(() => undefined);
        kept.current.set(src, image);
      }
      // The ones no answer can bring any more are let go: the browser's cache keeps them.
      for (const src of [...kept.current.keys()]) if (!wanted.has(src)) kept.current.delete(src);
    };
    const came = onScreen.map((src) => {
      const ahead = kept.current.get(src);
      if (ahead !== undefined && ahead.complete) return Promise.resolve();
      const image = ahead ?? askedAhead(src);
      kept.current.set(src, image);
      return image.decode().catch(() => undefined);
    });
    const timer = setTimeout(fetchAhead, PAIR_FIRST_MS);
    void Promise.all(came).then(() => {
      clearTimeout(timer);
      fetchAhead();
    });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [board, game, box, density, cards]);
}

import { useSaid } from "../../lib/authorsWords";
import { letterKept } from "../../lib/translator";
import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { MediaImage } from "../../ui/MediaImage";
import { cardLabel } from "../../lib/cardText";
import { shownLight } from "../../lib/tierColour";
import { plural, strings } from "../../strings";
import { cardOf, type PlayBoard } from "./board";
import "./play.css";

/** How many tiers a preview draws; the rest are counted under them, unless that is the standard list's fifth. */
const TIERS_SHOWN = 4;
const ALL_SHOWN = 5;
/** A row's cards before its room is known, or where it cannot be measured. */
const CARDS_SHOWN = 5;

/** The sizes play.css draws a row in: a card, one that is only a name, the gap, room for "+41". */
const SIZES = {
  plain: { card: 34, name: 48, gap: 5, more: 40 },
  mini: { card: 22, name: 22, gap: 3, more: 34 },
} as const;

interface TierPreviewProps {
  /** Each tier's card ids, the board's tiers in order. */
  rows: readonly (readonly string[])[];
  board: PlayBoard;
  /** The cards still unsure, drawn dashed. */
  dashed: ReadonlySet<string>;
  /** The saved game's card draws it small. */
  mini?: boolean;
  /** How many cards stay in Cards left, said under the tiers. */
  left?: number;
  /** What a dashed card means: said only while one is in sight, not behind a "+N". */
  unsure?: string;
}

/** How many of a row's cards fit `room`, with "+N" beside them when some do not. */
function fitting(widths: readonly number[], room: number, gap: number, more: number): number {
  let used = 0;
  let fit = 0;
  for (const [at, width] of widths.entries()) {
    used += width + (at === 0 ? 0 : gap);
    if (used > room) break;
    // The last one needs no "+N" after it.
    if (at === widths.length - 1 || used + gap + more <= room) fit = at + 1;
  }
  return fit;
}

/** A name's type on its card, from the design's 9/11 down; the line is 2 px more. */
const NAME_SIZES = [9, 8, 7] as const;
const [NAME_LARGEST] = NAME_SIZES;
const NAME_LINES = 3;

/**
 * A card's name where there is no picture, no word of it broken: a word wider
 * than the card is set smaller, and one too long even so ends in an ellipsis,
 * the rest of the name with it (Designer, 23.12). Words are what stands
 * between spaces; Japanese has none and breaks where its own rules let it.
 */
function PreviewName({ name }: { name: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState<{ size: number; cut: number | null }>({
    size: NAME_LARGEST,
    cut: null,
  });
  const words = name.trim().split(/\s+/);
  useLayoutEffect(() => {
    const span = box.current;
    // Measured once for a name: the card is the same size in every window.
    if (span === null || fit.cut !== null) return;
    const drawn = [...span.querySelectorAll<HTMLElement>("[data-word]")];
    const [first] = drawn;
    if (first === undefined) return;
    const seen = first.offsetTop + NAME_LINES * (fit.size + 2);
    // A word under the last line is not seen, and shrinks nothing.
    const wide = drawn.findIndex(
      (word) => word.offsetWidth > span.clientWidth && word.offsetTop < seen,
    );
    if (wide === -1) return;
    const smaller = NAME_SIZES.find((size) => size < fit.size);
    setFit(smaller === undefined ? { ...fit, cut: wide } : { size: smaller, cut: null });
  }, [fit]);
  const shown = fit.cut === null ? words : words.slice(0, fit.cut + 1);
  return (
    <>
      <span
        ref={box}
        className={
          fit.cut === null ? "tier-preview__name" : "tier-preview__name tier-preview__name--cut"
        }
        style={{ fontSize: fit.size, lineHeight: `${fit.size + 2}px` }}
        aria-hidden={fit.cut === null ? undefined : true}
      >
        {shown.map((word, at) => (
          <Fragment key={at}>
            {at > 0 && " "}
            <span data-word="" className={at === fit.cut ? "tier-preview__cut" : undefined}>
              {word}
            </span>
          </Fragment>
        ))}
      </span>
      {fit.cut !== null && <span className="play-hidden">{name}</span>}
    </>
  );
}

/**
 * The tiers a game gives, small: "Paused", the end of a game and a saved
 * game's card. The first tiers with cards in them, each a letter and as
 * many cards as its line holds, the others counted.
 */
export function TierPreview({
  rows,
  board,
  dashed,
  mini = false,
  left = 0,
  unsure,
}: TierPreviewProps) {
  const said = useSaid();
  const list = useRef<HTMLUListElement>(null);
  const [room, setRoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    const box = list.current;
    if (box === null) return;
    const measure = () => {
      const line = box.querySelector<HTMLElement>(".tier-preview__cards");
      const width = line?.clientWidth ?? 0;
      setRoom(width > 0 ? width : null);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const filled = board.tiers
    .map((tier, index) => ({ tier, ids: rows[index] ?? [] }))
    .filter((row) => row.ids.length > 0);
  const shown = filled.slice(0, filled.length > ALL_SHOWN ? TIERS_SHOWN : ALL_SHOWN);
  const more = filled.length - shown.length;
  const size = SIZES[mini ? "mini" : "plain"];
  const lines = shown.map(({ tier, ids }) => {
    const cards = ids.map((id) => cardOf(board, id));
    const widths = cards.map((card) => (card.imageUrl === null ? size.name : size.card));
    const fit =
      room === null
        ? Math.min(CARDS_SHOWN, cards.length)
        : fitting(widths, room, size.gap, size.more);
    return { tier, cards, fit };
  });
  const dashes = lines.some(({ cards, fit }) =>
    cards.slice(0, fit).some((card) => dashed.has(card.id)),
  );

  return (
    <>
      <ul ref={list} className={mini ? "tier-preview tier-preview--mini" : "tier-preview"}>
        {lines.map(({ tier, cards, fit }) => {
          return (
            <li key={tier.id} className="tier-preview__tier">
              <span
                className="tier-preview__band band"
                style={
                  {
                    "--band-light": shownLight(tier.colorLight),
                    "--band-dark": tier.colorDark,
                  } as CSSProperties
                }
                title={tier.caption ?? undefined}
                {...said(tier.label)}
                {...letterKept(tier.label)}
              >
                {tier.label}
              </span>
              <span className="tier-preview__cards">
                {cards.slice(0, fit).map((card) => (
                  <span
                    key={card.id}
                    className={`tier-preview__card${card.imageUrl === null ? " tier-preview__card--name" : ""}${dashed.has(card.id) ? " tier-preview__card--dashed" : ""}`}
                    {...said(card.name)}
                  >
                    {card.imageUrl !== null ? (
                      <MediaImage src={card.imageUrl} alt={cardLabel(card.name)} />
                    ) : mini ? (
                      // No room for a name: its first letter, the name read out.
                      <>
                        <span aria-hidden="true">{[...card.name.trim()][0] ?? ""}</span>
                        <span className="play-hidden">{cardLabel(card.name)}</span>
                      </>
                    ) : (
                      <PreviewName key={card.name} name={cardLabel(card.name)} />
                    )}
                  </span>
                ))}
                {fit < cards.length && (
                  <span className="tier-preview__more">+{cards.length - fit}</span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {more > 0 && !mini && (
        <p className="tier-preview__rest">{plural(strings.card.moreTiers, more)}</p>
      )}
      {left > 0 && <p className="tier-preview__note">{plural(strings.play.stayInPool, left)}</p>}
      {unsure !== undefined && dashes && <p className="tier-preview__note">{unsure}</p>}
    </>
  );
}

import { useSaid } from "../../lib/authorsWords";
import type { CSSProperties } from "react";
import {
  canvasMeasure,
  captionFitter,
  nameFitter,
  NAME_TYPE,
  BOARD_NAME_TYPE,
  type BoardSize,
  type NameFit,
  type NameShape,
} from "./nameFit";

export type FitName = (name: string, board: BoardSize, shape?: NameShape) => NameFit;

// Made at the first name drawn and shared by every board after it. Without a
// canvas to measure on, a name starts at its size and leans on hyphens.
let shared: FitName | null = null;
const fitShared: FitName = (name, board, shape = "poster") => {
  if (shared === null) {
    const measure = canvasMeasure();
    shared =
      measure === null
        ? (_, at, kind) => ({
            size: (kind === "board" ? BOARD_NAME_TYPE : NAME_TYPE)[at].start,
            hyphenate: true,
          })
        : nameFitter(measure);
  }
  return shared(name, board, shape);
};

interface CardNameProps {
  title: string;
  board: BoardSize;
  /** On the board's name tile (`.tile--name`), which keeps the whole name in its three lines. */
  onBoard?: boolean;
  /** How the name is fitted; measured on a canvas unless a test says otherwise. */
  fit?: FitName;
}

/**
 * A card's name where it has no picture: as large as its longest word allows.
 * A word too long even at the smallest size is hyphenated, and broken anyway
 * where the browser has no hyphens for its language, rather than cut off at
 * the tile's edge.
 */
export function CardName({ title, board, onBoard = false, fit = fitShared }: CardNameProps) {
  const said = useSaid();
  const { size, hyphenate } = fit(title, board, onBoard ? "board" : "poster");
  return (
    <span
      className="tile__name"
      {...said(title)}
      style={{
        fontSize: size,
        hyphens: hyphenate ? "auto" : "manual",
        overflowWrap: hyphenate ? "break-word" : undefined,
      }}
    >
      {title}
    </span>
  );
}

// How far the type goes for a caption's longest word, on the canvas the names use.
let captionShared: ((title: string) => number | null) | undefined;
const fitCaption = (title: string): number | null => {
  if (captionShared === undefined) {
    const measure = canvasMeasure();
    captionShared = measure === null ? () => null : captionFitter(measure);
  }
  return captionShared(title);
};

/**
 * A pictured card's name along the picture's foot, white on a shade, two
 * lines at most (artboard 36): which picture is History and which is Art reads
 * without a hover, on a phone too. Hidden where the reader turned names off
 * (cardNames.ts); the button's own label already names it to a screen reader.
 */
export function TileCaption({
  title,
  fit = fitCaption,
}: {
  title: string;
  /** Type a px of room gives the longest word; measured on a canvas unless a test says otherwise. */
  fit?: (title: string) => number | null;
}) {
  const said = useSaid();
  if (title.trim() === "") return null;
  const type = fit(title);
  return (
    <span
      className="tile__caption"
      aria-hidden="true"
      {...said(title)}
      // How much of the card's width one px of type takes for the longest
      // word: board.css makes the type as large as the card lets that word be
      // whole on one line (artboard 36; "Interstell / ar", 17.11).
      style={type === null ? undefined : ({ "--caption-fit": type.toFixed(4) } as CSSProperties)}
    >
      {title}
    </span>
  );
}

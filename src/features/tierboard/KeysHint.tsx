import { fill, strings } from "../../strings";

/** How much of a card's name the line shows, in letters; a Japanese one takes the room of two. */
const NAME_ROOM = 24;
/** Letters written wide: kana, Han, Hangul and the full-width forms. */
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]/;

/** The name as the line shows it: whole while it is short, cut with … past that. */
export function nameInHint(name: string): string {
  const letters = Array.from(name);
  let room = NAME_ROOM;
  const kept = letters.findIndex((letter) => {
    room -= WIDE.test(letter) ? 2 : 1;
    return room < 0;
  });
  if (kept === -1) return name;
  const cut = letters.slice(0, kept - 1).join("");
  return `${cut.replace(/[\s:;,.–—-]+$/, "")}…`;
}

/** As wide as any name shown: figures are wider than most letters. */
const LONGEST = "0000 000000 00000 000000";

interface KeysHintProps {
  /** The tiers' number keys, "1–5". */
  keys: string;
  /** The picked card's name; null with none picked. */
  name: string | null;
  /** The picked card waits in the pool rather than stands in a tier. */
  waiting: boolean;
}

/**
 * How to place a card by mouse and keys. The room it takes is the same
 * whichever card is picked, and with none: a long name wrapped the line and
 * the cards under it moved down under the pointer (QA, 23.12.2026). The room
 * is that of the words themselves, laid out unseen from the two attributes.
 */
export function KeysHint({ keys, name, waiting }: KeysHintProps) {
  const rest = fill(strings.rank.hintPick, { keys });
  const words = waiting ? strings.rank.hintPlace : strings.rank.hintMove;
  return (
    <p
      className="pool__hint pool__hint--keys pool__hint--room"
      data-rest={rest}
      data-picked={fill(strings.rank.hintPlace, { name: LONGEST })}
    >
      <span className="pool__hint-words">
        {name === null ? rest : fill(words, { name: nameInHint(name) })}
      </span>
    </p>
  );
}

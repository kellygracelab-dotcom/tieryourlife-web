import { useSaid } from "../../lib/authorsWords";
import { letterKept } from "../../lib/translator";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { cardLabel, isNamed } from "../../lib/cardText";
import { shownLight, smallWordsOn } from "../../lib/tierColour";
import { fill, formatCount, plural, strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { useModal } from "../../ui/useModal";
import { cardOf, type PlayBoard, type PlayTier } from "./board";
import { CardFace } from "./CardFace";
import { duelPictureUrl, SORT_CARDS, usePicturesAhead } from "./duelPictures";
import { canUndo, gameProgress, undo, type Game } from "./game";
import { typing, undoChord, undoKey } from "./keys";
import { duelNow, nameOf } from "./labels";
import { SIDEWAYS, useMedia } from "./media";
import { cardToSort, skipCard, sortedCounts, sortInto } from "./quickGame";
import { useCardBox } from "./useCardBox";
import { fittedSize } from "./useFitText";
import "./play.css";
import "./sort.css";

/** A second press of the same button by a mouse or a finger this soon is a bounce, not an answer for the next card. */
export const BOUNCE_MS = 150;

interface SortLayerProps {
  /** A Quick sort with cards still to sort. */
  game: Game;
  board: PlayBoard;
  /** A tier, a skip or an undo: the game after it. */
  onChange: (game: Game) => void;
  /** ✕ and Escape: "Paused" once a card was given a tier, out of the game before. */
  onPause: () => void;
  /** The browser's Back: the page keeps the game and says so. */
  onQuit: () => void;
  /** "Paused" is open over the card, which has the keys and the focus. */
  paused?: boolean;
}

/**
 * Quick sort's first part (design brief of 22.12): one card at a time, and
 * the board's tiers as buttons in their colours under it, each with how many
 * cards it has been given. A layer over the whole site like the duels', which
 * follow it in the same place, with the same header, bar, Undo and ✕. The
 * next card takes the last one's place at once and only its picture and name
 * change: nothing on the screen moves, so a finger or a key can stay where
 * it is for two hundred cards.
 */
export function SortLayer({
  game,
  board,
  onChange,
  onPause,
  onQuit,
  paused = false,
}: SortLayerProps) {
  const said = useSaid();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  useModal(box, onPause, ".duel__title", onQuit);
  const sideways = useMedia(SIDEWAYS);
  const fine = useMedia("(pointer: fine)");
  const density = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  const cardBox = useCardBox(stage, sideways);
  usePicturesAhead(board, game, cardBox, density, SORT_CARDS);

  const tiers = useMemo(
    () => (game.into ?? []).flatMap((uid) => board.tiers.find((tier) => tier.id === uid) ?? []),
    [game.into, board],
  );
  const place = useMemo(() => cardToSort(game), [game]);
  const card = place === null ? null : cardOf(board, game.ids[place] ?? "");
  const progress = useMemo(() => gameProgress(game), [game]);
  const counts = sortedCounts(game);
  // The tier the last card went into, whose count moves; an Undo has none.
  const [hit, setHit] = useState<number | null>(null);

  const pressed = useRef<{ answer: number | "skip"; at: number } | null>(null);
  const act = (answer: number | "skip" | "undo", bounces = false) => {
    if (answer === "undo") {
      if (!canUndo(game)) return;
      setHit(null);
      onChange(undo(game));
      return;
    }
    if (place === null || (typeof answer === "number" && answer >= tiers.length)) return;
    const now = performance.now();
    const before = pressed.current;
    if (bounces && before?.answer === answer && now - before.at < BOUNCE_MS) return;
    pressed.current = { answer, at: now };
    setHit(answer === "skip" ? null : answer);
    onChange(answer === "skip" ? skipCard(game) : sortInto(game, answer));
  };

  /** ← and → go from tier to tier, as they are drawn; onto the first from anywhere else. */
  const along = (key: string) => {
    const buttons = [...(row.current?.querySelectorAll("button") ?? [])];
    const from = buttons.findIndex((button) => button === document.activeElement);
    const rtl = row.current !== null && getComputedStyle(row.current).direction === "rtl";
    const step = (key === "ArrowLeft") === rtl ? 1 : -1;
    buttons[from === -1 ? 0 : from + step]?.focus();
  };

  // The key listener is added once; it reaches the latest game through here.
  const latest = useRef({ act, along, tiers, held: paused });
  useEffect(() => {
    latest.current = { act, along, tiers, held: paused };
  });
  useEffect(() => {
    // Caught on the way down, before the board's own keys hear it, as the
    // duels do. Escape and Tab go on to useModal; a key held down counts once.
    const onKey = (event: KeyboardEvent) => {
      const { act: answer, along: move, tiers: into, held } = latest.current;
      if (event.key === "Escape" || event.key === "Tab" || held) return;
      event.stopPropagation();
      if (undoChord(event)) {
        if (typing(event.target)) return;
        event.preventDefault();
        if (!event.repeat) answer("undo");
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        move(event.key);
        return;
      }
      const tier = tierOfKey(event, into);
      const said = tier ?? (event.key === "ArrowDown" ? "skip" : undoKey(event) ? "undo" : null);
      if (said === null) return;
      event.preventDefault();
      if (!event.repeat) answer(said);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Undo is greyed out on the first card with the focus on it: the focus stays in the layer.
  useEffect(() => {
    if (!paused && !box.current?.contains(document.activeElement)) stage.current?.focus();
  }, [game, paused]);

  const { n, total } = duelNow(progress);
  const title = fill(strings.play.cardOf, { n, total });
  const line = fill(strings.play.quickInto, {
    from: tiers[0]?.label ?? "",
    to: tiers.at(-1)?.label ?? "",
  });
  const name = card === null ? "" : cardLabel(card.name);

  const quit = (
    <button type="button" className="duel__icon" aria-label={strings.play.quit} onClick={onPause}>
      <Icon name="close" />
    </button>
  );
  const undoButton = (
    <button
      type="button"
      className="duel__icon"
      aria-label={strings.play.undoPick}
      onClick={() => act("undo")}
      disabled={!canUndo(game)}
    >
      <Icon name="undo" />
    </button>
  );
  const heading = (
    <>
      <h2 className="duel__title" tabIndex={-1} aria-describedby={`${id}-card`}>
        {title}
      </h2>
      <p className="duel__line">{line}</p>
    </>
  );
  const shown = card !== null && (
    <div className="sort__card">
      <div
        // Keyed by its turn: each card comes in anew, and one undone back to does too.
        key={progress.asked}
        className={`duel-card sort-card${card.imageUrl === null ? " duel-card--text" : ""}`}
        role="img"
        aria-label={name}
      >
        <CardFace
          card={card}
          picture={(url) => (cardBox === null ? null : duelPictureUrl(url, cardBox, density))}
        />
      </div>
      {/* The name's lines are kept for a card without them too, so what is under it stays put. */}
      <p className="duel-card__name sort__name" aria-hidden="true" {...said(card.name)}>
        {card.imageUrl !== null && isNamed(card.name) ? card.name : ""}
      </p>
    </div>
  );
  const answers = (
    <>
      <div
        ref={row}
        className="sort__tiers"
        role="group"
        aria-label={strings.play.stageSort}
        style={{ "--sort-tiers": tiers.length } as CSSProperties}
      >
        {tiers.map((tier, at) => (
          <TierButton
            key={tier.id}
            tier={tier}
            digit={at + 1}
            letter={letterOf(tier, tiers)}
            count={counts[at] ?? 0}
            hit={hit === at}
            fine={fine}
            onPress={(bounces) => act(at, bounces)}
          />
        ))}
      </div>
      <button
        type="button"
        className="btn duel__skip"
        aria-keyshortcuts="ArrowDown"
        title={fine ? "↓" : undefined}
        onClick={(event) => act("skip", event.detail > 0)}
      >
        {strings.play.skip}
      </button>
      <p className="duel__help">{strings.play.quickSkipHint}</p>
    </>
  );

  return createPortal(
    <div
      ref={box}
      className={sideways ? "duel duel--side duel--sort" : "duel duel--sort"}
      role="dialog"
      aria-modal="true"
      aria-label={nameOf(game)}
    >
      {!sideways && (
        <header className="duel__head">
          {quit}
          <div className="duel__heading">{heading}</div>
          {undoButton}
        </header>
      )}
      <div className="duel__bar">
        <span
          className="duel__done"
          style={{ inlineSize: `${Math.round((progress.asked / progress.total) * 1000) / 10}%` }}
        />
      </div>
      <p className="play-hidden" aria-live="polite">
        {title}. <span id={`${id}-card`}>{name}</span>
      </p>
      {sideways ? (
        <div className="duel__side">
          <div className="duel__strip">
            {quit}
            {undoButton}
          </div>
          <div ref={stage} className="duel__stage" tabIndex={-1}>
            {shown}
            <div className="sort__panel">
              {heading}
              {answers}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div ref={stage} className="duel__stage" tabIndex={-1}>
            {shown}
          </div>
          <footer className="duel__foot">{answers}</footer>
        </>
      )}
    </div>,
    document.body,
  );
}

const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const graphemes = (text: string): string[] =>
  [...letters.segment(text.trim())].map(({ segment }) => segment);

/** A tier's one letter, which its key picks it by, unless a tier above it has the same. */
function letterOf(tier: PlayTier, tiers: readonly PlayTier[]): string | null {
  const only = (one: PlayTier) => {
    const [first = "", ...rest] = graphemes(one.label);
    return rest.length === 0 && /^\p{L}/u.test(first) ? first.toLowerCase() : null;
  };
  const letter = only(tier);
  return letter !== null && tiers.find((one) => only(one) === letter) === tier ? letter : null;
}

/**
 * 1 to 6 by the tiers' order, and a tier of one letter by that letter: as it
 * is typed, or by its key's place where another alphabet is on, as Z is. A
 * tier named U or Z has its letter before Undo does.
 */
function tierOfKey(event: KeyboardEvent, tiers: readonly PlayTier[]): number | null {
  const digit =
    /^[1-9]$/.exec(event.key)?.[0] ??
    // Where the row of digits types something else: French, Arabic.
    (event.shiftKey ? undefined : /^Digit([1-9])$/.exec(event.code)?.[1]);
  if (digit !== undefined) {
    return Number(digit) <= tiers.length ? Number(digit) - 1 : null;
  }
  const of = (letter: string) => {
    const at = tiers.findIndex((tier) => letterOf(tier, tiers) === letter);
    return at === -1 ? null : at;
  };
  const typed = event.key.toLowerCase();
  const latin = /^Key([A-Z])$/.exec(event.code)?.[1]?.toLowerCase();
  return of(typed) ?? (latin === undefined || /^[a-z]$/.test(typed) ? null : of(latin));
}

interface TierButtonProps {
  tier: PlayTier;
  /** Its place from 1: the key for it. */
  digit: number;
  letter: string | null;
  count: number;
  /** The last card went here. */
  hit: boolean;
  fine: boolean;
  /** `bounces` for a mouse or a finger, whose second press may be an accident; never for a key. */
  onPress: (bounces: boolean) => void;
}

/** One tier to sort into: its colour and its name as on the board, and its cards so far under it. */
function TierButton({ tier, digit, letter, count, hit, fine, onPress }: TierButtonProps) {
  const caption = tier.caption?.trim() ?? "";
  const named = caption === "" ? [tier.label] : [tier.label, caption];
  return (
    <div className="sort__tier">
      <button
        type="button"
        className="sort__button band"
        style={
          {
            "--band-light": shownLight(tier.colorLight),
            "--band-dark": tier.colorDark,
            ...smallWordsOn(tier.colorLight, tier.colorDark),
          } as CSSProperties
        }
        aria-label={[...named, plural(strings.card.items, count)].join(", ")}
        aria-keyshortcuts={letter === null ? `${digit}` : `${digit} ${letter.toUpperCase()}`}
        title={fine ? [...named, digit].join(" · ") : undefined}
        onClick={(event) => onPress(event.detail > 0)}
      >
        <TierName label={tier.label} />
      </button>
      <span
        key={count}
        className={hit ? "sort__count sort__count--hit" : "sort__count"}
        aria-hidden="true"
      >
        {formatCount(count)}
      </span>
    </div>
  );
}

const TIER_LARGEST = 22;
const TIER_SMALLEST = 10;

/**
 * A tier's name on its button: as large as fits on two lines with no word
 * broken, down to 10 px, then its first letter alone; the whole name is said
 * and shown on hover all the same.
 */
function TierName({ label }: { label: string }) {
  const said = useSaid();
  const text = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const span = text.current;
    const button = span?.parentElement ?? null;
    if (span === null || button === null) return;
    const fit = () => {
      span.textContent = label;
      const fits = (size: number) => {
        span.style.fontSize = `${size}px`;
        return (
          span.scrollWidth <= span.clientWidth + 1 && span.scrollHeight <= span.clientHeight + 1
        );
      };
      const size = fittedSize(fits, TIER_LARGEST, TIER_SMALLEST);
      if (size > TIER_SMALLEST || fits(TIER_SMALLEST)) return;
      span.textContent = graphemes(label)[0] ?? "";
      span.style.fontSize = `${TIER_LARGEST}px`;
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(button);
    return () => observer.disconnect();
  }, [label]);
  return (
    <span ref={text} className="sort__label" {...said(label)} {...letterKept(label)}>
      {label}
    </span>
  );
}

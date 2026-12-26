import { letterKept } from "../../lib/translator";
import { useId, useState, type CSSProperties } from "react";
import { fill, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { PlayBoard, PlayTier } from "./board";
import { chosenIds, playable, sampleIds, sampleSizes, type Chosen, type Selection } from "./chosen";
import { PlaySheet, SheetCancel } from "./PlaySheet";
import { shownLight } from "../../lib/tierColour";
import { cardLabel } from "../../lib/cardText";

interface ChooseCardsProps {
  board: PlayBoard;
  /** What was chosen before, to start from. */
  chosen: Chosen;
  onDone: (chosen: Chosen) => void;
  /** Pick on the list: the sheet gives way to the board, with what is chosen here. */
  onPick: (chosen: Chosen) => void;
  /** Reached from the picker: the arrow in the title row goes back to it. Absent when it opened by itself. */
  onBack?: () => void;
  /** Cancel, Escape, the scrim: the whole sheet goes. */
  onCancel: () => void;
}

const captioned = (tier: PlayTier): tier is PlayTier & { caption: string } =>
  tier.caption !== null && tier.caption.trim() !== "";

/** A tier as the rows name it: its caption, as the band shows it, or "Tier S" without one. */
const tierTitle = (tier: PlayTier): string =>
  captioned(tier) ? tier.caption : fill(strings.play.tierNamed, { tier: tier.label });

const bandOf = (tier: PlayTier) =>
  ({ "--band-light": shownLight(tier.colorLight), "--band-dark": tier.colorDark }) as CSSProperties;

/** A row of the board to choose from: a tier by its id, or the pool as null. */
type Row = string | null;

/**
 * What is ticked: whole rows. One tier alone is only ordered, its cards
 * staying in it (WIRE-SPEC).
 */
interface Ticked {
  tiers: ReadonlySet<string>;
  pool: boolean;
  /** Everything was ticked as such: on a board of one tier, not that tier alone. */
  whole?: boolean;
}

const NOTHING: Ticked = { tiers: new Set(), pool: false };

/** Every ranked tier and the pool: the whole board. */
const everyRow = (board: PlayBoard): Ticked => ({
  tiers: new Set(board.tiers.filter((tier) => tier.cardIds.length > 0).map((tier) => tier.id)),
  pool: board.pool.length > 0,
  whole: true,
});

/** Every ranked tier that holds a card, and not the pool. */
const rankedRows = (board: PlayBoard): Ticked => ({
  tiers: new Set(board.tiers.filter((tier) => tier.cardIds.length > 0).map((tier) => tier.id)),
  pool: false,
});

function tickedOf(board: PlayBoard, chosen: Selection): Ticked {
  switch (chosen.kind) {
    case "all":
      return everyRow(board);
    case "rows":
      return { tiers: new Set(chosen.tiers), pool: chosen.pool };
    case "picked":
      // Its row; the cards picked in it are a part of it.
      return chosen.tier === null
        ? { ...NOTHING, pool: true }
        : { ...NOTHING, tiers: new Set([chosen.tier]) };
  }
}

/** The cards of a row, in its order. */
const cardsOf = (board: PlayBoard, row: Row): readonly string[] =>
  row === null ? board.pool : (board.tiers.find((tier) => tier.id === row)?.cardIds ?? []);

/** Every ranked tier with a card is ticked, and the pool is not. */
const rankedTicked = (board: PlayBoard, ticked: Ticked): boolean =>
  !ticked.pool &&
  board.tiers.some((tier) => tier.cardIds.length > 0) &&
  board.tiers.every((tier) => tier.cardIds.length === 0 || ticked.tiers.has(tier.id));

function chosenOf(board: PlayBoard, ticked: Ticked): Selection {
  const rows = board.tiers.filter((tier) => tier.cardIds.length > 0);
  const tiers = board.tiers.filter((tier) => ticked.tiers.has(tier.id)).map((tier) => tier.id);
  const every =
    rows.length + board.pool.length > 0 &&
    rows.every((tier) => ticked.tiers.has(tier.id)) &&
    (board.pool.length === 0 || ticked.pool);
  // Ticked one by one, every row is everything too, but for one tier alone, which is only ordered.
  if (every && (ticked.whole === true || ticked.pool || tiers.length !== 1)) return { kind: "all" };
  const named = tiers.filter((tier) => cardsOf(board, tier).length > 0);
  // Every ranked tier: written as those that hold a card, in the board's order, as the app
  // writes them; an empty tier deleted later then never stops the game (WIRE-SPEC rule 6).
  if (rankedTicked(board, ticked) && named.length > 1) {
    return { kind: "rows", tiers: named, pool: false, keepTier: false };
  }
  // One tier alone is only ordered: its cards stay in it.
  const one = !ticked.pool && tiers.length === 1;
  return { kind: "rows", tiers, pool: ticked.pool, keepTier: one };
}

/** The members of a part of the ticked rows still in it (QA W-GS1); null for all of their cards. */
function partOf(board: PlayBoard, chosen: Chosen): readonly string[] | null {
  if (chosen.kind !== "sample" && chosen.kind !== "picked") return null;
  const ids = chosenIds(board, chosen);
  const from = tickedOf(board, chosen.kind === "sample" ? chosen.source : chosen);
  return ids.length === chosenIds(board, chosenOf(board, from)).length ? null : ids;
}

/**
 * Choose an area: everything, the ranked tiers, the pool, one tier or
 * several; then all of it or a random part. Cards one by one are picked on
 * the board itself (PickOnList).
 */
export function ChooseCards({ board, chosen, onDone, onPick, onBack, onCancel }: ChooseCardsProps) {
  const id = useId();
  const [ticked, setTicked] = useState(() =>
    tickedOf(board, chosen.kind === "sample" ? chosen.source : chosen),
  );
  const [sample, setSample] = useState(() => partOf(board, chosen));

  const source = chosenOf(board, ticked);
  const candidates = chosenIds(board, source);
  const count = sample?.length ?? candidates.length;
  const choice: Chosen = sample === null ? source : { kind: "sample", source, ids: sample };
  const rows = board.tiers.filter((tier) => tier.cardIds.length > 0);
  const total = board.order.length;
  const everything = source.kind === "all";

  const clear = () => setSample(null);
  const toggle = (row: Row, on: boolean) => {
    clear();
    const tiers = new Set(ticked.tiers);
    let pool = ticked.pool;
    if (row === null) pool = on;
    else if (on) tiers.add(row);
    else tiers.delete(row);
    setTicked({ tiers, pool });
  };
  const toggleArea = (area: Ticked, on: boolean) => {
    clear();
    setTicked(on ? area : NOTHING);
  };
  const isTicked = (row: Row) => (row === null ? ticked.pool : ticked.tiers.has(row));

  return (
    <PlaySheet
      title={strings.play.chooseCards}
      onBack={onBack}
      onClose={onCancel}
      footer={<Counter count={count} />}
      actions={
        <>
          <SheetCancel />
          <Button
            variant="tonal"
            className="play-tonal"
            onClick={() => onDone(choice)}
            disabled={!playable(count)}
          >
            {strings.play.continue}
          </Button>
        </>
      }
    >
      <button
        type="button"
        className="btn play-outlined play-pick-on-list"
        onClick={() => onPick(choice)}
      >
        <span>{strings.play.pickOnList}</span>
      </button>
      <ul className="play-rows">
        <RowItem
          id={`${id}-everything`}
          title={plural(strings.play.everything, total)}
          checked={everything}
          onToggle={(on) => toggleArea(everyRow(board), on)}
        />
        {/* Without a pool, or with one tier, Ranked would only repeat a row. */}
        {rows.length > 1 && board.pool.length > 0 && (
          <RowItem
            id={`${id}-ranked`}
            title={plural(strings.play.rankedRow, total - board.pool.length)}
            checked={rankedTicked(board, ticked)}
            onToggle={(on) => toggleArea(rankedRows(board), on)}
          />
        )}
        {board.pool.length > 0 && (
          <RowItem
            id={`${id}-pool`}
            title={plural(strings.play.thePool, board.pool.length)}
            checked={isTicked(null)}
            onToggle={(on) => toggle(null, on)}
          />
        )}
        {rows.map((tier) => (
          <RowItem
            key={tier.id}
            id={`${id}-${tier.id}`}
            title={tierTitle(tier)}
            sub={plural(strings.boards.cards, tier.cardIds.length)}
            band={tier}
            checked={isTicked(tier.id)}
            onToggle={(on) => toggle(tier.id, on)}
          />
        ))}
      </ul>
      {(candidates.length > 16 || sample !== null) && (
        <fieldset className="play-sampling">
          <legend>{strings.play.randomSample}</legend>
          <button type="button" aria-pressed={sample === null} onClick={clear}>
            {plural(strings.play.everything, candidates.length)}
          </button>
          {sampleSizes(candidates.length).map((size) => (
            <button
              type="button"
              key={size}
              aria-pressed={sample?.length === size}
              onClick={() => setSample(sampleIds(candidates, size))}
            >
              {size}
            </button>
          ))}
        </fieldset>
      )}
      {sample !== null && (
        <details className="play-members">
          <summary>{plural(strings.play.picked, sample.length)}</summary>
          <ul>
            {sample.map((card) => (
              <li key={card}>{cardLabel(board.cards.get(card)?.name ?? "")}</li>
            ))}
          </ul>
        </details>
      )}
    </PlaySheet>
  );
}

/**
 * M3's checkbox drawn in CSS: an 18 box with a 2 px border, filled in the
 * primary colour with a check when ticked, in a 40 round state layer. The
 * input stays, transparent over the layer, so the keyboard, a screen reader
 * and the label reach it as they would a native one.
 */
function Check({
  id,
  checked,
  onChange,
}: {
  id: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <span className="play-check">
      <input
        id={id}
        type="checkbox"
        className="play-check__input"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="play-check__box" aria-hidden="true">
        <Icon name="check" />
      </span>
    </span>
  );
}

function Counter({ count }: { count: number }) {
  return (
    <p className="play-counter" aria-live="polite">
      {plural(strings.play.nSelected, count)}
    </p>
  );
}

interface RowItemProps {
  id: string;
  title: string;
  sub?: string;
  /** A tier: its band colour as a swatch, its letter on it. */
  band?: PlayTier;
  checked: boolean;
  onToggle: (on: boolean) => void;
}

function RowItem({ id, title, sub, band, checked, onToggle }: RowItemProps) {
  return (
    <li className="play-row">
      <Check id={id} checked={checked} onChange={onToggle} />
      <label htmlFor={id} className="play-row__text">
        {band !== undefined && (
          // Inside the label, the letter is read with the caption; "Tier S" says it already.
          <span
            className="play-row__swatch band"
            style={bandOf(band)}
            aria-hidden={!captioned(band) || undefined}
            {...letterKept(band.label)}
          >
            {band.label}
          </span>
        )}
        {/* Read as "S Masterpieces", not "SMasterpieces"; the row's flex drops it from sight. */}{" "}
        <span className="play-row__words">
          <span className="play-row__title">{title}</span>
          {sub !== undefined && <span className="play-row__sub">{sub}</span>}
        </span>
      </label>
    </li>
  );
}

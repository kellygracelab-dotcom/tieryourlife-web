import { letterKept } from "../../lib/translator";
import {
  Fragment,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { shownLight } from "../../lib/tierColour";
import { fill, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { Icon } from "../../ui/Icon";
import { Spinner } from "../../ui/Spinner";
import { useModal } from "../../ui/useModal";
import {
  compareLists,
  type ComparedCard,
  type ComparedRow,
  type ComparedTier,
  type ListComparison,
} from "./compareLists";
import type { Board } from "./model";
import type { Compare } from "./publicationRuns";
import "./compare.css";

/**
 * The comparison window (Danylo 14.12: Update conflicts; Designer's mockups
 * 2, 3 and 5): an Update met the list saying something else, edited from an
 * older version of it or from one the board cannot name, and nothing was
 * written. The list as it is now (Published, or Under review for a version
 * waiting for staff) stands beside the person's (Yours); on a phone a switch
 * shows one at a time, Published first. Keep editing sends and allows
 * nothing; Replace published version sends the board over the version shown.
 */
export interface CompareWindowProps {
  compare: Compare;
  board: Board;
  /** Replace is on its way. */
  busy: boolean;
  onKeepEditing: () => void;
  onReplace: (revision: number) => void;
}

/** About two rows of tiles: a changed tier shows that many before Show all (Designer, mockup 2). */
export const DIFFERENCES_SHOWN = 12;
/** The whole list draws each tier this far before Show all, so 2000 cards never draw at once. */
export const WHOLE_SHOWN = 60;

type Side = "published" | "yours";

/** A phone upright, as the rest of the site tells it: one column at a time, the window the whole screen. */
const PHONE = "(max-width: 599px)";

function usePhone(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window.matchMedia !== "function") return () => undefined;
      const list = window.matchMedia(PHONE);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => typeof window.matchMedia === "function" && window.matchMedia(PHONE).matches,
    () => false,
  );
}

export function CompareWindow({
  compare,
  board,
  busy,
  onKeepEditing,
  onReplace,
}: CompareWindowProps) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const phone = usePhone();
  const [whole, setWhole] = useState(false);
  const [side, setSide] = useState<Side>("published");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  // Worked out once for the list shown: a newer one, after Replace met it changed again, anew.
  const comparison = useMemo(() => compareLists(board, compare.published), [board, compare]);
  useModal(box, busy ? () => undefined : onKeepEditing);

  const unknown = compare.kind === "baseUnknown";
  const title = unknown ? strings.updateFlow.unknownTitle : strings.updateFlow.conflictTitle;
  const body = unknown ? strings.updateFlow.unknownBody : strings.updateFlow.conflictBody;
  const publishedName =
    compare.published.updateUnderReview === true
      ? strings.updateFlow.underReview
      : strings.updateFlow.published;
  const revision = compare.published.revision;

  /**
   * One side of the comparison. Side by side (Designer's BRIEF 2, 14.12 after
   * QA Web #383), `rows` are the same on both: a tier shown on either side
   * stands in both, an empty row with its name where this side has no cards,
   * and the two columns share their rows' heights (`compare__columns--rows`,
   * a subgrid), so a tier sits level with itself. Each column is still read
   * whole, Published first.
   */
  const column = (which: Side, list: ListComparison, rows: readonly ComparedRow[]) => (
    <section
      className="compare__column"
      aria-label={which === "published" ? publishedName : strings.updateFlow.yours}
      style={phone ? undefined : { gridRow: `span ${Math.max(rows.length, 1) + 2}` }}
    >
      {!phone && (
        <div className="compare__column-head">
          <h3 className="compare__column-name">
            {which === "published" ? publishedName : strings.updateFlow.yours}
          </h3>
          <span className="compare__count">
            {plural(
              strings.boards.cards,
              which === "published" ? list.publishedCount : list.yoursCount,
            )}
          </span>
        </div>
      )}
      <p
        className={
          list.titleChanged
            ? "compare__list-title compare__list-title--changed"
            : "compare__list-title"
        }
      >
        {which === "published" ? list.publishedTitle : list.yoursTitle}
      </p>
      <ol
        className="compare__rows"
        style={phone ? undefined : { gridRow: `span ${Math.max(rows.length, 1)}` }}
      >
        {rows.map((row) =>
          !rowShown(row, which, whole) ? (
            <EmptyRow key={row.index ?? "pool"} row={row} side={which} />
          ) : (
            <RowView
              key={row.index ?? "pool"}
              row={row}
              side={which}
              list={list}
              whole={whole}
              open={open.has(`${which}:${row.index ?? "pool"}`)}
              onShowAll={() =>
                setOpen((was) => new Set([...was, `${which}:${row.index ?? "pool"}`]))
              }
            />
          ),
        )}
      </ol>
    </section>
  );

  return createPortal(
    <div className="scrim" onClick={busy ? undefined : onKeepEditing}>
      <div
        ref={box}
        className="dialog compare"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="compare__head">
          <button
            type="button"
            className="compare__close"
            aria-label={strings.publishWindow.close}
            onClick={onKeepEditing}
            disabled={busy}
          >
            <Icon name="close" />
          </button>
          <h2 id={`${id}-title`} className="compare__title">
            {title}
          </h2>
          <p id={`${id}-body`} className="compare__body">
            {body}
          </p>
        </div>
        <div className="compare__scroll">
          {comparison !== null && (
            <>
              <div className="compare__summary">
                <Chips list={comparison} />
                {!phone && <ViewChips label={title} whole={whole} onChange={setWhole} />}
              </div>
              {phone && (
                <ViewSwitch
                  label={title}
                  first={publishedName}
                  second={strings.updateFlow.yours}
                  second_on={side === "yours"}
                  onChange={(yours) => setSide(yours ? "yours" : "published")}
                />
              )}
              {phone ? (
                <div className="compare__columns">
                  {column(
                    side,
                    comparison,
                    comparison.rows.filter((row) => rowShown(row, side, whole)),
                  )}
                </div>
              ) : (
                <div className="compare__columns compare__columns--rows">
                  {(["published", "yours"] as const).map((which) => (
                    <Fragment key={which}>
                      {column(
                        which,
                        comparison,
                        comparison.rows.filter(
                          (row) =>
                            rowShown(row, "published", whole) || rowShown(row, "yours", whole),
                        ),
                      )}
                    </Fragment>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <div className="compare__foot">
          {compare.again && (
            <p className="compare__again" role="status">
              {strings.updateFlow.changedAgain}
            </p>
          )}
          <p className="compare__note">{strings.updateFlow.replaceNote}</p>
          <div className="compare__actions">
            <Button variant={phone ? "outlined" : "text"} onClick={onKeepEditing} disabled={busy}>
              {strings.updateFlow.keepEditing}
            </Button>
            <Button
              variant="filled"
              disabled={busy || revision === undefined}
              onClick={() => {
                if (revision !== undefined) onReplace(revision);
              }}
            >
              {busy ? (
                <Spinner label={strings.updateFlow.updating} className="compare__spinner" />
              ) : null}
              {strings.updateFlow.replace}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** What differs, in a line of chips: counted from Yours against the list (Designer, mockup 2). */
function Chips({ list }: { list: ListComparison }) {
  const chips: { key: string; text: string; tone: string; glyph?: string }[] = [];
  if (list.added > 0) {
    chips.push({
      key: "added",
      text: fill(strings.updateFlow.added, { n: list.added }),
      tone: "added",
      glyph: "+",
    });
  }
  if (list.removed > 0) {
    chips.push({
      key: "removed",
      text: fill(strings.updateFlow.removed, { n: list.removed }),
      tone: "removed",
      glyph: "−",
    });
  }
  if (list.moved > 0) {
    chips.push({
      key: "moved",
      text: fill(strings.updateFlow.moved, { n: list.moved }),
      tone: "moved",
      glyph: "⇅",
    });
  }
  if (list.titleChanged) {
    chips.push({ key: "title", text: strings.updateFlow.titleChanged, tone: "field" });
  }
  if (list.coverChanged) {
    chips.push({ key: "cover", text: strings.updateFlow.coverChanged, tone: "field" });
  }
  if (list.topicChanged) {
    chips.push({ key: "topic", text: strings.updateFlow.topicChanged, tone: "field" });
  }
  if (list.tiersChanged) {
    chips.push({ key: "tiers", text: strings.updateFlow.tiersChanged, tone: "field" });
  }
  return (
    <ul className="compare__chips">
      {chips.map((chip) => (
        <li key={chip.key} className={`compare__chip compare__chip--${chip.tone}`}>
          {chip.glyph !== undefined && (
            <span className="compare__glyph" aria-hidden="true">
              {chip.glyph}
            </span>
          )}
          {chip.text}
        </li>
      ))}
    </ul>
  );
}

/**
 * Differences or Whole list, as filter chips (Designer, 14.12, as on
 * Android): the one on filled with a check, the other outlined; Differences
 * first and on by default. Each says whether it is pressed.
 */
function ViewChips({
  label,
  whole,
  onChange,
}: {
  label: string;
  whole: boolean;
  onChange: (whole: boolean) => void;
}) {
  return (
    <div className="compare__views" role="group" aria-label={label}>
      <Chip
        className="compare__view"
        selected={!whole}
        icon={whole ? undefined : "check"}
        onClick={() => onChange(false)}
      >
        {strings.updateFlow.differences}
      </Chip>
      <Chip
        className="compare__view"
        selected={whole}
        icon={whole ? "check" : undefined}
        onClick={() => onChange(true)}
      >
        {strings.updateFlow.wholeList}
      </Chip>
    </div>
  );
}

/** Two choices, one of them on: on a phone, Published or Yours. */
function ViewSwitch({
  label,
  first,
  second,
  second_on,
  onChange,
}: {
  label: string;
  first: string;
  second: string;
  second_on: boolean;
  onChange: (second: boolean) => void;
}) {
  return (
    <div className="compare__switch" role="group" aria-label={label}>
      <button
        type="button"
        className="compare__switch-option"
        aria-pressed={!second_on}
        onClick={() => onChange(false)}
      >
        {first}
      </button>
      <button
        type="button"
        className="compare__switch-option"
        aria-pressed={second_on}
        onClick={() => onChange(true)}
      >
        {second}
      </button>
    </div>
  );
}

/** The name of the tier a card went to or came from, as the other side calls it. */
function tierName(list: ListComparison, side: Side, index: number | null | undefined): string {
  if (index === null || index === undefined) return strings.boards.cardsLeft;
  const row = list.rows.find((one) => one.index === index);
  const tier = side === "published" ? row?.yours : row?.published;
  return tier?.label ?? "";
}

/**
 * A tier drawn on `side` (Designer's BRIEF 2, 14.12 after QA): one with no
 * cards there never, in any mode; in Differences only one that differs, so
 * the first difference is at the top, on a phone too.
 */
function rowShown(row: ComparedRow, side: Side, whole: boolean): boolean {
  const tier = side === "published" ? row.published : row.yours;
  if (tier === null || tier.cards.length === 0) return false;
  return whole || row.changed;
}

/**
 * A tier this side does not show, beside the other side's row: its name, and
 * a thin row with nothing in it, as tall as the other side's.
 */
function EmptyRow({ row, side }: { row: ComparedRow; side: Side }) {
  const tier = (side === "published" ? row.published : row.yours) ?? row.published ?? row.yours;
  if (tier === null) return null;
  return (
    <li className="compare__row compare__row--empty">
      <TierLabel tier={tier} />
      <div className="compare__cards-place compare__empty">
        <span className="visually-hidden">{plural(strings.boards.cards, 0)}</span>
      </div>
    </li>
  );
}

function RowView({
  row,
  side,
  list,
  whole,
  open,
  onShowAll,
}: {
  row: ComparedRow;
  side: Side;
  list: ListComparison;
  whole: boolean;
  open: boolean;
  onShowAll: () => void;
}) {
  const tier = side === "published" ? row.published : row.yours;
  if (tier === null) return null;
  const label = <TierLabel tier={tier} />;
  const cap = whole ? WHOLE_SHOWN : DIFFERENCES_SHOWN;
  let shown: readonly ComparedCard[] = tier.cards;
  if (!open && tier.cards.length > cap) {
    // Differences first, as many as two rows hold; the whole list in its order.
    shown = whole
      ? tier.cards.slice(0, cap)
      : tier.cards.filter((card) => card.mark !== "same").slice(0, cap);
  }
  const left = tier.cards.length - shown.length;
  return (
    <li className="compare__row">
      {label}
      <div className="compare__cards-place">
        <ul className="compare__cards">
          {shown.map((card) => (
            <CardView key={card.key} card={card} side={side} list={list} />
          ))}
        </ul>
        {left > 0 && (
          <p className="compare__more">
            {fill(strings.updateFlow.more, { n: left })}
            {" · "}
            <button type="button" className="compare__show-all" onClick={onShowAll}>
              {strings.updateFlow.showAll}
            </button>
          </p>
        )}
      </div>
    </li>
  );
}

function TierLabel({ tier }: { tier: ComparedTier }) {
  if (tier.isPool) {
    return <span className="compare__tier compare__tier--pool">{strings.boards.cardsLeft}</span>;
  }
  return (
    <span
      className="compare__tier band"
      style={
        {
          "--band-light": shownLight(tier.colorLight),
          "--band-dark": tier.colorDark,
        } as CSSProperties
      }
      {...letterKept(tier.label)}
    >
      {tier.label}
    </span>
  );
}

function CardView({ card, side, list }: { card: ComparedCard; side: Side; list: ListComparison }) {
  const other = tierName(list, side, card.other);
  let badge: string | null = null;
  let said: string | null = null;
  if (card.mark === "added") {
    badge = "+";
    said = strings.updateFlow.a11yAdded;
  } else if (card.mark === "removed") {
    badge = "−";
    said = strings.updateFlow.a11yRemoved;
  } else if (card.mark === "moved") {
    // The arrow points the way the page reads: left in Arabic (Designer, mockup 2).
    const arrow = document.documentElement.dir === "rtl" ? "←" : "→";
    badge = side === "yours" ? fill(strings.updateFlow.from, { tier: other }) : `${arrow} ${other}`;
    said =
      side === "yours"
        ? fill(strings.updateFlow.a11yMovedFrom, { tier: other })
        : fill(strings.updateFlow.a11yMovedTo, { tier: other });
  } else if (card.mark === "movedWithin") {
    badge = "⇅";
    said = strings.updateFlow.a11yMovedWithin;
  }
  return (
    <li className={`compare__card compare__card--${card.mark}`}>
      {card.imageUrl !== null ? (
        <img className="compare__picture" src={card.imageUrl} alt="" loading="lazy" />
      ) : (
        <span className="compare__picture compare__picture--none" />
      )}
      <span className="compare__card-title">{card.title}</span>
      {badge !== null && (
        <span className="compare__badge" aria-hidden="true">
          {badge}
        </span>
      )}
      {said !== null && <span className="visually-hidden">{said}</span>}
    </li>
  );
}

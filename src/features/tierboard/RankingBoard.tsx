import { FocusedPicture } from "../../ui/FocusedPicture";
import { PrivatePictureOwner } from "../../ui/privatePictureOwner";
import { pickedPicture, pictureBefore, rememberPickedPicture } from "../../lib/pickedPictures";
import { PictureTurn, useTurn } from "../../ui/pictureTurn";
import { tipSeen } from "../../ui/tipMemory";
import type { CoverFocus } from "../../lib/coverFocus";
import { useBackLayer } from "../../ui/backLayers";
import { useBrokenPicture } from "../../ui/useBrokenPicture";
import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type FocusEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal, flushSync } from "react-dom";
import type { ApiError } from "../../api/errors";
import type { EditorCredit } from "../../api/pictureAttribution";
import type { PublishedItem, PublishedList, PublishedTier } from "../../api/types";
import { holds } from "../../lib/locale";
import { type KeyValueStore, localStorageStore } from "../../lib/storage";
import { rankFailureText } from "../ranking/failureText";
import { errorOf } from "../../api/errors";
import { fill, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { isCovered } from "../../ui/covered";
import { Icon } from "../../ui/Icon";
import { IgdbCredit } from "../../ui/IgdbCredit";
import { CardPage } from "./CardPage";
import { CardPanel } from "./CardPanel";
import { CardWindows, type CardWindow } from "./CardWindows";
import { CardOpening, openCards, saidCard, type CardNotes, type CardsToRead } from "./cardNotes";
import { FoldedCorner, useFold } from "./fold";
import { DragGhost } from "./DragGhost";
import { hasAbout } from "./AboutPicture";
import { CardCredit, CardFocusing } from "./cardCredit";
import { CardViewAhead, CardViewing, viewedCards } from "./cardViewing";
import { askLarge } from "./pictureAhead";
import { pictureOnTile } from "./pictureFit";
import { PickedCard, PickedWays } from "./PickedCard";
import { PictureView } from "./PictureView";
import { SheetNamesContext, type SheetNames } from "./sheetNames";
import { KeysHint } from "./KeysHint";
import { flyIn } from "./flight";
import { carried, DOUBLE_TAP_MS, type DragState } from "./drag";
import { draftKey, loadDraft, loadPoolOrder, saveDraft, scopeOf } from "./draft";
import { subscribeStarted } from "../../lib/startedChanges";
import { useMedia } from "../../lib/useMedia";
import {
  canUndo,
  init,
  placedCount,
  pool,
  reduce,
  tierForKey,
  tierOf,
  type BoardAction,
  type BoardState,
  type Rows,
} from "./model";
import { useTileDrag, type HitTest } from "./useTileDrag";
import { useTierMove, type TierEditing } from "./useTierMove";
import { useTipPick } from "./useTipPick";
import { BoardFrameContext } from "./boardFrame";
import { DockToggle } from "./DockToggle";
import { ONE_BY_ONE_KEY, OneByOne, OneByOneToggle } from "./OneByOne";
import { bringsPicture, incomingOf, usePastedPictures, type Incoming } from "../../lib/incoming";
import { useDock } from "./useDock";
import { useHeadHeight } from "./useHeadHeight";
import { usePoolBelow } from "./usePoolBelow";
import { barOffersAdd, useInSight } from "./stickyBar";
import { useFixedDock } from "./useFixedDock";
import { TrayLine } from "./TrayLine";
import { useFoldSaid, useTrayFocus, useTrayMotion } from "./trayFold";
import { TRAY_DOTS, useTray } from "./useTray";
import { CardName, TileCaption } from "./CardName";
import { TierCaption, TierLabel } from "./TierLabel";
import { useBoardSize } from "./useBoardSize";
import { CardInColumnContext, UnderBoardContext } from "./underBoard";
import { useUploadSignIn } from "./useUploadSignIn";
import { useRowFill } from "./rowFill";
import type { BoardSize } from "./nameFit";
import "./board.css";
import "./ranking.css";
import { sizedFor, TILE_BOX } from "../../lib/pictureSize";
import { hasCaption, shownLight, smallWordsOn } from "../../lib/tierColour";
import { cardLabel } from "../../lib/cardText";
import { ReloadButton } from "../../ui/ReloadButton";

/** Cards the page offers in the pool while a list is new: none of them is on the board. */
export interface SuggestedCards {
  /** What the row says it is; empty while its cards are on their way. */
  title: string;
  /**
   * The row, one item of the pool's list. `titled` when it says its title
   * itself: on a narrow window the title stands in the pool's hint's place.
   * `hold` takes hold of a card of the board by its number, to carry it.
   */
  row: (at: { titled: boolean; hold: PointerDownFor }) => ReactNode;
  /** The person goes on to placing: the row goes for good, and what they chose stays. */
  leave: () => void;
}

/** The board as the owner's editor: it starts from what is saved, and Save writes it back. */
export interface EditMode {
  poolOrder?: readonly number[];
  rows: readonly (readonly number[])[];
  save: (rows: readonly (readonly number[])[], poolOrder?: readonly number[]) => Promise<unknown>;
  cancel: () => void;
  /**
   * The list's own author changing the list, not a ranking of it: Publish
   * changes in place of Save, cards that can be taken away, and every move
   * reported so the page can keep the draft.
   */
  owner?: {
    canSave: boolean;
    /** Every move: the rows, and the pool's cards in their order. */
    onChange: (rows: readonly (readonly number[])[], pool: readonly number[]) => void;
    remove: (item: number) => void;
    /** Rename in a card's menu (night pass W22): the card by its number, and its new name. */
    rename?: (item: number, title: string) => void;
    /** The owner's way of bringing cards in; it lives with the pool, wherever the pool is. */
    tools?: ReactNode | ((inSheet: boolean) => ReactNode);
    /** What the owner has to know about the changes; it stands in the header when the bar does. */
    status?: ReactNode;
    /** Every move is kept the moment it is made: no Save and no Discard, the board on screen is the board. */
    live?: boolean;
    /** The tiers themselves, changed on the board: carried by their band, opened by a double tap. */
    tiers?: TierEditing;
    /**
     * Pictures and links brought to the board, pasted (Ctrl+V, ⌘V) or
     * dropped: on a card (or with one picked) for that card, `item`; on the
     * pool, or with nothing picked, for a new one, `null`, and the tools open.
     */
    pictures?: (incoming: Incoming, item: number | null) => void;
    /** The card just added, by its number: it is shown for a moment. */
    fresh?: number | null;
    /** Cards offered to a new list, at the head of the pool's line (boards/useSuggested). */
    suggested?: SuggestedCards | undefined;
    /** The tools start open: a draft is coming back after a sign-in. */
    toolsOpen?: boolean;
    /**
     * A house board's: the editor's own credit for a card's picture, by the
     * card's number, or null to take it off, from About the picture.
     */
    credit?: (item: number, credit: EditorCredit | null) => void;
    /** Which part of a card's picture its tile shows, by the card's number; null for the default. */
    focus?: (item: number, focus: CoverFocus | null) => void;
    /** The owner's own words on the cards, and the card's page they are written on (02.01.2027). */
    notes?: CardNotes;
  };
}

/**
 * Somebody else's arrangement on show (Theirs), to look at and to start
 * from, as on the phone: the board draws these rows and keeps nothing on the
 * device, has no pool, bar or number badges, and its first move hands the
 * rows, that move made, to `onStart`.
 */
export interface Seed {
  rows: Rows;
  /** The board's name: whose arrangement it is. */
  label: string;
  /** What placing a picked card will do, said under the board while one is picked. */
  hint: string;
  /** The same, in the line's place, while a card is carried. */
  dropHint: string;
  onStart: (rows: Rows) => void;
}

interface VisitingArrangement {
  hint?: string;
  label: string;
  rows: Rows;
  pool: readonly number[];
  move: (rows: Rows, pool: readonly number[]) => void;
  /** Takes a card off, for this version alone. */
  remove?: (item: number) => void;
  /**
   * The rows were kept from an earlier visit and not changed since: the pool
   * says so, with the way back to the list as it opens without them.
   */
  startOver?: (() => void) | undefined;
}

/** The board to go back to: its rows, and its pool in order where the page knows it. */
interface BoardBefore {
  rows: Rows;
  pool?: readonly number[];
}

interface RankingBoardProps {
  arrangement?: VisitingArrangement;
  list: PublishedList;
  hitTest?: HitTest;
  store?: KeyValueStore;
  /**
   * Where the device's own choices go, the dock and one card at a time: the
   * store by default, the browser's for a page whose store is scratch.
   */
  device?: KeyValueStore;
  /** Somebody else's list: on a wide window its cards stand beside the board unless chosen otherwise (artboard 21). */
  besideOnWide?: boolean;
  communityTools?: ((inSheet: boolean) => ReactNode) | undefined;
  editableTiers?: { count: number; open: (index: number) => void };
  edit?: EditMode;
  /** Every tier one line of cards that scrolls sideways: the phone's Single strip. */
  strip?: boolean;
  seed?: Seed;
  /** Every arrangement as it is made, for a page that starts something else from it (Play). */
  onRows?: (rows: Rows) => void;
  /**
   * What the board held before the page put other rows in it (a first move
   * on Theirs, Play's result): the bar's Undo and Ctrl+Z go back to it.
   */
  undoTo?: BoardBefore | null;
  /**
   * `undoTo` is the board before a game: the game's result is one step that
   * Undo turns over, before the game and after it, as often as it is pressed.
   */
  undoToggles?: boolean;
  /**
   * A step the page made before this board was drawn, which the board's own
   * history does not hold: a tier taken away (night pass W15). Once the
   * board's own moves are undone, the bar's Undo and Ctrl+Z take it back.
   */
  undoPast?: (() => void | number | null) | null;
  /**
   * Start from scratch, in the place of Undo while it has nothing to take
   * back: somebody else's filled board before one's first move (Codex review
   * 22.12, point 4; Designer).
   */
  undoStandIn?: (() => void) | null;
  /** The head's Share once more, for a phone's folded tray while the head's own is out of sight. */
  trayShare?: ReactNode;
  /** IGDB is named under the rows, for the games from it. */
  igdb?: boolean;
  /** Somebody else's list with words of its author on some cards: those open on a page of their own. */
  reads?: CardsToRead | undefined;
}

type SaveState = { status: "idle" } | { status: "saving" } | { status: "failed"; error: ApiError };

type PointerDownFor = (
  item: number,
  onLift?: () => void,
) => (event: ReactPointerEvent<HTMLElement>) => void;

/** A pool longer than this gets a search box in the side column. */
export const POOL_SEARCH_FROM = 24;

/** A tier with no row yet: one empty row for all of them, so it reads as unchanged. */
const NO_ROW: readonly number[] = [];

/**
 * A tile's props stay the same from one render to the next unless the card
 * itself changed: the card and the tiers as the list holds them, callbacks
 * that take the card's number. A list of 2,000 cards then draws again only
 * the tiles a move touched, not all of them on every move.
 */
interface TileProps {
  card: PublishedItem | undefined;
  /**
   * The first card while nothing is placed or picked: the newcomer's first
   * tip points at it (ui/Tips), naming the tiers' number keys.
   */
  tip?: string;
  /** The list's tiers, for the card's menu. */
  tiers: PublishedTier[];
  item: number;
  board: BoardSize;
  selected: boolean;
  coarse: boolean;
  lifted: boolean;
  locked: boolean;
  dispatch: (action: BoardAction) => void;
  pointerDownFor: PointerDownFor;
  /** The drag as it is right now: a press that lifted a card opens no menu. */
  dragNow: () => DragState;
  /** Where the card is, for its menu: a tier, or null in the pool. */
  current: number | null;
  /** Its window is asked for from outside the tile, by the picked card's line in the tray. */
  asked: boolean;
  /** The window or the menu is closed, whoever asked for it. */
  onShut: () => void;
  /** The owner may take a card off the list, from its menu. */
  onRemove?: (item: number) => void;
  /** And give it another name, from its menu. */
  onRename?: (item: number, title: string) => void;
  /** The owner wrote something on it: its corner is folded. */
  noted: boolean;
}

/**
 * Whether the device is a phone's, with a finger for its pointer: there a
 * card's menu is the phone's sheet, from the bottom; with a mouse it opens
 * where the pointer is.
 */
const fingerFirst = () =>
  typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

const SHEET: CardWindow = { kind: "sheet" };

/**
 * A card on a board one can change. A tap picks it, for a tier's tap or a
 * number key to place; a double tap or a double click opens, on one's own
 * list, the card's page, and anywhere else its menu, as on the phone: every
 * tier and back to the pool.
 * Nothing sits on the card itself, so a press meant for the card cannot take
 * it off the list. With a mouse the menu opens at the pointer, by a right
 * click, or a double click where that is its press; a finger gets the phone's sheet. The keyboard opens
 * it with the context-menu key or Shift+F10, at the card.
 */
const Tile = memo(function Tile({
  card,
  tiers,
  item,
  board,
  selected,
  coarse,
  lifted,
  locked,
  dispatch,
  pointerDownFor,
  dragNow,
  current,
  asked,
  onShut,
  onRemove,
  onRename,
  tip,
  noted,
}: TileProps) {
  const [opened, setOpened] = useState<CardWindow | null>(null);
  const open = opened ?? (asked ? SHEET : null);
  const go = (next: CardWindow | null) => {
    setOpened(next);
    onShut();
  };
  const opening = useContext(CardOpening);
  const openPage = opening === null || (opening.noted && !noted) ? null : opening.open;
  const fold = useFold(noted);
  // What made the last press, so a double tap of a finger gets the sheet and a mouse's the menu.
  const pressedBy = useRef("mouse");
  // When the last click came; two within DOUBLE_TAP_MS are a double click.
  // Clicks are timed rather than read from dblclick, which a double tap does
  // not send on every phone, and a drag between them sends no click at all.
  const lastClick = useRef(0);
  const opener = useRef<HTMLButtonElement>(null);
  // The screen's cards first, the rest after them (pictureTurn.ts).
  const turn = useTurn(opener);
  // On a house board every picture can be given the editor's own credit.
  const credit = useContext(CardCredit);
  const ahead = useContext(CardViewAhead);
  const owner = useContext(PrivatePictureOwner);
  const preview = pickedPicture(card?.imageUrl, owner);
  const before = pictureBefore(card?.imageUrl);
  const [broken, onBroken] = useBrokenPicture(card?.imageUrl);
  if (card === undefined) return null;
  const pictured = card.imageUrl !== null && (!broken || preview !== undefined);
  const knows = card.imageUrl !== null && (hasAbout(card) || credit !== null);
  const openCredits = knows
    ? () => go({ kind: "about", anchor: opener.current?.getBoundingClientRect() ?? { x: 0, y: 0 } })
    : undefined;
  const classes = [
    "tile",
    !pictured && "tile--name",
    // Picked by the tip alone, it wears the tip's ring and no second one.
    selected && tip === undefined && "tile--selected",
    lifted && "tile--lifted",
    fold,
  ]
    .filter(Boolean)
    .join(" ");
  const openMenu = (how: CardWindow) => {
    // Nothing picked while the menu is open: a number key does nothing, and a
    // move from the menu does not pass the pick on to the next card.
    dispatch({ type: "select", item: null });
    // Its window or its menu has View picture: by the time it is pressed the picture is here.
    ahead?.(item);
    setOpened(how);
  };
  // From the keyboard the menu opens at the card's lower start corner.
  const atCard = (button: HTMLElement): CardWindow => {
    if (fingerFirst()) return SHEET;
    const box = button.getBoundingClientRect();
    const rtl = getComputedStyle(button).direction === "rtl";
    return { kind: "menu", at: { x: rtl ? box.right : box.left, y: box.bottom } };
  };
  return (
    <li>
      <button
        ref={opener}
        type="button"
        className={classes}
        aria-pressed={selected}
        aria-label={saidCard(card.title, noted)}
        aria-haspopup={coarse ? "dialog" : "menu"}
        aria-keyshortcuts="Shift+F10"
        disabled={locked && !knows}
        data-item={item}
        data-tip={tip === undefined ? undefined : "place"}
        data-tip-keys={tip}
        onClick={(event) => {
          // The armed row underneath would take the same tap as "place here".
          event.stopPropagation();
          if (locked) {
            openCredits?.();
            return;
          }
          // Enter and Space click too (detail 0): they pick, and twice is not a double click.
          const at = event.detail > 0 ? Date.now() : 0;
          if (at > 0 && at - lastClick.current < DOUBLE_TAP_MS) {
            lastClick.current = 0;
            if (openPage !== null) {
              openPage(item);
              return;
            }
            openMenu(
              pressedBy.current === "touch"
                ? SHEET
                : { kind: "menu", at: { x: event.clientX, y: event.clientY } },
            );
            return;
          }
          lastClick.current = at;
          dispatch({ type: "select", item });
        }}
        onContextMenu={(event) => {
          // A finger held on a card lifts it, as on the phone; its long press is not a menu.
          // Shift with the right click leaves the browser's own menu.
          const touch = (event.nativeEvent as PointerEvent).pointerType === "touch";
          if (touch || event.shiftKey || dragNow().phase !== "idle") return;
          event.preventDefault();
          openMenu({ kind: "menu", at: { x: event.clientX, y: event.clientY } });
        }}
        onKeyDown={(event) => {
          // Where the browser turns neither key into a context menu, Safari among them.
          if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
          event.preventDefault();
          openMenu(atCard(event.currentTarget));
        }}
        onPointerDown={(event) => {
          pressedBy.current = event.pointerType;
          if (!locked) {
            const tile = event.currentTarget;
            pointerDownFor(item, () => {
              // The one in sight: an address it moved to may still be on its way.
              const image = [
                ...tile.querySelectorAll<HTMLImageElement>(".focused-picture > img"),
              ].find((one) => getComputedStyle(one).opacity !== "0");
              if (card.imageUrl && image) rememberPickedPicture(card.imageUrl, image);
            })(event);
          }
        }}
      >
        {pictured && card.imageUrl !== null ? (
          <PictureTurn value={turn}>
            <FocusedPicture
              {...sizedFor(card.imageUrl, TILE_BOX)}
              preview={preview}
              before={before === undefined ? undefined : sizedFor(before, TILE_BOX)}
              focus={card.pictureFocus}
              loading="lazy"
              draggable={false}
              onError={onBroken}
            />
            <TileCaption title={card.title} />
          </PictureTurn>
        ) : (
          <CardName title={card.title} board={board} onBoard />
        )}
        {fold !== null && <FoldedCorner />}
      </button>
      {open !== null && (!locked || open.kind === "about") && (
        <CardWindows
          card={card}
          item={item}
          tiers={tiers}
          current={current}
          pictured={pictured}
          open={open}
          onOpen={go}
          opener={opener}
          tile={() => opener.current}
          onPage={openPage === null ? undefined : () => openPage(item)}
          dispatch={dispatch}
          onRemove={onRemove}
          onRename={onRename}
        />
      )}
    </li>
  );
});

/** Save for a ranking, Publish changes for the owner's list; busy, the word says so. */
const saveLabel = (edit: EditMode, busy: boolean): string =>
  edit.owner === undefined
    ? busy
      ? strings.rank.savingShort
      : strings.rank.saveChanges
    : busy
      ? strings.new.publishing
      : strings.new.publishChanges;

/**
 * Where the board keeps a list's rows on this device; the list page reads the
 * same place. Somebody else's arrangement on show (`seeded`) is not this
 * device's: it is neither read from there nor written.
 */
function useBoard(
  list: PublishedList,
  store: KeyValueStore,
  initialRows: readonly (readonly number[])[] | null = null,
  seeded = false,
  undoTo: BoardBefore | null = null,
  initialPool?: readonly number[],
  undoToggles = false,
  visiting?: VisitingArrangement,
) {
  const scope = scopeOf(list);
  const kept = () => (seeded ? null : loadDraft(store, scope));
  const poolOrder = () => (seeded ? undefined : (loadPoolOrder(store, scope) ?? initialPool));
  const [local, dispatch] = useReducer(
    (current: BoardState, action: BoardAction | { type: "draw"; state: BoardState }) =>
      action.type === "draw" ? action.state : reduce(current, action),
    list,
    (l) => {
      const start = init(l.tiers.length, l.items.length, kept() ?? initialRows, poolOrder());
      if (undoTo === null) return start;
      const before = { history: [undoTo.rows], poolHistory: [undoTo.pool ?? null] };
      return { ...start, ...before, ...(undoToggles && { toggleAt: 0 }) };
    },
  );
  // The list changed shape under the board — the owner added or took away a
  // card — and the rows come from the page again. A state that follows a prop
  // is adjusted during the render, React's way, not in an effect.
  const state = visiting
    ? {
        ...local,
        itemCount: list.items.length,
        rows: visiting.rows,
        poolOrder: visiting.pool,
      }
    : local;
  if (
    !visiting &&
    (state.itemCount !== list.items.length || state.rows.length !== list.tiers.length)
  ) {
    dispatch({
      type: "reset",
      tierCount: list.tiers.length,
      itemCount: list.items.length,
      rows: kept() ?? initialRows,
      poolOrder: poolOrder(),
    });
  }
  useEffect(() => {
    if (seeded) return;
    saveDraft(store, scope, state.rows, undefined, state.poolOrder);
    // Only the rows are worth keeping; scope fields are derived from the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    state.rows,
    state.poolOrder,
    store,
    seeded,
    list.id,
    list.updatedAt,
    list.items.length,
    list.tiers.length,
  ]);
  // The same list ranked in another tab, or brought down from the account
  // in this one (Continue's sync, audit WB04: W09): its moves are drawn here
  // too, or the next move here would write over them unseen. Rows kept for
  // another version of the list are that tab's business.
  const shown = useRef(state);
  useEffect(() => {
    shown.current = state;
  });
  useEffect(() => {
    if (seeded) return;
    const drawKept = () => {
      const theirs = loadDraft(store, scope);
      const poolOrder = loadPoolOrder(store, scope);
      if (
        theirs === null ||
        (JSON.stringify(theirs) === JSON.stringify(shown.current.rows) &&
          JSON.stringify(poolOrder) === JSON.stringify(shown.current.poolOrder))
      )
        return;
      dispatch({
        type: "reset",
        tierCount: list.tiers.length,
        itemCount: list.items.length,
        rows: theirs,
        poolOrder,
      });
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === draftKey(list.id)) drawKept();
    };
    window.addEventListener("storage", onStorage);
    // This tab's own sync changes storage without a storage event.
    const unsubscribe = subscribeStarted(drawKept);
    return () => {
      window.removeEventListener("storage", onStorage);
      unsubscribe();
    };
    // The scope is derived from these fields of the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, seeded, list.id, list.updatedAt, list.items.length, list.tiers.length]);
  const latest = useRef({ visiting, state });
  useLayoutEffect(() => {
    latest.current = { visiting, state };
  });
  const apply = useCallback((action: BoardAction) => {
    const now = latest.current;
    if (!now.visiting) return dispatch(action);
    const next = reduce(now.state, action);
    if (next === now.state) return;
    // Selection and automatic next-pick stay on the tile board. Content and its
    // Undo history belong to the visit, alongside tier edits and game results.
    const drawn = { ...next, history: [] };
    latest.current = { ...now, state: drawn };
    dispatch({ type: "draw", state: drawn });
    if (next.rows !== now.state.rows || next.poolOrder !== now.state.poolOrder)
      now.visiting.move(next.rows, pool(next));
  }, []);
  return [state, apply] as const;
}

/** The keys that place a card, as the hints say them: "1–5", and "1" for a board of one tier. */
const tierKeysOf = (tiers: number): string => (tiers > 1 ? `1–${Math.min(tiers, 9)}` : "1");

export function RankingBoard({
  arrangement,
  list,
  hitTest,
  store = localStorageStore,
  device = store,
  besideOnWide = false,
  communityTools,
  editableTiers,
  edit,
  strip = false,
  seed,
  onRows,
  undoTo = null,
  undoToggles = false,
  undoPast = null,
  undoStandIn = null,
  trayShare,
  igdb = false,
  reads,
}: RankingBoardProps) {
  const entryHint = seed?.hint ?? arrangement?.hint;
  const seeded = seed !== undefined;
  const plainSeed = seeded && communityTools === undefined;
  const [state, dispatchBoard] = useBoard(
    list,
    store,
    seed?.rows ?? edit?.rows ?? null,
    seeded || arrangement !== undefined,
    undoTo,
    edit?.poolOrder,
    undoToggles,
    arrangement,
  );
  // While the pool's search hides cards, a placement picks the next one among
  // those in sight: a hidden pick took the next number key unseen.
  const inSight = useRef<readonly number[] | null>(null);
  // While a narrow window's tray shows its cards in the offered row alone, one
  // let go over the tray goes back to its place: there is no other to see.
  const keptOrder = useRef(false);
  const dispatch = useCallback(
    (action: BoardAction) =>
      action.type === "unplace" && keptOrder.current
        ? undefined
        : dispatchBoard(
            (action.type === "place" || action.type === "unplace") && inSight.current !== null
              ? { ...action, among: inSight.current }
              : action,
          ),
    [dispatchBoard],
  );
  const boardSize = useBoardSize();
  const coarse = fingerFirst();
  // No room for a docked tray (ranking.css).
  const low = useMedia("(max-height: 420px)");
  const [save, setSave] = useState<SaveState>({ status: "idle" });
  const locked = save.status === "saving";
  const drag = useTileDrag(dispatch, hitTest);
  // Drawn for the drag, the rows may have moved under a pointer that stays put.
  const { state: dragDrawn, settle } = drag;
  useEffect(() => settle(), [dragDrawn, settle]);
  const lifted = drag.state.phase === "dragging" ? drag.state.item : null;
  const dropTarget = drag.state.phase === "dragging" ? drag.state.target : null;
  // The owner's way to take a card off, one function for every tile: the
  // page hands a new one with each render, and every tile would draw again.
  const removal = edit?.owner?.remove ?? arrangement?.remove;
  const removeNow = useRef(removal);
  useEffect(() => {
    removeNow.current = removal;
  });
  const removeCard = useCallback(
    (item: number) => {
      // The cards after it take its number and the ones after: a pick left would be another card's.
      dispatch({ type: "select", item: null });
      removeNow.current?.(item);
    },
    [dispatch],
  );
  const onRemove = removal === undefined ? undefined : removeCard;
  // And for Rename, the same way.
  const renameNow = useRef(edit?.owner?.rename);
  useEffect(() => {
    renameNow.current = edit?.owner?.rename;
  });
  const renameCard = useCallback(
    (item: number, title: string) => renameNow.current?.(item, title),
    [],
  );
  const onRename = edit?.owner?.rename === undefined ? undefined : renameCard;
  // Undo goes through the board's own moves first, then the page's step from before them.
  const undoPastNow = useRef(undoPast);
  useEffect(() => {
    undoPastNow.current = undoPast;
  });
  const undo = useCallback(
    (own: boolean) => {
      const past = undoPastNow.current;
      if (!own && past !== null) {
        const returned = past();
        if (returned !== undefined) dispatch({ type: "select", item: returned, byBoard: true });
      } else dispatch({ type: "undo" });
    },
    [dispatch],
  );
  // The same for a house editor's credit, handed to the tiles that open About the picture.
  const creditNow = useRef(edit?.owner?.credit);
  useEffect(() => {
    creditNow.current = edit?.owner?.credit;
  });
  const creditCard = useCallback(
    (item: number, given: EditorCredit | null) => creditNow.current?.(item, given),
    [],
  );
  const cardCredit = edit?.owner?.credit === undefined ? null : creditCard;
  // And for the owner's Adjust picture.
  const focusNow = useRef(edit?.owner?.focus);
  useEffect(() => {
    focusNow.current = edit?.owner?.focus;
  });
  const focusCard = useCallback(
    (item: number, placed: CoverFocus | null) => focusNow.current?.(item, placed),
    [],
  );
  const cardFocusing = edit?.owner?.focus === undefined ? null : focusCard;
  const selected = state.selected;
  // The card whose picture is over the window; `over` when its own window is under it.
  const [viewing, setViewing] = useState<{ item: number; over: boolean } | null>(null);
  const viewCard = useCallback((item: number, over = false) => setViewing({ item, over }), []);
  const closeView = useCallback(() => setViewing(null), []);
  const selectedTitle = selected === null ? null : (list.items[selected]?.title ?? null);
  const section = useRef<HTMLElement>(null);
  // What a tier's press and its number key place: the card picked, or with
  // none the one the newcomer's first tip rings. The tip's card is nobody's
  // pick for the rest: arrows do not move it, a pasted picture is not for it.
  const tipPick = useTipPick(section);
  const toPlace =
    selected ?? (tipPick !== null && !locked && tierOf(state, tipPick) === null ? tipPick : null);
  const tileOf = useCallback(
    (item: number) =>
      section.current?.querySelector<HTMLElement>(`.tile[data-item="${item}"]`) ?? null,
    [],
  );
  const cardsNow = useRef(list.items);
  useEffect(() => {
    cardsNow.current = list.items;
  });
  const viewAhead = useCallback(
    (item: number) => askLarge(cardsNow.current[item]?.imageUrl, pictureOnTile(tileOf(item))),
    [tileOf],
  );
  // One's own list: the card open on its page, or from 1200 px in the panel beside the board.
  const notes = edit?.owner?.notes;
  const notedKey = notes?.cards.flatMap(({ text }, item) => (text === "" ? [] : [item])).join();
  const ownNoted = useMemo(
    () => new Set(notedKey === undefined || notedKey === "" ? [] : notedKey.split(",").map(Number)),
    [notedKey],
  );
  const noted = reads?.cards ?? ownNoted;
  const openRead = reads?.open;
  const besideBoard = useMedia("(min-width: 1200px)");
  const [openUid, setOpenUid] = useState<string | null>(null);
  const openNow = useRef({ notes, selected });
  useLayoutEffect(() => {
    openNow.current = { notes, selected };
  });
  // The board narrows for the panel and its rows wrap again: the open card stays where it was.
  const anchor = useRef<{ item: number; top: number } | null>(null);
  const keepPlace = useCallback(
    (item: number) => {
      const box = tileOf(item)?.getBoundingClientRect();
      anchor.current = box === undefined || box.height === 0 ? null : { item, top: box.top };
    },
    [tileOf],
  );
  const openCard = useCallback(
    (item: number) => {
      const { notes: own, selected: now } = openNow.current;
      const uid = own?.cards[item]?.uid;
      if (uid === undefined) return;
      keepPlace(item);
      setOpenUid(uid);
      // Picked, as the keys place it while the panel is open; a second press of a double one may have let it go.
      if (now !== item) dispatch({ type: "select", item });
    },
    [dispatch, keepPlace],
  );
  const isOwn = notes !== undefined;
  const opening = useMemo(
    () =>
      openRead !== undefined
        ? { open: openRead, noted: true }
        : isOwn
          ? { open: openCard, noted: false }
          : null,
    [openRead, isOwn, openCard],
  );
  // ⋮ on the page: the card's own window over it.
  const [pageWindow, setPageWindow] = useState<{ item: number; open: CardWindow } | null>(null);
  const pageMore = useRef<HTMLButtonElement>(null);
  const poolBox = useRef<HTMLDivElement>(null);
  const boardEnd = useRef<HTMLDivElement>(null);
  const boardBox = useRef<HTMLDivElement>(null);
  // On a phone the cards fill each row's width (Designer, 28.11); a strip scrolls instead.
  useRowFill(boardBox, !strip);
  const tierEditing = edit?.owner?.tiers;

  // The pool's place on a wide screen, and what the page lends the board: a
  // slot in its header for the bar while the pool is docked under the board.
  const { dock, rows, wide, canDock, choose, resize, startResize, resizeByKey, maxRows } = useDock(
    device,
    besideOnWide,
  );
  // On a narrow window the box that brings cards in waits behind Add, in the
  // pool, whichever head the pool shows; on a wide one it stands in the pool,
  // and an empty pool gives it the cursor. Opened, the catalogue's field
  // takes the cursor.
  const [adding, setAdding] = useState(edit?.owner?.toolsOpen === true);
  const content = communityTools ?? edit?.owner?.tools;
  const tools = typeof content === "function" ? content(!wide) : content;
  const personalTools = edit?.owner?.live === true || communityTools !== undefined;
  // Cards offered to a new list stand in the pool, which is then not empty,
  // though it has no card to count.
  const suggested = edit?.owner?.suggested;
  const poolless = personalTools && pool(state).length === 0;
  const emptyPool = poolless && suggested === undefined;
  // One's own list with no card at all: on a phone the board asks for its
  // first cards above the tiers, and has no tray, count or Play until then
  // (mobile BRIEF 25.11, 1).
  const noCards = personalTools && list.items.length === 0;
  const noTray = noCards && !wide && suggested === undefined;
  // On a phone a card chosen from the offer stands once, in its row with the
  // check (Designer, 23.12); a computer has room for the pool's own beside it.
  const inOffer = !wide && suggested !== undefined;
  useEffect(() => {
    keptOrder.current = inOffer;
  }, [inOffer]);
  // On a phone the tools are a sheet of the window's height (mobile BRIEF
  // 25.11, 2), kept in the page while closed so that Upload images and Paste
  // a list open it from the tap that asked, as the browser wants.
  const sheet = useRef<HTMLDivElement>(null);
  // The cards there were when the sheet opened: its Done counts those added since.
  const [addedFrom, setAddedFrom] = useState(list.items.length);
  const openTools = useRef(false);
  useBackLayer(adding && !wide && tools !== undefined, () => setAdding(false));
  const toolsBox = () => (wide ? poolBox.current : sheet.current);
  // What opened the sheet takes the focus back when it closes, by Done or
  // Escape, the page staying where it was (Codex review 22.12, 6). Safari does
  // not focus a button on a press: the press names its button.
  const openedBy = useRef<HTMLElement | null>(null);
  const openAdding = (by?: HTMLElement | null) => {
    const active = document.activeElement;
    openedBy.current =
      by ?? (active instanceof HTMLElement && active !== document.body ? active : null);
    setAddedFrom(list.items.length);
    setAdding(true);
  };
  const toggleAdding = (event?: { currentTarget: HTMLElement }) => {
    openTools.current = !adding;
    if (adding) setAdding(false);
    else openAdding(event?.currentTarget);
  };
  useEffect(() => {
    if (!adding || !openTools.current) return;
    openTools.current = false;
    toolsBox()?.querySelector<HTMLInputElement>(".pool__tools input[type='text']")?.focus();
  }, [adding]);
  useEffect(() => {
    if (adding || wide) return;
    const back = openedBy.current;
    openedBy.current = null;
    if (back === null) return;
    // The first card added opened the folded tray behind the sheet: its Add is another button now.
    const to = back.isConnected
      ? back
      : poolBox.current?.querySelector<HTMLElement>(".pool__add, .pool__add-chip");
    to?.focus({ preventScroll: true });
  }, [adding, wide]);
  // From the first cards' card: the sheet opens at once, then the field takes
  // the cursor or the picker or the paste box opens, in the same tap.
  const openSheetFor = (then: "field" | "upload" | "paste") => {
    flushSync(() => openAdding());
    const box = sheet.current;
    if (box === null) return;
    if (then === "upload") box.querySelector<HTMLInputElement>(".cards__upload input")?.click();
    else if (then === "paste")
      box.querySelector<HTMLButtonElement>(".cards__paste button")?.click();
    else box.querySelector<HTMLInputElement>("input[type='text']")?.focus();
  };
  // A guest reads that their own pictures need an account before the sheet or
  // the picker opens; Cancel leaves the first cards' card as it was (audit WU08).
  const { choose: chooseFirstPictures, prompt: firstUploadSignIn } = useUploadSignIn(() =>
    openSheetFor("upload"),
  );
  const addButton = tools !== undefined && !wide && (
    <button
      type="button"
      className="btn btn--tonal pool__add"
      aria-expanded={adding}
      onClick={toggleAdding}
    >
      <Icon name="add" className="btn__icon" />
      <span>{strings.new.add}</span>
    </button>
  );
  const addChip = tools !== undefined && (
    <button type="button" className="pool__add-chip" aria-expanded={adding} onClick={toggleAdding}>
      <Icon name="add" />
      <span>{strings.new.add}</span>
    </button>
  );
  const added = list.items.length - addedFrom;
  const [pastedNames, setPastedNames] = useState<SheetNames | null>(null);
  // The first cards' card: a field that opens the sheet, and its two other ways in.
  const firstCards = noTray && tools !== undefined && (
    <div className="first-cards">
      <h2 className="first-cards__title">{strings.new.firstTitle}</h2>
      <p className="first-cards__caption">{strings.new.firstCaption}</p>
      {/* No tip here: this card says itself what the third one would, which lay over the tiers (27.12.2026). */}
      <button type="button" className="first-cards__field" onClick={() => openSheetFor("field")}>
        <Icon name="search" />
        <span>{strings.new.firstField}</span>
      </button>
      {/* A picture's own link goes in that field too, as the sheet's line under it says (audit D12). */}
      <p className="cards__note cards__link-hint">
        <Icon name="link" />
        <span>{strings.new.linkHint}</span>
      </p>
      <div className="first-cards__chips">
        <button
          type="button"
          className="first-cards__chip"
          onClick={(event) => chooseFirstPictures(event.currentTarget)}
        >
          <Icon name="upload" />
          <span>{strings.new.upload}</span>
        </button>
        <button type="button" className="first-cards__chip" onClick={() => openSheetFor("paste")}>
          <Icon name="content_paste" />
          <span>{strings.new.paste}</span>
        </button>
      </div>
    </div>
  );
  // A picture or a link pasted or dropped: on a card it takes that card's
  // picture, anywhere else it makes a new card, in the tools, opened for it.
  const takePictures = edit?.owner?.pictures;
  const canTake = takePictures !== undefined && !locked;
  usePastedPictures(canTake, (incoming) => {
    if (selected === null && !adding) openAdding();
    takePictures?.(incoming, selected);
  });
  const [dropping, setDropping] = useState(false);
  // The card under a drag wears its outline straight from here: one tile
  // changes, and the board of 2,000 is not drawn again on every move.
  const dropCard = useRef<HTMLElement | null>(null);
  const markCard = (tile: HTMLElement | null) => {
    if (dropCard.current === tile) return;
    dropCard.current?.classList.remove("tile--drop");
    dropCard.current?.removeAttribute("data-replace");
    dropCard.current = tile;
    tile?.classList.add("tile--drop");
    tile?.setAttribute("data-replace", strings.link.replace);
  };
  const tileUnder = (target: EventTarget | null): HTMLElement | null =>
    target instanceof Element ? target.closest<HTMLElement>(".tile[data-item]") : null;
  const onDragOver = (event: DragEvent<HTMLElement>) => {
    if (!canTake || !bringsPicture(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    const tile = tileUnder(event.target);
    markCard(tile);
    setDropping(tile === null);
  };
  const onDragLeave = (event: DragEvent<HTMLElement>) => {
    const to = event.relatedTarget;
    if (to instanceof Node && event.currentTarget.contains(to)) return;
    markCard(null);
    setDropping(false);
  };
  const onDrop = (event: DragEvent<HTMLElement>) => {
    if (!canTake) return;
    const tile = tileUnder(event.target);
    markCard(null);
    setDropping(false);
    const incoming = incomingOf(event.dataTransfer);
    if (incoming === null) return;
    event.preventDefault();
    const item = tile === null ? null : Number(tile.dataset.item);
    if (item === null || Number.isNaN(item)) {
      if (!adding) openAdding();
      takePictures(incoming, null);
    } else takePictures(incoming, item);
  };
  // The card just added is shown: brought into view in the pool, and lit for a moment.
  const fresh = edit?.owner?.fresh ?? null;
  useEffect(() => {
    if (fresh === null) return;
    const tile = section.current?.querySelector<HTMLElement>(`.pool [data-item="${fresh}"]`);
    if (tile === null || tile === undefined) return;
    tile.classList.add("tile--fresh");
    tile.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    const timer = setTimeout(() => tile.classList.remove("tile--fresh"), 1600);
    return () => {
      clearTimeout(timer);
      tile.classList.remove("tile--fresh");
    };
  }, [fresh]);

  // No card yet and nobody typing elsewhere (the new board's name is asked for
  // first): the cursor waits in the field that brings cards in. With a mouse
  // alone, where no keyboard comes up over the page; and never on a list that
  // has its cards, whose Play and number keys it took (27.12.2026).
  const mouse = useMedia("(hover: hover) and (pointer: fine)");
  const askForCards = wide && noCards && mouse && tools !== undefined;
  const trayFocus = useTrayFocus();
  // Unless the field that brings cards in takes the cursor: then the board lets it.
  const { announcer, onFocus: followFocus } = useMoveFollowing(
    section,
    list,
    state.rows,
    state.selected,
    askForCards,
  );
  // A frame later: when a key placed the last card, the field must not take
  // the cursor while that key is still going, or its digit is typed in it.
  useEffect(() => {
    if (!askForCards) return;
    const frame = requestAnimationFrame(() => {
      const now = document.activeElement;
      const box = poolBox.current;
      // The page's main landmark, which the site focuses when New list opens a
      // board, is nobody typing: it held the cursor the field was meant to get.
      const idle = now === null || now === document.body || (box !== null && now.contains(box));
      if (!idle) return;
      box?.querySelector<HTMLInputElement>(".pool__tools input[type='text']")?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [askForCards]);
  const docked = wide && dock === "under";
  const frame = useContext(BoardFrameContext);
  // On a wide screen the count and the actions stand in the page's header,
  // wherever the pool is: moving the pool does not move the buttons. One's
  // own list on a phone puts them there too, under its name (artboard 18).
  const inHead = (wide || frame.phoneHead === true) && frame.headSlot !== null;
  useHeadHeight(wide ? frame.headSlot : null);
  useEffect(() => {
    // Theirs on show has no pool to place: the page keeps its own layout for it.
    if (seeded) return;
    frame.report(wide ? dock : null);
    return () => frame.report(null);
  }, [frame, wide, dock, seeded]);

  // Where the picked card was in the tray when it was placed. Once the tile
  // is in its row it flies from there, or fades in for someone who asked for
  // less motion; a card dropped by hand needs no flight, it is already there.
  const flight = useRef<{ item: number; from: DOMRect } | null>(null);
  const placeSelected = useCallback(
    (tier: number) => {
      if (toPlace === null) return;
      const from = section.current
        ?.querySelector(`.pool [data-item="${toPlace}"]`)
        ?.getBoundingClientRect();
      if (from !== undefined) flight.current = { item: toPlace, from };
      // The tip's card is picked as it is placed, so the pool's next comes up after it.
      if (selected === null) dispatch({ type: "select", item: toPlace });
      dispatch({ type: "place", item: toPlace, tier });
    },
    [dispatch, selected, toPlace],
  );
  useLayoutEffect(() => {
    const planned = flight.current;
    if (planned === null) return;
    flight.current = null;
    const tile = section.current?.querySelector<HTMLElement>(
      `.tier__items [data-item="${planned.item}"]`,
    );
    if (tile != null) flyIn(tile, planned.from);
  });

  // The side column's search, for a pool too long to scan: it narrows what
  // the tray shows, and `/` puts the cursor in it.
  const [query, setQuery] = useState("");

  // The pool one card at a time, or every card at once: the device's choice, not synced.
  const [oneByOne, setOneByOne] = useState(() => device.read(ONE_BY_ONE_KEY) === "1");
  const chooseOneByOne = useCallback(
    (on: boolean) => {
      device.write(ONE_BY_ONE_KEY, on ? "1" : "0");
      setOneByOne(on);
    },
    [device],
  );
  const single = oneByOne && !plainSeed && suggested === undefined;

  // A band's press places the picked card, the one the newcomer's tip rings too,
  // and with none picked opens its tier (Danylo's walk, 02.01.2027; as the app and
  // somebody else's list). One card at a time has a card up always and tiers of its
  // own to press, so there the band stays the tier's.
  const pressPlaces = toPlace !== null && !(single && selected !== null);
  const bands = useMemo(
    () =>
      tierEditing === undefined || !pressPlaces
        ? tierEditing
        : { ...tierEditing, open: placeSelected },
    [tierEditing, pressPlaces, placeSelected],
  );
  const tierMove = useTierMove(boardBox, poolBox, bands);

  // The owner's page keeps the draft: every placement goes out as it happens.
  const report = useRef(edit?.owner?.onChange);
  const follow = useRef(onRows);
  useEffect(() => {
    report.current = edit?.owner?.onChange;
    follow.current = onRows;
  });
  // Not as the board opens: nothing was moved, and a board whose places count
  // on through its tiers was written again, and sent to the account, for
  // being looked at.
  const reported = useRef({ rows: state.rows, poolOrder: state.poolOrder });
  useEffect(() => {
    follow.current?.(state.rows);
    const { rows: before, poolOrder } = reported.current;
    if (before === state.rows && poolOrder === state.poolOrder) return;
    reported.current = { rows: state.rows, poolOrder: state.poolOrder };
    report.current?.(state.rows, pool(state));
    // The pool's order is a move of its own; the rest of the state is not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.rows, state.poolOrder]);

  // Theirs on show: the first move, by a drag, a tap, a key or the card's
  // menu, starts the visitor's own board from it. Picking a card is not a move.
  const start = useRef(seed?.onStart);
  useEffect(() => {
    start.current = seed?.onStart;
  });
  const started = useRef(false);
  useEffect(() => {
    if (state.history.length === 0 || started.current || start.current === undefined) return;
    started.current = true;
    start.current(state.rows);
  }, [state.rows, state.history.length]);

  const onSave = () => {
    if (edit === undefined) return;
    setSave({ status: "saving" });
    (state.poolOrder === undefined
      ? edit.save(state.rows)
      : edit.save(state.rows, pool(state))
    ).then(
      () => setSave({ status: "idle" }),
      (reason: unknown) => setSave({ status: "failed", error: errorOf(reason) }),
    );
  };

  // The pool and its tiles are the same from one frame of a drag to the next:
  // kept, they are not drawn again while a card travels over the rows.
  const left = useMemo(() => pool(state), [state]);
  // Theirs with every card placed: no empty "Cards left · 0" column beside the
  // board, which took a third of a computer's window (Danylo, 25.11). The board
  // takes the width as it does with the pool under it, and the pool comes only
  // while a card is carried, fixed at the window's foot, so the rows do not
  // move under the card and a card taken out still has somewhere to go.
  const under = docked || (plainSeed && wide && left.length === 0);
  const opened = useMemo(
    () =>
      openUid === null || notes === undefined
        ? []
        : openCards(list.items, list.tiers, state.rows, left, notes.cards),
    [openUid, notes, list.items, list.tiers, state.rows, left],
  );
  const openAt = opened.findIndex((card) => card.uid === openUid);
  const openedCard = opened[openAt];
  // Taken off the list, here or elsewhere, a card takes its page with it.
  if (openUid !== null && openedCard === undefined) setOpenUid(null);
  const panelOpen = openedCard !== undefined && besideBoard;
  // Beside the board it stands in the pool's column, under the count and the search, where the cards left were.
  const cardInColumn = panelOpen && !under;
  const refocus = useRef<number | null>(null);
  const closeCard = useCallback(() => {
    if (openedCard !== undefined) {
      keepPlace(openedCard.item);
      // Closed by a button that goes with it: the focus is the card's again.
      if (document.activeElement?.closest(".card-panel, .pool__back") != null)
        refocus.current = openedCard.item;
    }
    setOpenUid(null);
  }, [openedCard, keepPlace]);
  useLayoutEffect(() => {
    const back = refocus.current;
    refocus.current = null;
    if (back !== null && !panelOpen) tileOf(back)?.focus({ preventScroll: true });
    const was = anchor.current;
    anchor.current = null;
    const box = was === null ? undefined : tileOf(was.item)?.getBoundingClientRect();
    if (was === null || box === undefined || box.height === 0 || box.top === was.top) return;
    window.scrollBy({ top: box.top - was.top, behavior: "instant" });
  }, [panelOpen, tileOf]);
  // Another card picked is the one the panel shows; none picked, the last one stays.
  const [followed, setFollowed] = useState(selected);
  if (followed !== selected) {
    setFollowed(selected);
    const uid = selected === null ? undefined : notes?.cards[selected]?.uid;
    if (panelOpen && uid !== undefined) setOpenUid(uid);
  }
  const viewed = useMemo(
    () => (viewing === null ? [] : viewedCards(list.items, list.tiers, state.rows, left)),
    [viewing, list.items, list.tiers, state.rows, left],
  );
  const needle = query.trim();
  const shown = useMemo(
    () =>
      needle === "" ? left : left.filter((item) => holds(list.items[item]?.title ?? "", needle)),
    [left, needle, list.items],
  );
  useEffect(() => {
    inSight.current = needle === "" ? null : shown;
  });
  // One card at a time: the picked card is the one up, and with none picked
  // the pool's first in sight comes up by itself.
  useEffect(() => {
    if (!single || selected !== null || lifted !== null) return;
    const first = shown[0];
    if (first !== undefined) dispatch({ type: "select", item: first, byBoard: true });
  }, [single, selected, lifted, shown, dispatch]);
  // A tier puts a card from the pool last in it, and the pool's next comes
  // up; a card from the board moves there, and the pool's card comes back up.
  const placeOne = useCallback(
    (tier: number) => {
      if (selected === null) return;
      if (tierOf(state, selected) === null) return placeSelected(tier);
      dispatch({ type: "place", item: selected, tier });
      dispatch({ type: "select", item: null });
    },
    [dispatch, placeSelected, selected, state],
  );
  // Skip leaves the pool's order alone: the next card in sight, and round to the first.
  const skipOne = useCallback(() => {
    if (selected === null || shown.length < 2) return;
    const at = shown.indexOf(selected);
    if (at === -1) return;
    dispatch({ type: "select", item: shown[(at + 1) % shown.length] ?? null, byBoard: true });
  }, [dispatch, selected, shown]);
  // A card from the board back to the pool, last, as its menu sends it.
  const unplaceOne = useCallback(() => {
    if (selected === null || tierOf(state, selected) === null) return;
    dispatch({ type: "unplace", item: selected });
    dispatch({ type: "select", item: null });
  }, [dispatch, selected, state]);

  // Before the paint, so a key meets the card on screen: after it, one card
  // up by itself could be shown while the keys still knew none, and a key
  // pressed then did nothing (WebKit, 3 runs of 8 on 15.11.2026).
  useLayoutEffect(() => {
    if (locked) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
        return;
      }
      // Keys pressed in a dialog or a menu are theirs, not the board's behind them.
      if (isCovered(section.current)) return;
      // Z by its place too, as Play has it: on a Russian or Arabic layout the key says "я" or "ئ".
      const z = event.key.toLowerCase() === "z" || event.code === "KeyZ";
      if ((event.ctrlKey || event.metaKey) && z) {
        event.preventDefault();
        return undo(canUndo(state));
      }
      // Alt+1 or Ctrl+1 belongs to the browser or the system, not to the board.
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      // A single key belongs to the board only while the focus is on it, or
      // on nothing in particular (the page, after a click Safari does not
      // focus): pressed on the header's links or the page's buttons, it is theirs.
      const target = event.target;
      const board = section.current;
      if (
        target instanceof Element &&
        board !== null &&
        !board.contains(target) &&
        !target.contains(board)
      ) {
        return;
      }
      if (event.key === "/") {
        const box = section.current?.querySelector<HTMLInputElement>(".pool__search");
        // jsdom has no layout and no checkVisibility; there the box counts as shown.
        const visible = typeof box?.checkVisibility === "function" ? box.checkVisibility() : true;
        if (box != null && visible) {
          event.preventDefault();
          box.focus();
        }
        return;
      }
      if (event.key === "Escape") {
        return panelOpen ? closeCard() : dispatch({ type: "select", item: null });
      }
      if (event.key === "Delete" && selected !== null && onRemove !== undefined) {
        event.preventDefault();
        return onRemove(selected);
      }
      if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && selected !== null) {
        const tier = tierOf(state, selected);
        // A card in the pool steps among the pool's cards in sight.
        const row = tier === null ? (inSight.current ?? pool(state)) : state.rows[tier];
        if (row == null || !row.includes(selected)) return;
        // Toward the row's start is left in English and right in Arabic.
        const rtl =
          section.current !== null && getComputedStyle(section.current).direction === "rtl";
        const back = (event.key === "ArrowLeft") !== rtl;
        const index = row.indexOf(selected) + (back ? -1 : 1);
        if (index < 0 || index >= row.length) return;
        event.preventDefault();
        return dispatch(
          tier === null
            ? { type: "unplace", item: selected, index }
            : { type: "place", item: selected, tier, index },
        );
      }
      if (single && selected !== null) {
        // A button keeps Space for its own press; anywhere else it skips the card.
        if (event.key === " " && !(target instanceof HTMLButtonElement)) {
          event.preventDefault();
          return skipOne();
        }
        if (event.key === "Backspace" && tierOf(state, selected) !== null) {
          event.preventDefault();
          return unplaceOne();
        }
      }
      const tier = tierForKey(event.key, list.tiers.length);
      if (tier !== null) (single ? placeOne : placeSelected)(tier);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    dispatch,
    undo,
    list.tiers.length,
    placeSelected,
    locked,
    selected,
    state,
    single,
    placeOne,
    skipOne,
    unplaceOne,
    onRemove,
    panelOpen,
    closeCard,
  ]);

  // The window of the card picked, asked for from the tray: as by a double tap,
  // nothing is picked under it, and closing it leaves the focus on the card.
  const [asked, setAsked] = useState<number | null>(null);
  const shutWindow = useCallback(() => setAsked(null), []);
  const openWindow = (item: number) => {
    section.current
      ?.querySelector<HTMLElement>(`[data-item="${item}"]`)
      ?.focus({ preventScroll: true });
    viewAhead(item);
    dispatch({ type: "select", item: null });
    setAsked(item);
  };

  const pointerDownFor = drag.onPointerDown;
  const dragNow = drag.current;
  const poolDropAt = dropTarget?.kind === "pool" ? dropTarget.index : null;
  // A card carried leaves its row once, as it is lifted, and the rows stand
  // still after that. Taken out over a tier and put back between two, it
  // moved every card after it at each crossing, and the pool flashed
  // (Danylo, 15.11.2026). Over the pool it stands where it would land.
  const poolLanding = lifted !== null;
  // The newcomer's first tip, while nothing on the board is placed; a card
  // placed here makes it pointless anywhere (ui/tipMemory).
  const placed = placedCount(state);
  const placedBefore = useRef(placed);
  useEffect(() => {
    if (placed > placedBefore.current) tipSeen("place");
    placedBefore.current = placed;
  }, [placed]);
  // A card picked by hand ends it too: the ring would name another one.
  const placeTip =
    placed === 0 && !locked && selected === null ? tierKeysOf(list.tiers.length) : null;
  const poolTiles = useMemo(
    () =>
      carried(shown, lifted, poolDropAt, poolLanding).map((item, index) => (
        <Tile
          key={item}
          card={list.items[item]}
          tip={index === 0 && placeTip !== null ? placeTip : undefined}
          tiers={list.tiers}
          item={item}
          board={boardSize}
          coarse={coarse}
          selected={toPlace === item}
          lifted={lifted === item}
          locked={locked}
          dispatch={dispatch}
          pointerDownFor={pointerDownFor}
          dragNow={dragNow}
          current={null}
          asked={asked === item}
          onShut={shutWindow}
          onRemove={onRemove}
          onRename={onRename}
          noted={noted.has(item)}
        />
      )),
    [
      placeTip,
      shown,
      poolDropAt,
      poolLanding,
      coarse,
      list.items,
      list.tiers,
      boardSize,
      toPlace,
      lifted,
      locked,
      dispatch,
      pointerDownFor,
      dragNow,
      asked,
      shutWindow,
      onRemove,
      onRename,
      noted,
    ],
  );
  const keyboardTiers = Math.min(list.tiers.length, 9);
  const tierKeys = tierKeysOf(list.tiers.length);
  // Back to a board left unsaved: said until its first change, in the hint's place.
  const startOver = arrangement?.startOver;
  const pickedUp = startOver !== undefined && (
    <div className="pool__picked-up">
      <p className="pool__picked-up-text">{strings.rank.pickedUp}</p>
      <Button
        onClick={() => {
          flushSync(startOver);
          // The button went with the line: the focus goes to Undo, which brings both
          // back, in the bar or in a phone's folded tray.
          const to =
            barBox.current?.querySelector<HTMLElement>(".ranking__actions button") ??
            poolBox.current?.querySelector<HTMLElement>(".ranking__undo");
          to?.focus({ preventScroll: true });
        }}
      >
        {strings.new.startOver}
      </Button>
    </div>
  );
  // On a phone the pool is one scrolling row with dots under it; picking a card leaves it where it is.
  const { tray, page, pages, readPage } = useTray(
    !wide && rows > 1 ? Math.ceil(shown.length / 2) : shown.length,
  );
  const picked = selected !== null && left.includes(selected);
  const allPlaced = left.length === 0 && suggested === undefined;
  // A list with no card has nothing placed either: no check mark and no "The
  // card is placed", which French and Portuguese said for 0 since their "one"
  // covers it (audit WB25, Designer D03).
  const noneToPlace = list.items.length === 0;
  // The card picked, and the way to its picture: on a phone over the tray's first
  // line, on a computer in the hint's room (Designer, 25.12). One card at a time
  // has the card itself up, large, with the way on it.
  const pickedCard = single || locked || selected === null ? undefined : list.items[selected];
  // On one's own list the way is to the card's own page, and a card without a picture has one too.
  // On somebody else's only one with the author's words has a page.
  const opens =
    notes !== undefined || (openRead !== undefined && selected !== null && noted.has(selected));
  const showCard = opens ? (openRead ?? openCard) : viewCard;
  const viewPicked =
    pickedCard === undefined || (pickedCard.imageUrl === null && !opens) || selected === null
      ? null
      : () => showCard(selected);
  // Only for a card a person picked: the next one, which the board puts up after a
  // move, leaves the line its count, Add and One by one.
  const byHand = state.pickedByBoard !== true;
  const pickedRow = !wide && byHand && pickedCard !== undefined && selected !== null && (
    <PickedCard
      key={pickedCard.imageUrl}
      card={pickedCard}
      opens={opens}
      onView={() => showCard(selected)}
      onAhead={() => viewAhead(selected)}
      onMore={() => openWindow(selected)}
    />
  );
  const returningToEmpty = allPlaced && lifted !== null && (under || !wide);
  const returnHint = returningToEmpty && (
    <div className="pool__return" role="status">
      <span aria-hidden="true" className="pool__return-slot">
        <Icon name="add" />
      </span>
      <strong>
        {dropTarget?.kind === "pool" ? strings.boards.releaseHere : strings.boards.backToPool}
      </strong>
    </div>
  );
  // The pool under the window's foot: the count says how many wait in it, and leads down to it.
  const toPool = usePoolBelow(poolBox, !seeded && !noTray && !allPlaced && !cardInColumn, shown[0]);
  const current = single && selected !== null ? list.items[selected] : undefined;
  const panel =
    current !== undefined && selected !== null ? (
      <OneByOne
        card={current}
        item={selected}
        tiers={list.tiers}
        placedIn={tierOf(state, selected)}
        board={boardSize}
        locked={locked}
        canSkip={shown.length > 1}
        keys={keyboardTiers}
        onPlace={placeOne}
        onSkip={skipOne}
        onUnplace={unplaceOne}
        opens={opens}
        noted={noted.has(selected)}
        onView={() => showCard(selected)}
        onAhead={() => viewAhead(selected)}
      />
    ) : null;

  // On a phone a tray with no card left in it folds to one line (UX review of
  // 23.12, item 7); a card carried over the board finds the place to drop it there.
  const folded = allPlaced && !wide && panel === null && !returningToEmpty;
  // Somebody else's ranking as it came: nothing on it was placed by the reader yet.
  const untouched = entryHint !== undefined;
  const undoOffered = !locked && (canUndo(state) || undoPast !== null);
  // One Undo on the screen: the line's while the tray is folded, the bar's otherwise. A
  // window too short for a docked tray, used with a mouse, has it in the page, under the
  // board, where Undo would be out of sight: there it stays in the bar, which sticks to the top.
  const undoInLine = folded && !noneToPlace && undoOffered && (coarse || !low);
  const trayHeight = useRef(0);
  // The place to drop a carried card stands still from the first: nothing moves for it.
  useTrayMotion(poolBox, folded || (returningToEmpty && !wide), trayHeight);
  const foldVoice = useFoldSaid(
    allPlaced && !wide && !noneToPlace && !untouched,
    strings.rank.trayAllPlaced,
  );

  // The dock is fixed to the window's foot; the page leaves room under the
  // board for it, its shadow says a row is underneath, and a card dragged
  // toward a covered row scrolls the page.
  const { over } = useFixedDock({
    poolBox,
    boardEnd,
    fixed: docked && !plainSeed,
    dragging: drag.state.phase === "dragging",
    returningToEmpty,
    dragNow: drag.current,
    nudge: drag.nudge,
  });
  // A phone's tray lies over the page's foot and grows when the owner's
  // tools open in it: its height goes to the root as --tray-h, so the page
  // keeps that much room under the board and the last row scrolls clear.
  useEffect(() => {
    const box = poolBox.current;
    if (box === null || wide || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => {
      trayHeight.current = Math.ceil(box.getBoundingClientRect().height);
      root.style.setProperty("--tray-h", `${trayHeight.current}px`);
    });
    observer.observe(box);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--tray-h");
    };
    // The tray comes and goes with a new list's first cards.
  }, [wide, noTray]);
  const poolClasses = [
    "pool",
    (under || !wide) && rows === 1 && "pool--single",
    !wide && rows > 1 && "pool--expanded",
    dropTarget?.kind === "pool" && "pool--target",
    picked && "pool--picked",
    lifted !== null && left.includes(lifted) && dropTarget?.kind !== "pool" && "pool--dragging",
    over && "pool--over",
    returningToEmpty && "pool--return",
    folded && "pool--folded",
    dropping && "pool--drop",
  ]
    .filter(Boolean)
    .join(" ");

  const toolsPanel =
    tools === undefined ? null : wide ? (
      <UnderBoardContext value={wide && dock === "under"}>
        <CardInColumnContext value={cardInColumn ? openUid : null}>
          <div className="pool__tools">{tools}</div>
        </CardInColumnContext>
      </UnderBoardContext>
    ) : (
      createPortal(
        <div
          ref={sheet}
          className="add-sheet"
          // A dialog only while open: a closed one kept in the page must not
          // stop the board's keys, which wait while a modal is up (ui/covered).
          {...(adding
            ? { role: "dialog", "aria-modal": true, "aria-labelledby": "add-sheet-title" }
            : {})}
          hidden={!adding}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            event.preventDefault();
            setAdding(false);
          }}
        >
          <div className="add-sheet__head">
            <h2 id="add-sheet-title" className="add-sheet__title">
              {strings.new.sheetTitle}
            </h2>
            {/* Names pasted and not added yet: the button that ends it adds them (UX review 23.12, 16). */}
            <button
              type="button"
              className={
                pastedNames !== null && !pastedNames.review
                  ? "add-sheet__done add-sheet__done--add"
                  : "add-sheet__done"
              }
              disabled={pastedNames?.busy === true}
              onClick={() => {
                if (pastedNames === null) setAdding(false);
                else pastedNames.add(() => setAdding(false));
              }}
            >
              {pastedNames !== null
                ? plural(strings.new.pasteAdd, pastedNames.count)
                : added > 0
                  ? fill(strings.new.sheetDoneAdded, { n: added })
                  : strings.new.sheetDone}
            </button>
          </div>
          <div className="pool__tools pool__tools--sheet">
            <SheetNamesContext.Provider value={setPastedNames}>{tools}</SheetNamesContext.Provider>
          </div>
        </div>,
        document.body,
      )
    );
  const leftText = plural(edit?.owner?.live ? strings.boards.pool : strings.rank.left, left.length);
  const backToPool = (
    <button type="button" className="pool__back" onClick={closeCard}>
      <span>{leftText}</span>
      <Icon name="chevron_right" />
    </button>
  );

  // What the pool's head says to do next.
  const hint =
    pickedUp && !single ? null : single && panel !== null && selected !== null ? (
      // The hints stand where they stood: switching does not move the head's buttons.
      <>
        <p className="pool__hint pool__hint--keys">
          {fill(
            tierOf(state, selected) === null
              ? strings.rank.oneByOneKeys
              : strings.rank.oneByOneKeysPlaced,
            { keys: tierKeys },
          )}
        </p>
        <p className="pool__hint pool__hint--touch">{strings.rank.hintPlaceTouch}</p>
      </>
    ) : single ? (
      allPlaced &&
      !emptyPool && (
        <Button variant="tonal" onClick={() => chooseOneByOne(false)}>
          {strings.rank.oneByOneLeave}
        </Button>
      )
    ) : suggested !== undefined && selected === null ? (
      // The row's own words, the one thing said while it is there.
      !wide && (
        <p className="pool__hint pool__hint--suggested" aria-hidden="true">
          {/* The dot stays with the words before it. */}
          {suggested.title.replace(" ·", "\u00a0·")}
        </p>
      )
    ) : allPlaced && !(besideBoard && !under && tools !== undefined && !noneToPlace) ? (
      tools === undefined &&
      !noneToPlace && <p className="pool__hint pool__hint--keys">{strings.rank.allPlacedHint}</p>
    ) : (
      // One standing line, the device's own: the keys with a mouse,
      // taps with a finger (ranking.css). It was one of two, with the
      // card's menu at the pool's foot, and the newcomer's tip made
      // three at once; the keys line stayed, the menu has its
      // right-click (walkthrough of 25.11, item 4, Danylo).
      <>
        <KeysHint keys={tierKeys} name={selectedTitle} waiting={picked} />
        {/* No card's name in the touch line: on a phone the tray is one
                          line wide and a name cut it to "Tap a tier to place Toy St…";
                          the picked card is already marked in the tray (Danylo, 25.11). */}
        <p className="pool__hint pool__hint--touch">
          {selectedTitle === null ? strings.rank.hintPickTouch : strings.rank.hintPlaceTouch}
        </p>
      </>
    );

  // The bar on a long board (Codex review 22.12, 2): + Add when the pool's own is out of sight.
  const barBox = useRef<HTMLDivElement>(null);
  const hasBar = !(seeded || (noCards && !wide));
  const addInSight = useInSight(
    poolBox,
    tools === undefined
      ? null
      : wide
        ? ".pool__tools .editor__field"
        : ".pool__add, .pool__add-chip",
  );
  const barAdd = hasBar && barOffersAdd(tools !== undefined, addInSight);
  // On a narrow window the sheet opens over the page where it stands; on a
  // wide one the pool's field comes into view and takes the cursor.
  const addFromBar = (event: { currentTarget: HTMLElement }) => {
    if (!wide) {
      openTools.current = true;
      openAdding(event.currentTarget);
      return;
    }
    const field = poolBox.current?.querySelector<HTMLInputElement>(
      ".pool__tools input[type='text']",
    );
    field?.scrollIntoView?.({ block: "center", inline: "nearest" });
    field?.focus({ preventScroll: true });
  };
  const placedText = fill(strings.rank.placed, { n: placedCount(state), total: list.items.length });
  // Start from scratch in Undo's place, while there is nothing to undo.
  const standIn = undoStandIn !== null && !locked && !canUndo(state) && undoPast === null;
  const bar = (
    <div
      ref={barBox}
      className={[
        "ranking__bar",
        inHead && "ranking__bar--head",
        edit?.owner !== undefined && "ranking__bar--owner",
        barAdd && "ranking__bar--add",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {inHead && edit?.owner?.status}
      <p className="ranking__progress">
        {/* The count stays for a screen reader while the way to the pool stands in its place. */}
        <span aria-live="polite" className={toPool.below ? "visually-hidden" : "ranking__count"}>
          {placedText}
        </span>
        {/* Short of room beside + Add, or in a head's one row, the eye reads "265/265"; a screen reader still hears it whole. */}
        {(barAdd || inHead) && !toPool.below && (
          <span className="ranking__count-short" aria-hidden="true">
            {fill(strings.rank.placedShort, { n: placedCount(state), total: list.items.length })}
          </span>
        )}
        {toPool.below && (
          <button type="button" className="ranking__to-pool" onClick={toPool.goToPool}>
            <span>{plural(strings.rank.left, left.length)}</span>
            <Icon name="arrow_downward" />
          </button>
        )}
      </p>
      <div className="ranking__actions">
        {standIn ? (
          <Button className="ranking__stand-in" onClick={undoStandIn}>
            {strings.list.startFromScratch}
          </Button>
        ) : undoInLine ? (
          // Its room stays while Undo is in the tray's line: the head keeps its height, the board its place.
          <span className="btn btn--text ranking__undo-room" aria-hidden="true">
            <Icon name="undo" className="btn__icon" />
          </span>
        ) : (
          <Button
            icon="undo"
            className="ranking__undo"
            // The head shows its arrow alone from 840 to 1023 px (boards.css, ListPage.css).
            title={inHead ? strings.rank.undo : undefined}
            onClick={() => undo(canUndo(state))}
            disabled={!undoOffered}
          >
            {strings.rank.undo}
          </Button>
        )}
        {barAdd && (
          // An icon alone beside Start from scratch in a narrow window (ranking.css) and in a wide
          // head (boards.css, ListPage.css): named and hinted in full.
          <Button
            variant="outlined"
            icon="add"
            className="ranking__add"
            title={standIn || inHead ? strings.new.sheetTitle : undefined}
            aria-label={standIn ? strings.new.sheetTitle : undefined}
            onClick={addFromBar}
          >
            {strings.new.add}
          </Button>
        )}
        {edit !== undefined && !edit.owner?.live && (
          <Button onClick={edit.cancel} disabled={locked}>
            {edit.owner === undefined ? strings.rank.cancel : strings.new.discardChanges}
          </Button>
        )}
        {edit !== undefined && !edit.owner?.live && (
          <Button
            variant="filled"
            icon="check"
            onClick={onSave}
            disabled={
              locked ||
              (edit.owner === undefined
                ? placedCount(state) === 0 && state.poolOrder === undefined
                : !edit.owner.canSave)
            }
          >
            {saveLabel(edit, save.status === "saving")}
          </Button>
        )}
      </div>
    </div>
  );

  const smallOf = (item: number) => pictureOnTile(tileOf(item));
  const viewOver = (item: number) => viewCard(item, true);
  // The page's card only: gone to another, the window asked for the one before is not its own.
  const pageCard =
    pageWindow !== null && !besideBoard && openedCard?.item === pageWindow.item
      ? list.items[pageWindow.item]
      : undefined;

  // The board, its tiles told whether a house editor may credit their pictures.
  const drawn = (
    <section
      className={[
        "ranking",
        under && "ranking--under",
        panelOpen && "ranking--card",
        lifted !== null && "ranking--drag",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-label={arrangement?.label ?? seed?.label ?? strings.rank.yours}
      ref={section}
      onFocus={(event) => {
        trayFocus.onFocus(event);
        followFocus(event);
      }}
      onBlur={trayFocus.onBlur}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <p className="visually-hidden" aria-live="polite" ref={announcer} />
      <p className="visually-hidden" aria-live="polite" ref={foldVoice} />
      <div className="ranking__main">
        {save.status === "failed" && (
          <p className="ranking__error" role="alert">
            {rankFailureText(save.error)}
            {save.error.kind === "appUnverified" && <ReloadButton />}
          </p>
        )}

        {!inHead && edit?.owner?.status}

        {firstCards}
        {firstUploadSignIn}

        <div className={strip ? "board board--strip" : "board"} ref={boardBox}>
          {list.tiers.map((tier, index) => (
            <TierRow
              key={`${index}-${tier.label}`}
              meta={tier}
              tiers={list.tiers}
              items={list.items}
              row={state.rows[index] ?? NO_ROW}
              selected={toPlace}
              tier={index}
              board={boardSize}
              coarse={coarse}
              selectedTitle={toPlace === null ? null : (list.items[toPlace]?.title ?? null)}
              dispatch={dispatch}
              dropAt={
                dropTarget?.kind === "tier" && dropTarget.tier === index ? dropTarget.index : null
              }
              landing={lifted !== null}
              pointerDownFor={drag.onPointerDown}
              lifted={lifted}
              locked={locked}
              onPlace={placeSelected}
              onEditTier={
                selected === null && !locked && editableTiers && index < editableTiers.count
                  ? editableTiers.open
                  : undefined
              }
              dragNow={drag.current}
              asked={asked !== null && state.rows[index]?.includes(asked) ? asked : null}
              onShut={shutWindow}
              onRemove={onRemove}
              onRename={onRename}
              noted={noted}
              band={
                tierEditing === undefined || locked
                  ? undefined
                  : {
                      onPointerDown: tierMove.onPointerDown(index),
                      offset: tierMove.offsetOf(index),
                      lifted: tierMove.lifted === index,
                      carrying: tierMove.lifted !== null,
                      open: () => tierEditing.open(index),
                      step: (by: -1 | 1) => tierEditing.move(index, index + by, true),
                    }
              }
            />
          ))}
          {tierEditing?.add !== undefined && (
            <Button
              variant="outlined"
              className="board__add-tier"
              icon="add"
              onClick={tierEditing.add}
            >
              {strings.new.addTier}
            </Button>
          )}
          {igdb && <IgdbCredit />}
          <div className="board__end" ref={boardEnd} aria-hidden="true" />
        </div>
        {/* That a move starts one's own is said under the title, by the page: here,
            under the last tier, it was found only at the page's foot (Danylo, 25.11). */}
        {entryHint !== undefined && (selected !== null || lifted !== null) && (
          <p className="ranking__seed-hint" role="status">
            {lifted !== null ? (seed?.dropHint ?? strings.list.dropToStart) : entryHint}
          </p>
        )}
      </div>

      {/* Theirs has no bar, so its tiers stand where Mine's do. */}
      <div className="ranking__side">
        {/* No card yet on a phone: no count and no Undo until there is one. */}
        {!hasBar
          ? null
          : inHead && frame.headSlot !== null
            ? createPortal(bar, frame.headSlot)
            : bar}

        {/* The pool of Theirs shows while it has cards, or a card is carried to it. */}
        {plainSeed && (left.length > 0 || lifted !== null) && (
          // Theirs' pool: what it left unranked, and where a card is taken out
          // of a tier. A card taken out, or one from here placed, starts Mine
          // as any other first move does (Danylo, 16.11.2026: with everything
          // placed, nothing could go back to the pool to begin one's own).
          <div
            className={[
              "pool",
              "pool--seed",
              returningToEmpty && "pool--return",
              // One row of cards, as Mine's pool starts out.
              (under || !wide) && "pool--single",
              dropTarget?.kind === "pool" && "pool--target",
              lifted !== null &&
                left.includes(lifted) &&
                dropTarget?.kind !== "pool" &&
                "pool--dragging",
            ]
              .filter(Boolean)
              .join(" ")}
            // Measured as Mine's is: the page keeps room under the board for the tray.
            ref={poolBox}
            data-drop="pool"
          >
            {returnHint || (
              <>
                <div className="pool__head">
                  <div className="pool__lead">
                    <h2 className="pool__title">
                      {fill(strings.boards.poolCount, { n: left.length })}
                    </h2>
                  </div>
                </div>
                <ul className="pool__items">{poolTiles}</ul>
              </>
            )}
          </div>
        )}

        {!plainSeed && !noTray && (
          <div
            ref={poolBox}
            className={poolClasses}
            data-drop="pool"
            style={{ "--dock-rows": rows } as CSSProperties}
          >
            {returnHint}
            {dropping && (
              <div className="pool__drop" aria-hidden="true">
                <p className="pool__drop-title">{strings.link.dropTitle}</p>
                <p className="pool__drop-note">{strings.link.dropNote}</p>
              </div>
            )}
            {docked && !allPlaced && (
              // A splitter the keyboard reaches too: up and down change the rows a drag or a click does.
              <div
                className="pool__grip"
                role="separator"
                aria-orientation="horizontal"
                aria-label={strings.rank.dockRows}
                title={strings.rank.dockRowsHint}
                aria-valuemin={1}
                aria-valuemax={maxRows}
                aria-valuenow={rows}
                tabIndex={0}
                onPointerDown={startResize}
                onKeyDown={resizeByKey}
              />
            )}
            {/* On a phone a tray with every card placed says so, never "Cards left · 0" (mobile BRIEF 25.11). */}
            {returningToEmpty ? null : folded ? (
              <div className={pickedRow ? "pool__done pool__line--picked" : "pool__done"}>
                {pickedRow}
                {pickedUp}
                <TrayLine
                  says={noneToPlace ? "noCards" : untouched ? "untouched" : "allPlaced"}
                  onUndo={undoInLine ? () => undo(canUndo(state)) : null}
                  share={noneToPlace ? undefined : trayShare}
                  tray={poolBox}
                  add={tools === undefined ? null : { open: adding, onClick: toggleAdding }}
                />
              </div>
            ) : (
              <>
                <div
                  className={[
                    "pool__head",
                    emptyPool ? "pool__head--empty" : allPlaced && "pool__head--done",
                    pickedRow && "pool__line--picked",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {pickedRow}
                  <div className="pool__lead">
                    {allPlaced && !emptyPool && noneToPlace ? (
                      <p className="pool__done-title">{strings.rank.noCards}</p>
                    ) : allPlaced && !emptyPool ? (
                      <p className="pool__done-title">
                        <Icon name="check_circle" className="pool__done-icon" />
                        {single && panel === null
                          ? strings.rank.oneByOneDone
                          : plural(strings.rank.allPlaced, list.items.length)}
                      </p>
                    ) : (
                      <h2 className="pool__title">
                        {/* On a phone "Cards left · 3", as the app has it (QA 17.11). */}
                        {emptyPool
                          ? fill(strings.boards.poolCount, { n: 0 })
                          : !wide
                            ? fill(strings.boards.poolCount, { n: left.length })
                            : cardInColumn
                              ? backToPool
                              : leftText}
                      </h2>
                    )}
                    {emptyPool ? !wide && addChip : addButton}
                    {!wide && maxRows > 1 && !allPlaced && !single && suggested === undefined && (
                      <button
                        type="button"
                        className="pool__expand"
                        aria-label={strings.rank.dockRows}
                        aria-expanded={rows > 1}
                        onClick={() => resize(rows > 1 ? 1 : 2)}
                      >
                        <Icon name="expand_more" />
                      </button>
                    )}
                    {/* Off while cards are offered, though the device may keep it on: the offer
                        comes first. On a phone it is there from the first one chosen, and a
                        press is where the placing begins. */}
                    {!plainSeed &&
                      (suggested === undefined
                        ? !emptyPool || oneByOne
                        : inOffer && left.length > 0) && (
                        <OneByOneToggle
                          on={single}
                          onChange={(on) => {
                            suggested?.leave();
                            // The cards left, one or all of them, are where the open card is.
                            if (cardInColumn) closeCard();
                            chooseOneByOne(on);
                          }}
                        />
                      )}
                    {wide && canDock && <DockToggle dock={dock} onChoose={choose} />}
                  </div>
                  {!wide && pickedUp}
                  {wide && toolsPanel}
                  {emptyPool &&
                    (single && list.items.length > 0 ? (
                      <div className="one-done">
                        <p className="pool__empty">{strings.rank.oneByOneDone}</p>
                        <Button variant="tonal" onClick={() => chooseOneByOne(false)}>
                          {strings.rank.oneByOneLeave}
                        </Button>
                      </div>
                    ) : (
                      // Once the list has cards, the field itself is enough: the words took two rows of the dock.
                      noneToPlace && (
                        <p className="pool__empty pool__empty--how">{strings.boards.poolEmpty}</p>
                      )
                    ))}
                  {!allPlaced && left.length > POOL_SEARCH_FROM && tools === undefined && (
                    <input
                      className="pool__search"
                      type="search"
                      value={query}
                      placeholder={strings.rank.search}
                      aria-label={strings.rank.search}
                      onChange={(event) => setQuery(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key !== "Escape") return;
                        setQuery("");
                        event.currentTarget.blur();
                      }}
                    />
                  )}
                  {wide ? (
                    // View picture stands in the hint's own room, kept for it from the
                    // start: a card picked moves nothing under the pointer.
                    <div className={viewPicked ? "pool__say pool__say--picked" : "pool__say"}>
                      <div className="pool__says">
                        {pickedUp}
                        {hint}
                      </div>
                      {!single && !noneToPlace && (
                        <PickedWays
                          keys={tierKeys}
                          opens={opens}
                          opened={panelOpen}
                          onView={viewPicked}
                          onAhead={() => {
                            if (viewPicked !== null && selected !== null) viewAhead(selected);
                          }}
                        />
                      )}
                    </div>
                  ) : (
                    hint
                  )}
                </div>
                {panel ??
                  (!allPlaced && (
                    <>
                      <ul className="pool__items" ref={tray} onScroll={readPage}>
                        {suggested?.row({ titled: wide, hold: drag.onPointerDown })}
                        {!inOffer && poolTiles}
                      </ul>
                      {shown.length === 0 && suggested === undefined && (
                        <p className="pool__none">{strings.rank.searchNone}</p>
                      )}
                      {pages > 1 && suggested === undefined && (
                        <div className="pool__dots" aria-hidden="true">
                          {Array.from({ length: Math.min(pages, TRAY_DOTS) }, (_, i) => (
                            <span
                              key={i}
                              className={i === page ? "pool__dot pool__dot--on" : "pool__dot"}
                            />
                          ))}
                          {pages > TRAY_DOTS && (
                            <span className="pool__dots-more">+{pages - TRAY_DOTS}</span>
                          )}
                        </div>
                      )}
                    </>
                  ))}
              </>
            )}
          </div>
        )}
        {!wide && toolsPanel}

        {/* After the pool: beside the board it stands under the pool's head. One element in
            either place, so moving the pool takes nothing from the words being written. */}
        {panelOpen && notes !== undefined && (
          <CardPanel
            cards={opened}
            at={openAt}
            onGo={(uid) => {
              const next = opened.find((card) => card.uid === uid);
              if (next !== undefined) openCard(next.item);
            }}
            write={notes.write}
            seen={notes.seen}
            small={smallOf}
            onView={viewOver}
            onAhead={viewAhead}
            onClose={closeCard}
          />
        )}
      </div>

      <DragGhost
        now={drag.current}
        subscribe={drag.subscribe}
        items={list.items}
        board={boardSize}
        noted={noted}
      />
      {openedCard !== undefined && !besideBoard && notes !== undefined && (
        <CardPage
          cards={opened}
          at={openAt}
          listName={list.title}
          onGo={setOpenUid}
          write={notes.write}
          seen={notes.seen}
          small={smallOf}
          onView={viewOver}
          onAhead={viewAhead}
          onMore={(item) => setPageWindow({ item, open: SHEET })}
          more={pageMore}
          onClose={closeCard}
        />
      )}
      {pageCard !== undefined && pageWindow !== null && (
        <CardWindows
          card={pageCard}
          item={pageWindow.item}
          tiers={list.tiers}
          current={tierOf(state, pageWindow.item)}
          pictured={pageCard.imageUrl !== null}
          open={pageWindow.open}
          onOpen={(open) => setPageWindow(open === null ? null : { ...pageWindow, open })}
          opener={pageMore}
          tile={() => tileOf(pageWindow.item)}
          dispatch={dispatch}
          onRemove={onRemove}
          onRename={onRename}
        />
      )}
      {viewing !== null && (
        <PictureView
          cards={viewed}
          start={viewing.item}
          tileOf={tileOf}
          over={viewing.over}
          onClose={closeView}
        />
      )}
    </section>
  );
  return (
    <CardCredit.Provider value={cardCredit}>
      <CardFocusing.Provider value={cardFocusing}>
        <CardViewing.Provider value={viewCard}>
          <CardViewAhead.Provider value={viewAhead}>
            <CardOpening.Provider value={opening}>{drawn}</CardOpening.Provider>
          </CardViewAhead.Provider>
        </CardViewing.Provider>
      </CardFocusing.Provider>
    </CardCredit.Provider>
  );
}

/**
 * A row's props are its own: its cards, the pick, and where a carried card
 * would land in it. A move redraws the rows it changed; a card carried over
 * one row redraws that row alone.
 */
interface TierRowProps {
  meta: PublishedTier | undefined;
  /** The list's tiers, for a card's menu. */
  tiers: PublishedTier[];
  items: PublishedItem[];
  row: readonly number[];
  selected: number | null;
  tier: number;
  board: BoardSize;
  coarse: boolean;
  selectedTitle: string | null;
  dispatch: (action: BoardAction) => void;
  /** Where among the row's other cards a card carried over it would land; null when none is. */
  dropAt: number | null;
  /** A carried card would land somewhere, here or in another row. */
  landing: boolean;
  pointerDownFor: PointerDownFor;
  lifted: number | null;
  locked: boolean;
  /** Places the picked card here; the board plans the tile's flight first. */
  onPlace: (tier: number) => void;
  onEditTier?: (index: number) => void;
  dragNow: () => DragState;
  /** The card of this row whose window is asked for from the tray. */
  asked: number | null;
  onShut: () => void;
  /** The owner's: a card off the list, from the card's menu. */
  onRemove?: (item: number) => void;
  /** The owner's: another name for a card, from its menu. */
  onRename?: (item: number, title: string) => void;
  /** The cards the owner wrote something on. */
  noted: ReadonlySet<number>;
  /** The owner's hold on the tier itself, by its band. */
  band?: {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
    /** Where the row stands from its place while a tier is carried. */
    offset: number;
    lifted: boolean;
    carrying: boolean;
    open: () => void;
    /** One place up or down, from the keyboard. */
    step: (by: -1 | 1) => void;
  };
}

const TierRow = memo(function TierRow({
  meta,
  tiers,
  items,
  row,
  selected,
  tier,
  board,
  selectedTitle,
  coarse,
  dispatch,
  dropAt,
  landing,
  pointerDownFor,
  lifted,
  locked,
  onPlace,
  onEditTier,
  dragNow,
  asked,
  onShut,
  onRemove,
  onRename,
  noted,
  band,
}: TierRowProps) {
  if (meta === undefined) return null;
  const armed = !locked && selected !== null && !row.includes(selected);
  const targeted = dropAt !== null;
  const shown = carried(row, lifted, dropAt, landing);
  const place = () => onPlace(tier);
  // The tier as the row's button says it: its letter, and its caption when it has one.
  const where =
    meta.caption === null || meta.caption === "" ? meta.label : `${meta.label} · ${meta.caption}`;
  // One's own board holds its tiers by their bands: a press places the picked card,
  // opens the tier with none picked, and a pull carries it (useTierMove).
  // On somebody else's list the band is the row's button.
  const held = band;
  const classes = [
    "tier",
    "band",
    armed && "tier--armed",
    targeted && "tier--target",
    held?.lifted === true && "tier--lifted",
    held?.carrying === true && !held.lifted && "tier--shifting",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      className={classes}
      style={
        {
          "--band-light": shownLight(meta.colorLight),
          "--band-dark": meta.colorDark,
          // A caption is small: the band's words then read at 4.5 to 1, the band's colour kept.
          ...(hasCaption(meta.caption) ? smallWordsOn(meta.colorLight, meta.colorDark) : {}),
          transform: held?.offset ? `translateY(${held.offset}px)` : undefined,
        } as CSSProperties
      }
      onClick={armed ? place : undefined}
      data-drop={`tier:${tier}`}
    >
      <div
        className={held === undefined ? "tier__band" : "tier__band tier__band--held"}
        onPointerDown={held?.onPointerDown}
        // The press was answered as it ended (useTierMove): its click must not place a card again.
        onClick={held === undefined ? undefined : (event) => event.stopPropagation()}
        onKeyDown={
          held === undefined
            ? undefined
            : (event) => {
                // Alt and an arrow on the band, its button focused: the tier one place up or down.
                if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
                event.preventDefault();
                held.step(event.key === "ArrowUp" ? -1 : 1);
              }
        }
      >
        <TierLabel label={meta.label} caption={meta.caption} band={board} />
        {meta.caption !== null && <TierCaption caption={meta.caption} band={board} />}
        {armed && selectedTitle !== null && (
          <button
            type="button"
            // On one's own board the band takes the press itself: this is for the keyboard only.
            className={held === undefined ? "tier__place" : "tier__place tier__place--keys"}
            aria-label={fill(strings.rank.placeIn, { name: selectedTitle, tier: where })}
            aria-keyshortcuts={tier < 9 ? String(tier + 1) : undefined}
            onClick={(event) => {
              event.stopPropagation();
              place();
            }}
          />
        )}
        {held === undefined && onEditTier !== undefined && (
          <button
            type="button"
            // While the newcomer's tip has its card picked a press places it, and this
            // stays under it for the keyboard, with the focus it may have.
            className={armed ? "tier__edit" : "tier__edit tier__edit--visitor"}
            aria-label={fill(strings.boards.editTierOf, { name: meta.label })}
            onClick={() => onEditTier(tier)}
          />
        )}
        {held !== undefined && (
          // No pencil (Danylo, 18.11.2026): the band opens its tier at a press,
          // and this unseen button over it is the keyboard's way, ringing the band when focused.
          <button
            type="button"
            className="tier__edit"
            aria-label={fill(strings.boards.editTierOf, { name: meta.label })}
            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            onClick={held.open}
          />
        )}
      </div>
      <ul className="tier__items" aria-label={meta.label}>
        {shown.map((item) => (
          <Tile
            key={item}
            card={items[item]}
            tiers={tiers}
            item={item}
            board={board}
            coarse={coarse}
            selected={selected === item}
            lifted={lifted === item}
            locked={locked}
            dispatch={dispatch}
            pointerDownFor={pointerDownFor}
            dragNow={dragNow}
            current={tier}
            asked={asked === item}
            onShut={onShut}
            onRemove={onRemove}
            onRename={onRename}
            noted={noted.has(item)}
          />
        ))}
      </ul>
    </div>
  );
});

/**
 * A card that moves is drawn anew in its new row, and the button that had
 * focus goes with the old one. Focus follows it there, or to the card picked
 * next from the pool, so a keyboard keeps its place; and every move is said
 * aloud, a move between tiers too, which changes no count.
 */
function useMoveFollowing(
  section: RefObject<HTMLElement | null>,
  list: PublishedList,
  rows: Rows,
  selected: number | null,
  askForCards: boolean,
) {
  const focused = useRef<number | null>(null);
  const announcer = useRef<HTMLParagraphElement>(null);
  const before = useRef(rows);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = rows;
    if (was === rows) return;
    // Each card's row looked up once per arrangement: searching the rows for
    // every card took millions of steps on a list of 2,000.
    const rowsBy = (of: Rows) =>
      new Map(of.flatMap((row, tier) => row.map((item) => [item, tier])));
    const wasIn = rowsBy(was);
    const nowIn = rowsBy(rows);
    const rowOf = (of: Map<number, number>, item: number) => of.get(item) ?? -1;
    const moved =
      was.length === rows.length
        ? list.items.findIndex((_, item) => rowOf(wasIn, item) !== rowOf(nowIn, item))
        : -1;
    const card = list.items[moved];
    if (card !== undefined && announcer.current !== null) {
      const tier = list.tiers[rowOf(nowIn, moved)];
      announcer.current.textContent =
        tier === undefined
          ? fill(strings.rank.cardInPool, { name: cardLabel(card.title) })
          : fill(strings.rank.cardIn, { name: cardLabel(card.title), tier: tier.label });
    }
    const active = document.activeElement;
    if (focused.current === null || (active !== null && active !== document.body)) return;
    if (selected === null && askForCards) return;
    const target = selected ?? focused.current;
    section.current?.querySelector<HTMLElement>(`button[data-item="${target}"]`)?.focus();
  }, [rows, selected, list, section, askForCards]);
  const onFocus = useCallback((event: FocusEvent<HTMLElement>) => {
    const item = event.target instanceof HTMLButtonElement ? event.target.dataset.item : undefined;
    if (item !== undefined) focused.current = Number(item);
  }, []);
  return { announcer, onFocus };
}

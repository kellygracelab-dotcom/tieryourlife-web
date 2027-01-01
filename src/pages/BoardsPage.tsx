import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { Category, ListSummary } from "../api/types";
import { usePageTitle } from "../app/pageTitle";
import { useSession } from "../app/session";
import { SignInButton } from "../app/SignInButton";
import {
  arrangeBoards,
  BOARD_SHOWS,
  BOARD_SORTS,
  isNarrowed,
  isOut,
  liveItems,
  poolCount,
  rankedCount,
  rename,
  restoreBoard,
  setFavourite,
  shouldGroup,
  trashBoard,
  type Board,
  type BoardShow,
  type BoardSort,
} from "../features/boards/model";
import { type BoardsRepository } from "../features/boards/repository";
import { forgetCopyWords, inWords, wordedBoards } from "../features/boards/copyWords";
import { useKeptCopyWords } from "../features/boards/useCopyWords";
import { boards as site } from "../features/boards/owners";
import { ContinueBlock } from "../features/started/ContinueBlock";
import { useBoardSync } from "../features/boards/boardSync";
import { BoardRow } from "../features/boards/BoardRow";
import { BoardTile } from "../features/boards/BoardTile";
import { metaOf, titleOf } from "../features/boards/boardText";
import { ListMenu, type ListMenuEntry } from "../features/boards/ListMenu";
import { useMenuTriggers } from "../features/boards/listMenuTriggers";
import { copyOfList } from "../features/boards/listCopies";
import { boardView } from "../features/boards/view";
import { BoardShare } from "../features/boards/BoardShare";
import type { ScreenPoint } from "../features/tierboard/CardMenu";
import type { BoardPageState } from "./BoardPage";
import { keepOldDraft } from "../features/boards/ownList";
import { takenDown, unpublished } from "../features/boards/takeDown";
import { START_PARAM } from "../features/boards/suggested";
import { nextUid, useBoards } from "../features/boards/useBoards";
import type { UnpublishBoard } from "../features/boards/BoardSettings";
import "../features/boards/boards.css";
import { copyText } from "../lib/copyText";
import { drawLinkPicture } from "../lib/linkPicture";
import { loadFeed, unpublish as unpublishList } from "../lib/api";
import { copyByHand } from "../ui/copyByHand";
import { TIP_CARDS } from "../ui/tipMemory";
import { TRY_MINE } from "../features/started/started";
import { useStartedLists } from "../features/started/useStartedLists";
import { MIN_CARDS } from "../features/play/chosen";
import { PHONE, useMedia } from "../features/play/media";
import { titleIn } from "../lib/translated";
import { localStorageStore, sessionStorageStore, type KeyValueStore } from "../lib/storage";
import { currentLocale, fill, plural, strings } from "../strings";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { Icon } from "../ui/Icon";
import { IgdbCredit } from "../ui/IgdbCredit";
import { fromIgdb } from "../../functions/src/igdbCredit";
import { Menu } from "../ui/Menu";
import { Snackbar, type SnackbarNotice } from "../ui/Snackbar";
import "./BoardsPage.css";
import { siteOrigin } from "../lib/links";
import { shared } from "../lib/usageEvents";

interface BoardsPageProps {
  repository?: BoardsRepository;
  now?: () => number;
  /** Where the chosen view is remembered on this device. */
  store?: KeyValueStore;
  /** Where the search, the filter and the order wait while a list is open. */
  shelfStore?: KeyValueStore;
  unpublish?: UnpublishBoard;
  /** Up to how many lists the page goes without its tools; a test of the tools sets none. */
  fewLists?: number;
  copy?: (text: string) => Promise<void>;
  /** New here?'s list; a test hands in its own. */
  loadReady?: LoadReadyList;
}

/** The way into a list from the keyboard, where its focus goes back to after a rename. */
const MAIN = ".board-tile__main, .board-card__main";
const listMain = (root: ParentNode | null, uid: string) =>
  root?.querySelector<HTMLElement>(`[data-board="${CSS.escape(uid)}"] :is(${MAIN})`) ?? null;

/** Pictures in a grid, as the phone shows them first, or one board to a row with its tier ribbon. */
type BoardsView = "grid" | "rows";
export const VIEW_KEY = "boards.view";
/** Up to this many lists the page is the lists and a new one's tile, without its tools. */
export const FEW_LISTS = 6;
const viewIn = (store: KeyValueStore): BoardsView =>
  store.read(VIEW_KEY) === "rows" ? "rows" : "grid";

/** The search, the filter and the order: the shelf as it was left, found again on the way back from a list. */
interface Shelf {
  sort: BoardSort;
  show: BoardShow;
  query: string;
}
export const SHELF_KEY = "boards.shelf";
function shelfIn(store: KeyValueStore): Shelf {
  const fresh: Shelf = { sort: "recent", show: "all", query: "" };
  try {
    const kept = JSON.parse(store.read(SHELF_KEY) ?? "null") as Partial<Shelf> | null;
    if (kept === null || typeof kept !== "object") return fresh;
    return {
      sort: BOARD_SORTS.find((sort) => sort === kept.sort) ?? fresh.sort,
      show: BOARD_SHOWS.find((show) => show === kept.show) ?? fresh.show,
      query: typeof kept.query === "string" ? kept.query : fresh.query,
    };
  } catch {
    return fresh;
  }
}

/** Which of them a link asks to show, by its ?show=. */
const shownIn = (search: string): string | null => new URLSearchParams(search).get("show");

/** What a board page leaves in the history when it sends a board to the trash. */
export interface BoardsPageState {
  trashed?: string[];
}

const SHOW_TEXT: Record<BoardShow, string> = {
  all: strings.boards.showAll,
  inProgress: strings.boards.showInProgress,
  public: strings.boards.filterPublic,
  saved: strings.boards.showSaved,
};

const SORT_TEXT: Record<BoardSort, string> = {
  recent: strings.boards.sortRecent,
  name: strings.boards.sortName,
  ranked: strings.boards.sortRanked,
  pool: strings.boards.sortPool,
};

/**
 * Where an empty page starts: the phone's five suggestions, each a new list of
 * that name in its section. Three offer popular cards to start with (item 6 of
 * the review of 23.12), which only a list begun here does (suggested.ts).
 */
const STARTS: { text: string; category: Category; popular?: true }[] = [
  { text: strings.boards.suggestFilms, category: "film_tv", popular: true },
  { text: strings.boards.suggestGames, category: "games", popular: true },
  { text: strings.boards.suggestRestaurants, category: "food" },
  { text: strings.boards.suggestAlbums, category: "music" },
  { text: strings.boards.suggestBooks, category: "books", popular: true },
];

/**
 * The lists the page opens on, about its first row on a computer (four to a
 * row at most, BoardsPage.css) and two on a phone: their pictures are asked
 * for at once, the rest's as they come near, as the feed's first cards are.
 */
const FIRST_TILES = 4;

function Group({
  heading,
  boards,
  firstAt = 0,
  view,
  selecting,
  selected,
  onSelect,
  onStar,
  renaming,
  onRename,
  newTile = false,
}: {
  heading: string | null;
  boards: Board[];
  /** Where on the page its first list stands, after the groups above it. */
  firstAt?: number;
  view: BoardsView;
  selecting: boolean;
  selected: ReadonlySet<string>;
  onSelect: (uid: string) => void;
  onStar: (board: Board) => void;
  renaming: string | null;
  onRename: (board: Board, title: string | null) => void;
  /** A tile that starts a new list, after the lists (artboard 33). */
  newTile?: boolean;
}) {
  if (boards.length === 0) return null;
  return (
    <section className="boards__group" aria-label={heading ?? strings.boards.title}>
      {heading !== null && <h2 className="boards__heading">{heading}</h2>}
      <ul className={view === "grid" ? "boards__grid" : "boards__list"}>
        {boards.map((board, at) =>
          view === "grid" ? (
            <BoardTile
              key={board.uid}
              board={board}
              first={firstAt + at < FIRST_TILES}
              lead={firstAt + at === 0}
              selecting={selecting}
              selected={selected.has(board.uid)}
              onSelect={onSelect}
              onStar={onStar}
              renaming={renaming === board.uid}
              onRename={onRename}
            />
          ) : (
            <BoardRow
              key={board.uid}
              board={board}
              first={firstAt + at < FIRST_TILES}
              lead={firstAt + at === 0}
              selecting={selecting}
              selected={selected.has(board.uid)}
              onSelect={onSelect}
              onStar={onStar}
              renaming={renaming === board.uid}
              onRename={onRename}
            />
          ),
        )}
        {newTile && (
          <li className="boards__new">
            <Link className="boards__new-link" to="/b/new">
              <Icon name="add" className="boards__new-icon" />
              <span>{strings.boards.newBoard}</span>
            </Link>
          </li>
        )}
      </ul>
    </section>
  );
}

/** A list worth trying first: a popular one with Play's eight cards and more. */
export type LoadReadyList = () => Promise<ListSummary | null>;

/** The first list of the popular feed with 8 cards or more (agreed with Android, 18.11.2026). */
const popularReady: LoadReadyList = () =>
  loadFeed({ sort: "popular" }).then(
    (page) => page.lists.find((list) => list.itemCount >= TIP_CARDS) ?? null,
    () => null,
  );

/**
 * New here? (artboard 50): a ready list of the community to try at once, the
 * newcomer's tips waiting on it. Only while one has no list of one's own nor
 * one begun. When the feed has none or does not answer, the way to the
 * community's ready lists stands in its place (audit WU04): the suggestions
 * make an empty list of one's own, and a newcomer lost the only ready one.
 */
function ReadyList({ load }: { load: LoadReadyList }) {
  // undefined while the feed is asked; null once it had none to offer.
  const [list, setList] = useState<ListSummary | null | undefined>(undefined);
  useEffect(() => {
    let here = true;
    void load().then(
      (found) => {
        if (here) setList(found);
      },
      () => {
        if (here) setList(null);
      },
    );
    return () => {
      here = false;
    };
  }, [load]);
  if (list === undefined) return null;
  return (
    <section className="boards__ready" aria-labelledby="ready-title">
      <p className="boards__ready-eyebrow">{strings.readyList.eyebrow}</p>
      <h2 id="ready-title" className="boards__ready-title">
        {list === null ? strings.readyList.otherTitle : <bdi>{titleIn(list, currentLocale())}</bdi>}
      </h2>
      <p className="boards__ready-meta">
        {list === null
          ? strings.readyList.otherMeta
          : fill(strings.readyList.meta, { cards: plural(strings.card.items, list.itemCount) })}
      </p>
      {list === null ? (
        <Link className="btn btn--tonal boards__ready-try" to="/">
          <span>{strings.readyList.browse}</span>
        </Link>
      ) : (
        <Link
          className="btn btn--tonal boards__ready-try"
          to={`/l/${encodeURIComponent(list.id)}`}
          state={TRY_MINE}
        >
          <span>{strings.readyList.try}</span>
        </Link>
      )}
    </section>
  );
}

/**
 * No lists yet: the phone's suggestions to start from, and New list for
 * anything else. A list begun from somebody else's is in Continue above, so
 * "No lists yet" under it said the page had nothing while it showed one: then
 * only the suggestions (walkthrough item 8, Danylo, 25.11). On a phone New
 * list is the round button at the corner, not a second one here (item 10).
 * The ready list comes last: the feed answers late, and over the suggestions
 * it pushed them down under a finger already on its way (audit BU03).
 */
function Empty({ ready, begun, phone }: { ready: ReactNode; begun: boolean; phone: boolean }) {
  return (
    <div className="boards__empty">
      {!begun && (
        <>
          <Icon name="view_list" className="boards__empty-icon" />
          <p className="boards__empty-title">{strings.boards.emptyTitle}</p>
        </>
      )}
      <p className="boards__start-with">{strings.boards.startWith}</p>
      <ul className="boards__starts">
        {STARTS.map(({ text, category, popular }) => (
          <li key={category}>
            <Link
              className="boards__start"
              to={`/b/new?${new URLSearchParams({
                title: text,
                category,
                ...(popular === true ? { [START_PARAM]: "1" } : {}),
              }).toString()}`}
            >
              <Icon name="add" />
              {text}
            </Link>
          </li>
        ))}
      </ul>
      {!phone && (
        <Link className="btn btn--text" to="/b/new">
          <span>{strings.boards.newBoard}</span>
        </Link>
      )}
      {ready}
    </div>
  );
}

/**
 * The boards this device keeps, the way the phone's home shows them: starred
 * ones first, the rest in the order chosen, narrowed by a word or by which
 * of them to show. Nothing here needs an account.
 */
export function BoardsPage({
  repository: ownBoards = site,
  now = Date.now,
  store = localStorageStore,
  shelfStore = sessionStorageStore,
  unpublish = unpublishList,
  fewLists = FEW_LISTS,
  copy = copyText,
  loadReady = popularReady,
}: BoardsPageProps) {
  usePageTitle(strings.boards.title);
  // A copy is found, sorted, drawn and shared in the words it was last opened in.
  const wordsOf = useKeptCopyWords();
  const repository = useMemo(() => wordedBoards(ownBoards, wordsOf), [ownBoards, wordsOf]);
  const keptHere = useBoards(ownBoards);
  const all = useMemo(
    () => keptHere.map((board) => inWords(board, wordsOf(board.uid))),
    [keptHere, wordsOf],
  );
  useEffect(() => {
    forgetCopyWords(localStorageStore, new Set(keptHere.map((board) => board.uid)));
  }, [keptHere]);
  const { signedIn } = useBoardSync();
  const { account, signIn } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  // Read once, before the first paint, so the scroll put back on the way back lands on the same lists.
  const [shelf] = useState(() => shelfIn(shelfStore));
  const [sort, setSort] = useState<BoardSort>(shelf.sort);
  const [view, setView] = useState<BoardsView>(() => viewIn(store));
  const showAs = (next: BoardsView) => {
    setView(next);
    store.write(VIEW_KEY, next);
  };
  // A link may ask for some of them: /b?show=public is where "Your public lists" went.
  const [show, setShow] = useState<BoardShow>(
    () => BOARD_SHOWS.find((asked) => asked === shownIn(location.search)) ?? shelf.show,
  );
  const [query, setQuery] = useState(shelf.query);
  useEffect(() => {
    shelfStore.write(SHELF_KEY, JSON.stringify({ sort, show, query } satisfies Shelf));
  }, [shelfStore, sort, show, query]);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // Boards on their way to the trash while their public copies come down: off
  // the shelf at once, so nothing looks undone and none is deleted twice.
  const [deleting, setDeleting] = useState<ReadonlySet<string>>(new Set());
  // A list begun in the old editor is found here, with the others.
  useEffect(() => {
    keepOldDraft(store, repository, now(), nextUid);
  }, [store, repository, now]);
  const undoTrash = (uids: readonly string[]) => {
    repository.saveAll(
      uids.flatMap((uid) => {
        const board = repository.get(uid);
        return board === null ? [] : [restoreBoard(board)];
      }),
    );
  };
  // A public copy taken down is said, as on the phone: Undo brings the list back, not its copy.
  const trashedNotice = (uids: readonly string[], tookDown = false): SnackbarNotice => ({
    text: plural(tookDown ? strings.boards.deletedTakenDown : strings.boards.deleted, uids.length),
    action: { text: strings.boards.undo, onClick: () => undoTrash(uids) },
  });

  // A board page that sent its board to the trash lands here and says so.
  const arrivedWith = (location.state as BoardsPageState | null)?.trashed ?? [];
  // Notices wait their turn, as on the phone: a deletion's Undo first, then
  // why some of the lists stayed.
  const [notices, setNotices] = useState<readonly SnackbarNotice[]>(() =>
    arrivedWith.length > 0 ? [trashedNotice(arrivedWith)] : [],
  );
  const notice = notices[0] ?? null;
  const forget = useCallback(() => setNotices((queued) => queued.slice(1)), []);
  useEffect(() => {
    // Said once: a reload must not say it again.
    if (arrivedWith.length > 0) void navigate(location.pathname, { replace: true, state: null });
  }, [arrivedWith.length, location.pathname, navigate]);

  const kept = deleting.size === 0 ? all : all.filter((board) => !deleting.has(board.uid));
  const live = kept.filter((board) => board.deletedAt === null);
  const igdb = live.some((board) => liveItems(board).some(fromIgdb));
  // A few lists are just the lists and a tile for a new one: search, filters,
  // order, the view and Select come with the seventh (artboard 33).
  const few = live.length <= fewLists;
  // On a phone New list is the round button at the corner alone, and the line
  // promising tools to come was one more line on a small screen (walkthrough
  // items 8 and 10, Danylo, 25.11).
  const phone = useMedia(PHONE);
  // Lists kept only in this browser: a guest's, until they sign in.
  const guest = account?.kind === "guest" && !signedIn;
  // The same rows In progress shows: with none of them there, the page is not begun.
  const begun = useStartedLists(store, repository).length > 0;
  const filters = few ? { show: "all" as const, query: "" } : { show, query };
  const viewNow: BoardsView = few ? "grid" : view;
  const arranged = arrangeBoards(kept, sort, filters);
  const narrowed = isNarrowed(filters);
  const grouped = shouldGroup(arranged, narrowed);
  const shown = [...arranged.favourites, ...arranged.rest];

  // Only the lists on screen are deleted: one chosen and then hidden by a
  // filter or a search stays out of it until it is shown again.
  const chosen = shown.filter((board) => selected.has(board.uid));

  // The same two functions on every render, so a tile is drawn again only when its own board changes.
  const star = useCallback(
    (board: Board) => {
      const at = now();
      repository.save(setFavourite(board, board.favouritedAt === null ? at : null, at));
    },
    [repository, now],
  );

  const toggle = useCallback((uid: string) => {
    setSelected((was) => {
      const next = new Set(was);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      // Deselecting the last one leaves the mode: an empty bar is a dead end.
      if (next.size === 0) setSelecting(false);
      return next;
    });
  }, []);
  const leaveSelection = () => {
    setSelecting(false);
    setSelected(new Set());
  };

  // The control pressed to start or end choosing goes as it is pressed: the
  // focus moves to the first list to choose, or back to the chip that starts
  // it, rather than falling to the page.
  const page = useRef<HTMLElement>(null);
  const focusNext = useRef<"firstList" | "chip" | null>(null);
  useEffect(() => {
    const where = focusNext.current;
    if (where === null) return;
    focusNext.current = null;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    page.current
      ?.querySelector<HTMLElement>(
        where === "chip"
          ? ".boards__choose"
          : ".boards__group [aria-pressed], .boards__group input[type='checkbox']",
      )
      ?.focus();
  });
  const startSelection = () => {
    focusNext.current = "firstList";
    setSelecting(true);
  };
  const exitSelection = () => {
    focusNext.current = "chip";
    leaveSelection();
  };
  // Escape leaves choosing, as the phone's back does. Heard before the menus
  // hear it, so a menu or a dialog open over the page closes alone.
  useEffect(() => {
    if (!selecting) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector("[role='dialog'], details.menu[open]") !== null) return;
      focusNext.current = "chip";
      setSelecting(false);
      setSelected(new Set());
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [selecting]);

  // Public copies come down first, as on the phone: a board whose copy could
  // not be taken down stays, and a notice after the others' Undo says so.
  const deleteSelected = () => {
    const going = chosen;
    leaveSelection();
    void deleteBoards(going);
  };
  const deleteBoards = async (going: readonly Board[]) => {
    const uids = going.map((board) => board.uid);
    setDeleting((was) => new Set([...was, ...uids]));
    // Which copies this account really took down: one already gone, or another
    // account's, is let go without a word about it.
    const tookDown = new Set<string>();
    const down = await Promise.all(
      going.map((board) =>
        takenDown(
          board,
          async (id) => {
            await unpublish(id);
            tookDown.add(id);
          },
          undefined,
          repository,
        ),
      ),
    );
    const at = now();
    const trashed = going.filter((_, index) => down[index]);
    repository.saveAll(
      trashed.flatMap(({ uid }) => {
        const board = repository.get(uid);
        return board === null ? [] : [trashBoard(unpublished(board, at), at)];
      }),
    );
    setDeleting((was) => new Set([...was].filter((uid) => !uids.includes(uid))));
    // Undo takes the focus when there is one; without it, the chip does.
    if (trashed.length === 0) focusNext.current = "chip";
    setNotices([
      ...(trashed.length > 0
        ? [
            trashedNotice(
              trashed.map((board) => board.uid),
              // A copy taken down only lets its board go, so any taken down was a trashed one's,
              // a list a first publish brought after the press too (audit WB07).
              tookDown.size > 0,
            ),
          ]
        : []),
      ...(trashed.length < going.length ? [{ text: strings.trash.stillPublic }] : []),
    ]);
  };
  // A list's own menu (artboard 39): a right click, ⋮, a long press or the
  // menu key on a list; while choosing, a right click on a chosen list
  // deletes all the chosen.
  const [menu, setMenu] = useState<{ uids: readonly string[]; at: ScreenPoint } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const boardOf = (target: Element): Board | null => {
    const uid = target.closest<HTMLElement>("[data-board]")?.dataset.board;
    return uid === undefined ? null : (shown.find((board) => board.uid === uid) ?? null);
  };
  const openMenu = (target: Element, at: ScreenPoint): boolean => {
    const board = boardOf(target);
    if (board === null || renaming !== null) return false;
    if (selecting) {
      if (!selected.has(board.uid) || chosen.length === 0) return false;
      setMenu({ uids: chosen.map((one) => one.uid), at });
      return true;
    }
    setMenu({ uids: [board.uid], at });
    return true;
  };
  const triggers = useMenuTriggers(openMenu);
  const closeMenu = useCallback(() => setMenu(null), []);
  // The Share window its page has, over this one.
  const [sharing, setSharing] = useState<Board | null>(null);

  const renamed = useCallback(
    (board: Board, title: string | null) => {
      if (title !== null) {
        const latest = repository.get(board.uid);
        if (latest !== null) repository.save(rename(latest, title.trim(), now()));
      }
      setRenaming(null);
      // Back on the list, a link again once drawn.
      window.requestAnimationFrame(() => listMain(page.current, board.uid)?.focus());
    },
    [repository, now],
  );

  // A list deleted from its menu or by its key hands the focus to the one beside it.
  const deleteOne = (board: Board) => {
    const at = shown.findIndex((one) => one.uid === board.uid);
    const next = shown[at + 1] ?? shown[at - 1];
    if (next !== undefined) listMain(page.current, next.uid)?.focus();
    void deleteBoards([board]);
  };

  const addressOf = (board: Board) =>
    board.publishedId === null || board.heldForReview === true
      ? siteOrigin()
      : `${siteOrigin()}/l/${encodeURIComponent(board.publishedId)}`;
  const copyLink = (board: Board) => {
    const link = addressOf(board);
    void drawLinkPicture(link);
    copy(link).then(
      () => {
        shared("link");
        setNotices([{ text: strings.list.linkCopied }]);
      },
      () => setNotices([copyByHand(link)]),
    );
  };
  const openBoard = (board: Board, state?: BoardPageState) =>
    void navigate(`/b/${encodeURIComponent(board.uid)}`, state === undefined ? {} : { state });

  const entriesFor = (board: Board): ListMenuEntry[] => {
    const tooFew = rankedCount(board) + poolCount(board) < MIN_CARDS;
    return [
      {
        key: "open",
        icon: "chevron_right",
        text: strings.listMenu.open,
        keys: "Enter",
        onSelect: () => openBoard(board),
      },
      {
        key: "play",
        icon: "play_arrow",
        text: strings.play.play,
        disabled: tooFew,
        ...(tooFew ? { note: fill(strings.play.needsCards, { n: MIN_CARDS }) } : {}),
        onSelect: () => openBoard(board, { open: "play" }),
      },
      {
        key: "rename",
        icon: "edit",
        text: strings.listMenu.rename,
        keys: "F2",
        onSelect: () => setRenaming(board.uid),
      },
      {
        key: "star",
        icon: "star",
        text:
          board.favouritedAt === null ? strings.listMenu.favourite : strings.listMenu.unfavourite,
        onSelect: () => star(board),
      },
      board.publishedId === null
        ? {
            key: "publish",
            icon: "publish",
            text: strings.listMenu.publish,
            onSelect: () => openBoard(board, { open: "publish" }),
          }
        : {
            key: "link",
            icon: "link",
            text: strings.list.copyLink,
            onSelect: () => copyLink(board),
          },
      {
        key: "share",
        icon: "share",
        text: strings.share.button,
        // Nothing to show yet, and no list out to hand on.
        disabled:
          board.publishedId === null && board.takenFrom === null && rankedCount(board) === 0,
        onSelect: () => setSharing(board),
      },
      {
        key: "delete",
        icon: "delete",
        text: strings.listMenu.delete,
        keys: "Delete",
        danger: true,
        line: true,
        onSelect: () => deleteOne(board),
      },
    ];
  };
  const menuBoards = menu === null ? [] : shown.filter((board) => menu.uids.includes(board.uid));
  const one = menuBoards.length === 1 && !selecting ? menuBoards[0] : undefined;

  // The keys on a list: F2 renames it, Delete sends it to the trash; Enter opens it, as a link does.
  const onListKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    triggers.onKeyDown(event);
    if (event.defaultPrevented || selecting || renaming !== null) return;
    if (event.key !== "F2" && event.key !== "Delete") return;
    const target = event.target as Element;
    if (target.closest(MAIN) === null) return;
    const board = boardOf(target);
    if (board === null) return;
    event.preventDefault();
    if (event.key === "F2") setRenaming(board.uid);
    else deleteOne(board);
  };

  const countId = useId();

  return (
    <section
      className="boards"
      ref={page}
      onContextMenu={triggers.onContextMenu}
      onKeyDown={onListKey}
      onClick={triggers.onClick}
      onClickCapture={triggers.onClickCapture}
      onPointerDown={triggers.onPointerDown}
      onPointerMove={triggers.onPointerMove}
      onPointerUp={triggers.onPointerUp}
      onPointerCancel={triggers.onPointerCancel}
    >
      <header className="boards__head">
        <div className="boards__text">
          <h1 className="boards__title">{strings.boards.title}</h1>
          {live.length > 0 && (
            // How many lists, and only that (artboard 42): a sum of cards placed
            // across them said nothing, and Public shows on each list that is.
            // A guest reads beside it where they are kept, and the way to keep
            // them everywhere, at the top rather than under the last list
            // (Codex review 22.12, 3).
            <p className="boards__count">
              {guest
                ? `${plural(strings.boards.count, live.length)} · ${strings.boards.onlyHere}`
                : plural(strings.boards.count, live.length)}
            </p>
          )}
          {guest && live.length > 0 && (
            <div className="boards__sync">
              <SignInButton label={strings.boards.syncPrompt} variant="text" />
            </div>
          )}
        </div>
        <div className="boards__actions">
          <Link className="btn btn--text" to="/trash">
            <Icon name="delete" className="btn__icon" />
            <span>{strings.boards.trash}</span>
          </Link>
        </div>
      </header>

      <ContinueBlock
        store={store}
        repository={repository}
        onNotice={(said) => setNotices([said])}
      />

      {live.length === 0 ? (
        <Empty ready={begun ? null : <ReadyList load={loadReady} />} begun={begun} phone={phone} />
      ) : (
        <>
          {!few && (
            <div className="boards__tools">
              <label className="boards__search">
                <Icon name="search" />
                <input
                  type="search"
                  value={query}
                  placeholder={strings.boards.search}
                  aria-label={strings.boards.search}
                  autoComplete="off"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <div className="boards__filters">
                <div className="boards__chips" role="group" aria-label={strings.boards.show}>
                  {BOARD_SHOWS.map((option) => (
                    <Chip key={option} selected={show === option} onClick={() => setShow(option)}>
                      {SHOW_TEXT[option]}
                    </Chip>
                  ))}
                </div>
                <div className="boards__end">
                  <Menu
                    label={fill(strings.boards.sortLabel, { sort: SORT_TEXT[sort] })}
                    buttonClassName="chip boards__sort"
                    button={
                      <>
                        <span>{SORT_TEXT[sort]}</span>
                        <Icon name="expand_more" className="chip__icon" />
                      </>
                    }
                  >
                    {BOARD_SORTS.map((option) => (
                      <li key={option}>
                        <button
                          type="button"
                          className="menu__action boards__sort-option"
                          aria-current={sort === option}
                          onClick={() => setSort(option)}
                        >
                          {SORT_TEXT[option]}
                          {sort === option && <Icon name="check" />}
                        </button>
                      </li>
                    ))}
                  </Menu>
                  <div className="boards__view" role="group" aria-label={strings.boards.view}>
                    <button
                      type="button"
                      className="boards__view-option"
                      aria-pressed={view === "grid"}
                      aria-label={strings.boards.viewGrid}
                      title={strings.boards.viewGrid}
                      onClick={() => showAs("grid")}
                    >
                      <Icon name="grid_view" />
                    </button>
                    <button
                      type="button"
                      className="boards__view-option"
                      aria-pressed={view === "rows"}
                      aria-label={strings.boards.viewRows}
                      title={strings.boards.viewRows}
                      onClick={() => showAs("rows")}
                    >
                      <Icon name="view_agenda" />
                    </button>
                  </div>
                  {/* An action, not a filter: a plain button in the chips' dress. */}
                  {!selecting && (
                    <button type="button" className="chip boards__choose" onClick={startSelection}>
                      <Icon name="check" className="chip__icon" />
                      <span>{strings.boards.choose}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {selecting && (
            <div
              className="boards__selection"
              // A group, not a toolbar: a toolbar promises the arrow keys between its two buttons.
              role="group"
              aria-labelledby={countId}
            >
              <span className="boards__selected" id={countId}>
                {chosen.length === 0
                  ? strings.boards.pickToDelete
                  : plural(strings.boards.selected, chosen.length)}
              </span>
              <Button
                variant="tonal"
                icon="delete"
                onClick={deleteSelected}
                disabled={chosen.length === 0}
              >
                {strings.boards.deleteSelected}
              </Button>
              <button
                type="button"
                className="boards__exit"
                aria-label={strings.boards.exitSelection}
                onClick={exitSelection}
              >
                <Icon name="close" />
              </button>
            </div>
          )}

          {shown.length === 0 ? (
            <div className="boards__empty boards__empty--search" role="status">
              <p className="boards__empty-title">
                {query.trim() !== ""
                  ? fill(strings.boards.noMatch, { q: query.trim() })
                  : fill(strings.boards.noneShown, { filter: SHOW_TEXT[show] })}
              </p>
              {query.trim() !== "" && (
                <p className="boards__empty-body">{strings.boards.noMatchBody}</p>
              )}
            </div>
          ) : grouped && !few ? (
            <>
              <Group
                heading={strings.boards.favourites}
                boards={arranged.favourites}
                view={view}
                selecting={selecting}
                selected={selected}
                onSelect={toggle}
                onStar={star}
                renaming={renaming}
                onRename={renamed}
              />
              <Group
                heading={strings.boards.allBoards}
                boards={arranged.rest}
                firstAt={arranged.favourites.length}
                view={view}
                selecting={selecting}
                selected={selected}
                onSelect={toggle}
                onStar={star}
                renaming={renaming}
                onRename={renamed}
              />
            </>
          ) : (
            <Group
              // Under In progress, one's own lists say they are: two kinds, told apart at a glance.
              heading={begun ? strings.boards.title : null}
              boards={shown}
              view={viewNow}
              selecting={selecting}
              selected={selected}
              onSelect={toggle}
              onStar={star}
              renaming={renaming}
              onRename={renamed}
              newTile={few && !phone}
            />
          )}
        </>
      )}
      {/* What clearing the browser does to lists kept only here: one short line, clear of the round button. */}
      {guest && live.length > 0 && (
        <p className="boards__local-only">
          <Icon name="info" />
          <span>{strings.sync.clearWarning}</span>
        </p>
      )}
      {igdb && <IgdbCredit />}
      <Snackbar notice={notice} onDone={forget} />
      {sharing !== null && (
        <BoardShare
          key={sharing.uid}
          board={sharing}
          drawing={boardView(sharing, strings.boards.untitled)}
          owner={account?.kind === "signedIn" ? account.uid : null}
          name={account?.kind === "signedIn" ? account.displayName : null}
          copy={
            sharing.takenFrom === null
              ? null
              : (copyOfList(ownBoards.all(), sharing.takenFrom)?.uid ?? null)
          }
          onPublish={() => openBoard(sharing, { open: "link" })}
          notify={(said) => setNotices([said])}
          onLink={() => undefined}
          onSignIn={() => void signIn()}
          onClose={() => setSharing(null)}
        />
      )}
      {menu !== null && menuBoards.length > 0 && (
        <ListMenu
          label={
            one === undefined
              ? plural(strings.listMenu.deleteMany, menuBoards.length)
              : fill(strings.listMenu.label, { name: titleOf(one) })
          }
          {...(one === undefined
            ? {}
            : {
                title: titleOf(one),
                meta: `${metaOf(one)} · ${isOut(one) ? strings.listMenu.public : strings.listMenu.private}`,
              })}
          entries={
            one === undefined
              ? [
                  {
                    key: "delete",
                    icon: "delete",
                    text: plural(strings.listMenu.deleteMany, menuBoards.length),
                    danger: true,
                    onSelect: deleteSelected,
                  },
                ]
              : entriesFor(one)
          }
          at={menu.at}
          onClose={closeMenu}
        />
      )}
    </section>
  );
}

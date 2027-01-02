import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { freshChunk } from "../lib/freshChunk";
import type { ReaderRanking } from "../api/community";
import { errorOf } from "../api/errors";
import {
  givenAuthorName,
  isOwnList,
  type BasedOn,
  type ListSource,
  type PublishedList,
} from "../api/types";
import { PageTitle } from "../app/pageTitle";
import { useVisit } from "../app/visitMemory";
import { useSession } from "../app/session";
import { CommunityCopyEdit } from "../features/boards/CommunityCopyEdit";
import { boards as site } from "../features/boards/owners";
import { boardOfList, seenAsCommunity } from "../features/boards/ownList";
import {
  arrangeItems,
  poolTier,
  itemsIn,
  liveItems,
  isBehind,
  MAX_RANKED_TIERS,
  rankedTiers,
  removeItem,
  sentAsItIs,
} from "../features/boards/model";
import { sameAsPublished } from "../features/boards/publishedChanges";
import type { BoardsRepository } from "../features/boards/repository";
import { AuthorLine } from "../features/community/AuthorLine";
import { isAuthorHidden, isOutOfSight } from "../features/community/hidden";
import { keepingReader, placedBy, readerKeptIn, readerName } from "../features/community/rankings";
import { captureAccountAction } from "../lib/accountAction";
import { cardLabel } from "../lib/cardText";
import { listGameBoardKey, startedOwner } from "../lib/startedKeys";
import { AuthorsLanguageContext, useSaid } from "../lib/authorsWords";
import { authorsLanguage } from "../lib/translated";
import { unsavedGameKey } from "../lib/unsavedKeys";
import { findVersion, keepVersion, listOpen } from "../features/boards/openVersion";
import {
  putAllBack,
  sameStamp,
  stampOf,
  takenOff,
  withoutCopy,
} from "../features/boards/unsavedVersion";
import { useCommunityTrial } from "../features/boards/useCommunityTrial";
import { boardFromList } from "../features/boards/publish";
import { boardView } from "../features/boards/view";
import { noteRankingEdit } from "../features/boards/sourceRanking";
import { copyRankingOf, rankingFailureText } from "../features/boards/copyRanking";
import { nextUid, useBoards } from "../features/boards/useBoards";
import {
  findMyRanking,
  isMisfiled,
  ownCardsOfRanking,
  withOwnCards,
} from "../features/boards/ownCards";
import { copyOfList, rearrangeCopy } from "../features/boards/listCopies";
import { RankingsSheet } from "../features/community/RankingsSheet";
import { sharePicture } from "../features/ranking/share";
import { useHidden } from "../features/community/useHidden";
import { useRankings } from "../features/community/useRankings";
import { arrangedOf } from "../features/boards/rankingLink";
import { usePublicAddress } from "../features/boards/publicAddress";
import { finishedHere } from "../features/ranking/kept";
import { useLinkUpkeep } from "../features/boards/useLinkUpkeep";
import { linkFrom, linkSaved, saveLinkAlong } from "../features/ranking/link";
import { draftVersion } from "../features/ranking/version";
import { arrange } from "../features/tierboard/arrange";
import { BoardFrameContext } from "../features/tierboard/boardFrame";
import type { Dock } from "../features/tierboard/dock";
import {
  draftKey,
  loadDraft,
  loadDraftLabels,
  loadPoolOrder,
  loadPlacedDraft,
  outdatedDraft,
  scopeOf,
  withLabels,
} from "../features/tierboard/draft";
import { flyIn } from "../features/tierboard/flight";
import type { Rows } from "../features/tierboard/model";
import { RankingBoard } from "../features/tierboard/RankingBoard";
import { freshScreen } from "../ui/pictureTurn";
import { ReadOnlyBoard } from "../features/tierboard/ReadOnlyBoard";
import { useReadCards } from "../features/tierboard/useReadCards";
import { loadListNotes } from "../lib/api";
import {
  noteTake,
  keepListRanking,
  loadList,
  loadListAsWritten,
  loadListRankings,
  listAtHand,
  preloadNeedsAccount,
  report as sendReport,
  reportSubject as sendSubjectReport,
  unpublish as unpublishList,
} from "../lib/api";
import { isEditorial, isEditorialAuthor } from "../lib/editorial";
import { openedFromOf } from "../lib/openedFrom";
import { spendPreload } from "../lib/preload";
import { type KeyValueStore, localStorageStore, memoryStore } from "../lib/storage";
import { useResource } from "../lib/useResource";
import { currentLocale, fill, plural, strings } from "../strings";
import { useSectionNames } from "../features/sections/useSections";
import { fillNodes } from "../strings/fillNodes";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { ListChip } from "../ui/ListChip";
import { listChipOf } from "../ui/listChipOf";
import { Snackbar, useBoardNotice } from "../ui/Snackbar";
import { useBackCloses } from "../ui/useBackCloses";
import { useLeave } from "../ui/useLeave";
import { PlayButton } from "../features/play/PlayButton";
import { localGames, playKey } from "../features/play/savedGames";
import { unsavedGames } from "../features/play/unsavedGames";
import { ListChanged } from "../features/started/ListChanged";
import {
  changedNoted,
  noteChanged,
  wantsContinue,
  wantsMine,
  wantsResume,
  wantsSave,
} from "../features/started/started";
import { noteGone } from "../features/started/goneLists";
import { usePlay } from "../features/play/usePlay";
import type { PlayCard, PlayTier } from "../features/play/board";
import {
  AuthorTools,
  ShareButton,
  VisitorTools,
  type Report,
  type Unpublish,
} from "./ListPageMenus";
import { fromIgdb } from "../../functions/src/igdbCredit";
import { ListPageEnd } from "./ListPageEnd";
import { VersionTabs } from "./ListPageVersionTabs";
import { useReporting, type ReportSubject } from "../features/community/useReporting";
import { ListPageLoading, ListPageTrouble } from "./ListPageStates";
import "./ListPage.css";
import { siteOrigin } from "../lib/links";
import { boardMade, listFinished, listOpened } from "../lib/usageEvents";
import { noticeOf } from "../ui/unchecked";

/** Between two pieces of the head's line; where the second begins a line, out of sight. */
const Dot = () => <span className="list-head__dot">· </span>;

type View = "theirs" | "mine";

/** Where the author's words on the cards come from, apart from the list. */
const READS = { loadNotes: loadListNotes, loadList: loadListAsWritten };

/** The spec's 200 ms for the cards to move when the page changes boards. */
const MOVE_MS = 200;

/** A reader without a name is "Someone" on the strip too, in this language. */
const named = (ranking: ReaderRanking): ReaderRanking => ({
  ...ranking,
  authorName: readerName(ranking) ?? strings.profile.someone,
});

/** This device has a version of its own: something placed, or its cards put in an order of its own. */
const mineBegun = (store: KeyValueStore, list: PublishedList): boolean =>
  loadPlacedDraft(store, scopeOf(list)) !== null ||
  loadPoolOrder(store, scopeOf(list)) !== undefined;

/** This device began ranking the list, or finished: then it opens on one's own version. */
const begunHere = (store: KeyValueStore, list: PublishedList): boolean =>
  mineBegun(store, list) || finishedHere(store, list.id);

/**
 * Changing boards moves the same cards rather than swapping one picture for
 * another: each tile flies from where it sat on the board that was shown to
 * where it sits on the new one. `remember` is called just before the change;
 * the render after it moves them.
 */
function useCardsMove(box: RefObject<HTMLElement | null>): () => void {
  const before = useRef<Map<string, DOMRect> | null>(null);
  useLayoutEffect(() => {
    const from = before.current;
    before.current = null;
    if (from === null) return;
    for (const tile of box.current?.querySelectorAll<HTMLElement>(".tile[data-item]") ?? []) {
      const rect = from.get(tile.dataset.item ?? "");
      if (rect !== undefined) flyIn(tile, rect, undefined, MOVE_MS);
    }
  });
  return () => {
    const tiles = box.current?.querySelectorAll<HTMLElement>(".tile[data-item]") ?? [];
    before.current = new Map(
      [...tiles].map((tile) => [tile.dataset.item ?? "", tile.getBoundingClientRect()]),
    );
  };
}

/** The page of a list this person hid: no board, a way back, a way home. */
function HiddenView({ list }: { list: PublishedList }) {
  const { hidden, showList, showAuthor } = useHidden();
  const byAuthor = isAuthorHidden(hidden, list.authorUid);
  return (
    <div className="list-page__hidden" role="status">
      <Icon name="visibility_off" className="list-page__hidden-icon" />
      <h2>
        {byAuthor
          ? fill(strings.list.hiddenAuthorTitle, {
              name: givenAuthorName(list).trim() || strings.profile.someone,
            })
          : strings.list.hiddenTitle}
      </h2>
      <p>{strings.list.hiddenBody}</p>
      <div className="list-page__hidden-actions">
        <Button
          variant="filled"
          onClick={() => {
            showList(list.id);
            if (byAuthor) showAuthor(list.authorUid);
          }}
        >
          {strings.list.unhide}
        </Button>
        <Link className="btn btn--tonal" to="/">
          <span>{strings.list.goHome}</span>
        </Link>
      </div>
    </div>
  );
}

/**
 * The list this one was made from: its title leads there and its author's
 * name to their page, two links in one sentence. An original that stands
 * without an author, or an editorial one, credits nobody.
 */
function BasedOnLine({ basedOn }: { basedOn: BasedOn }) {
  const title = <Link to={`/l/${encodeURIComponent(basedOn.id)}`}>{basedOn.title}</Link>;
  const name = basedOn.authorName?.trim() ?? "";
  const uid = basedOn.authorUid ?? "";
  if (name === "" || isEditorialAuthor(uid)) {
    return (
      <p className="list-head__based-on">{fillNodes(strings.list.basedOnUnnamed, { title })}</p>
    );
  }
  const author =
    uid === "" ? (
      name
    ) : (
      <Link to={`/u/${encodeURIComponent(uid)}`} state={{ author: { name, photoUrl: null } }}>
        {name}
      </Link>
    );
  return (
    <p className="list-head__based-on">
      {fillNodes(strings.list.basedOn, { title, name: author })}
    </p>
  );
}

/** Where a house list's cards came from: "Source: {label}", the label leading to its page. */
function SourceLine({ source }: { source: ListSource }) {
  const label = (
    <a href={source.url} target="_blank" rel="noopener noreferrer">
      {source.label}
    </a>
  );
  return <p className="list-head__based-on">{fillNodes(strings.list.source, { label })}</p>;
}

interface StripProps {
  /** Whose arrangement is on show: "danylo’s ranking". */
  title: string;
  /** The way back: to one's own version, or from a reader's placing to the author's. */
  back: string;
  onBack: () => void;
}

/**
 * A reader's placing on show in place of the author's, or on one's own list
 * in place of one's own: a strip over the board says whose it is, and its one
 * button goes back. Somebody else's over one's own version is the version
 * tabs' (Coordinator 22.12, Codex 4).
 */
function WhoseStrip({ title, back, onBack }: StripProps) {
  return (
    <div className="list-strip" role="region" aria-label={title}>
      <p className="list-strip__title">
        <bdi>{title}</bdi>
      </p>
      <button type="button" className="btn btn--tonal list-strip__back" onClick={onBack}>
        <span>{back}</span>
      </button>
    </div>
  );
}

/**
 * One's own board, drawn on its list's page: its own chunk, as at /b/, fetched
 * again after a release like the routes' (freshChunk).
 */
const OwnBoard = lazy(
  freshChunk(async () => ({ default: (await import("./BoardPage")).BoardPage })),
);

interface ListPageProps {
  report?: Report;
  /** Where somebody's ranking is reported to staff. */
  reportSubject?: ReportSubject;
  unpublish?: Unpublish;
  /** Where "Save to my lists" puts the copy; the browser's own boards unless told otherwise. */
  repository?: BoardsRepository;
}

export function ListPage(props: ListPageProps) {
  const { id = "" } = useParams();
  // Its screen's cards come before the rest, arrived from Community too.
  freshScreen(`list:${id}`);
  const { account } = useSession();
  // Only a list whose page copy names nobody, or the reader's own (an Update
  // of it may wait for a moderator), is read again once an account is known;
  // any other keeps its key, and so its board, when the account arrives.
  const reader = account?.kind === "signedIn" ? account.uid : "";
  const asAccount = reader !== "" && preloadNeedsAccount(id, reader);
  const location = useLocation();
  // Opened from a card in New or Featured: said to the server on the first
  // read only, never again on a retry, a reread or the account's arrival
  // (CONTRACT, The Community tab: the list's figures).
  const openedFrom = useRef(openedFromOf(location.state));
  const load = useCallback(() => {
    const from = openedFrom.current;
    openedFrom.current = null;
    return loadList(id, asAccount, from);
  }, [id, asAccount]);
  const visit = useVisit();
  useEffect(() => listOpen(id), [id]);
  // The list in the page's own HTML is drawn in the first frame, and stays
  // drawn while the account arrives and the list is asked again for it: a
  // reload never shows the skeleton in place of a board already there.
  const peek = useCallback(() => listAtHand(id, asAccount), [id, asAccount]);
  const { state, retry } = useResource(
    JSON.stringify([id, currentLocale(), reader, asAccount]),
    load,
    visit?.lists,
    { peek, group: id },
  );
  // Gone from Community: Your lists no longer leads to it, whatever was begun on it here.
  const there =
    state.status === "ready" ||
    (state.status === "error" && state.error.kind === "notFound" ? false : null);
  // Before the page says so: one who leaves at once finds it noted.
  useLayoutEffect(() => {
    if (there !== null) noteGone(localStorageStore, id, !there);
  }, [id, there]);
  // Republished while it was ranked: read again from the network, since the
  // page's copy may be as old as the list a Finish was just refused for.
  const reread = useCallback(() => {
    spendPreload();
    retry();
  }, [retry]);

  // One's own list opens as one's own board when this browser has it, as on
  // the phone (#226): the board is where it is changed. It opens here, at the
  // list's public address, the one its address bar shows and one copies
  // (Danylo, 28.11): no Community view first, no move to another address.
  // The boards here are the remembered account's own, so it does not wait to
  // be told who is here; somebody else arriving takes the board away again.
  // Not when the board's settings asked to see it as the community does.
  const board = seenAsCommunity(location.state) ? null : boardOfList(props.repository ?? site, id);
  if (board !== null && (account === null || account.kind === "signedIn")) {
    return (
      <Suspense fallback={null}>
        <OwnBoard key={board.uid} uid={board.uid} repository={props.repository} />
      </Suspense>
    );
  }

  if (state.status === "loading") {
    return <ListPageLoading note={strings.list.opening} rows={3} />;
  }
  if (state.status === "error") {
    return <ListPageTrouble error={state.error} retry={retry} words={strings.list} />;
  }
  // A list of its own: what was chosen on another one does not carry over. A
  // newer version of it is drawn anew too, one's own cards placed on it again.
  return (
    <AuthorsLanguageContext value={authorsLanguage(state.value)}>
      <OpenList
        key={JSON.stringify([state.value.id, reader, state.value.updatedAt])}
        list={state.value}
        onListChanged={reread}
        {...props}
      />
    </AuthorsLanguageContext>
  );
}

function OpenList({
  list,
  report = sendReport,
  reportSubject = sendSubjectReport,
  unpublish = unpublishList,
  repository,
  onListChanged,
}: ListPageProps & { list: PublishedList; onListChanged?: () => void }) {
  const { account, signIn } = useSession();
  const said = useSaid();
  const { hidden } = useHidden();
  // The author has nobody's arrangement to compare with but their own: they
  // see the list as they published it, and the way to change it.
  const own = account?.kind === "signedIn" && isOwnList(list, account.uid);
  const editorial = isEditorial(list);
  // The author's board, when it has changes the list does not show yet: the
  // link shows this list, so the page says so and leads to Update (23.11).
  const ownBoard = own ? boardOfList(repository ?? site, list.id) : null;
  // A board that reads as ahead of its list while the list shows it as it is:
  // nothing to Update after all, whatever made it read so, a sending time
  // guessed for a board from the account above all (QA, Coordinator, 23.11).
  // Told once the pictures are compared by their source; until then, as it reads.
  const boards = repository ?? site;
  const behindUid = ownBoard !== null && isBehind(ownBoard) ? ownBoard.uid : null;
  const behindAt = behindUid === null ? null : (ownBoard?.editedAt ?? null);
  const [settledAt, setSettledAt] = useState<number | null>(null);
  useEffect(() => {
    if (behindUid === null || behindAt === null) return;
    const board = boards.get(behindUid);
    if (board === null || board.editedAt !== behindAt) return;
    let current = true;
    void sameAsPublished(board, list).then((same) => {
      if (!current || !same) return;
      // The board as it was compared, not an edit made since.
      const now = boards.get(behindUid);
      if (now !== null && isBehind(now) && now.editedAt === behindAt) {
        boards.save(sentAsItIs(now));
        setSettledAt(behindAt);
      }
    });
    return () => {
      current = false;
    };
  }, [behindUid, behindAt, list, boards]);
  const behindBoard =
    ownBoard !== null && isBehind(ownBoard) && settledAt !== ownBoard.editedAt ? ownBoard : null;
  // Not known yet, the section is left out: only how many cards there are is said.
  const section = useSectionNames([list.category])(list.category);
  const outOfSight = !own && isOutOfSight(hidden, list);
  const author = useMemo(() => arrange(list), [list]);
  // Somebody else's list or the house's, once it is known whose it is.
  const whoseKnown = account !== null;
  useEffect(() => {
    if (whoseKnown && !own) listOpened();
  }, [whoseKnown, own]);
  // What somebody came for, as in the app: the author's ranking, ready to be
  // moved, unless this device has a version of its own, which opens instead
  // (Danylo and Android, 25.11.2026: no Author | Mine). A list whose author
  // placed nothing opens on one's own board, its cards in the deck.
  // Mine starts from the board the list was saved to; once anything is placed,
  // here or there, it is never put over Mine again while the page is open.
  const location = useLocation();
  const navigate = useNavigate();
  // A reader's placing chosen in the rankings sheet. It is kept in the
  // history entry too, so Back, Forward and a reload bring it back as the
  // app's saved state does.
  const [chosen, setChosen] = useState<ReaderRanking | null>(() => {
    const kept = readerKeptIn(location.state, list);
    return kept === null ? null : named(kept);
  });
  // One's own version left here unsaved, on this visit's owner's account or as a guest: it opens first.
  const [owner] = useState(startedOwner);
  const [found] = useState(() => findVersion({ list, owner, now: Date.now(), nextUid }));
  const [view, setView] = useState<View>(() => {
    // New here?'s ready list opens on one's own board, where the first tip waits.
    if (
      wantsMine(location.state) ||
      begunHere(localStorageStore, list) ||
      copyOfList((repository ?? site).all(), list.id) !== null
    )
      return "mine";
    // Nothing of one's own yet: the author's arrangement, or the reader's placing chosen.
    return author.known || chosen !== null ? "theirs" : "mine";
  });
  // One's own version stays where it is while somebody else's is looked at, read-only.
  const [peek, setPeek] = useState(
    () => (view === "mine" || (found?.trial.board ?? null) !== null) && chosen !== null,
  );
  // Cards placed here on an older version of the list, which this one cannot
  // take (Codex review 22.12, 1): said over the board the first time it is
  // found, and whenever one comes from Continue to go on with it, rather than
  // the author's ranking shown as if it were one's own. The draft stays.
  const [outdated] = useState(() =>
    own || begunHere(localStorageStore, list) || copyOfList(boards.all(), list.id) !== null
      ? null
      : outdatedDraft(localStorageStore, scopeOf(list)),
  );
  const [changedShown, setChangedShown] = useState(
    () =>
      outdated !== null &&
      // One's own version not saved is what one came for, not that draft.
      (((found?.trial.board ?? null) === null &&
        (wantsContinue(location.state) ||
          wantsResume(location.state) ||
          wantsSave(location.state))) ||
        !changedNoted(localStorageStore, list.id, {
          updatedAt: outdated.updatedAt,
          itemCount: outdated.total,
        })),
  );
  useEffect(() => {
    // Continue offers Review changes for this draft from now on.
    if (outdated !== null) noteChanged(localStorageStore, list.id, outdated);
  }, [outdated, list.id]);
  const boardWanted = useRef(false);
  const keepChosen = (ranking: ReaderRanking | null) => {
    setChosen(ranking === null ? null : named(ranking));
    void navigate(
      { pathname: location.pathname, search: location.search, hash: location.hash },
      {
        replace: true,
        preventScrollReset: true,
        state: keepingReader(location.state, list, ranking),
      },
    );
  };
  const [sheet, setSheet] = useState(
    () => new URLSearchParams(location.search).get("rankings") === "1",
  );
  const rankings = useRankings(list.id);
  // Brief, and gone at the board's next action; the long Undo of a replaced Mine stays.
  const { notice, setNotice, done: clearNotice, acted, changed: boardChanged } = useBoardNotice();
  // Somebody's ranking reported from the sheet (audit WB11): the page stays, the sheet too.
  const rankingReports = useReporting({ report, reportSubject, notify: setNotice });
  // The shape the board took on a wide screen, so the header lays itself out
  // to match, and a place in the header for the bar while the pool is under.
  const [boardDock, setBoardDock] = useState<Dock | null>(null);
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null);
  const frame = useMemo(() => ({ headSlot, report: setBoardDock }), [headSlot]);

  const keptBoards = useBoards(boards);
  const savedCopy = copyOfList(keptBoards, list.id);
  const theirs = useMemo(
    () =>
      chosen === null
        ? { tiers: list.tiers, items: list.items, ...author }
        : placedBy(list, chosen),
    [list, author, chosen],
  );
  const [openedAt] = useState(Date.now);
  const sourceBoard = useMemo(() => {
    const oldRows = view === "mine" ? loadDraft(localStorageStore, scopeOf(list)) : null;
    if (view === "mine" && savedCopy) {
      if (oldRows && mineBegun(localStorageStore, list))
        return (
          rearrangeCopy(
            savedCopy,
            list,
            oldRows,
            savedCopy.editedAt,
            loadPoolOrder(localStorageStore, scopeOf(list)),
          ) ?? savedCopy
        );
      return savedCopy;
    }
    const reference = view === "mine" ? { ...list, ...author } : theirs;
    const source = oldRows
      ? withLabels(list, loadDraftLabels(localStorageStore, scopeOf(list)))
      : { ...list, tiers: reference.tiers, items: [...reference.items] };
    return boardFromList(
      source,
      oldRows ?? reference.rows,
      openedAt,
      nextUid,
      oldRows ? loadPoolOrder(localStorageStore, scopeOf(list)) : undefined,
    );
  }, [list, author, theirs, view, savedCopy, openedAt]);
  // The copy one's own version was begun over, on this visit or an earlier one.
  const begunOver = useRef(found?.copy ?? null);
  const trial = useCommunityTrial(
    sourceBoard,
    () => found?.trial ?? null,
    (next) => keepVersion(list, owner, next, begunOver.current),
  );
  const savedAtStart = useRef(savedCopy);
  const change = (edit: (current: typeof sourceBoard) => typeof sourceBoard) => {
    if (!trial.dirty) {
      savedAtStart.current = savedCopy;
      begunOver.current = stampOf(savedCopy);
    }
    const changed = trial.change(edit);
    if (changed) boardChanged();
    return changed;
  };
  const board = trial.board;
  const drawing = useMemo(
    () =>
      boardView(
        board,
        list.title,
        liveItems(board).map((card) => card.uid),
      ),
    [board, list.title],
  );
  const arranged = drawing.rows.some((row) => row.length);
  const undo = () => {
    boardChanged();
    const restored = trial.undo();
    if (!restored) return;
    const oldPool = new Set(drawing.pool.map((index) => drawing.uids[index]));
    const pool = poolTier(restored);
    const returned = pool
      ? itemsIn(restored, pool.uid).filter((card) => !oldPool.has(card.uid))
      : [];
    return returned.length === 1
      ? liveItems(restored).findIndex((card) => card.uid === returned[0]?.uid)
      : null;
  };
  // Back to the list as it opens without this version: nothing is asked, Undo brings it back.
  const startOver = () => {
    boardChanged();
    trial.startOver();
  };
  const shown: View =
    !own && (view === "mine" || trial.dirty || (!chosen && !author.known)) ? "mine" : "theirs";
  const peeking = !own && shown === "mine" && peek;
  const page = useRef<HTMLElement>(null);
  const remember = useCardsMove(page);
  // One's own ranking as it was sent, while the board still stands so: one version, one tab (26.12).
  const isTheBoard = (ranking: ReaderRanking): boolean => {
    if (!ranking.mine || shown !== "mine") return false;
    const sent = placedBy(list, ranking);
    const cards = (rows: Rows, items: readonly { title: string }[]) =>
      rows.map((row) => row.map((at) => items[at]?.title));
    return (
      JSON.stringify([sent.tiers.map((tier) => tier.label), cards(sent.rows, sent.items)]) ===
      JSON.stringify([
        drawing.list.tiers.map((tier) => tier.label),
        cards(drawing.rows, drawing.list.items),
      ])
    );
  };
  const choose = (ranking: ReaderRanking | null) => {
    remember();
    setSheet(false);
    if (ranking !== null && isTheBoard(ranking)) {
      keepChosen(null);
      setPeek(false);
      return;
    }
    keepChosen(ranking);
    if (shown === "mine") setPeek(ranking !== null || author.known);
    else {
      setView(ranking === null && !author.known ? "mine" : "theirs");
      setPeek(false);
    }
  };
  // The version tabs: the author's arrangement looked at, read-only, or one's own back as it was left.
  const lookAtAuthors = () => {
    remember();
    keepChosen(null);
    setPeek(true);
  };
  const backToYours = () => {
    remember();
    keepChosen(null);
    setPeek(false);
  };
  const [mineShown, setMineShown] = useState<boolean | null>(null);
  const withdraw = (done?: (withdrawn: boolean) => void) => {
    if (chosen?.mine) {
      keepChosen(null);
      setPeek(false);
    }
    const was = mineShown;
    setMineShown(false);
    rankings.withdraw((withdrawn) => {
      if (!withdrawn) setMineShown(was);
      done?.(withdrawn);
    });
  };
  const move = (rows: Rows, pool: readonly number[]) => {
    const ids = (indices: readonly number[]) => indices.flatMap((i) => drawing.uids[i] ?? []);
    if (change((current) => arrangeItems(current, rows.map(ids), Date.now(), ids(pool)))) {
      listFinished(drawing.uids.length, pool.length);
    }
  };
  // Off one's own version alone: the author's list, and everybody's rankings of it, stay as they are.
  const remove = (item: number) => {
    const uid = drawing.uids[item];
    const card = uid === undefined ? undefined : liveItems(trial.read()).find((c) => c.uid === uid);
    if (card === undefined) return;
    if (!change((current) => removeItem(current, card.uid, Date.now()))) return;
    setNotice({
      text: fill(strings.boards.cardTrashed, { name: cardLabel(card.title) }),
      action: { text: strings.list.undo, onClick: undo },
    });
  };
  const store = useMemo(() => {
    const memory = memoryStore();
    const key = playKey(listGameBoardKey(list.id, startedOwner()));
    const old = localStorageStore.read(key);
    if (old !== null) memory.write(key, old);
    return memory;
  }, [list.id]);
  // A game begun here waits on this device whether or not a card was moved, and outlives Save.
  const games = useMemo(
    () =>
      unsavedGames(
        localStorageStore,
        unsavedGameKey(list.id, owner),
        { version: list.updatedAt, cards: liveItems(board), tiers: rankedTiers(board) },
        localGames(store, Date.now, `${list.updatedAt}:${list.items.length}`),
      ),
    [store, list.id, list.updatedAt, list.items.length, owner, board],
  );
  const playCards = useMemo<PlayCard[]>(
    () =>
      drawing.list.items.map((card, i) => ({
        id: String(i),
        name: card.title,
        imageUrl: card.imageUrl,
        focus: card.pictureFocus,
      })),
    [drawing],
  );
  const playTiers = useMemo<PlayTier[]>(
    () =>
      drawing.list.tiers.map((tier, i) => ({
        id: String(i),
        ...tier,
        cardIds: (drawing.rows[i] ?? []).map(String),
      })),
    [drawing],
  );
  // A version of one's own, changed on this visit or kept from before; until then the author's is shown.
  const begun = useMemo(() => mineBegun(localStorageStore, list), [list]);
  const placedByMe = trial.dirty || (view === "mine" && (savedCopy !== null || begun));
  const play = usePlay(listGameBoardKey(list.id, startedOwner()), playCards, playTiers, store, {
    title: list.title,
    theirs: true,
    offersPlaced: placedByMe,
    games,
    notify: setNotice,
    share: () => {
      void sharePicture({
        list: drawing.list,
        rows: drawing.rows,
        address: `${siteOrigin()}/l/${encodeURIComponent(list.id)}`,
        mine: true,
      }).then(
        (how) => {
          if (how === "saved") setNotice({ text: strings.boards.imageSaved });
        },
        () => setNotice({ text: strings.rank.downloadFailed }),
      );
    },
    rankings: { signedIn: account?.kind === "signedIn", show: () => void showToOthers() },
    onApply: (rows) => {
      const result = rows.map((row) => row.map(Number));
      const ranked = new Set(result.flat());
      move(
        result,
        [...drawing.pool, ...drawing.rows.flat()].filter((i) => !ranked.has(i)),
      );
    },
  });
  // A game over a version the list no longer fits does not go on: the notice says why.
  const resumeAsked = useRef(wantsResume(location.state) && !changedShown);
  useEffect(() => {
    if (resumeAsked.current) {
      resumeAsked.current = false;
      play.resumeSaved();
    }
  });
  const { playing, quit } = play;
  const closeTop = useCallback(() => {
    if (sheet) setSheet(false);
    else quit();
  }, [sheet, quit]);
  useBackCloses(sheet || playing, closeTop);

  // The mark its card wore where it was opened, Featured over Staff pick over
  // New; by its link, Staff pick, the one mark a list itself carries.
  const openedFrom = openedFromOf(location.state);
  const chip = listChipOf(
    { featured: list.featured === true || openedFrom === "featured", staffPick: list.staffPick },
    openedFrom === "new",
  );

  // A name the author never gave is no name: "The author’s ranking" (audit BU12).
  const authorName =
    editorial || list.authorNameMissing === true || !list.authorName.trim()
      ? null
      : list.authorName;
  const theirsName = chosen?.authorName ?? authorName;
  const theirsTitle =
    theirsName === null
      ? strings.list.authorsRankingUnnamed
      : fill(strings.list.authorsRanking, { name: theirsName });
  const theirsLabel = chosen?.authorName ?? (own ? strings.owner.title : strings.list.theirRanking);
  const [copyEdit, setCopyEdit] = useState<number | null>(null);
  const canEditCopy = !own && !outOfSight && !peeking && account !== null;
  const editableTiers = canEditCopy ? { count: MAX_RANKED_TIERS, open: setCopyEdit } : undefined;
  const savedHere = useRef<string | null>(null);
  const visitOpen = useRef(false);
  useLayoutEffect(() => {
    visitOpen.current = true;
    return () => {
      visitOpen.current = false;
    };
  }, []);
  // Android's "unsaved": one's own version changed on this visit, or, brought back from this
  // device's draft, is not what the copy in one's lists holds.
  const hasCopy = savedCopy !== null;
  const unsaved =
    !own && (trial.dirty || (shown === "mine" && savedCopy !== null && board !== savedCopy));
  // The version on the page, for the link made from one of them (ranking/version.ts).
  const version = unsaved || savedCopy === null ? draftVersion(trial.begun) : savedCopy.uid;
  const copy = savedCopy?.uid ?? null;
  const here = { version, copy };
  const linkOwner = account?.kind === "signedIn" ? account.uid : null;
  // The app's table (ReaderBar.saveLabel; Android's word to the Coordinator, 22.12): the
  // label, and the other one of its pair, whose room the button keeps.
  const [savedWords, editedWords] = hasCopy
    ? [strings.list.openSavedCopy, strings.list.updateSavedCopy]
    : [strings.list.saveCopy, strings.list.saveMyVersion];
  const saving = {
    saved: hasCopy && !unsaved,
    hasCopy,
    label: unsaved ? editedWords : savedWords,
    room: unsaved ? savedWords : editedWords,
    // Filled while one's own unsaved version is on the board, outlined otherwise.
    primary: unsaved && shown === "mine" && !peeking,
    // Nothing to keep yet (the app's nothingToSaveYet): one's own board, no card placed,
    // no copy, nothing changed. The author's arrangement on show is always something.
    visible: own || hasCopy || unsaved || shown === "theirs" || arranged,
    onDevice: account?.kind === "guest",
    start: () => {
      const current = trial.read();
      const existing = copyOfList(boards.all(), list.id);
      if (existing && !unsaved) {
        void navigate(`/b/${encodeURIComponent(existing.uid)}`);
        return;
      }
      if (
        trial.dirty &&
        (existing?.uid !== savedAtStart.current?.uid ||
          existing?.editedAt !== savedAtStart.current?.editedAt)
      ) {
        setNotice({ text: strings.list.savedCopyChanged });
        return;
      }
      const now = Date.now();
      const { tiers, items, origin } = current;
      // Over the copy as it is now: its name, its star and its own game are not this page's.
      const next = existing
        ? { ...existing, tiers, items, ...(origin && { origin }), editedAt: now }
        : {
            ...(begunOver.current === null ? current : withoutCopy(current, list, now, nextUid)),
            editedAt: now,
          };
      // A copy changed since this version was begun gives way to it with a way back.
      const replaced =
        existing && trial.dirty && !sameStamp(begunOver.current, stampOf(existing))
          ? { copy: existing, trial: trial.now(), over: begunOver.current }
          : null;
      if (!boards.save(next)) {
        setNotice({ text: strings.nav.storageRefused });
        return;
      }
      savedHere.current = next.uid;
      const linkBack = linkSaved(
        localStorageStore,
        list.id,
        linkOwner,
        { version, copy },
        next.uid,
      );
      localStorageStore.remove(draftKey(list.id, startedOwner(localStorageStore)));
      if (!existing) {
        void noteTake(list.id);
        boardMade(true);
      }
      if (trial.dirty) noteRankingEdit(next.uid);
      trial.reset();
      setView("mine");
      setNotice({
        text:
          account?.kind === "guest" && !existing
            ? strings.list.savedToMineHere
            : strings.list.savedToMine,
        action: replaced
          ? {
              text: strings.list.undo,
              onClick: () => {
                acted();
                const back = { ...replaced.copy, editedAt: Date.now() };
                if (!boards.save(back)) return;
                savedHere.current = null;
                savedAtStart.current = back;
                begunOver.current = replaced.over;
                linkBack();
                trial.restore(replaced.trial);
              },
            }
          : {
              text: strings.list.open,
              onClick: () => void navigate(`/b/${encodeURIComponent(next.uid)}`),
            },
        ...(replaced && { long: true }),
      });
    },
  };
  // Nor is a list saved to one's own that is not the version one came to save.
  const saveAsked = useRef(wantsSave(location.state) && !changedShown);
  useEffect(() => {
    if (saveAsked.current && shown === "mine" && !own) {
      saveAsked.current = false;
      saving.start();
    }
  });
  const strip: StripProps | null = outOfSight
    ? null
    : own && chosen !== null
      ? { title: theirsTitle, back: strings.list.backToYours, onBack: () => choose(null) }
      : peeking && !author.known
        ? // No author's arrangement to set one's own against: no tabs, a way back.
          { title: theirsTitle, back: strings.list.backToYours, onBack: backToYours }
        : shown === "theirs" && chosen !== null
          ? {
              title: theirsTitle,
              back: authorName
                ? fill(strings.list.backToAuthors, { name: authorName })
                : strings.list.backToAuthorsUnnamed,
              onBack: () => choose(null),
            }
          : null;
  // Two tabs once there is a version of one's own and somebody else's to set it against.
  const versionTabs = !own && !outOfSight && shown === "mine" && author.known;
  // The author's is never named on its tab, a reader's placing chosen in Rankings is (as the app).
  const theirsTab =
    peeking && chosen !== null
      ? chosen.mine
        ? // Beside one's own version not sent yet: which of the two is which (Danylo, 26.12).
          strings.list.yoursTabInRankings
        : chosen.authorName
          ? fill(strings.list.authorsRanking, { name: chosen.authorName })
          : strings.list.authorsRankingUnnamed
      : strings.list.authorsRankingUnnamed;
  const seeding = !outOfSight && !own && shown === "theirs";
  // A list of the house's says whose it is, and its ranking is "ours": there is no author to speak of.
  const house = editorial && !own;
  // The author's arrangement alone has the author's words (DESIGN «Показать мои мысли», 4).
  const authorsOnly = !outOfSight && chosen === null && (own || peeking || seeding);
  const authorsBoard = useMemo(
    () =>
      authorsOnly
        ? { tiers: list.tiers, items: list.items, rows: author.rows, pool: author.pool }
        : null,
    [authorsOnly, list, author],
  );
  const leave = useLeave();
  const textReports = useReporting({
    report,
    notify: setNotice,
    onDone: leave,
  });
  const { reads, page: readPage } = useReadCards({
    list,
    shown: authorsBoard,
    author:
      authorName === null || list.authorUid === "" || list.anonymous === true
        ? null
        : { uid: list.authorUid, name: authorName, photoUrl: list.authorPhotoUrl },
    deps: READS,
    onListChanged,
    onReport:
      own || account === null
        ? undefined
        : (title) =>
            textReports.start(list, fill(strings.thoughts.reportNote, { name: cardLabel(title) })),
  });
  const startFromScratch =
    own || outOfSight || !drawing.rows.some((row) => row.length)
      ? null
      : () => {
          move(
            drawing.rows.map(() => []),
            [...drawing.pool, ...drawing.rows.flat()],
          );
          setNotice({
            text: strings.list.scratchDone,
            action: { text: strings.list.undo, onClick: undo },
            long: true,
            undoesLast: true,
          });
        };
  const backToAuthors =
    own || outOfSight || !author.known || shown !== "mine"
      ? null
      : {
          label: authorName
            ? fill(strings.list.backToAuthors, { name: authorName })
            : strings.list.backToAuthorsUnnamed,
          run: () => {
            change(() => boardFromList(list, author.rows, Date.now(), nextUid));
            setNotice({
              text: authorName
                ? fill(strings.list.replacedYours, { name: authorName })
                : strings.list.replacedYoursUnnamed,
              action: { text: strings.list.undo, onClick: undo },
              long: true,
              undoesLast: true,
            });
          },
        };
  const off = own || outOfSight || peeking || shown !== "mine" ? 0 : takenOff(board, list).length;
  const restoreRemoved =
    off === 0
      ? null
      : {
          count: off,
          run: () => void change((current) => putAllBack(current, list, Date.now(), nextUid)),
        };
  const rankingsEntry = outOfSight
    ? null
    : {
        count: Math.max(0, (list.rankingCount ?? 0) + rankings.state.countChange),
        open: () => setSheet(true),
      };
  const [showing, setShowing] = useState(false);
  const signedIn = account?.kind === "signedIn";
  // The link to one's own ranking, once one was made: read again when it was made, changed or
  // turned off. Its address stands in the bar while one's own is on the board.
  const [, setLinkRound] = useState(0);
  const linkChanged = useCallback(() => setLinkRound((round) => round + 1), []);
  const ownUid = account === null ? undefined : signedIn ? account.uid : null;
  usePublicAddress(
    null,
    !own && !outOfSight && shown === "mine" && !peeking
      ? linkFrom(localStorageStore, list.id, ownUid, here)
      : null,
  );
  // Its link says what is changed here afterwards, without a press.
  useLinkUpkeep(
    list.id,
    !own && !outOfSight && shown === "mine" && !peeking ? board : null,
    ownUid,
    here,
    linkChanged,
  );
  const showToOthers = async () => {
    if (!signedIn) {
      void signIn();
      return false;
    }
    const action = captureAccountAction(account.uid);
    if (!action?.isCurrent() || showing) return false;
    const snapshot = trial.read();
    setShowing(true);
    try {
      const fresh = await loadListAsWritten(list.id);
      if (!action.isCurrent()) return false;
      if (fresh.updatedAt !== list.updatedAt) {
        setNotice({
          text: strings.rank.failedChanged,
          ...(onListChanged
            ? { action: { text: strings.rank.loadAgain, onClick: onListChanged } }
            : {}),
        });
        return false;
      }
      const result = copyRankingOf(snapshot, fresh);
      if (!result) {
        setNotice({ text: strings.rank.failedChanged });
        return false;
      }
      let sent = result;
      // One's own cards of a ranking sent from elsewhere stay in it, unless they were taken off here.
      if (!savedCopy && !result.addedCards.length && !trial.ownOff) {
        const known =
          rankings.state.rankings.find((one) => one.mine && !one.isAuthor) ??
          (await findMyRanking((after) => loadListRankings(list.id, after)));
        if (!action.isCurrent()) return false;
        const extras = known && ownCardsOfRanking(known, fresh);
        if (extras) sent = { ...result, ...withOwnCards(result.rows, fresh.items.length, extras) };
      }
      const wordsChanged = sent.tierLabels.some((label, i) => label !== fresh.tiers[i]?.label);
      const ranking =
        wordsChanged || sent.addedCards.length
          ? await keepListRanking(fresh, sent.rows, action, {
              addedCards: sent.addedCards,
              ...(wordsChanged && { tierLabels: sent.tierLabels }),
            })
          : await keepListRanking(fresh, sent.rows, action);
      if (!action.isCurrent()) return false;
      rankings.put(ranking);
      setMineShown(true);
      setNotice({ text: strings.rankings.shown });
      // Shown to all by the person's own press: its link says the same. The
      // ranking is out whether or not a link comes of it.
      const linked = arrangedOf(snapshot, fresh);
      if (typeof linked !== "string")
        void saveLinkAlong(linked, here, action.uid, localStorageStore).then(
          linkChanged,
          () => undefined,
        );
      return true;
    } catch (reason) {
      if (action.isCurrent()) {
        const error = errorOf(reason);
        setNotice(noticeOf(error, { text: rankingFailureText(error) }));
      }
      return false;
    } finally {
      setShowing(false);
    }
  };
  const mineOut =
    signedIn && (mineShown ?? rankings.state.rankings.some((one) => one.mine && !one.isAuthor));
  const asksRankings = signedIn && !own && !outOfSight && shown === "mine" && arranged;
  const openRankings = rankings.open;
  useEffect(() => {
    if (asksRankings) openRankings();
  }, [asksRankings, openRankings]);
  // Sent before 26.12.2026 with the list's cards as one's own: nothing here says so, and nobody
  // else can put it right. Said once a visit, beside the version the press sends.
  const misfiled =
    asksRankings &&
    rankings.state.rankings.some((one) => one.mine && !one.isAuthor && isMisfiled(one, list));
  const toldMisfiled = useRef(false);
  const sendAgain = useRef(showToOthers);
  useEffect(() => {
    sendAgain.current = showToOthers;
  });
  useEffect(() => {
    if (!misfiled || toldMisfiled.current) return;
    toldMisfiled.current = true;
    setNotice({
      text: strings.rankings.misfiled,
      action: {
        text: strings.rankings.updateInRankings,
        onClick: () => void sendAgain.current(),
      },
      long: true,
    });
  }, [misfiled, setNotice]);
  const showMine =
    own || outOfSight || !arranged || shown !== "mine"
      ? null
      : {
          signedIn,
          busy: showing,
          show: () => void showToOthers(),
          remove: mineOut
            ? () =>
                withdraw((ok) =>
                  setNotice({
                    text: ok ? strings.rankings.removed : strings.rankings.withdrawFailed,
                  }),
                )
            : null,
        };
  const finishPicture = (edit: (board: typeof sourceBoard) => typeof sourceBoard) => {
    if (!visitOpen.current) return;
    trial.finish(edit);
    const uid = savedHere.current;
    const saved = uid && boards.get(uid);
    if (saved && saved.deletedAt === null) {
      const updated = edit(saved);
      if (
        updated !== saved &&
        boards.save(updated) &&
        savedAtStart.current?.uid === saved.uid &&
        savedAtStart.current.editedAt === saved.editedAt
      ) {
        savedAtStart.current = updated;
        begunOver.current = stampOf(updated);
      }
    }
  };
  const copyEditor = (edit: number | "add", inSheet = false) => (
    <CommunityCopyEdit
      edit={edit}
      inSheet={inSheet}
      board={board}
      change={change}
      finishPicture={finishPicture}
      onRemoved={(removed) =>
        setNotice({
          text: removed.itemUids.length
            ? fill(plural(strings.boards.tierRemovedCards, removed.itemUids.length), {
                name: removed.tier.label,
              })
            : fill(strings.boards.tierRemoved, { name: removed.tier.label }),
          action: { text: strings.list.undo, onClick: undo },
        })
      }
      onClose={() => setCopyEdit(null)}
    />
  );
  // What Share hands on, in the head and in a phone's folded tray alike.
  const sharedRanking =
    shown === "mine" && !peeking && arranged && !own
      ? {
          ...drawing,
          link: {
            listId: list.id,
            at: here,
            arranged: () =>
              loadListAsWritten(list.id).then((written) => arrangedOf(board, written)),
            owner: ownUid ?? null,
            onChange: linkChanged,
            onSignIn: () => void signIn(),
          },
        }
      : null;
  const poolTools = canEditCopy ? (inSheet: boolean) => copyEditor("add", inSheet) : undefined;
  // View updated list: the board as it is now takes the focus, and comes into sight.
  useEffect(() => {
    if (!boardWanted.current) return;
    boardWanted.current = false;
    const drawn = page.current?.querySelector<HTMLElement>("section.ranking");
    if (!drawn) return;
    if (!drawn.hasAttribute("tabindex")) drawn.tabIndex = -1;
    drawn.focus({ preventScroll: true });
    drawn.scrollIntoView?.({ block: "start", behavior: "smooth" });
  });

  return (
    <article
      ref={page}
      className={
        boardDock === null
          ? "list-page board-frame"
          : `list-page board-frame list-page--${boardDock}`
      }
    >
      {changedShown && outdated !== null && !outOfSight && (
        <ListChanged
          draft={outdated}
          cards={list.items.length}
          house={editorial}
          viewingAuthors={shown === "theirs" && chosen === null}
          onView={() => {
            boardWanted.current = true;
            setChangedShown(false);
          }}
        />
      )}
      <header className={own ? "list-head" : "list-head list-head--visitor"}>
        <PageTitle title={list.title} />
        <div className="list-head__text">
          <h1 className="list-head__title">
            <bdi {...said(list.title)}>{list.title}</bdi>
          </h1>
          {/* Its section and how many cards it has: "Anime · 25 cards" (artboard 21),
              then how many others ranked it, a way into their rankings (artboard 36). */}
          {/* On a phone the count stands in the author's line; a list without one keeps it here. */}
          <p
            className={
              editorial
                ? "list-head__meta list-head__count list-head__count--alone"
                : "list-head__meta list-head__count"
            }
          >
            <span className="list-head__pieces">
              {house && <span className="list-head__piece">{strings.list.houseList}</span>}
              {house && " "}
              {section !== null && (
                <span className="list-head__piece">
                  {house && <Dot />}
                  {section}
                </span>
              )}
              {section !== null && " "}
              <span className="list-head__piece">
                {(house || section !== null) && <Dot />}
                {plural(strings.card.items, list.itemCount)}
              </span>
              {rankingsEntry !== null && rankingsEntry.count > 0 && (
                <>
                  {" "}
                  <span className="list-head__piece">
                    <Dot />
                    <button
                      type="button"
                      className="list-head__rankings"
                      aria-haspopup="dialog"
                      onClick={rankingsEntry.open}
                    >
                      {fill(strings.list.rankingsLink, {
                        rankings: plural(strings.card.rankings, rankingsEntry.count),
                      })}
                    </button>
                  </span>
                </>
              )}
            </span>
          </p>
          {/* One's own anonymous list says it is one's own, and that nobody else sees so. */}
          {own && list.anonymous === true && (
            <div className="list-head__lines">
              <p className="byline byline--anonymous">
                <Icon name="visibility_off" />
                {strings.card.yoursAnonymous}
              </p>
            </div>
          )}
          {/* Held for a moderator, the list is the author's and the moderators' alone for now. */}
          {own && list.underReview === true && (
            <div className="list-head__lines">
              <p className="byline">{strings.boards.heldBody}</p>
            </div>
          )}
          {/* An Update waiting for a moderator, or refused: others see the version approved before it. */}
          {own && list.underReview !== true && list.updateUnderReview === true && (
            <div className="list-head__lines">
              <p className="byline">{strings.boards.updateUnderReview}</p>
            </div>
          )}
          {own &&
            list.underReview !== true &&
            list.updateUnderReview !== true &&
            list.updateRefused !== undefined && (
              <div className="list-head__lines">
                <p className="byline">
                  {fill(strings.boards.updateRefused, { reason: list.updateRefused.reason })}
                </p>
              </div>
            )}
          {/* New and waiting for staff before the feed: its link works for everybody already. */}
          {own && list.awaitingApproval === true && list.underReview !== true && (
            <div className="list-head__lines">
              <p className="byline">{strings.boards.awaitingApproval}</p>
            </div>
          )}
          {/* The card's mark, under the title beside the author (Designer's BRIEF v2, 17.12.2026);
              a list that stands without an author has no line naming one. */}
          {editorial && chip !== null && (
            <div className="list-head__lines">
              <ListChip kind={chip} className="list-head__chip" />
            </div>
          )}
          {!editorial && (
            <div className="list-head__lines">
              {chip !== null && <ListChip kind={chip} className="list-head__chip" />}
              <AuthorLine
                uid={list.authorUid}
                name={givenAuthorName(list)}
                photoUrl={list.authorPhotoUrl}
                own={own}
                notify={setNotice}
                count={own ? undefined : plural(strings.card.items, list.itemCount)}
              />
            </div>
          )}
          {behindBoard !== null && (
            <p className="list-head__behind">
              <span className="list-head__behind-dot" aria-hidden="true" />
              {strings.boards.notPublishedYet}
              {" · "}
              <Link to={`/b/${encodeURIComponent(behindBoard.uid)}`}>{strings.boards.update}</Link>
            </p>
          )}
          {list.basedOn != null && <BasedOnLine basedOn={list.basedOn} />}
          {list.listSource !== undefined && <SourceLine source={list.listSource} />}
        </div>
        <span className="list-head__tools">
          {own ? (
            <AuthorTools
              list={list}
              unpublish={unpublish}
              notify={setNotice}
              rankings={rankingsEntry}
              repository={repository}
            />
          ) : (
            <>
              {/* A list hidden here keeps its cards out of sight, Play's too. */}
              {!outOfSight && <PlayButton {...play.button} />}
              <VisitorTools
                list={list}
                report={report}
                notify={setNotice}
                saving={saving}
                rankings={rankingsEntry}
                showMine={showMine}
                startFromScratch={startFromScratch}
                backToAuthors={backToAuthors}
                restoreRemoved={restoreRemoved}
                ranking={sharedRanking}
              />
            </>
          )}
        </span>
        {/* Before the first move, how to start, in the row the tabs take after it, as tall:
            the head keeps its height and the board stays where it was (as the app). */}
        {seeding && (
          <div className="version-tabs version-tabs--start">
            <p className="list-head__start">
              {house && chosen === null ? (
                strings.list.houseStart
              ) : (
                <>
                  <span>{chosen === null ? theirsTab : theirsTitle}</span>
                  {" · "}
                  <span>{strings.list.seedStart}</span>
                </>
              )}
            </p>
          </div>
        )}
        {versionTabs && (
          <VersionTabs
            theirs={theirsTab}
            yours={unsaved ? strings.list.yoursTabUnsaved : strings.list.yoursTab}
            showing={peeking ? "theirs" : "yours"}
            onShow={(whose) => (whose === "theirs" ? lookAtAuthors() : backToYours())}
          />
        )}
        <span className="list-head__bar" ref={setHeadSlot} />
      </header>
      {outOfSight && <HiddenView list={list} />}
      {strip !== null && <WhoseStrip {...strip} />}
      {canEditCopy && copyEdit !== null && copyEditor(copyEdit)}
      {!outOfSight &&
        (own || peeking ? (
          <ReadOnlyBoard
            label={theirsLabel}
            tiers={theirs.tiers}
            items={theirs.items}
            rows={theirs.rows}
            pool={chosen === null ? author.pool : []}
            igdb={theirs.items.some(fromIgdb)}
            reads={reads}
          />
        ) : (
          <BoardFrameContext.Provider value={frame}>
            <RankingBoard
              besideOnWide
              list={drawing.list}
              igdb={drawing.list.items.some(fromIgdb)}
              reads={reads}
              store={store}
              device={localStorageStore}
              arrangement={{
                hint: seeding
                  ? theirsName
                    ? fill(strings.list.seedHint, { name: theirsName })
                    : strings.list.seedHintUnnamed
                  : undefined,
                label: shown === "theirs" ? theirsLabel : strings.rank.yours,
                rows: drawing.rows,
                pool: drawing.pool,
                move,
                remove,
                startOver: trial.pickedUp ? startOver : undefined,
              }}
              communityTools={poolTools}
              {...(editableTiers && { editableTiers })}
              undoPast={trial.canUndo ? undo : null}
              undoStandIn={seeding ? startFromScratch : null}
              trayShare={
                <ShareButton inTray list={list} notify={setNotice} ranking={sharedRanking} />
              }
            />
          </BoardFrameContext.Provider>
        ))}
      {editorial && !outOfSight && <ListPageEnd key={list.id} id={list.id} />}
      {!own && !outOfSight && play.view}
      {sheet && (
        <RankingsSheet
          list={list}
          rankings={rankings}
          chosen={chosen?.uid ?? null}
          showingMine={shown === "mine" && !peeking}
          onChoose={choose}
          onWithdraw={() => withdraw()}
          onReport={(ranking) =>
            rankingReports.startSubject({
              target: { kind: "ranking", listId: list.id, uid: ranking.uid },
              name: readerName(ranking),
            })
          }
          onClose={() => setSheet(false)}
        />
      )}
      {rankingReports.dialog}
      {readPage}
      {textReports.dialog}
      <Snackbar notice={notice} onDone={clearNotice} onBoard />
    </article>
  );
}

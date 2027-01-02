import { drawLinkPicture } from "../lib/linkPicture";
import type { CoverFocus } from "../lib/coverFocus";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { isTmdbPicture, type EditorCredit } from "../api/pictureAttribution";
import type { SectionProposal, SectionStats } from "../api/sections";
import { isSectionId, type PublishedList } from "../api/types";
import { PageOpening } from "../app/PageOpening";
import { usePageTitle } from "../app/pageTitle";
import { fromIgdb } from "../../functions/src/igdbCredit";
import { RankingBoard } from "../features/tierboard/RankingBoard";
import { BoardFrameContext } from "../features/tierboard/boardFrame";
import type { Dock } from "../features/tierboard/dock";
import {
  editTier,
  arrangeItems,
  itemsIn,
  liveItems,
  moveItem,
  newBoard,
  pictureOf,
  poolCount,
  setPicture,
  type CardPicture,
  poolTier,
  standardRows,
  addStandardTiers,
  withoutAddedTiers,
  DEFAULT_TIER_DRAFTS,
  rankedTiers,
  reorderTiers,
  rename,
  renameItem,
  putBack,
  removeItem,
  restoreBoard,
  sentAsItIs,
  isBehind,
  restoreTier,
  setCardCredit,
  setPictureFocus,
  setCategory,
  setDisplayMode,
  trashBoard,
  MAX_RANKED_TIERS,
  type Board,
} from "../features/boards/model";
import { notesOf, setNote } from "../features/boards/notes";
import { addEditorCard } from "../features/boards/addEditorCard";
import { PublishButton, publishKindOf } from "../features/boards/PublishButton";
import { useShareInMenu } from "../features/boards/shareFits";
import { BoardShare, isCopyOfList, sharedOf } from "../features/boards/BoardShare";
import { useBoardOnItsWay } from "../features/boards/boardOnItsWay";
import { copyOfList } from "../features/boards/listCopies";
import { useLinkUpkeep } from "../features/boards/useLinkUpkeep";
import { linkFrom } from "../features/ranking/link";
import { ShareButton } from "../features/boards/ShareButton";
import {
  BoardSettings,
  type LoadTopics,
  type PublishingDeps,
} from "../features/boards/BoardSettings";
import { AskThoughts } from "../features/boards/AskThoughts";
import { PublishWindow } from "../features/boards/PublishWindow";
import { useThoughts } from "../features/boards/useThoughts";
import { ViewButton, ViewItems } from "../features/boards/ViewButton";
import { PHONE, useMedia } from "../features/play/media";
import { CopyRankingOffer } from "../features/boards/CopyRankingOffer";
import { MisfiledRanking, mayBeMisfiled } from "../features/boards/MisfiledRanking";
import { AS_COMMUNITY } from "../features/boards/ownList";
import { publishProblemsOf } from "../features/boards/publish";
import {
  probeBase,
  publicationActions,
  publishedPath,
  usePublicationState,
  type OnPublished,
} from "../features/boards/usePublication";
import { CompareWindow } from "../features/boards/CompareWindow";
import { changeRun, elsewhereOf, runOf, subscribeRuns } from "../features/boards/publicationRuns";
import { forgetRevisionToGoOver } from "../features/boards/publishedRevision";
import { captureAccountAction } from "../lib/accountAction";
import { noteRankingEdit } from "../features/boards/sourceRanking";
import { RankedList } from "../features/boards/RankedList";
import { filedUnder } from "../features/boards/sectionChoices";
import { sharePicture, type Share } from "../features/ranking/share";
import type { EditorDeps } from "../features/sections/editorDeps";
import { OTHER, sectionName } from "../features/sections/model";
import { myWaiting, PENDING_MAX } from "../features/sections/proposal";
import { SectionEditor } from "../features/sections/SectionEditor";
import { TooManyDialog } from "../features/sections/TooManyDialog";
import { sectionsStore, useSections, type SectionsStore } from "../features/sections/useSections";
import {
  findPictureBatch,
  findPictures,
  keepPicture,
  linkPicture,
  proposeSection,
  publish as publishList,
  republish as republishList,
  probeRepublish,
  unpublish as unpublishList,
  changeListNotes,
  loadListAsWritten,
  loadOwnListNotes,
} from "../lib/api";
import { usePublishedChanges } from "../features/boards/publishedChanges";
import { houseBoards, type BoardsRepository } from "../features/boards/repository";
import { inWords, wordedBoards } from "../features/boards/copyWords";
import { useCopyWords } from "../features/boards/useCopyWords";
import { boards as site, owners as siteOwners, type BoardOwners } from "../features/boards/owners";
import { usePublicAddress } from "../features/boards/publicAddress";
import { takenDown, unpublished } from "../features/boards/takeDown";
import {
  applyTierAction,
  editorTiersOf,
  newTierOf,
  tiersKeyOf,
  type RemovedTier,
} from "../features/boards/tierEditing";
import { nextUid, useBoard } from "../features/boards/useBoards";
import { START_PARAM } from "../features/boards/suggested";
import { useSuggested } from "../features/boards/useSuggested";
import { freshen, useBoardSync } from "../features/boards/boardSync";
import {
  arrangementOf,
  boardView,
  keepUnchanged,
  sameOrder,
  uidRows,
  type BoardView,
} from "../features/boards/view";
import {
  AddCardBox,
  pictureFailureText,
  type Keep,
  type LinkKeep,
  type Upload,
} from "../features/editor/AddCardBox";
import { draftForSignIn } from "../features/editor/draftAfterSignIn";
import { usePastedPictures, type Incoming } from "../lib/incoming";
import { refusedText } from "../features/editor/linkText";
import type { EditorAction, EditorItem, EditorTier } from "../features/editor/model";
import { TierDialog } from "../features/editor/TierDialog";
import type { FindPictureBatch } from "../features/editor/pasteBatch";
import { namesOfBoard, useNamesWait } from "../features/editor/useEnteredNames";
import type { FindPictures } from "../features/editor/usePictures";
import {
  keepWebPicture,
  PictureRefused,
  uploadPicture,
  type UploadedPicture,
} from "../lib/pictures";
import { keepLinkedPicture, LinkRefused, linkRefusalOf } from "../lib/linkPictures";
import { useSession } from "../app/session";
import { wasSignedIn } from "../lib/signedInHint";
import { type KeyValueStore, memoryStore, sessionStorageStore } from "../lib/storage";
import { HOUSE_PANE_PATH, HouseBar, type HouseSending } from "../features/admin/HouseBar";
import {
  boardFromHouseList,
  HOUSE_PARAM,
  houseBoardPath,
  houseLinkOf,
  houseLinkOfParam,
  houseRevisionOf,
  linkToHouse,
  markHouseCopy,
  markHouseRevision,
  withPublishedPictures,
  withServerCredits,
  markHouseSeen,
  markHouseSent,
  unlinkFromHouse,
} from "../features/boards/houseList";
import { formatLocale, fill, plural, strings } from "../strings";
import { Icon } from "../ui/Icon";
import { ResetPoolItem } from "../features/tierboard/ResetPoolItem";
import { Menu } from "../ui/Menu";
import { Snackbar, useBoardNotice } from "../ui/Snackbar";
import { PlayButton } from "../features/play/PlayButton";
import { boardGames } from "../features/play/syncedGames";
import { loadGameTiers, saveGameTiers, type GameTiers } from "../features/play/gameTiers";
import { usePlay, type StandardTiers } from "../features/play/usePlay";
import { usePlayBack } from "../features/play/usePlayBack";
import type { PlayCard, PlayTier } from "../features/play/board";
import { localStorageStore } from "../lib/storage";
import type { BoardsPageState } from "./BoardsPage";
import {
  recheckModerator,
  useModerator,
  type LoadReports,
} from "../features/moderation/useModerator";
import { ListPageLoading } from "./ListPageStates";
import "./ListPage.css";
import "../features/editor/owner.css";
import "../features/editor/editor.css";
import "./BoardPage.css";
import { cardLabel } from "../lib/cardText";
import {
  boardMade,
  cardAdded,
  listFinished,
  ownPicture,
  pictureFromLink,
  noteWritten,
} from "../lib/usageEvents";
import { noticeOf } from "../ui/unchecked";
import { takeShareAgain } from "../lib/shareAgain";
import { TroublePage } from "../ui/TroublePage";

/** Play or Publish… chosen in the list's menu in Your lists (artboard 39): opened as the page opens. */
export interface BoardPageState {
  /** "link": published for the link its Share window has then. */
  open?: "play" | "publish" | "link";
  removed?: RemovedTier;
}

interface BoardPageProps {
  /** The board's uid when it is drawn on its list's page; else the address's. */
  uid?: string;
  repository?: BoardsRepository;
  now?: () => number;
  find?: FindPictures;
  /** A pasted list's names in batches; by default the backend's, unless `find` is given. */
  findMany?: FindPictureBatch;
  upload?: Upload;
  keepWeb?: Keep;
  /** How a picture from a link is kept. */
  linkWeb?: LinkKeep;
  publishing?: PublishingDeps;
  topics?: LoadTopics;
  share?: Share;
  store?: SectionsStore;
  propose?: (proposal: SectionProposal) => Promise<SectionStats>;
  proposeDeps?: EditorDeps;
  /** How a board edited for the house goes out. */
  house?: HouseSending;
  /** Where this device remembers which of its boards are the house's. */
  houseStore?: KeyValueStore;
  /** The boards this device edits for the house, apart from one's own and never synced. */
  houseRepository?: BoardsRepository;
  /** Asks whether this account is staff: the owner and moderators may read the reports. */
  loadReports?: LoadReports;
  /** Nobody's boards, and the question about them after a sign-in. */
  owners?: Pick<BoardOwners, "of" | "question" | "subscribeQuestion">;
}

/** The settings sheet, or what its Propose a section opened in its place: the form, or the three already waiting. */
type Panel = "none" | "settings" | "publish" | "propose" | "tooMany";

/** Where every card stood, by uid: tier by tier, and Cards left in their order. */
interface Arranged {
  rows: string[][];
  pool: string[];
}

/** The board's name, edited where it stands: a press on the pencil, Enter or leaving the field keeps it. */
function TitleEditor({
  board,
  editing,
  onEdit,
  onKeep,
}: {
  board: Board;
  editing: boolean;
  onEdit: () => void;
  onKeep: (title: string) => void;
}) {
  const [draft, setDraft] = useState(board.title);
  // The name on screen is what is edited: in the field before it is chosen whole,
  // since a value that changes under a selection loses it.
  if (!editing && draft !== board.title) setDraft(board.title);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!editing) return;
    input.current?.focus();
    input.current?.select();
  }, [editing]);

  // Done from the keyboard, the field goes and the focus with it: the pencil takes it back.
  const pencil = useRef<HTMLButtonElement>(null);
  const backToPencil = useRef(false);
  useEffect(() => {
    if (editing || !backToPencil.current) return;
    backToPencil.current = false;
    pencil.current?.focus();
  }, [editing]);

  const keep = () => onKeep(draft);
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      backToPencil.current = true;
      keep();
    } else if (event.key === "Escape") {
      backToPencil.current = true;
      onKeep(board.title);
    }
  };

  if (editing) {
    return (
      <input
        ref={input}
        className="board-page__title-field"
        aria-label={strings.boards.titleField}
        value={draft}
        maxLength={80}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={keep}
        onKeyDown={onKey}
      />
    );
  }
  const shown = board.title.trim().length > 0 ? board.title : strings.boards.untitled;
  return (
    <span className="board-page__title-row">
      {/* A click on the name edits it too, where a new list's name invites it;
          the pencil is the keyboard's way. */}
      <h1 className="list-head__title" onClick={onEdit}>
        {shown}
      </h1>
      <button
        ref={pencil}
        type="button"
        className="board-page__edit"
        aria-label={strings.boards.editTitle}
        onClick={onEdit}
      >
        <Icon name="edit" />
      </button>
    </span>
  );
}

function NotFound() {
  return (
    <TroublePage
      icon="lock"
      title={strings.boards.personal}
      ways={
        <Link className="btn btn--filled" to="/b">
          <span>{strings.boards.back}</span>
        </Link>
      }
    >
      <p>{strings.boards.personalBody}</p>
    </TroublePage>
  );
}

/**
 * A list made here without an account, at its address while somebody is
 * signed in: the account's boards are the ones shown then (owners.ts), and
 * this one waits, whole, for whoever is here signed out. Nothing of it is
 * edited meanwhile: a picture added now would go to the account's folder,
 * which the board's owner could not open.
 */
function KeptWithoutAccount({ uid, title }: { uid: string; title: string }) {
  // A guest's Publish that led to the sign-in ends here: the answer was to keep the list.
  useEffect(() => {
    if (sessionStorageStore.read(PUBLISH_AFTER_SIGN_IN) === uid)
      sessionStorageStore.remove(PUBLISH_AFTER_SIGN_IN);
  }, [uid]);
  return (
    <TroublePage
      icon="computer"
      title={title.trim().length > 0 ? title : strings.boards.untitled}
      ways={
        <Link className="btn btn--filled" to="/b">
          <span>{strings.boards.back}</span>
        </Link>
      }
    >
      <p>{strings.sync.mergeTitle}</p>
      <p>{strings.sync.mergeFootnote}</p>
    </TroublePage>
  );
}

/** A list in the trash, reached by Back after its Delete or by an old link: it says so, and Restore brings it back. */
function InTrash({ title, onRestore }: { title: string; onRestore: () => void }) {
  return (
    <TroublePage
      icon="delete"
      title={fill(strings.boards.inTrash, { name: title })}
      ways={
        <>
          <button type="button" className="btn btn--filled" onClick={onRestore}>
            <Icon name="restore_from_trash" className="btn__icon" />
            <span>{strings.trash.restore}</span>
          </button>
          <Link className="btn btn--outlined" to="/b">
            <span>{strings.boards.back}</span>
          </Link>
        </>
      }
    >
      <p>{strings.boards.inTrashBody}</p>
    </TroublePage>
  );
}

/**
 * One of the person's own boards, the way the phone shows it: the rows, the
 * pool, and every move kept the moment it is made. Nothing here is sent
 * anywhere until the board is kept in an account or published.
 */
const sitePublishing: PublishingDeps = {
  publish: publishList,
  republish: republishList,
  unpublish: unpublishList,
  probe: probeRepublish,
  thoughts: { load: loadOwnListNotes, change: changeListNotes },
};

/**
 * A new board for the house is the staff's: the address alone makes one only
 * for the owner and the moderators, whom the backend lets publish as the
 * house. Anyone else following such a link gets a list of their own, kept
 * among their other lists. Until the backend says who this is, such a link
 * waits, since a board touched meanwhile would be kept in the wrong place.
 *
 * A board this device keeps for the house opens only while the one here is
 * staff, asked of the backend for this account, not because this browser
 * holds the board (audit WB18): after a sign-out, for another account, or
 * once the role is gone, it is a list not found, read and changed by nobody.
 * It stays on this device for whoever is staff here again.
 */
export function BoardPage(props: BoardPageProps) {
  const { uid: routed = "" } = useParams();
  const uid = props.uid ?? routed;
  const [params] = useSearchParams();
  const { account } = useSession();
  const moderator = useModerator(props.loadReports);
  const own = useBoard(uid, props.repository ?? site);
  const forHouse = useBoard(uid, props.houseRepository ?? houseBoards);
  // The address may name a board made without an account, which a sign-in
  // hides: the boards shown are the account's from that moment on.
  const owners = props.owners ?? siteOwners;
  const nobodys = useBoard(uid, owners.of(null));
  const asked = useSyncExternalStore(owners.subscribeQuestion, owners.question, owners.question);
  const staff = account?.kind === "signedIn" && moderator.status === "yes";
  // A new board is made from its address (`new`), and waits for nothing.
  const fresh = Number(params.get("new")) > 0;
  const onItsWay = useBoardOnItsWay(own === null && forHouse === null && !fresh);
  const unsure =
    account === null || (account.kind === "signedIn" && moderator.status === "unknown");
  // One's own board of the same uid stays one's own, whatever the house keeps.
  const forHouseOnly = own === null && forHouse !== null;
  if (forHouseOnly && !staff) {
    return unsure ? <ListPageLoading note={strings.new.openingList} rows={2} /> : <NotFound />;
  }
  if (own === null && !staff && unsure && houseLinkOfParam(params.get(HOUSE_PARAM)) !== null) {
    return <ListPageLoading note={strings.new.openingList} rows={2} />;
  }
  if (own === null && forHouse === null && nobodys !== null) {
    // Until it is known who is here, and while the question about these boards
    // waits: moved into the account, this one opens.
    if (account?.kind !== "signedIn" || asked !== null) {
      return <ListPageLoading note={strings.new.openingList} rows={2} />;
    }
    // Also at the address it was begun at (`new`), which would begin another under the same uid.
    return nobodys.deletedAt === null ? (
      <KeptWithoutAccount uid={uid} title={nobodys.title} />
    ) : (
      <NotFound />
    );
  }
  if (onItsWay) {
    // A browser where nobody was signed in is a guest's, most likely, and the
    // link a wrong one: the page goes on opening, with no list promised.
    return account === null && !wasSignedIn() ? (
      <PageOpening />
    ) : (
      <ListPageLoading note={strings.new.openingList} rows={2} />
    );
  }
  return <OpenBoard {...props} staff={staff} />;
}

/** The board a guest pressed Publish on, till they are signed in: this tab's. */
const PUBLISH_AFTER_SIGN_IN = "tyl:publishAfterSignIn";
/** The board being published for its link, asked for in the Share window: this tab's, over a sign-in too. */
const LINK_AFTER_PUBLISH = "tyl:linkAfterPublish";
/** How long an Update goes before its hint says the person may go on (BRIEF, 2). */
const LONG_SEND_MS = 60_000;

function OpenBoard({
  repository: ownBoards = site,
  now = Date.now,
  find,
  findMany,
  upload = (file) => uploadPicture(file),
  keepWeb = (url) => keepWebPicture(url, keepPicture),
  linkWeb = (ask) => keepLinkedPicture(ask, linkPicture),
  publishing = sitePublishing,
  topics,
  share = sharePicture,
  store = sectionsStore,
  propose = proposeSection,
  proposeDeps,
  house: houseSend,
  houseStore = localStorageStore,
  houseRepository = houseBoards,
  loadReports,
  staff,
  uid: given,
}: BoardPageProps & { staff: boolean }) {
  const { uid: routed = "" } = useParams();
  const uid = given ?? routed;
  const [params] = useSearchParams();
  const own = useBoard(uid, ownBoards);
  const forHouse = useBoard(uid, houseRepository);
  const navigate = useNavigate();
  // A board edited for the house: the address says so on arrival, and this
  // device remembers it once the board is kept, so it stays the house's
  // wherever it is opened from. It then goes out only as the house. It is
  // kept apart from one's own boards, on this device only: a house list is
  // nobody's, and the account's sync never carries it. A board of one's own
  // stays one's own, whatever an older link says.
  const remembered = forHouse === null ? null : houseLinkOf(uid, houseStore);
  const asked =
    own === null && (forHouse !== null || staff) ? houseLinkOfParam(params.get(HOUSE_PARAM)) : null;
  const house = remembered ?? asked ?? (forHouse === null ? null : { listId: null });
  // A copy of somebody's list is drawn in the reader's language and kept in its own words.
  const wordsOf = useCopyWords(house === null ? own : null);
  const ownWorded = useMemo(() => wordedBoards(ownBoards, wordsOf), [ownBoards, wordsOf]);
  const repository = house === null ? ownWorded : houseRepository;
  const stored = house === null ? own && inWords(own, wordsOf(own.uid)) : forHouse;
  const { account, signIn } = useSession();
  const sync = useBoardSync();
  const { sections, homes, loaded: sectionsLoaded } = useSections(store);
  const me = account?.kind === "signedIn" ? account.uid : null;
  const accountName = account?.kind === "signedIn" ? account.displayName : null;
  // A new board is made here and kept only once it is touched: a name, a
  // card, a star. Left as it came, it was never kept, which is what the
  // phone's cross does with an untouched board.
  const madeAt = Number(params.get("new"));
  // A name or a section brought along, as from a search that found nothing:
  // the board starts with them.
  const named = params.get("title")?.trim() ?? "";
  const filed = params.get("category") ?? "";
  const fresh = useMemo(
    () =>
      madeAt > 0
        ? {
            ...newBoard(uid, named === "" ? strings.boards.untitled : named, madeAt, nextUid),
            category: isSectionId(filed) ? filed : null,
          }
        : null,
    [uid, madeAt, named, filed],
  );
  const board = stored ?? fresh;
  // Once a board for the house is kept, this device remembers it as the house's.
  const houseListId = house?.listId ?? null;
  const toRemember = house !== null && remembered === null && stored !== null;
  useEffect(() => {
    if (toRemember) linkToHouse(uid, houseListId, houseStore);
  }, [toRemember, uid, houseListId, houseStore]);
  // Its link follows the board it was made from, and of two copies of one list that is one of them.
  const here = {
    version: uid,
    copy:
      own === null || own.takenFrom === null
        ? null
        : (copyOfList(ownBoards.all(), own.takenFrom)?.uid ?? null),
  };
  // One's own published list shows its public address, copied from there to
  // the Community; only where the list page hands it back to this board on a
  // reload (boardOfList, an account here) and where anybody can open it.
  usePublicAddress(
    house === null &&
      own !== null &&
      own.deletedAt === null &&
      own.heldForReview !== true &&
      me !== null
      ? own.publishedId
      : null,
    // A copy of somebody else's list that a link was made to: one's ranking's address.
    house === null && own !== null && own.deletedAt === null && own.takenFrom !== null
      ? linkFrom(localStorageStore, own.takenFrom, account === null ? undefined : me, here)
      : null,
  );
  // The Share window; "fresh" once the list was published from it, for its link.
  const [sharing, setSharing] = useState<"open" | "fresh" | null>(null);
  // Loaded again for the browser's check on a press in the Share window: it opens by itself.
  const sharesOf =
    house === null && own !== null && own.publishedId === null ? own.takenFrom : null;
  useEffect(() => {
    if (sharesOf === null || !takeShareAgain(sharesOf)) return;
    // The window hands the focus back to where it was.
    document.querySelector<HTMLElement>(".list-head [data-share]")?.focus();
    setSharing("open");
  }, [sharesOf]);
  const [, setLinkRound] = useState(0);
  const linkChanged = useCallback(() => setLinkRound((round) => round + 1), []);
  // Its link says what is changed here afterwards, without a press.
  useLinkUpkeep(
    own?.takenFrom ?? null,
    house === null && own !== null && own.deletedAt === null && own.publishedId === null
      ? own
      : null,
    account === null ? undefined : me,
    here,
    linkChanged,
  );
  // A new list does not open with its name being edited, at any width: the
  // name is changed with a press on it. On a computer the cursor goes to the
  // field that adds cards (Danylo, 25.11); on a phone a name being edited
  // raised the keyboard over Add your first cards (Designer, 360-430, 26.11).
  const [editingTitle, setEditingTitle] = useState(false);
  const [panel, setPanel] = useState<Panel>("none");
  const openSettings = () => setPanel("settings");
  // The Publish window, opened to go on by itself (start) after a sign-in or
  // a section proposed from it.
  const [publishStart, setPublishStart] = useState(false);
  const openPublish = (start = false) => {
    setPublishStart(start);
    setPanel("publish");
  };
  const publishForItsLink = () => {
    sessionStorageStore.write(LINK_AFTER_PUBLISH, uid);
    openPublish();
  };
  // A topic to be a section of its own: the proposal form starts with its name.
  const [sectionDraft, setSectionDraft] = useState<{
    name: string;
    fileUnder: string | null;
  } | null>(null);
  // A guest's Publish signs them in first; once the account is here, the
  // window opens on Publish again and the publish goes on by itself. Kept for
  // the tab, so a sign-in by a redirect comes back to it too.
  const signInToPublish = async () => {
    sessionStorageStore.write(PUBLISH_AFTER_SIGN_IN, uid);
    const outcome = await signIn();
    if (outcome.kind === "failed" || outcome.kind === "cancelled") {
      sessionStorageStore.remove(PUBLISH_AFTER_SIGN_IN);
    }
    return outcome;
  };
  useEffect(() => {
    if (me === null || sessionStorageStore.read(PUBLISH_AFTER_SIGN_IN) !== uid) return;
    // Once the account's boards are in: the window that opens is the account's.
    const timer = setTimeout(() => {
      if (sessionStorageStore.read(PUBLISH_AFTER_SIGN_IN) !== uid) return;
      sessionStorageStore.remove(PUBLISH_AFTER_SIGN_IN);
      setPublishStart(true);
      setPanel("publish");
    });
    return () => clearTimeout(timer);
  }, [me, uid]);
  // Brief, and gone at the board's next action (Friends, 16.11).
  const { notice, setNotice, done: forget, acted, withdraw } = useBoardNotice();
  // Where a publish stands: the header's button and the sheet's press the same one.
  const publication = usePublicationState(`${uid}:${me ?? ""}`);
  // Opened again, the board has chosen nothing about a list that says
  // something else: the comparison does not open by itself, the dot on
  // Update stays, and the next Update asks again (Designer, mockup 5).
  const publicationKey = publication.key;
  useEffect(() => {
    forgetRevisionToGoOver(uid);
    return () => changeRun(publicationKey, { compare: null });
  }, [uid, publicationKey]);
  // A public board that cannot say which version of its list it says, come
  // from another device or from before the account kept it, asks once on
  // this visit, quietly (CONTRACT, An Update's outcome: the quiet probe).
  const probeWith = house === null ? publishing.probe : undefined;
  const listOut = stored?.publishedId ?? null;
  useEffect(() => {
    if (probeWith === undefined || me === null || listOut === null) return;
    if (runOf(publicationKey).busy !== "idle") return;
    const first = repository.get(uid);
    const action = captureAccountAction(me);
    if (first === null || action === null) return;
    void probeBase(
      () => repository.get(uid) ?? first,
      (next) => void repository.save(next),
      probeWith,
      action,
    );
  }, [uid, me, listOut, probeWith, publicationKey, repository]);
  // Another tab, or another device through the account, sent the board since:
  // the version its content stands on moved, and what this tab was told of
  // the list is older than that. The dot goes; the next Update asks again.
  const standsOn = stored?.publishedRevision;
  const stoodOn = useRef(standsOn);
  useEffect(() => {
    if (stoodOn.current === standsOn) return;
    stoodOn.current = standsOn;
    if (runOf(publicationKey).compare === null) {
      changeRun(publicationKey, { changedElsewhere: null });
    }
  }, [standsOn, publicationKey]);
  // The list on screen now: a send that ends after the person went to
  // another list says nothing there (BRIEF, 3).
  const shownUid = useRef(uid);
  shownUid.current = uid;
  // An Update over a minute: its hint says the person may go on, no error yet (BRIEF, 2).
  const [longSend, setLongSend] = useState(false);
  const sendingSince = publication.busy === "updating" ? publication.since : 0;
  useEffect(() => {
    setLongSend(false);
    if (sendingSince === 0) return;
    const left = sendingSince + LONG_SEND_MS - Date.now();
    const timer = setTimeout(
      () => {
        setLongSend(true);
        setNotice({ text: strings.boards.stillUpdating });
      },
      Math.max(0, left),
    );
    return () => clearTimeout(timer);
    // The notice is the page's own, the same function each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendingSince]);
  // Names entered in Add cards wait for their finds as long as the board is open.
  useNamesWait(namesOfBoard(uid));
  // A paste or a drop for a new card, on its way to the add box.
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const incomingTaken = useCallback(() => setIncoming(null), []);
  // The card the draft just made, shown for a moment in the pool.
  const [freshUid, setFreshUid] = useState<string | null>(null);
  // A guest's draft coming back from a sign-in that left the page: the tools open for it.
  const [toolsOpen] = useState(() => draftForSignIn(window.location.pathname) !== null);
  // Ctrl+V on a board shown as one ranked column: the add box above it takes it.
  usePastedPictures(board?.displayMode === "FLAT_RANKED" && board.deletedAt === null, setIncoming);
  // The tier opened from the board, by its uid; or a tier still to be made, by Add tier.
  const [openTier, setOpenTier] = useState<string | null>(null);
  const [makingTier, setMakingTier] = useState(false);
  // A tier moved from the keyboard (Alt+arrow on its band) keeps the keyboard:
  // the board is drawn afresh for the new order, so its pencil is found again.
  const tierFocus = useRef<number | null>(null);
  // A Delete already taking the public copy down.
  const trashing = useRef(false);
  useEffect(() => {
    const at = tierFocus.current;
    if (at === null) return;
    tierFocus.current = null;
    document.querySelectorAll<HTMLElement>(".owner .board > .tier .tier__edit")[at]?.focus();
  });
  const [boardDock, setBoardDock] = useState<Dock | null>(null);
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null);
  // Who sees the words on the cards, and the question an Update puts first.
  // A house list, and a ranking of somebody else's, have none of it.
  const sendNow = useRef<() => void>(() => undefined);
  const pressHeader = useRef<() => void>(() => undefined);
  const thoughts = useThoughts({
    board: house === null ? board : null,
    latest: () => repository.get(uid),
    me,
    deps: house === null ? publishing.thoughts : undefined,
    send: () => sendNow.current(),
    onChanged: () => setNotice({ text: strings.thoughts.changed }),
  });
  // A phone's one-row head carries the count and Undo under the name (artboard 18).
  const phoneHead = useMedia(PHONE);
  const tightHead = useTightHead(phoneHead);
  const head = useRef<HTMLElement>(null);
  const shareInMenu = useShareInMenu(
    head,
    phoneHead &&
      board !== null &&
      house === null &&
      !isCopyOfList(board) &&
      publishKindOf(board, false) !== null,
    board === null ? "" : `${publishKindOf(board, false, thoughts.behind)}`,
  );
  const frame = useMemo(
    () => ({ headSlot, report: setBoardDock, phoneHead }),
    [headSlot, phoneHead],
  );
  // The board's own scratch for the ranking board: nothing of it outlives the
  // page. Where the pool sits and the menu's hint are the device's, and stay.
  const [scratch] = useState(() => memoryStore());

  usePageTitle(board === null ? null : board.title || strings.boards.untitled);

  // The cards keep their indexes while the page is open (see boardView): the
  // order drawn is kept, and taken afresh only when the cards change.
  const [drawn, setDrawn] = useState<readonly string[]>();
  const drawnView = useMemo(
    () => (board === null ? null : boardView(board, strings.boards.untitled, drawn)),
    [board, drawn],
  );
  // The cards that read as before stay the same objects, so a move redraws
  // only the card moved (see keepUnchanged). Adjusted during the render, as
  // the order drawn is.
  const [kept, setKept] = useState<{ from: BoardView | null; view: BoardView | null }>({
    from: null,
    view: null,
  });
  let view = kept.view;
  if (kept.from !== drawnView) {
    view = drawnView === null ? null : keepUnchanged(kept.view, drawnView);
    setKept({ from: drawnView, view });
  }
  if (view !== null && !sameOrder(view.uids, drawn)) setDrawn(view.uids);

  // Play's cards and tiers: the board's own, by uid, best tier first.
  const playCards = useMemo<PlayCard[]>(
    () =>
      board === null
        ? []
        : liveItems(board)
            .sort((a, b) => a.position - b.position)
            .map((item) => ({
              id: item.uid,
              name: item.title,
              imageUrl: item.imageUrl,
              focus: item.pictureFocus,
            })),
    [board],
  );
  const playTiers = useMemo<PlayTier[]>(
    () =>
      board === null
        ? []
        : rankedTiers(board).map((tier) => ({
            id: tier.uid,
            label: tier.label,
            caption: tier.caption,
            colorLight: tier.colorLight,
            colorDark: tier.colorDark,
            cardIds: itemsIn(board, tier.uid).map((item) => item.uid),
          })),
    [board],
  );
  // Every picture search from the list says its section, and its topic when
  // the backend knows it, so the search can judge what it found (picture search, stage 1).
  const listSection = board?.category ?? null;
  const topicId = board?.topic?.id ?? null;
  const listFind = useMemo<FindPictures>(() => {
    const base = find ?? findPictures;
    return (ask, signal) =>
      base(
        {
          ...ask,
          ...(listSection === null || listSection === "" ? {} : { section: listSection }),
          ...(topicId === null || topicId === "" ? {} : { topic: topicId }),
        },
        signal,
      );
  }, [find, listSection, topicId]);
  // A pasted list asks for its names ten at a time, judged the same way (stage 2).
  // A page given its own `find` (a test) searches name by name unless given this too.
  const listFindMany = useMemo<FindPictureBatch | undefined>(() => {
    const base = findMany ?? (find === undefined ? findPictureBatch : undefined);
    if (base === undefined) return undefined;
    return (ask) =>
      base({
        ...ask,
        ...(listSection === null || listSection === "" ? {} : { section: listSection }),
        ...(topicId === null || topicId === "" ? {} : { topic: topicId }),
      });
  }, [find, findMany, listSection, topicId]);
  // One's own board keeps its game in the board itself, so the account
  // carries it to the phone; without changing when the board was last edited.
  const poolId = board === null ? null : (poolTier(board)?.uid ?? null);
  const games = useMemo(
    () =>
      boardGames(
        () => {
          const current = repository.get(uid);
          return {
            play: current?.play ?? null,
            ...(current?.playSavedAt === undefined ? {} : { savedHere: current.playSavedAt }),
          };
        },
        (game, savedHere) => {
          const current = repository.get(uid);
          // A game started here takes the place of one this site cannot read.
          // When this device wrote it stays on the board here, never in the account.
          if (current !== null) {
            repository.save({
              ...current,
              play: game,
              playSavedAt: savedHere ?? undefined,
              ...(game === null ? {} : { otherPlay: undefined }),
            });
          }
        },
        poolId,
      ),
    [repository, uid, poolId],
  );
  // The board on screen holds its rows itself: an arrangement made elsewhere
  // (Play's result, its Undo) draws a fresh one over the cards.
  const [arranged, setArranged] = useState(0);
  // An arrangement written elsewhere (another tab, the account's copy coming
  // down) is drawn too: rows held from before would write the old one back
  // over it at the next move. The board's own moves are told apart by the
  // arrangement they wrote.
  const arrangement = board === null ? null : arrangementOf(board);
  const [shownArrangement, setShownArrangement] = useState(arrangement);
  const [ownArrangement, setOwnArrangement] = useState<string | null>(null);
  if (arrangement !== shownArrangement) {
    setShownArrangement(arrangement);
    if (arrangement !== ownArrangement && shownArrangement !== null) {
      setArranged((round) => round + 1);
    }
  }
  // The arrangement before the last game, Cards left in their order too (QA,
  // 23.12), and the board drawn over its result: that board's Undo turns the
  // game's step over, before the game and after it. Any other fresh board
  // leaves it behind.
  const [gameStep, setGameStep] = useState<({ round: number } & Arranged) | null>(null);
  // A game has just put its result on the board: the offer to show it may come.
  const [afterGame, setAfterGame] = useState(false);
  // The last tier taken away, with its cards, and the tiers it left: the
  // header's Undo can bring it back (night pass W15).
  const [tierStep, setTierStep] = useState<
    | ((RemovedTier | { order: string[] } | (Arranged & { added: readonly string[] })) & {
        tiers: string;
      })
    | null
  >(null);
  // "Place into S–D" on a board of one tier (design brief of 22.12): the tiers
  // a game brought with it, known on this device alone.
  const [tiersNote, setTiersNote] = useState(() => ({
    uid,
    tiers: loadGameTiers(localStorageStore, uid),
  }));
  if (tiersNote.uid !== uid) {
    setTiersNote({ uid, tiers: loadGameTiers(localStorageStore, uid) });
  }
  const gameTiers = tiersNote.uid === uid ? tiersNote.tiers : null;
  const keepGameTiers = useCallback(
    (next: GameTiers | null) => {
      saveGameTiers(localStorageStore, uid, next);
      setTiersNote({ uid, tiers: next });
    },
    [uid],
  );
  const standardFor = useMemo<StandardTiers | null>(() => {
    if (board === null) return null;
    const saveTiers = (next: Board) => {
      setOwnArrangement(arrangementOf(next));
      repository.save(next);
    };
    const standard = standardRows(board);
    // The game's own tiers, still empty, don't make it a board of several.
    const bare = standard ?? standardRows(withoutAddedTiers(board, gameTiers?.added ?? [], 0));
    if (bare === null && gameTiers === null) return null;
    // The letters' ids, those a game knows them by where it brought them before.
    const uids = DEFAULT_TIER_DRAFTS.map(({ label }, at) => {
      const known =
        gameTiers?.uids?.[at] ??
        board.tiers.find((tier) => tier.label === label && gameTiers?.added.includes(tier.uid))
          ?.uid;
      // One of them may be the board's own tier by now, under another name.
      const taken = standard !== null && board.tiers.some((tier) => tier.uid === known);
      return known === undefined || taken ? nextUid() : known;
    });
    const uidOf = (letter: string) =>
      uids[DEFAULT_TIER_DRAFTS.findIndex((draft) => draft.label === letter)] ?? nextUid();
    return {
      tiers:
        standard === null
          ? playTiers
          : standard.rows.map((row) =>
              "uid" in row
                ? playTiers.find((tier) => tier.id === row.uid)!
                : { ...row, id: uidOf(row.label), cardIds: [] },
            ),
      left: bare?.left ?? null,
      outOf: gameTiers?.left ?? null,
      here: board.tiers.some((tier) => gameTiers?.added.includes(tier.uid)),
      offered: bare !== null,
      game: gameTiers?.startedAt ?? null,
      add: (startedAt) => {
        const before = repository.get(uid);
        if (before === null) return;
        const had = loadGameTiers(localStorageStore, uid);
        // Only the game that came with it goes on without saying where its cards go.
        const outOf = had?.startedAt === startedAt ? had.left : null;
        if (standardRows(before) === null) {
          // On the board already: they are the next game's now.
          if (had !== null) keepGameTiers({ uids, ...had, startedAt, left: outOf });
          return;
        }
        const { board: next, added } = addStandardTiers(before, now(), uidOf);
        keepGameTiers({ startedAt, added, left: outOf, uids });
        saveTiers(next);
      },
      takeBack: () => {
        const had = loadGameTiers(localStorageStore, uid);
        if (had === null) return;
        const before = repository.get(uid);
        if (before !== null) {
          const next = withoutAddedTiers(before, had.added, now());
          if (next !== before) saveTiers(next);
        }
        keepGameTiers(null);
      },
    };
  }, [board, playTiers, gameTiers, keepGameTiers, repository, uid, now]);
  const play = usePlay(uid, playCards, playTiers, localStorageStore, {
    title: board?.title || strings.boards.untitled,
    games,
    notify: setNotice,
    withdraw,
    // One's own board only: a house list is never in the account.
    ...(house === null ? { beforePlay: () => freshen(sync, now()) } : {}),
    share: () => void shareBoard(),
    // The result replaces the arrangement, one step of the board's history.
    standardTiers: standardFor,
    onApply: (rows, played) => {
      const before = repository.get(uid) ?? board;
      if (before === null) return;
      const cardsIn = (tierUid: string) => itemsIn(before, tierUid).map((item) => item.uid);
      const waiting = poolTier(before);
      const was: Arranged = {
        rows: rankedTiers(before).map((tier) => cardsIn(tier.uid)),
        pool: waiting === null ? [] : cardsIn(waiting.uid),
      };
      if (before.takenFrom !== null) noteRankingEdit(before.uid);
      const after = arrangeItems(before, rows, now());
      // Drawn afresh here, not again as an arrangement that came from elsewhere.
      setOwnArrangement(arrangementOf(after));
      repository.save(after);
      listFinished(liveItems(after).length, poolCount(after));
      const round = arranged + 1;
      setArranged(round);
      setGameStep({ round, ...was });
      // The tiers the game came with are the list's now, and go with this step's Undo.
      const brought = loadGameTiers(localStorageStore, uid);
      // A Quick sort put on the list part way still names them: they stay until it is over.
      const mine = brought?.startedAt === played.startedAt && played.keepsTiers !== true;
      const added = mine ? brought.added : [];
      if (brought !== null && added.length > 0) keepGameTiers({ ...brought, added: [] });
      // The game's step is the one Undo turns over now.
      setTierStep(added.length === 0 ? null : { ...was, added, tiers: tiersKeyOf(after) });
      setAfterGame(true);
    },
  });
  usePlayBack(play);
  // Popular cards in the pool of a list just begun at "Start with" (UX review 23.12, 6).
  const suggested = useSuggested({
    uid,
    begun: params.get(START_PARAM) !== null && house === null,
    stored: stored !== null,
    board,
    uids: view?.uids ?? [],
    playing: play.playing,
    now,
    nextUid,
  });
  const location = useLocation();
  const announceRemoval = (removed: RemovedTier, after: Board) => {
    setTierStep({ ...removed, tiers: tiersKeyOf(after) });
    const cards = removed.itemUids.length;
    setNotice({
      text:
        cards === 0
          ? fill(strings.boards.tierRemoved, { name: removed.tier.label })
          : fill(plural(strings.boards.tierRemovedCards, cards), { name: removed.tier.label }),
      action: {
        text: strings.boards.undo,
        onClick: () => {
          const again = repository.get(uid);
          if (again !== null)
            repository.save(restoreTier(again, removed.tier, removed.itemUids, now()));
        },
      },
    });
  };
  const fromMenu = useRef(location.state as BoardPageState | null);

  useEffect(() => {
    const what = fromMenu.current;
    if ((!what?.open && !what?.removed) || board === null) return;
    fromMenu.current = null;
    // Once: Back and a reload find the board as it is.
    void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    if (what.open === "play") play.open();
    else if (what.open === "link") publishForItsLink();
    else if (what.open === "publish") openPublish();
    else if (what.removed && !board.tiers.some((tier) => tier.uid === what.removed?.tier.uid))
      announceRemoval(what.removed, board);
  });

  // How many cards the link's list shows otherwise, while the board is ahead of it.
  const published = usePublishedChanges(
    board,
    board !== null && publishKindOf(board, house !== null) === "update",
    publishing.loadOriginal ?? loadListAsWritten,
  );
  const changes = published.count;
  // The list shows the board as it is: nothing to Update after all, whatever
  // made it read as ahead, a sending time guessed for a board from the account
  // above all (the board saved after a publish is seconds later than its
  // list: QA, 23.11), guessed before the guess was marked too (Coordinator, 23.11).
  const sameAt = published.sameAt;
  useEffect(() => {
    if (sameAt === null) return;
    // The board as it was compared, not an edit made since.
    const current = repository.get(uid);
    if (current !== null && isBehind(current) && current.editedAt === sameAt) {
      repository.save(sentAsItIs(current));
    }
  }, [sameAt, repository, uid]);
  if (board === null || view === null) return <NotFound />;
  // Not a board to edit while it is in the trash: an edit would be kept on a
  // list Your lists no longer shows.
  if (board.deletedAt !== null) {
    return (
      <InTrash
        title={board.title.trim().length > 0 ? board.title : strings.boards.untitled}
        onRestore={() => {
          const current = repository.get(uid);
          if (current !== null) repository.save(restoreBoard(current));
        }}
      />
    );
  } // Publish, Update or Show in Rankings beside Play.
  const publishKind = publishKindOf(board, house !== null, thoughts.behind);
  // Somebody else's list as this person has it, not sent out as a list of their own.
  const isCopy = house === null && isCopyOfList(board);
  const publishBusy =
    publication.busy === "publishing" || publication.busy === "updating" || thoughts.preparing;
  // Out for everyone to see: not while a moderator holds it, whose link answers nobody yet.
  const outPublicly =
    (publishKind === "published" || publishKind === "update") && board.heldForReview !== true;
  // Until the sections are in, one not known is left out; not among them, it is Other, as in the app.
  const filedIn =
    board.category === null
      ? null
      : (filedUnder(board.category, sections, me, homes) ??
        (sectionsLoaded ? sectionName(OTHER, sections) : null));
  const dayOf = (at: number) =>
    new Intl.DateTimeFormat(formatLocale(), { day: "numeric", month: "short" }).format(at);

  // What the board is right now: what is kept, or the fresh one until it is.
  const latest = (): Board => repository.get(uid) ?? board;
  const keep = (next: Board) => {
    if (next === board) return false;
    acted();
    const nextOrder = arrangementOf(next);
    if (next.takenFrom !== null && nextOrder !== arrangement) noteRankingEdit(next.uid);
    setOwnArrangement(nextOrder);
    // A new board is kept at its first touch: one's own board made, unless it is the house's.
    const made = house === null && repository.get(uid) === null;
    if (!repository.save(next)) return false;
    if (made) boardMade(false);
    return true;
  };
  // A card placed or moved: the list is finished once every card has a tier.
  const afterMove = (before: Board, next: Board) => {
    if (next !== before) listFinished(liveItems(next).length, poolCount(next));
  };

  // Said under the board: out, sent again, in a list's Rankings, or down.
  // Out where others see it, with View to go and look (Danylo, 16.11.2026).
  // A send ends in the background: said only to a person still on this list,
  // nothing pops up on another page (BRIEF, 3).
  const sentFrom = uid;
  const onPublished: OnPublished = (what, id, dropped = 0) => {
    if (id !== null && (what === "published" || what === "updated")) {
      void drawLinkPicture(`/l/${encodeURIComponent(id)}`);
    }
    // Published for its link: the window it was asked in is there again, with it.
    const forLink = sessionStorageStore.read(LINK_AFTER_PUBLISH) === sentFrom;
    if (forLink) sessionStorageStore.remove(LINK_AFTER_PUBLISH);
    if (shownUid.current !== sentFrom) return;
    if (forLink && what === "published" && id !== null && dropped === 0) {
      setSharing("fresh");
      return;
    }
    // An Update that went through is said on its button alone, Updated and
    // then Up to date; one held for staff by the line under the name as well
    // (Designer, 14.12). Pictures left out are still said.
    if ((what === "updated" || what === "updateUnderReview") && dropped === 0) return;
    const said =
      what === "unpublished"
        ? strings.boards.unpublished
        : what === "held"
          ? strings.boards.publishedHeld
          : what === "awaiting"
            ? `${strings.boards.publishedShort}. ${strings.boards.awaitingApproval}`
            : what === "updatedAwaiting"
              ? strings.boards.updatedAwaiting
              : what === "updateUnderReview"
                ? strings.boards.updateUnderReview
                : what === "updated"
                  ? strings.boards.updatedInCommunity
                  : what === "ranking"
                    ? strings.boards.rankedShort
                    : strings.boards.publishedShort;
    // Pictures from other sites that could not be fetched or checked in time (QA S11).
    const lost = plural(strings.boards.picturesDropped, dropped);
    const text =
      dropped === 0 ? said : /[.!?。]$/.test(said) ? `${said} ${lost}` : `${said}. ${lost}`;
    const where = what === "unpublished" ? null : publishedPath(latest());
    setNotice(
      where === null
        ? { text }
        : {
            text,
            action: {
              text:
                what === "updated" || what === "updatedAwaiting" || what === "updateUnderReview"
                  ? strings.boards.openInCommunity
                  : strings.boards.seePublished,
              onClick: () => void navigate(where, { state: AS_COMMUNITY }),
            },
          },
    );
  };
  // A house list never goes out under the person's name: it has none of this.
  const ownPublishing = house === null ? publishing : null;
  const publish = publicationActions(publication, {
    latest,
    keep,
    publishing: ownPublishing,
    account,
    onPublished,
    now,
  });
  // The header's button (Danylo's canvas, 16.11.2026): Update sends the
  // changes at once in the background, the others open the Publish window. A
  // press while a send is on its way does nothing: the button says it is busy
  // (BRIEF, 1). Refused, Update is there again with one line and Try again;
  // the window opens only where the refusal needs it (BRIEF, 4). A list
  // updated on another device since is one: the window says so, and only its
  // Update puts this board in that version's place, so neither Try again nor
  // another press here goes over it unseen (QA З1, audit WB08).
  const publishFromHeader = () => {
    sessionStorageStore.remove(LINK_AFTER_PUBLISH);
    if (runOf(publication.key).busy !== "idle") return;
    if (publishKind !== "update" || me === null || publishProblemsOf(latest()).length > 0) {
      openPublish();
      return;
    }
    thoughts.first(sendUpdate);
  };
  // Try again is pressed long after it was offered: it is the header's press as it is then.
  pressHeader.current = publishFromHeader;
  const sendUpdate = () => {
    void publish.send("updated").then((out) => {
      if (!out) refused(false);
    });
  };
  // Show to others on a card's page ends in an Update nobody pressed the button
  // for; what keeps the board from going out is the Publish window's to say.
  sendNow.current = () => {
    if (runOf(publication.key).busy !== "idle") {
      // Another Update is on its way: this one goes right after it. That one
      // refused, its Try again sends both.
      const stop = subscribeRuns(() => {
        const { busy, failure, compare, rankInstead } = runOf(publication.key);
        if (busy !== "idle") return;
        stop();
        if (failure !== null || compare !== null || rankInstead !== null) return;
        if (latest().publishedId !== null) sendUpdate();
      });
      return;
    }
    if (publishProblemsOf(latest()).length > 0) openPublish();
    else sendUpdate();
  };
  // A ranking of this board's that went out with the list's cards as one's
  // own: the press sends it anew, whatever the header has a button for.
  const sentToRankings = ownPublishing === null || me === null ? null : mayBeMisfiled(board);
  const sayMisfiled = (listId: string) => {
    const send = () => {
      if (runOf(publication.key).busy !== "idle") return;
      void publish.rankCopy(listId).then((out) => {
        const { failure } = runOf(publication.key);
        if (out || shownUid.current !== sentFrom || failure === null) return;
        setNotice(
          noticeOf(failure.error, {
            text: strings.boards.updateFailed,
            action: { text: strings.boards.tryAgain, onClick: send },
          }),
        );
      });
    };
    setNotice({
      text: strings.rankings.misfiled,
      action: { text: strings.rankings.updateInRankings, onClick: send },
      long: true,
    });
  };
  // What a refused send says, from the header or the window (Designer,
  // 14.12): a list that says something else opens the comparison; an older
  // server's list changed elsewhere, a list gone, or one's ranking instead
  // opens the window that says so, as does any refusal of a press in the
  // window; anything else, Try again, which sends the same press when
  // nothing was edited since. No answer at all is waited out on the button.
  const refused = (inWindow: boolean) => {
    const { failure, rankInstead, compare } = runOf(publication.key);
    // The list says something else: the comparison opens on it, in the
    // Publish window's place (CONTRACT, An Update's outcome).
    if (compare !== null) {
      if (inWindow) closePanel();
      return;
    }
    if (inWindow) {
      openPublish();
      return;
    }
    if (shownUid.current !== sentFrom || (failure === null && rankInstead === null)) return;
    if (
      rankInstead !== null ||
      failure?.error.kind === "notFound" ||
      failure?.error.kind === "sourceChanged"
    ) {
      openPublish();
      return;
    }
    const again = {
      text: strings.boards.updateFailed,
      action: { text: strings.boards.tryAgain, onClick: () => pressHeader.current() },
    };
    setNotice(failure === null ? again : noticeOf(failure.error, again));
  };

  // Out as the house: the board is tied to the list from now on, and the address says which.
  // The revision the list now has goes with it: the next Update stands on it.
  const sentToHouse = (
    what: "published" | "updated",
    id: string,
    updatedAt: number | null,
    revision: number | null,
    list: PublishedList | null = null,
  ) => {
    // The credits the server filled in from their pages, read back with the
    // list, unless somebody else wrote it in between; and the editor's own
    // photos at the list's copies, since the backend sweeps the originals.
    if (list !== null && (revision === null || list.revision === revision)) {
      const before = latest();
      const filled = withPublishedPictures(withServerCredits(before, list), list);
      if (filled !== before) repository.save(filled);
    }
    linkToHouse(uid, id, houseStore);
    markHouseSent(uid, latest().editedAt, houseStore);
    markHouseSeen(uid, updatedAt, houseStore);
    markHouseRevision(uid, revision, houseStore);
    void navigate(houseBoardPath(uid, id), { replace: true });
    setNotice({
      text: what === "published" ? strings.admin.housePublished : strings.admin.houseUpdated,
      action: { text: strings.admin.house, onClick: () => void navigate(HOUSE_PANE_PATH) },
    });
  };
  // The list it updated is gone: the board can still go out as a new one.
  const houseGone = () => {
    linkToHouse(uid, null, houseStore);
    markHouseRevision(uid, null, houseStore);
    void navigate(houseBoardPath(uid, null), { replace: true });
  };
  // The list moved on while this board was edited, and the editor loaded it:
  // the board becomes the list as it stands, under its own uid and address.
  const houseLoaded = (list: PublishedList) => {
    const asItStands = { ...boardFromHouseList(list, now(), nextUid), uid };
    repository.save(asItStands);
    markHouseCopy(asItStands, list, houseStore);
  };

  const onRows = (rows: readonly (readonly number[])[], pool: readonly number[]) => {
    const [poolUids = []] = uidRows(view, [pool]);
    const before = latest();
    const next = arrangeItems(before, uidRows(view, rows), now(), poolUids);
    keep(next);
    afterMove(before, next);
  };

  const remove = (item: number) => {
    const itemUid = view.uids[item];
    const current = latest();
    if (itemUid === undefined) return;
    const card = current.items.find((it) => it.uid === itemUid);
    if (card === undefined) return;
    keep(removeItem(current, itemUid, now()));
    setNotice({
      text: fill(strings.boards.cardTrashed, { name: cardLabel(card.title) }),
      action: {
        text: strings.boards.undo,
        onClick: () => {
          const again = repository.get(uid);
          if (again !== null) {
            repository.save(putBack(again, card, now(), current.coverImageUrls));
          }
        },
      },
    });
  };

  // Another name for a card, from its menu or the add box's names for uploads
  // (night pass W22): kept, and synced and published, as any other edit is.
  // The owner's own words on a card (02.01.2027): kept and synced with the board,
  // and no edit of it, so Update is not offered for them. A house list has none.
  const writeNote = (itemUid: string, text: string): boolean => {
    const before = latest();
    const next = setNote(before, itemUid, text, now());
    if (next === before) return true;
    if (!repository.save(next)) return false;
    if (text !== "") noteWritten();
    return true;
  };
  const renameCard = (itemUid: string, title: string) =>
    keep(renameItem(latest(), itemUid, title, now()));

  // The add-card box speaks the editor's language; here its cards go to the pool.
  const dispatch = (action: EditorAction) => {
    if (action.type !== "addItem") return;
    const current = latest();
    const { board: added, cardUid } = addEditorCard(current, action, now(), nextUid);
    const title = action.title.trim();
    if (action.drafted !== true || added === current) {
      keep(added);
      if (added !== current) cardAdded();
      return;
    }
    // A card made in the draft goes first in the pool, is shown, and can be undone.
    keep(added);
    cardAdded();
    setFreshUid(cardUid);
    setNotice({
      text: fill(strings.link.added, { name: cardLabel(title) }),
      action: {
        text: strings.boards.undo,
        onClick: () => {
          const again = repository.get(uid);
          if (again !== null) repository.save(removeItem(again, cardUid, now()));
        },
      },
    });
  };
  // A web picture went on its card from the answers' preview; its own copy
  // takes that place once kept, the name, focus and the rest as they are.
  // A card since given another picture, or gone, keeps what it has.
  const pictureKept = (itemUid: string, shown: string, kept: UploadedPicture) => {
    const current = latest();
    const card = current.items.find((item) => item.uid === itemUid && item.deletedAt === null);
    if (card === undefined || card.imageUrl !== shown) return;
    keep(
      setPicture(
        current,
        itemUid,
        { ...pictureOf(card), imageUrl: kept.previewUrl, pictureId: kept.pictureId },
        now(),
      ),
    );
  };
  const editorItems: EditorItem[] = view.uids.map((itemUid, index) => ({
    key: itemUid,
    title: view.list.items[index]?.title ?? "",
    imageUrl: view.list.items[index]?.imageUrl ?? null,
    pictureId: null,
  }));

  // The tier actions, each a change to the board; a tier taken away can come
  // back with its cards from the snackbar, and from the header's Undo after it.
  const onTier = (action: EditorAction) => {
    const before = latest();
    const change = applyTierAction(before, action, now(), nextUid);
    if (!keep(change.board)) return;
    if ((action.type === "placeTier" || action.type === "moveTier") && change.board !== before) {
      setTierStep({
        order: rankedTiers(before).map((tier) => tier.uid),
        tiers: tiersKeyOf(change.board),
      });
    }
    if (change.removed !== undefined) announceRemoval(change.removed, change.board);
  };
  // The header's Undo brings the tier back once the board's own moves since
  // are undone (night pass W15): only while the tiers are as the removal left
  // them, so a tier added, moved or brought back since ends it.
  const undoPast =
    tierStep === null || tierStep.tiers !== tiersKeyOf(board)
      ? null
      : () => {
          setTierStep(null);
          keep(
            "added" in tierStep
              ? withoutAddedTiers(
                  arrangeItems(latest(), tierStep.rows, now(), tierStep.pool),
                  tierStep.added,
                  now(),
                )
              : "order" in tierStep
                ? reorderTiers(latest(), tierStep.order, now())
                : restoreTier(latest(), tierStep.tier, tierStep.itemUids, now()),
          );
        };
  const editorTiers: EditorTier[] = editorTiersOf(board);
  const closePanel = () => setPanel("none");
  // The tiers are changed on the board itself, as on the phone.
  const roomForTier = editorTiers.length < MAX_RANKED_TIERS;
  const tierEditing = {
    move: (from: number, to: number, keyboard = false) => {
      const key = editorTiers[from]?.key;
      if (key === undefined || to < 0 || to >= editorTiers.length) return;
      if (keyboard) tierFocus.current = to;
      onTier({ type: "placeTier", key, index: to });
    },
    open: (index: number) => setOpenTier(editorTiers[index]?.key ?? null),
    // The editor opens on the tier to be; it is made only by its Add tier.
    add: roomForTier ? () => setMakingTier(true) : undefined,
  };
  const openedAt = editorTiers.findIndex((tier) => tier.key === openTier);
  const opened = editorTiers[openedAt];
  // A topic proposed as a section of its own (Continue): the form to propose
  // a section takes the window's place, its name and where the list waits
  // filled in, and gives it back when it closes. Once it is sent, the list
  // goes into it and out by itself.
  const waiting = myWaiting(sections, me);
  const openProposal = (name: string, fileUnder: string | null) => {
    setSectionDraft({ name, fileUnder });
    setPanel(waiting.length >= PENDING_MAX ? "tooMany" : "propose");
  };

  // The public copy comes down first, as on the phone; while it cannot, the
  // board stays and says why.
  const toTrash = async () => {
    if (trashing.current) return;
    // A board kept for the house is only this device's way of editing the
    // list: it goes, and the list stays out until the House pane takes it down.
    if (house !== null) {
      repository.remove(uid);
      unlinkFromHouse(uid, houseStore);
      void navigate(HOUSE_PANE_PATH);
      return;
    }
    trashing.current = true;
    const down = await takenDown(latest(), publishing.unpublish, undefined, repository);
    trashing.current = false;
    if (!down) {
      setNotice({ text: strings.trash.stillPublic });
      return;
    }
    keep(trashBoard(unpublished(latest(), now()), now()));
    // In place of the board, so Back does not open a list now in the trash.
    void navigate("/b", { replace: true, state: { trashed: [uid] } satisfies BoardsPageState });
  };

  // After a game, at one press: the picture the Share window has.
  // Drawing takes a moment while the pictures load: the page says so at once (designer 17.11).
  const making = { text: strings.rank.downloading };
  const shareBoard = () => {
    setNotice(making);
    return share(sharedOf(board, view, accountName, house === null ? undefined : houseListId)).then(
      // A computer's download shows next to nothing: the page says the picture is saved.
      (how) =>
        setNotice((shown) =>
          how === "saved" ? { text: strings.boards.imageSaved } : shown === making ? null : shown,
        ),
      () => setNotice({ text: strings.rank.downloadFailed }),
    );
  };

  // A picture belongs to an account: a guest is asked to sign in at the first
  // one, and the add box sends the rest only once that one is in.
  const uploadAsAccount: Upload = async (file) => {
    if (account?.kind !== "signedIn") {
      const outcome = await signIn();
      if (outcome.kind !== "signedIn") throw new PictureRefused("signIn");
    }
    return upload(file);
  };
  const keepAsAccount: Keep = async (url) => {
    if (account?.kind !== "signedIn") {
      const outcome = await signIn();
      if (outcome.kind !== "signedIn") throw new PictureRefused("signIn");
    }
    return keepWeb(url);
  };
  const linkAsAccount: LinkKeep = async (ask) => {
    if (account?.kind !== "signedIn") {
      const outcome = await signIn();
      if (outcome.kind !== "signedIn") throw new LinkRefused("signIn");
    }
    return linkWeb(ask);
  };

  // A picture or a link dropped on a card, or pasted with it picked: the
  // card keeps its name and place, and only its picture changes, with an Undo.
  const replacePicture = (itemUid: string, what: Incoming) => {
    const file = what.kind === "files" ? what.files[0] : undefined;
    let picture: Promise<CardPicture>;
    if (what.kind === "link") {
      picture = linkAsAccount({ url: what.url }).then((linked) => ({
        imageUrl: linked.imageUrl,
        pictureId: linked.pictureId,
        credit: linked.credit,
        attribution: linked.attribution,
        source: isTmdbPicture(linked.attribution) ? "TMDB" : "MANUAL",
      }));
    } else if (file !== undefined) {
      picture = uploadAsAccount(file).then(({ pictureId, previewUrl }) => ({
        imageUrl: previewUrl,
        pictureId,
        credit: null,
        attribution: null,
        source: "MANUAL",
      }));
    } else return;
    picture.then(
      (next) => {
        const current = latest();
        const before = current.items.find((it) => it.uid === itemUid && it.deletedAt === null);
        if (before === undefined) return;
        const was = pictureOf(before);
        keep(setPicture(current, itemUid, next, now()));
        if (file !== undefined) ownPicture();
        else pictureFromLink();
        setNotice({
          text: fill(strings.link.changed, { name: cardLabel(before.title) }),
          action: {
            text: strings.boards.undo,
            onClick: () => {
              const again = repository.get(uid);
              if (again !== null) repository.save(setPicture(again, itemUid, was, now()));
            },
          },
        });
      },
      (failure: unknown) => {
        if (file !== undefined) {
          setNotice({ text: pictureFailureText(file.name, failure) });
          return;
        }
        const refused = linkRefusalOf(failure);
        setNotice({
          text: refusedText(refused),
        });
      },
    );
  };
  const takePictures = (what: Incoming, item: number | null) => {
    const itemUid = item === null ? undefined : view.uids[item];
    if (itemUid === undefined) setIncoming(what);
    else replacePicture(itemUid, what);
  };
  const freshAt = freshUid === null ? -1 : view.uids.indexOf(freshUid);
  // A house board's editor credits a card's picture in About the picture; it
  // goes out with the next publish or update. Nobody else's board edits credits.
  const creditCard =
    house === null
      ? undefined
      : (itemUid: string, given: EditorCredit | null) =>
          keep(setCardCredit(latest(), itemUid, given, now()));

  const numbersOf = (uids: readonly string[]) =>
    uids.map((itemUid) => view.uids.indexOf(itemUid)).filter((index) => index >= 0);
  // The board before the last game, by the cards' numbers on the board drawn over its result.
  const beforeGame =
    gameStep !== null &&
    // A game that brought tiers is taken back with them (undoPast).
    !(tierStep !== null && "added" in tierStep && tierStep.tiers === tiersKeyOf(board)) &&
    gameStep.round === arranged &&
    gameStep.rows.length === rankedTiers(board).length
      ? { rows: gameStep.rows.map(numbersOf), pool: numbersOf(gameStep.pool) }
      : null;

  // Somebody can be shown something: a card placed, a list out, or somebody else's list.
  const canShare = isCopy || outPublicly || view.rows.some((row) => row.length > 0);
  const openShare = () => setSharing("open");
  // In the head, and once more in a phone's folded tray while the head's is out of sight.
  const shareButton = (inTray: boolean) =>
    canShare ? (
      <ShareButton
        inTray={inTray}
        filled={publishKind === "published" && outPublicly && !isCopy}
        open={sharing !== null}
        onOpen={openShare}
      />
    ) : undefined;

  const tools = (inSheet: boolean) => (
    <AddCardBox
      inSheet={inSheet}
      board={namesOfBoard(uid)}
      items={editorItems}
      category={board.category}
      dispatch={dispatch}
      find={listFind}
      findMany={listFindMany}
      upload={uploadAsAccount}
      keep={keepAsAccount}
      link={linkAsAccount}
      incoming={incoming}
      onIncomingTaken={incomingTaken}
      house={house !== null}
      onPictureKept={pictureKept}
    />
  );

  return (
    <article
      className={[
        "list-page board-page board-frame",
        boardDock !== null && `list-page--${boardDock}`,
        // No card yet: on a phone no Play until there is one (mobile BRIEF 25.11, 1).
        view.uids.length === 0 && "board-page--no-cards",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <header
        ref={head}
        className={`list-head${tightHead ? " list-head--tight" : ""}${isCopy ? " list-head--copy" : ""}${shareInMenu ? " list-head--full" : ""}`}
      >
        {/* The way back is an arrow at the head's start, not a row of its own: narrow since
            audit C2, at every width since the walkthrough of 25.11 (Designer: the row took
            the 40 px that left Add tier under the tray at 900 px). */}
        <Link
          className="list-head__back"
          to={house === null ? "/b" : HOUSE_PANE_PATH}
          aria-label={house === null ? strings.boards.back : strings.admin.house}
        >
          <Icon name="arrow_back" />
        </Link>
        <div className="list-head__text">
          <TitleEditor
            board={board}
            editing={editingTitle}
            onEdit={() => setEditingTitle(true)}
            onKeep={(title) => {
              setEditingTitle(false);
              keep(rename(board, title, now()));
            }}
          />
          {board.takenFrom !== null && (
            <Link to={`/l/${encodeURIComponent(board.takenFrom)}?rankings=1`}>
              {strings.rankings.progressOriginal}
            </Link>
          )}
          {/* Its section; how far it is placed is the one count, the bar's (audit C2). */}
          {board.category !== null && (filedIn !== null || outPublicly) && (
            <p className="list-head__meta">
              {filedIn}
              {/* Out, the status the Published chip said, quietly (the Designer, 23.11). */}
              {outPublicly && (
                <>
                  {filedIn !== null && " · "}
                  <span className="list-head__public">
                    <Icon name="public" />
                    {strings.listMenu.publicLabel}
                  </span>
                  {board.publishedEditedAt !== null &&
                    ` · ${fill(strings.share.updated, { date: dayOf(board.publishedEditedAt) })}`}
                </>
              )}
            </p>
          )}
          {/* What the link shows is behind the board: said in words, beside Update's dot. */}
          {publishKind === "update" && (
            <p className="list-head__behind">
              <span className="list-head__behind-dot" aria-hidden="true" />
              {changes === null || changes === 0
                ? strings.boards.notPublishedYet
                : plural(strings.boards.changesNotPublished, changes)}
            </p>
          )}
          {/* An Update a moderator holds, or refused: only its author is told; others see the list as it was. */}
          {board.publishedId !== null && board.updateUnderReview === true ? (
            <p className="list-head__review" role="status">
              <Icon name="schedule" />
              {strings.boards.updateUnderReview}
            </p>
          ) : (
            board.publishedId !== null &&
            board.updateRefused !== undefined && (
              <p className="list-head__review list-head__review--refused" role="status">
                <Icon name="info" />
                <span>
                  {fill(strings.boards.updateRefused, { reason: board.updateRefused.reason })}
                </span>
              </p>
            )
          )}
        </div>
        <span className="list-head__tools">
          <ViewButton
            mode={board.displayMode}
            onMode={(mode) => keep(setDisplayMode(latest(), mode, now()))}
          />
          {publishKind !== null &&
            (publishKind !== "published" ||
              publishBusy ||
              !outPublicly ||
              publication.done !== null) && (
              <PublishButton
                kind={publishKind}
                main={view.pool.length === 0}
                busy={publishBusy}
                updating={publication.busy === "updating" || thoughts.preparing}
                waiting={publication.waiting}
                long={longSend}
                done={publication.done}
                changedElsewhere={
                  publication.changedElsewhere ??
                  // Told on an earlier visit, of this list as the board stands on it now (QA 14.12, H6).
                  elsewhereOf(publicationKey, board.publishedId, board.publishedRevision ?? null)
                }
                onClick={publishFromHeader}
              />
            )}
          {/* Out: Share where Published stood, filled; beside a filled Publish or Update, outlined. */}
          {shareButton(false)}
          <PlayButton {...play.button} />
          <Menu label={strings.boards.more} button={<Icon name="more_vert" />}>
            <>
              {/* No room for Share in the head of the narrowest phones, in some languages (Designer, 01.01.2027). */}
              {shareInMenu && (
                <li>
                  <button
                    type="button"
                    className="menu__action"
                    aria-haspopup="dialog"
                    onClick={openShare}
                  >
                    {strings.share.button}
                  </button>
                </li>
              )}
              {/* A copy's Rankings, where the head has no button for them; on a phone they are in the Share window. */}
              {publishKind === "share" && !phoneHead && (
                <>
                  <li className="menu__copy-rank">
                    <button
                      type="button"
                      className="menu__action view-menu__item"
                      onClick={publishFromHeader}
                    >
                      <Icon name="leaderboard" className="view-menu__icon" />
                      {strings.rankings.progressShare}
                    </button>
                  </li>
                  <li className="menu__divider menu__copy-rank" role="separator" />
                </>
              )}
              {/* On a phone, and from 840 to 1199, the header has no room for the view's button: its choices are here (artboard 18). */}
              <ViewItems
                mode={board.displayMode}
                onMode={(mode) => keep(setDisplayMode(latest(), mode, now()))}
                className="view-menu__phone"
              />
              <li className="menu__divider view-menu__phone" role="separator" />
              <ResetPoolItem
                onReset={
                  view.rows.some((row) => row.length > 0)
                    ? () => {
                        repository.save(arrangeItems(latest(), [], now()));
                        setArranged((round) => round + 1);
                        // All back in the deck: a tier brought back now would take its old cards out again.
                        setTierStep(null);
                      }
                    : null
                }
              />
              <li>
                <button type="button" className="menu__action" onClick={openSettings}>
                  {strings.boards.cover}
                </button>
              </li>
              {/* Publish, Update and Take it down are the Publish window's, opened
                  from beside Play, and the trash is reached from the boards
                  page (Danylo's canvas, 16.11.2026). */}
              {/* Out, Share takes Publish's place in the head: the window with Take it down
                  is here, and the list as the others see it. */}
              {outPublicly && board.publishedId !== null && (
                <li>
                  <Link
                    className="menu__action"
                    to={`/l/${encodeURIComponent(board.publishedId)}`}
                    state={AS_COMMUNITY}
                  >
                    {strings.share.openInCommunity}
                  </Link>
                </li>
              )}
              {outPublicly && (
                <li>
                  <button type="button" className="menu__action" onClick={() => openPublish()}>
                    {strings.share.settings}
                  </button>
                </li>
              )}
              <li className="menu__divider" role="separator" />
              <li>
                <button
                  type="button"
                  className="menu__action menu__action--danger"
                  onClick={() => void toTrash()}
                >
                  {strings.boards.delete}
                </button>
              </li>
            </>
          </Menu>
        </span>
        <span className="list-head__bar" ref={setHeadSlot} />
      </header>
      {isCopy && board.takenFrom !== null && (
        <CopyRankingOffer
          key={JSON.stringify([board.uid, me])}
          board={board}
          sourceId={board.takenFrom}
          repository={repository}
          notify={setNotice}
          afterGame={afterGame}
          onLink={linkChanged}
        />
      )}
      {sentToRankings !== null && (
        <MisfiledRanking
          key={JSON.stringify([board.uid, me, sentToRankings])}
          listId={sentToRankings}
          onFound={() => sayMisfiled(sentToRankings)}
        />
      )}
      {sharing !== null && (
        <BoardShare
          // Opened anew for the link once the list is out.
          key={sharing}
          board={board}
          drawing={view}
          owner={me}
          name={accountName}
          {...(house !== null && { house: houseListId })}
          copy={here.copy}
          fresh={sharing === "fresh"}
          onPublish={publishForItsLink}
          {...(phoneHead &&
            publishKind === "share" && { onShowInRankings: () => publishFromHeader() })}
          notify={setNotice}
          onLink={linkChanged}
          onSignIn={() => void signIn()}
          onClose={() => setSharing(null)}
        />
      )}
      {house !== null && (
        <HouseBar
          board={board}
          latest={latest}
          listId={house.listId}
          base={() => houseRevisionOf(uid, houseStore)}
          send={houseSend}
          onSent={sentToHouse}
          onGone={houseGone}
          onLoaded={houseLoaded}
          // Refused as no staff: once the backend says so again, the board closes.
          onRefused={() => recheckModerator(loadReports)}
        />
      )}

      {panel === "settings" && (
        <BoardSettings
          key={JSON.stringify(["settings", board.uid, me])}
          upload={upload}
          board={board}
          latest={latest}
          keep={keep}
          sections={sections}
          // A house list never goes out under the person's name: it chooses its section here.
          chooseFiling={ownPublishing === null}
          onCategory={(category) => keep(setCategory(latest(), category, now()))}
          // Its cover takes the editor's own credit, as its cards' pictures do.
          house={house !== null}
          topics={topics}
          onDone={closePanel}
          now={now}
        />
      )}
      {publication.compare !== null && ownPublishing !== null && (
        <CompareWindow
          compare={publication.compare}
          board={board}
          busy={publication.busy === "updating"}
          onKeepEditing={publish.keepEditing}
          onReplace={(revision) => {
            void publish.replace(revision).then((out) => {
              if (!out) refused(false);
            });
          }}
        />
      )}
      {panel === "publish" && ownPublishing !== null && (
        <PublishWindow
          // Drawn afresh for whose it is: a sign-in that comes back to Publish starts it again.
          key={JSON.stringify(["publish", board.uid, me, publishStart])}
          board={board}
          latest={latest}
          keep={keep}
          sections={sections}
          proposalHomes={homes}
          onCategory={(category) => keep(setCategory(latest(), category, now()))}
          onProposeSection={openProposal}
          onPublished={onPublished}
          publishing={ownPublishing}
          publication={publication}
          topics={topics}
          onClose={closePanel}
          onRefused={() => refused(true)}
          now={now}
          start={publishStart}
          signInToPublish={signInToPublish}
          upload={upload}
          thoughts={thoughts}
        />
      )}
      {thoughts.asked !== null && <AskThoughts board={board} asked={thoughts.asked} />}
      {panel === "propose" && (
        <SectionEditor
          mode="propose"
          sections={sections}
          name={sectionDraft?.name}
          fileUnder={sectionDraft?.fileUnder ?? board.category ?? undefined}
          waiting={waiting.length}
          send={propose}
          deps={proposeDeps}
          onTooMany={() => {
            setPanel("tooMany");
            // Another tab or device proposed meanwhile: the dialog lists what the backend counted.
            store.invalidate();
            store.refresh(me ?? "guest");
          }}
          onClose={() => openPublish()}
          onDone={(section) => {
            setSectionDraft(null);
            // The list waits in the section proposed, and goes out into it now.
            keep(setCategory(latest(), section.id, now()));
            setNotice({ text: strings.propose.proposed });
            // The new proposal is offered among the sections at once: they are asked for again.
            store.invalidate();
            store.refresh(me ?? "guest");
            openPublish(true);
          }}
        />
      )}
      {panel === "tooMany" && <TooManyDialog waiting={waiting} onClose={() => openPublish()} />}

      {board.displayMode === "FLAT_RANKED" ? (
        <section className="owner" aria-label={strings.owner.title}>
          <div className="ranking__tools">{tools(false)}</div>
          <RankedList
            board={board}
            onMove={(itemUid, tierUid) => {
              const current = latest();
              const to = tierUid ?? poolTier(current)?.uid;
              if (to === undefined) return;
              const next = moveItem(current, itemUid, to, Infinity, now());
              keep(next);
              afterMove(current, next);
            }}
            onRemove={(itemUid) => remove(view.uids.indexOf(itemUid))}
            onRename={renameCard}
            onCredit={creditCard}
            onNote={house === null ? writeNote : undefined}
            seen={thoughts.seen}
          />
        </section>
      ) : (
        <BoardFrameContext.Provider value={frame}>
          <section className="owner" aria-label={strings.owner.title}>
            <RankingBoard
              // The rows are held by index: a tier added, taken away or moved
              // means a fresh board over the same cards, as does Play's result.
              key={`${board.uid}:${arranged}:${tiersKeyOf(board)}`}
              list={view.list}
              igdb={liveItems(board).some(fromIgdb)}
              store={scratch}
              device={localStorageStore}
              undoTo={beforeGame}
              undoToggles
              undoPast={undoPast}
              trayShare={shareInMenu ? undefined : shareButton(true)}
              strip={board.displayMode === "HORIZONTAL_SCROLL"}
              edit={{
                rows: view.rows,
                poolOrder: view.pool,
                save: () => Promise.resolve(),
                cancel: () => undefined,
                owner: {
                  live: true,
                  canSave: false,
                  onChange: onRows,
                  remove,
                  rename: (item: number, title: string) => {
                    const itemUid = view.uids[item];
                    if (itemUid !== undefined) renameCard(itemUid, title);
                  },
                  tools,
                  tiers: tierEditing,
                  pictures: takePictures,
                  fresh: freshAt === -1 ? null : freshAt,
                  suggested: suggested?.(latest, keep),
                  toolsOpen,
                  ...(creditCard === undefined
                    ? {}
                    : {
                        credit: (item: number, given: EditorCredit | null) => {
                          const itemUid = view.uids[item];
                          if (itemUid !== undefined) creditCard(itemUid, given);
                        },
                      }),
                  focus: (item: number, placed: CoverFocus | null) => {
                    const itemUid = view.uids[item];
                    if (itemUid !== undefined) {
                      keep(setPictureFocus(latest(), itemUid, placed, now()));
                    }
                  },
                  ...(house === null
                    ? {
                        notes: {
                          cards: notesOf(board, view.uids),
                          write: writeNote,
                          seen: thoughts.seen,
                        },
                      }
                    : {}),
                },
              }}
            />
          </section>
        </BoardFrameContext.Provider>
      )}
      {opened !== undefined && (
        <TierDialog
          key={opened.key}
          mode="edit"
          tier={opened}
          canRemove={editorTiers.length > 1}
          place={{ index: openedAt, count: editorTiers.length }}
          dispatch={onTier}
          onSave={(tier) => keep(editTier(latest(), opened.key, tier, now()))}
          onClose={() => setOpenTier(null)}
        />
      )}
      {makingTier && (
        <TierDialog
          mode="new"
          tier={newTierOf(board)}
          canRemove={false}
          onSave={(tier) => onTier({ type: "addTier", tier })}
          onClose={() => setMakingTier(false)}
        />
      )}
      {play.view}
      <Snackbar notice={notice} onDone={forget} onBoard />
    </article>
  );
}

/**
 * Whether a phone's head is scrolled into its one row (artboard 38): the
 * buttons over the whole name until the page moves, then back, the name cut
 * short, Publish, Play and the menu in one line. It goes tight past 56 px and
 * opens again only at the top, so the height it gives up cannot bounce it, and
 * a page with too little to scroll keeps it open. While ⋮ is open it stays as
 * it is.
 */
function useTightHead(phone: boolean): boolean {
  const [tight, setTight] = useState(false);
  useEffect(() => {
    if (!phone) return;
    const check = () => {
      // With ⋮ open the head keeps its shape: the menu would move from under the finger.
      if (document.querySelector(".board-page .list-head details[open]") !== null) return;
      const room = document.documentElement.scrollHeight - window.innerHeight;
      setTight((was) => (was ? window.scrollY > 2 : window.scrollY > 56 && room > 160));
    };
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, [phone]);
  return phone && tight;
}

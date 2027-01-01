import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import type { Ranking } from "../api/rank";
import type { PublishedList } from "../api/types";
import { PageTitle } from "../app/pageTitle";
import { useSession } from "../app/session";
import { arrange, poolOf } from "../features/tierboard/arrange";
import { BoardFrameContext, type BoardFrame } from "../features/tierboard/boardFrame";
import type { Dock } from "../features/tierboard/dock";
import { fromIgdb } from "../../functions/src/igdbCredit";
import { RankingBoard, type EditMode } from "../features/tierboard/RankingBoard";
import { ReadOnlyBoard } from "../features/tierboard/ReadOnlyBoard";
import { bylineName } from "../features/community/rankings";
import { useReporting, type ReportSubject } from "../features/community/useReporting";
import { useBoardOnItsWay } from "../features/boards/boardOnItsWay";
import { boards as site } from "../features/boards/owners";
import { editAddress, followHere } from "../features/boards/rankingVersion";
import type { BoardsRepository } from "../features/boards/repository";
import { keptBy, readKept, writeKept } from "../features/ranking/kept";
import { downloadPicture, type Share } from "../features/ranking/share";
import { copyText } from "../lib/copyText";
import {
  embeddedRanking,
  loadRanking,
  rearrangeRanking,
  report,
  reportSubject as sendSubjectReport,
} from "../lib/api";
import { type KeyValueStore, localStorageStore, memoryStore } from "../lib/storage";
import { AuthorsLanguageContext, useSaid } from "../lib/authorsWords";
import { authorsLanguage, listIn, wordsLocale } from "../lib/translated";
import { useResource } from "../lib/useResource";
import { currentLocale, fill, strings } from "../strings";
import { fillNodes } from "../strings/fillNodes";
import {
  clearDraft,
  loadDraft,
  loadPoolOrder,
  saveDraft,
  scopeOf,
} from "../features/tierboard/draft";
import { ResetPoolItem } from "../features/tierboard/ResetPoolItem";
import { Menu } from "../ui/Menu";
import { useBackCloses } from "../ui/useBackCloses";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { Icon } from "../ui/Icon";
import { Skeleton } from "../ui/Skeleton";
import { Snackbar, type SnackbarNotice } from "../ui/Snackbar";
import { ListPageLoading, ListPageTrouble } from "./ListPageStates";
import "./ListPage.css";
import { drawRankingPicture } from "../lib/linkPicture";
import { siteHost } from "../lib/links";
import { shared } from "../lib/usageEvents";
import { TroublePage } from "../ui/TroublePage";

export type Rearrange = (
  code: string,
  rows: readonly (readonly number[])[],
  poolOrder?: readonly number[],
) => Promise<unknown>;

interface RankingPageProps {
  load?: LoadRanking;
  store?: KeyValueStore;
  boards?: Pick<BoardsRepository, "all" | "get">;
  rearrange?: Rearrange;
  share?: Share;
  copy?: (text: string) => Promise<void>;
  reportSubject?: ReportSubject;
}

/** How long "Link copied" stays on the button. */
const COPIED_MS = 2000;

/** How long "Saved" stays on the page. */
export const SAVED_NOTE_MS = 6000;

type View = "visitor" | "author";
type Viewer = "pending" | "owner" | "local" | "visitor";

/** The board only knows lists; a ranking's snapshot is one, frozen at Finish. */
const listOf = (ranking: Ranking): PublishedList => ({
  id: ranking.listId,
  title: ranking.snapshot.title,
  authorUid: "",
  anonymous: ranking.snapshot.editorial === true,
  authorName: ranking.snapshot.authorName,
  authorPhotoUrl: ranking.snapshot.authorPhotoUrl,
  category: ranking.snapshot.category,
  itemCount: ranking.snapshot.items.length,
  coverImageUrl: null,
  previewImages: [],
  tierColors: ranking.snapshot.tiers.map((tier) => tier.colorLight),
  updatedAt: ranking.createdAt,
  takeCount: 0,
  tiers: ranking.snapshot.tiers,
  items: ranking.snapshot.items,
  translations: ranking.snapshot.translations,
  names: ranking.snapshot.names,
  language: ranking.snapshot.language,
});

/**
 * A ranking of a house list in the reader's language, as its list page read
 * a moment before; any other, and one kept before its words were, as kept.
 */
const inReadersLanguage = (ranking: Ranking): Ranking => {
  const written = listOf(ranking);
  const list = listIn(written, wordsLocale(written));
  return {
    ...ranking,
    snapshot: { ...ranking.snapshot, title: list.title, tiers: list.tiers, items: list.items },
  };
};

/** The owner turned the link off: said so, with the way on, since the address will never open again. */
function LinkOff({ listId }: { listId: string | null }) {
  return (
    <>
      <PageTitle title={strings.ranking.offTitle} />
      <TroublePage
        icon="visibility_off"
        title={strings.ranking.offTitle}
        ways={
          listId === null ? (
            <Button variant="filled" href="/">
              {strings.sections.community}
            </Button>
          ) : (
            <>
              <Button variant="filled" href={`/l/${encodeURIComponent(listId)}`}>
                {strings.ranking.offOpen}
              </Button>
              <Button variant="outlined" href="/">
                {strings.list.home}
              </Button>
            </>
          )
        }
      >
        <p>{listId === null ? strings.ranking.offBodyGone : strings.ranking.offBody}</p>
      </TroublePage>
    </>
  );
}

/** The person's own cards on a link are nobody's list: they are reported from here (CONTRACT, 26.12.2026). */
function ReportCards({ code, reportSubject }: { code: string; reportSubject: ReportSubject }) {
  const [notice, setNotice] = useState<SnackbarNotice | null>(null);
  const clear = useCallback(() => setNotice(null), []);
  const reporting = useReporting({ report, reportSubject, notify: setNotice });
  return (
    <>
      <Button
        icon="flag"
        className="list-page__report"
        onClick={() => reporting.startSubject({ target: { kind: "link", code }, name: null })}
      >
        {strings.report.titleRanking}
      </Button>
      {reporting.dialog}
      <Snackbar notice={notice} onDone={clear} />
    </>
  );
}

interface BodyProps {
  ranking: Ranking;
  viewer: Viewer;
  /** One's own ranking, with a version to change it in; "soon" keeps the button's room while that is being learned. */
  canEdit: boolean | "soon";
  editing: boolean;
  onEdit: () => void;
  edit: EditMode;
  store: KeyValueStore;
  /** Where the dock and the menu's hint are kept, beyond this visit. */
  device: KeyValueStore;
  savedNote: boolean;
  share: Share;
  copy: (text: string) => Promise<void>;
  frame: BoardFrame;
  setHeadSlot: (slot: HTMLElement | null) => void;
  reportSubject: ReportSubject;
}

/**
 * The ranking's address, one press from the clipboard: nobody should have to
 * select it. The words change for a moment and the chip keeps its width, so
 * the header does not jump.
 */
function AddressChip({
  code,
  copy,
  onRefused,
}: {
  code: string;
  copy: (text: string) => Promise<void>;
  onRefused: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const chip = useRef<HTMLButtonElement>(null);
  const address = `${siteHost()}/r/${code}`;

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const onCopy = () => {
    const button = chip.current;
    if (button !== null) button.style.minWidth = `${button.offsetWidth}px`;
    void drawRankingPicture(code, currentLocale());
    copy(`https://${address}`).then(
      () => {
        shared("link");
        setCopied(true);
      },
      () => {
        setCopied(false);
        onRefused();
      },
    );
  };
  return (
    <button
      ref={chip}
      type="button"
      className="address-chip"
      title={strings.list.copyLink}
      onClick={onCopy}
    >
      <Icon
        name={copied ? "check" : "link"}
        className={copied ? "address-chip__icon address-chip__icon--done" : "address-chip__icon"}
      />
      {/* An address reads left to right in any language. */}
      <span aria-live="polite" dir={copied ? undefined : "ltr"}>
        {copied ? strings.list.linkCopied : address}
      </span>
    </button>
  );
}

/**
 * The picture, beside the board on a wide screen and under it on a phone.
 * The link is the chip in the header.
 */
function Handout({ ranking, share, mine }: { ranking: Ranking; share: Share; mine: boolean }) {
  const [image, setImage] = useState<"idle" | "busy" | "failed">("idle");
  // Another reader's rows send whoever sees the picture to the list, while it is up, and name
  // nobody: "by" on a picture is the list's author, whose rows these are not (Designer, 01.01.2027).
  const toList = !mine && ranking.listAvailable;
  const address = `${siteHost()}${toList ? `/l/${ranking.listId}` : `/r/${ranking.code}`}`;

  const onDownload = () => {
    setImage("busy");
    const list = listOf(ranking);
    share({
      list: mine ? list : { ...list, authorName: "" },
      rows: ranking.rows,
      address,
      mine,
    }).then(
      () => setImage("idle"),
      () => setImage("failed"),
    );
  };
  return (
    <div className="handout">
      <Button variant="tonal" icon="download" onClick={onDownload} disabled={image === "busy"}>
        {image === "busy" ? strings.rank.downloading : strings.rank.download}
      </Button>
      {image === "failed" && (
        <p className="handout__error" role="alert">
          {strings.rank.downloadFailed}
        </p>
      )}
    </div>
  );
}

function Body({
  ranking,
  viewer,
  canEdit,
  editing,
  onEdit,
  edit,
  store,
  device,
  savedNote,
  share,
  copy,
  frame,
  setHeadSlot,
  reportSubject,
}: BodyProps) {
  const [view, setView] = useState<View>("visitor");
  // The clipboard said no: the link is spelled out, to be copied by hand.
  const [copyRefused, setCopyRefused] = useState(false);
  const [editRound, setEditRound] = useState(0);
  const [hasPlaced, setHasPlaced] = useState(ranking.rows.some((row) => row.length > 0));
  useBackCloses(false, () => undefined);
  const { snapshot } = ranking;
  const igdb = ranking.igdb === true || snapshot.items.some(fromIgdb);
  const said = useSaid();
  const author = arrange(snapshot);
  const pending = viewer === "pending";
  // Drawn with no room kept for Edit: on a phone it then comes under the board, and nothing moves.
  const [late] = useState(pending && canEdit === false);
  const editButton = (className: string) => (
    <Button variant="tonal" icon="edit" onClick={onEdit} className={className}>
      {strings.ranking.edit}
    </Button>
  );
  const mine = viewer === "owner" || viewer === "local";
  const editorial = snapshot.editorial === true;
  const visitorLabel = pending
    ? snapshot.title
    : mine
      ? strings.rank.yours
      : strings.ranking.visitors;
  // The chips use the phone app's words when the ranking is this person's own;
  // somebody else's ranking has three parties, and "Your version" would name the wrong one.
  const visitorChip = mine ? strings.list.viewYours : strings.ranking.visitors;
  // The words of the list's own tab: "Their ranking" beside a visitor's read as the visitor's (27.12.2026).
  const authorName = editorial ? "" : snapshot.authorName.trim();
  const authorChip =
    authorName === ""
      ? strings.list.authorsRankingUnnamed
      : fill(strings.list.authorsRanking, { name: authorName });
  const byline = mine ? strings.ranking.byYou : strings.ranking.byVisitor;
  return (
    <>
      <header className="list-head">
        <PageTitle title={snapshot.title} />
        <div className="list-head__text">
          {/* The title leads to the list while it is up: for whoever made the ranking, the one way back to it. */}
          <h1 className="list-head__title">
            {ranking.listAvailable ? (
              <Link to={`/l/${encodeURIComponent(ranking.listId)}`}>
                <bdi {...said(snapshot.title)}>{snapshot.title}</bdi>
              </Link>
            ) : (
              <bdi {...said(snapshot.title)}>{snapshot.title}</bdi>
            )}
          </h1>
          <p className="list-head__meta">
            {!editorial && (
              <>
                {fillNodes(strings.list.by, {
                  name: <bdi>{bylineName(snapshot.authorName)}</bdi>,
                })}
                {" · "}
              </>
            )}
            {pending ? (
              <Skeleton className="ranking-byline-placeholder" width="8ch" height="0.8em" />
            ) : (
              byline
            )}
            {canEdit === true && (
              <>
                {" · "}
                {strings.ranking.editNote}
              </>
            )}
          </p>
        </div>
        {editing && (
          <Menu label={strings.list.more} button={<Icon name="more_vert" />}>
            <ResetPoolItem
              onReset={
                !hasPlaced
                  ? null
                  : () => {
                      const scope = scopeOf(listOf(ranking));
                      const rows = loadDraft(store, scope) ?? edit.rows;
                      const order = loadPoolOrder(store, scope) ?? ranking.poolOrder;
                      saveDraft(
                        store,
                        scope,
                        rows.map(() => []),
                        undefined,
                        [...poolOf(rows, scope.itemCount, order), ...rows.flat()],
                      );
                      setEditRound((round) => round + 1);
                    }
              }
            />
          </Menu>
        )}
        <AddressChip code={ranking.code} copy={copy} onRefused={() => setCopyRefused(true)} />
        <span className="list-head__bar" ref={setHeadSlot} />
      </header>
      {copyRefused && (
        <p className="list-page__status" role="alert">
          {fillNodes(strings.list.copyFailed, {
            link: <span dir="ltr">{`https://${siteHost()}/r/${ranking.code}`}</span>,
          })}
        </p>
      )}
      {savedNote && (
        <p className="list-page__saved" role="status">
          <Icon name="check_circle" />
          {strings.ranking.saved}
        </p>
      )}
      {editing ? (
        <BoardFrameContext.Provider value={frame}>
          <RankingBoard
            key={`edit-${ranking.code}-${editRound}`}
            onRows={(rows) => setHasPlaced(rows.some((row) => row.length > 0))}
            list={listOf(ranking)}
            igdb={igdb}
            store={store}
            device={device}
            edit={edit}
          />
        </BoardFrameContext.Provider>
      ) : (
        // The board's own grid: the panel stands beside the board from 840 px
        // and its pieces fall into the page's flow below that.
        <div className="ranking ranking--read">
          <div className="ranking__main">
            {/* A template was never arranged by anybody: nothing to say about that. */}
            {!author.known && !editorial && (
              <p className="list-page__status">
                {fill(strings.ranking.noAuthorVersion, { name: snapshot.authorName })}
              </p>
            )}
            {view === "visitor" ? (
              <ReadOnlyBoard
                label={visitorLabel}
                tiers={snapshot.tiers}
                items={snapshot.items}
                rows={ranking.rows}
                pool={poolOf(ranking.rows, snapshot.items.length, ranking.poolOrder)}
                igdb={igdb}
              />
            ) : (
              <ReadOnlyBoard
                label={authorChip}
                tiers={snapshot.tiers}
                items={snapshot.items}
                rows={author.rows}
                pool={author.pool}
                igdb={igdb}
              />
            )}
          </div>
          <div className="ranking__side">
            <Handout ranking={ranking} share={share} mine={mine} />
            {canEdit === true && late && editButton("list-page__edit-under")}
            <div className="list-page__views" role="group" aria-label={strings.list.views}>
              {pending ? (
                <Skeleton width="6rem" height="32px" />
              ) : (
                <Chip selected={view === "visitor"} onClick={() => setView("visitor")}>
                  {visitorChip}
                </Chip>
              )}
              {author.known && (
                <Chip
                  selected={view === "author"}
                  onClick={() => setView("author")}
                  title={authorChip}
                >
                  {/* The name alone is cut, at its own end: in Arabic a Ukrainian one lost its start (QA, Q15). */}
                  {authorName === "" ? (
                    authorChip
                  ) : (
                    <span className="list-page__view-named">
                      {fillNodes(strings.list.authorsRanking, {
                        name: (
                          <span className="list-page__view-room" data-name={authorName}>
                            <span className="list-page__view-name" dir="auto">
                              {authorName}
                            </span>
                          </span>
                        ),
                      })}
                    </span>
                  )}
                </Chip>
              )}
              {canEdit !== false &&
                editButton(
                  canEdit === "soon"
                    ? "list-page__edit list-page__edit--soon"
                    : late
                      ? "list-page__edit list-page__edit--late"
                      : "list-page__edit",
                )}
            </div>
            {/* The invitation is for a visitor: whoever made the ranking has ranked it. */}
            {(!ranking.listAvailable || viewer === "visitor") && (
              <div className="list-page__foot">
                {ranking.listAvailable ? (
                  <>
                    <p className="list-page__invite">{strings.ranking.rankYourself}</p>
                    <Link
                      className="btn btn--filled list-page__rank"
                      to={`/l/${encodeURIComponent(ranking.listId)}`}
                    >
                      <span>{strings.ranking.rankThis}</span>
                    </Link>
                  </>
                ) : (
                  <p className="list-page__invite">{strings.ranking.listGone}</p>
                )}
              </div>
            )}
            {viewer === "visitor" && (ranking.ownCards ?? 0) > 0 && (
              <ReportCards code={ranking.code} reportSubject={reportSubject} />
            )}
          </div>
        </div>
      )}
    </>
  );
}

export type LoadRanking = (code: string, asAccount?: boolean) => Promise<Ranking>;

export function RankingPage(props: RankingPageProps) {
  const { code = "" } = useParams();
  return <OpenRanking key={code} code={code} {...props} />;
}

function OpenRanking({
  code,
  load = loadRanking,
  store = localStorageStore,
  boards = site,
  rearrange = rearrangeRanking,
  share = downloadPicture,
  copy = copyText,
  reportSubject = sendSubjectReport,
}: RankingPageProps & { code: string }) {
  const [params, setParams] = useSearchParams();
  const { account } = useSession();
  const asAccount = account?.kind === "signedIn";
  const reader = asAccount ? account.uid : null;
  // Keep only public data for this visit. Account permissions always come from the current request.
  const [publicBoard] = useState(() => {
    const embedded = embeddedRanking(code);
    return new Map<string, Ranking>(embedded === null ? [] : [[code, embedded]]);
  });
  const loader = useCallback(() => load(code, asAccount), [load, code, asAccount]);
  const { state, retry } = useResource(
    reader === null ? code : JSON.stringify([code, reader]),
    loader,
    asAccount ? undefined : publicBoard,
  );
  // What the owner saved here, until the page is loaded afresh.
  const [rows, setRows] = useState<number[][] | null>(null);
  const [poolOrder, setPoolOrder] = useState<number[] | undefined>();
  // null until the person chooses; before that `?edit` in the address decides.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const navigate = useNavigate();
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const scratch = useMemo(() => memoryStore(), []);
  // The shape the board takes on a wide screen while the owner edits, and the bar's place in the header.
  const [boardDock, setBoardDock] = useState<Dock | null>(null);
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null);
  const frame = useMemo<BoardFrame>(() => ({ headSlot, report: setBoardDock }), [headSlot]);

  const wantsEdit = params.has("edit");
  const ranking = state.status === "ready" ? state.value : publicBoard.get(code);
  const owned = asAccount && state.status === "ready" && state.value.yours === true;
  const asked = owned && (chosen ?? wantsEdit);
  // The version the link was made from is what is edited, when it is there: here, or in the
  // account, whose lists may still be on their way.
  const link = ranking === undefined ? null : { code, listId: ranking.listId };
  const source =
    asked && link !== null && reader !== null ? editAddress(link, reader, store, boards) : null;
  const onItsWay = useBoardOnItsWay(asked && source === null);
  const editing = asked && source === null && !onItsWay;
  const listId = ranking?.listId;
  useEffect(() => {
    if (source === null || reader === null || listId === undefined) return;
    followHere({ code, listId }, reader, store, boards);
    void navigate(source, { replace: wantsEdit });
  }, [source, reader, listId, code, store, boards, navigate, wantsEdit]);
  const leaveEditing = useCallback(() => {
    if (ranking !== undefined) clearDraft(scratch, ranking.listId);
    setChosen(false);
    if (wantsEdit) setParams({}, { replace: true });
  }, [wantsEdit, setParams, ranking, scratch]);

  useEffect(() => {
    if (savedAt === null) return;
    const timer = setTimeout(() => setSavedAt(null), SAVED_NOTE_MS);
    return () => clearTimeout(timer);
  }, [savedAt]);

  const save = useCallback(
    async (next: readonly (readonly number[])[], order?: readonly number[]) => {
      if (order === undefined) await rearrange(code, next);
      else await rearrange(code, next, order);
      // What this browser last sent is not what the link says now.
      const kept = listId === undefined ? null : readKept(store, listId);
      if (kept?.code === code) writeKept(store, listId!, { ...kept, said: undefined });
      setPoolOrder(order === undefined ? undefined : [...order]);
      setRows(next.map((row) => [...row]));
      leaveEditing();
      setSavedAt(Date.now());
    },
    [rearrange, code, leaveEditing, listId, store],
  );

  if (state.status === "error" && state.error.kind === "linkOff")
    return <LinkOff listId={state.error.listId} />;
  if (state.status === "error") {
    return <ListPageTrouble error={state.error} retry={retry} words={strings.ranking} />;
  }
  if (ranking === undefined) return <ListPageLoading note={strings.ranking.opening} rows={2} />;

  const shown = inReadersLanguage(
    rows === null ? ranking : { ...ranking, rows, poolOrder: poolOrder ?? ranking.poolOrder },
  );
  // Finished on this browser, by the person here: not by an account that signed out of it.
  const here = readKept(store, ranking.listId);
  const mine = keptBy(here, reader)?.code === ranking.code;
  const viewer: Viewer =
    account === null || state.status !== "ready"
      ? "pending"
      : owned
        ? "owner"
        : mine
          ? "local"
          : "visitor";
  // Made in this browser with no account: Edit leads to the version it was made from, and is
  // there only while that version is (QA Q11, 27.12.2026).
  const madeFrom =
    viewer === "local"
      ? editAddress({ code, listId: ranking.listId }, reader, store, boards)
      : null;
  const canEdit =
    viewer === "owner" || madeFrom !== null
      ? true
      : viewer === "pending" && here?.code === ranking.code
        ? "soon"
        : false;
  return (
    <AuthorsLanguageContext value={authorsLanguage(shown.snapshot)}>
      <article
        className={
          boardDock === null
            ? "list-page board-frame"
            : `list-page board-frame list-page--${boardDock}`
        }
      >
        <Body
          ranking={shown}
          viewer={viewer}
          canEdit={canEdit}
          editing={editing}
          onEdit={() => (madeFrom === null ? setChosen(true) : void navigate(madeFrom))}
          edit={{
            rows: shown.rows,
            poolOrder: shown.poolOrder,
            save,
            cancel: leaveEditing,
          }}
          store={scratch}
          device={store}
          savedNote={savedAt !== null}
          share={share}
          copy={copy}
          frame={frame}
          setHeadSlot={setHeadSlot}
          reportSubject={reportSubject}
        />
      </article>
    </AuthorsLanguageContext>
  );
}

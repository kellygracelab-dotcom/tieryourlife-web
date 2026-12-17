import { useCallback, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import type { HouseAnswer } from "../../api/admin";
import { errorOf } from "../../api/errors";
import type { PublishRequest } from "../../api/lists";
import type { HouseList } from "../../api/admin";
import { isCategory, type ListSummary, type PublishedList } from "../../api/types";
import {
  loadHouseLists,
  loadListAsWritten,
  publishAsHouse,
  replaceHouseList,
  saveHouseTranslations,
  takeDownHouseList,
} from "../../lib/api";
import { type KeyValueStore, localStorageStore } from "../../lib/storage";
import { useResource } from "../../lib/useResource";
import { useWidthClass } from "../../lib/useWidthClass";
import { formatLocale, fill, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { ConfirmDialog } from "../../ui/ConfirmDialog";
import { Icon } from "../../ui/Icon";
import { ListArt } from "../../ui/ListArt";
import { Menu } from "../../ui/Menu";
import { Snackbar, type SnackbarNotice } from "../../ui/Snackbar";
import { useModal } from "../../ui/useModal";
import {
  afterHouseTranslations,
  boardFromHouseList,
  boardMatchesList,
  houseBoardPath,
  houseRequestOf,
  houseBoardsOf,
  houseRevisionOf,
  hasUnsentEdits,
  markHouseCopy,
  markHouseRevision,
  markHouseSeen,
  NEW_HOUSE_PATH,
  unlinkFromHouse,
  withPublishedPictures,
} from "../boards/houseList";
import { liveItems, type Board } from "../boards/model";
import { publishProblemsOf } from "../boards/publish";
import { houseBoards, type BoardsRepository } from "../boards/repository";
import { boards as site } from "../boards/owners";
import { nextUid, useBoards } from "../boards/useBoards";
import { sectionName, type Section } from "../sections/model";
import { useSections } from "../sections/useSections";
import { HouseTranslations } from "./HouseTranslations";
import { failureText, problemText } from "./houseWords";
import type { Translations } from "../../lib/translated";
import { PaneLoading } from "./PaneLoading";

type Page = { lists: ListSummary[]; nextCursor: string | null };

export interface HouseDeps {
  load: (after: string | null) => Promise<Page>;
  publish: (request: PublishRequest) => Promise<HouseAnswer>;
  replace: (id: string, request: PublishRequest) => Promise<HouseAnswer>;
  takeDown: (id: string) => Promise<void>;
  /** A house list's words in the app's other languages, all at once. */
  saveTranslations: (id: string, translations: Translations) => Promise<void>;
  /** The boards of whoever is here, owner or moderator, read the way Your lists reads them. */
  repository: BoardsRepository;
  /** The boards this device edits for the house: apart from one's own, never synced. */
  houseRepository: BoardsRepository;
  /** A house list in full, for Edit to make a board of. */
  loadList: (id: string) => Promise<PublishedList>;
  /** Where this device remembers which of its boards are the house's. */
  links: KeyValueStore;
  now: () => number;
}

const houseDeps: HouseDeps = {
  load: loadHouseLists,
  publish: publishAsHouse,
  replace: replaceHouseList,
  takeDown: takeDownHouseList,
  saveTranslations: saveHouseTranslations,
  repository: site,
  houseRepository: houseBoards,
  // The words as written: Edit is where they are changed, in no reader's language.
  loadList: loadListAsWritten,
  links: localStorageStore,
  now: Date.now,
};

/** What the picker was opened for: a new house list, or a new snapshot of one. */
type Picking = { kind: "publish" } | { kind: "replace"; list: ListSummary };

const hrefOf = (id: string) => `/l/${encodeURIComponent(id)}`;

const dayOf = (millis: number) =>
  new Intl.DateTimeFormat(formatLocale(), { day: "numeric", month: "short" }).format(millis);

/** Where a list is filed, as far as this page knows: its section, and its topic when it has one. */
function placeOf(list: ListSummary, sections: readonly Section[]): string[] {
  const known = isCategory(list.category) || sections.some((one) => one.id === list.category);
  return [
    ...(known ? [sectionName(list.category, sections)] : []),
    ...(list.topicName ? [list.topicName] : []),
  ];
}

function HouseRow({
  list,
  sections,
  narrow,
  opening,
  onEdit,
  onReplace,
  onTranslate,
  onTakeDown,
}: {
  list: ListSummary;
  sections: readonly Section[];
  narrow: boolean;
  /** Edit is under way, for this list or another: it waits for the list to come. */
  opening: boolean;
  onEdit: () => void;
  onReplace: () => void;
  onTranslate: () => void;
  onTakeDown: () => void;
}) {
  const href = hrefOf(list.id);
  return (
    <li className="admin-list">
      <span className="house-list__art" aria-hidden="true">
        <ListArt
          cover={list.coverImageUrl}
          focus={list.coverFocus}
          previews={list.previewImages}
          previewFocus={list.previewFocus}
          collage={list.collageUrl ?? null}
          tierColors={list.tierColors}
        />
      </span>
      <span className="admin-list__text">
        <span className="admin-list__title">{list.title}</span>
        <span className="admin-list__meta">
          {[
            ...(typeof (list as HouseList).houseShelf === "number"
              ? [fill(strings.admin.community.shelf, { n: (list as HouseList).houseShelf ?? 0 })]
              : []),
            ...placeOf(list, sections),
            dayOf(list.updatedAt),
          ].join(" · ")}
        </span>
      </span>
      {narrow ? (
        <Menu
          label={fill(strings.admin.listActions, { title: list.title })}
          button={<Icon name="more_vert" />}
        >
          <li>
            <a className="menu__action" href={href} target="_blank" rel="noopener">
              {strings.admin.open}
            </a>
          </li>
          <li>
            <button type="button" className="menu__action" disabled={opening} onClick={onEdit}>
              {strings.admin.edit}
            </button>
          </li>
          <li>
            <button type="button" className="menu__action" onClick={onReplace}>
              {strings.admin.replaceFromBoard}
            </button>
          </li>
          <li>
            <button type="button" className="menu__action" onClick={onTranslate}>
              {strings.admin.houseWords}
            </button>
          </li>
          <li>
            <button type="button" className="menu__action" onClick={onTakeDown}>
              {strings.admin.takeDown}
            </button>
          </li>
        </Menu>
      ) : (
        <span className="admin-list__actions">
          <Button href={href} external>
            {strings.admin.open}
          </Button>
          <Button onClick={onEdit} disabled={opening}>
            {strings.admin.edit}
          </Button>
          <Button onClick={onReplace}>{strings.admin.replaceFromBoard}</Button>
          <Button onClick={onTranslate}>{strings.admin.houseWords}</Button>
          <Button onClick={onTakeDown}>{strings.admin.takeDown}</Button>
        </span>
      )}
    </li>
  );
}

/**
 * One's own boards to send out as the house, the latest edited first. A
 * board that could not be published says why and cannot be picked, in the
 * same words its settings use.
 */
function BoardPicker({
  picking,
  boards,
  narrow,
  busy,
  failure,
  onPick,
  onClose,
}: {
  picking: Picking;
  boards: readonly Board[];
  narrow: boolean;
  busy: boolean;
  failure: string | null;
  onPick: (board: Board) => void;
  onClose: () => void;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const close = () => {
    if (!busy) onClose();
  };
  useModal(box, close);
  const replacing = picking.kind === "replace";

  return createPortal(
    // The sheet from the bottom on a narrow screen is Move's, the same shape for the same job.
    <div className={narrow ? "scrim move-dialog__scrim--sheet" : "scrim"} onClick={close}>
      <div
        ref={box}
        className={narrow ? "dialog house-dialog move-dialog--sheet" : "dialog house-dialog"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={`${id}-title`} className="dialog__title">
          {replacing
            ? fill(strings.admin.houseReplacePick, { title: picking.list.title })
            : strings.admin.housePick}
        </h2>
        <p className="house-dialog__note">
          {replacing ? strings.admin.houseReplaceNote : strings.admin.housePickNote}
        </p>
        {boards.length === 0 ? (
          <p className="house-dialog__note">{strings.admin.noBoards}</p>
        ) : (
          <ul className="house-pick">
            {boards.map((board) => {
              const problems = publishProblemsOf(board);
              return (
                <li key={board.uid}>
                  <button
                    type="button"
                    className="house-pick__board"
                    disabled={busy || problems.length > 0}
                    onClick={() => onPick(board)}
                  >
                    <span className="house-pick__name">
                      {board.title || strings.boards.untitled}
                    </span>
                    <span className="house-pick__meta">
                      {plural(strings.boards.cards, liveItems(board).length)}
                    </span>
                    {problems.length > 0 && (
                      <span className="house-pick__problem">
                        {problems.map(problemText).join(" ")}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {busy && (
          <p className="house-dialog__note" role="status">
            {replacing ? strings.admin.houseReplacing : strings.new.publishing}
          </p>
        )}
        {failure !== null && (
          <p className="admin__bar house-dialog__trouble" role="alert">
            {failure}
          </p>
        )}
        <div className="dialog__actions">
          <Button onClick={close} disabled={busy}>
            {strings.admin.cancel}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Edit on a list that changed elsewhere while this device holds edits it has
 * not sent: the list as it stands drops them, so the admin chooses. Escape
 * and a click outside choose nothing.
 */
function StaleDialog({
  title,
  onFresh,
  onDraft,
  onCancel,
}: {
  title: string;
  onFresh: () => void;
  onDraft: () => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useModal(box, onCancel);
  return createPortal(
    <div className="scrim" onClick={onCancel}>
      <div
        ref={box}
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="house-stale-title"
        aria-describedby="house-stale-body"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="house-stale-title" className="dialog__title">
          {fill(strings.admin.houseStaleTitle, { title })}
        </h2>
        <p id="house-stale-body" className="dialog__body">
          {strings.admin.houseStaleBody}
        </p>
        <div className="dialog__actions">
          <Button onClick={onCancel}>{strings.admin.cancel}</Button>
          <Button onClick={onDraft}>{strings.admin.houseStaleDraft}</Button>
          <Button variant="danger" onClick={onFresh}>
            {strings.admin.houseStaleFresh}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Lists the house publishes: no name, no face and no account behind them,
 * an ordinary anonymous list to everybody who opens one. The owner or a
 * moderator sends one of their own boards out as the house, or sends one
 * again over a house list, and the board itself stays a private board:
 * nothing about its own published state changes. New house list and Edit
 * open the board editor for the house instead: a fresh board, or a copy of
 * the list tied to it, which goes out from there as the house and only so.
 */
export function HousePane({ deps = houseDeps }: { deps?: HouseDeps }) {
  const navigate = useNavigate();
  const narrow = useWidthClass() !== "expanded";
  // Each publish or replace reads the lists again from the top, where it now stands.
  const [round, setRound] = useState(0);
  const first = useCallback(() => deps.load(null), [deps]);
  const { state, retry } = useResource(`house:${round}`, first);
  const [more, setMore] = useState<{ round: number; page: Page } | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [picking, setPicking] = useState<Picking | null>(null);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [asking, setAsking] = useState<ListSummary | null>(null);
  const [translating, setTranslating] = useState<ListSummary | null>(null);
  const [takingDown, setTakingDown] = useState(false);
  const [takeDownFailed, setTakeDownFailed] = useState(false);
  const [opening, setOpening] = useState(false);
  const [stale, setStale] = useState<{ full: PublishedList; board: Board } | null>(null);
  const [notice, setNotice] = useState<SnackbarNotice | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);
  const { sections } = useSections();
  const own = [...useBoards(deps.repository)]
    .filter((board) => board.deletedAt === null)
    .sort((a, b) => b.editedAt - a.editedAt);

  const page = state.status === "ready" ? state.value : null;
  const extra = more !== null && more.round === round ? more.page : null;
  const lists = [...(page?.lists ?? []), ...(extra?.lists ?? [])].filter(
    (list) => !gone.has(list.id),
  );
  const next = extra !== null ? extra.nextCursor : (page?.nextCursor ?? null);

  const again = () => {
    setMore(null);
    setMoreFailed(false);
    setRound((n) => n + 1);
  };

  const showMore = (cursor: string) => {
    setMoreFailed(false);
    deps.load(cursor).then(
      (answer) =>
        setMore({
          round,
          page: {
            lists: [...(extra?.lists ?? []), ...answer.lists],
            nextCursor: answer.nextCursor,
          },
        }),
      (reason: unknown) => {
        // The list the page ended at went: the lists start again from the top.
        if (errorOf(reason).kind === "cursorGone") again();
        else setMoreFailed(true);
      },
    );
  };

  const open = (what: Picking) => {
    setFailure(null);
    setPicking(what);
  };

  // The request is the board's own publish, sent to the house's address; the
  // board is only read, never saved, so it stays private and unpublished.
  const pick = (board: Board) => {
    if (picking === null) return;
    const what = picking;
    const request = houseRequestOf(board, what.kind === "replace" ? what.list.id : null);
    if (request === null) return;
    setSending(true);
    setFailure(null);
    const sent =
      what.kind === "publish" ? deps.publish(request) : deps.replace(what.list.id, request);
    sent.then(
      (answer) => {
        setSending(false);
        setPicking(null);
        again();
        setNotice({
          text:
            what.kind === "publish" ? strings.admin.housePublished : strings.admin.houseReplaced,
          action: {
            text: strings.admin.open,
            onClick: () => void navigate(hrefOf(answer.id)),
          },
        });
      },
      (reason: unknown) => {
        setSending(false);
        const error = errorOf(reason);
        // A list taken down elsewhere leaves this page too.
        if (what.kind === "replace" && error.kind === "notFound") {
          setGone((before) => new Set([...before, what.list.id]));
        }
        setFailure(failureText(error, what.kind));
      },
    );
  };

  // Edit: the list as it stands now becomes a board kept for the house on this
  // device, tied to it, and the editor opens on it. It is nobody's own and
  // never reaches the account. The list is always read first: a board this
  // device already edits for it opens instead only while it stands on the
  // revision the list still has, since a second copy would be a stale one
  // the next edits went to. Once the list moved on (another admin, a script
  // that filled it out, a fix made on the server), the board is the stale
  // one, and Update would put the old list back over the new, so it goes
  // and the list as it stands comes in its place. Edits this device has not
  // sent yet are not dropped unasked.
  const edit = (list: ListSummary) => {
    const editing =
      houseBoardsOf(list.id, deps.links)
        .map((uid) => deps.houseRepository.get(uid))
        .find((board) => board !== null && board.deletedAt === null) ?? null;
    setOpening(true);
    deps.loadList(list.id).then(
      (full) => {
        if (editing !== null) {
          if (boardMatchesList(editing, full, deps.links)) {
            // A draft from before the fix still names the editor's own photos,
            // which the backend has swept since: the list's copies stand in.
            const mended = withPublishedPictures(editing, full);
            if (mended !== editing) deps.houseRepository.save(mended);
            markHouseSeen(editing.uid, full.updatedAt, deps.links);
            void navigate(houseBoardPath(editing.uid, list.id));
            return;
          }
          if (hasUnsentEdits(editing, deps.links)) {
            setOpening(false);
            setStale({ full, board: editing });
            return;
          }
        }
        openAsItStands(full, editing);
      },
      (reason: unknown) => {
        setOpening(false);
        // A list taken down elsewhere leaves this page too.
        if (errorOf(reason).kind === "notFound") {
          setGone((before) => new Set([...before, list.id]));
        }
        setNotice({ text: strings.admin.houseOpenFailed });
      },
    );
  };

  const openAsItStands = (full: PublishedList, old: Board | null) => {
    if (old !== null) {
      deps.houseRepository.remove(old.uid);
      unlinkFromHouse(old.uid, deps.links);
    }
    const board = boardFromHouseList(full, deps.now(), nextUid);
    deps.houseRepository.save(board);
    markHouseCopy(board, full, deps.links);
    void navigate(houseBoardPath(board.uid, full.id));
  };

  // The draft kept by choice stands on an older list: its Update is refused,
  // and says so, rather than putting that list back. One whose revision this
  // device never had is told so here, since the backend could not tell.
  const openDraft = (full: PublishedList, draft: Board) => {
    if (full.revision !== undefined && houseRevisionOf(draft.uid, deps.links) === null) {
      markHouseRevision(draft.uid, "behind", deps.links);
    }
    void navigate(houseBoardPath(draft.uid, full.id));
  };

  const takeDown = (list: ListSummary) => {
    setTakingDown(true);
    setTakeDownFailed(false);
    deps.takeDown(list.id).then(
      () => {
        setTakingDown(false);
        setAsking(null);
        setGone((before) => new Set([...before, list.id]));
        setNotice({ text: fill(strings.admin.takenDown, { title: list.title }) });
      },
      () => {
        setTakingDown(false);
        setTakeDownFailed(true);
      },
    );
  };

  return (
    <section className="admin-pane" aria-labelledby="admin-house">
      <header className="admin-pane__head">
        <h2 id="admin-house" className="admin-pane__title">
          {strings.admin.house}
        </h2>
        <p className="admin-pane__count">{strings.admin.houseBody}</p>
        <span className="house-pane__actions">
          <Button variant="tonal" icon="publish" onClick={() => open({ kind: "publish" })}>
            {strings.admin.publishBoard}
          </Button>
          <Button variant="filled" icon="add" onClick={() => void navigate(NEW_HOUSE_PATH)}>
            {strings.admin.newHouseList}
          </Button>
        </span>
      </header>
      <p className="admin-pane__note">{strings.admin.houseHowTo}</p>

      {state.status === "loading" ? (
        <PaneLoading />
      ) : state.status === "error" ? (
        <div className="admin__trouble" role="alert">
          <p>{strings.admin.failed}</p>
          <Button variant="tonal" icon="refresh" onClick={retry}>
            {strings.feed.tryAgain}
          </Button>
        </div>
      ) : lists.length === 0 && next === null ? (
        <div className="admin__empty">
          <Icon name="public" className="admin__empty-icon" />
          <p className="admin__empty-title">{strings.admin.houseNone}</p>
        </div>
      ) : (
        <ul className="admin-lists__rows">
          {lists.map((list) => (
            <HouseRow
              key={list.id}
              list={list}
              sections={sections}
              narrow={narrow}
              opening={opening}
              onEdit={() => edit(list)}
              onReplace={() => open({ kind: "replace", list })}
              onTranslate={() => setTranslating(list)}
              onTakeDown={() => {
                setTakeDownFailed(false);
                setAsking(list);
              }}
            />
          ))}
        </ul>
      )}
      {moreFailed && (
        <p className="admin__bar" role="alert">
          {strings.admin.failed}
        </p>
      )}
      {state.status === "ready" && next !== null && (
        <Button onClick={() => showMore(next)}>{strings.admin.more}</Button>
      )}

      {picking !== null && (
        <BoardPicker
          picking={picking}
          boards={own}
          narrow={narrow}
          busy={sending}
          failure={failure}
          onPick={pick}
          onClose={() => setPicking(null)}
        />
      )}
      {asking !== null && (
        <ConfirmDialog
          title={fill(strings.admin.takeDownAsk, { title: asking.title })}
          body={<p>{strings.admin.takeDownBody}</p>}
          confirmLabel={strings.admin.takeDown}
          busyLabel={strings.admin.takingDown}
          cancelLabel={strings.admin.cancel}
          busy={takingDown}
          narrow={narrow}
          trouble={
            takeDownFailed ? (
              <p className="admin__bar" role="alert">
                {strings.admin.actionFailed}
              </p>
            ) : undefined
          }
          onConfirm={() => takeDown(asking)}
          onCancel={() => setAsking(null)}
        />
      )}
      {stale !== null && (
        <StaleDialog
          title={stale.full.title}
          onCancel={() => setStale(null)}
          onDraft={() => openDraft(stale.full, stale.board)}
          onFresh={() => {
            setStale(null);
            openAsItStands(stale.full, stale.board);
          }}
        />
      )}
      {translating !== null && (
        <HouseTranslations
          list={translating}
          narrow={narrow}
          load={deps.loadList}
          save={deps.saveTranslations}
          onSaved={() => {
            // The words moved the list's revision on: a board kept here for it follows.
            void afterHouseTranslations(translating.id, deps.loadList, deps.links);
            setTranslating(null);
            setNotice({ text: strings.admin.houseWordsSaved });
          }}
          onClose={() => setTranslating(null)}
        />
      )}
      <Snackbar notice={notice} onDone={clearNotice} />
    </section>
  );
}

import { copyText } from "../lib/copyText";
import { isInAppBrowser } from "../lib/inAppBrowser";
import { copyByHand } from "../ui/copyByHand";
import { InAppNote } from "../ui/InAppNote";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { errorOf, type ApiError } from "../api/errors";
import { creditAsAttribution } from "../api/pictureAttribution";
import { givenAuthorName, type PublishedList } from "../api/types";
import { PinToTopItem } from "../features/admin/PinToTopItem";
import { boards as site } from "../features/boards/owners";
import type { BoardsRepository } from "../features/boards/repository";
import { boardOfList } from "../features/boards/ownList";
import { forgetPublished } from "../features/boards/takeDown";
import { useBoards } from "../features/boards/useBoards";
import { type SaveToMine } from "../features/boards/useSaveToMine";
import { useHidden } from "../features/community/useHidden";
import { useReporting } from "../features/community/useReporting";
import { report as sendReport, unpublish as unpublishList } from "../lib/api";
import { isEditorial } from "../lib/editorial";
import { fill, formatCount, strings } from "../strings";
import { ShareRanking, type OwnRanking, type RankingLink } from "../features/ranking/ShareRanking";
import { Button } from "../ui/Button";
import { AboutPicture } from "../features/tierboard/AboutPicture";
import { CardNamesItem } from "../features/boards/ViewButton";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Icon } from "../ui/Icon";
import { Menu } from "../ui/Menu";
import type { SnackbarNotice } from "../ui/Snackbar";
import { useLeave } from "../ui/useLeave";
import "../features/community/report.css";
import "./ListPage.css";
import { drawLinkPicture } from "../lib/linkPicture";
import { siteOrigin } from "../lib/links";
import { shared } from "../lib/usageEvents";
import { takeShareAgain } from "../lib/shareAgain";

export type Report = typeof sendReport;
export type Unpublish = typeof unpublishList;

type Notify = (notice: SnackbarNotice) => void;

/** Only a list in the feed may go on its top: the owner's "Pin to feed top" waits until it is. */
const inFeed = (list: PublishedList): boolean =>
  list.underReview !== true && list.awaitingApproval !== true;

/** The list's address, and the two ways to hand it to someone. */
function useListLink(list: PublishedList) {
  const link = `${siteOrigin()}/l/${encodeURIComponent(list.id)}`;
  // On the clipboard: the link handed on.
  const copy = (): Promise<void> => {
    void drawLinkPicture(link);
    return copyText(link).then(() => shared("link"));
  };
  const refused = (): SnackbarNotice => copyByHand(link);
  // The phone's own share sheet, where there is one; closing it is not a failure.
  const canShare = typeof navigator.share === "function";
  const share = () => {
    void drawLinkPicture(link);
    void navigator.share({ title: list.title, url: link }).then(
      () => shared("link"),
      () => undefined,
    );
  };
  return { link, copy, refused, canShare, share };
}

/**
 * Share beside Play and Save (25.11.2026): the device's own share sheet where
 * there is one, the link on the clipboard where there is not. On a computer it
 * is the only link button in the head: the Copy link chip beside it did the
 * same (Designer, 25.11). With one's own ranking on the board it opens a
 * window instead, the ranking's picture first and the link under it (UX
 * review of 23.12, item 2): the link to that ranking, its picture, and the
 * list's own link under them.
 */
export function ShareButton({
  list,
  notify,
  ranking = null,
  inTray = false,
}: {
  list: PublishedList;
  notify: Notify;
  /** One's own arrangement, while it is what the board shows, and the link to it. */
  ranking?: (OwnRanking & { link: RankingLink }) | null;
  /** The same Share in a phone's folded tray, there while the head's is out of sight. */
  inTray?: boolean;
}) {
  const { link, copy, refused, canShare, share } = useListLink(list);
  // As it stood at the press: the window's picture does not change under it.
  const [sharing, setSharing] = useState<{
    ranking: OwnRanking & { link: RankingLink };
    button: HTMLElement;
  } | null>(null);
  // Loaded again for the browser's check on a press in this window: it opens by itself.
  const head = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (inTray || ranking === null || !takeShareAgain(list.id) || head.current === null) return;
    setSharing({ ranking, button: head.current });
  }, [inTray, ranking, list.id]);
  const copyLink = () => {
    copy().then(
      () => notify({ text: strings.list.linkCopied }),
      () => notify(refused()),
    );
  };
  return (
    <>
      <button
        ref={head}
        type="button"
        {...(inTray
          ? { className: "btn btn--text tray-line__icon" }
          : { className: "btn btn--outlined list-head__share", "data-share": true })}
        aria-label={strings.list.share}
        title={strings.list.share}
        {...(ranking !== null && { "aria-haspopup": "dialog", "aria-expanded": sharing !== null })}
        onClick={(event) => {
          if (ranking !== null) {
            // Safari focuses no button it presses, and the window hands the focus back to it.
            event.currentTarget.focus();
            setSharing({ ranking, button: event.currentTarget });
          } else if (canShare) share();
          else copyLink();
        }}
      >
        <Icon name="share" />
      </button>
      {sharing !== null && (
        <ShareRanking
          ranking={sharing.ranking}
          link={sharing.ranking.link}
          address={link}
          anchor={sharing.button}
          onCopyLink={copyLink}
          onSaid={(text) => notify({ text })}
          onClose={() => setSharing(null)}
        />
      )}
    </>
  );
}

/** The cards taken off one's own version, all of them back at once. */
export interface RestoreRemoved {
  count: number;
  run: () => void;
}

interface VersionWays {
  startFromScratch: (() => void) | null;
  backToAuthors: BackToAuthors | null;
  restoreRemoved: RestoreRemoved | null;
}

/**
 * Two ways over one's own version, each at once and taken back by the
 * snackbar's Undo: every card back in the deck, or the author's arrangement
 * in its place (Danylo and Android, 25.11.2026). Each is offered only when it
 * has something to do.
 */
export interface BackToAuthors {
  label: string;
  run: () => void;
}

function VersionItems({ startFromScratch, backToAuthors, restoreRemoved }: VersionWays) {
  return (
    <>
      {restoreRemoved !== null && (
        <li>
          <button type="button" className="menu__action" onClick={restoreRemoved.run}>
            {fill(strings.list.restoreRemoved, { n: formatCount(restoreRemoved.count) })}
          </button>
        </li>
      )}
      {startFromScratch !== null && (
        <li>
          <button type="button" className="menu__action" onClick={startFromScratch}>
            {strings.list.startFromScratch}
          </button>
        </li>
      )}
      {backToAuthors !== null && (
        <li>
          <button type="button" className="menu__action" onClick={backToAuthors.run}>
            {backToAuthors.label}
          </button>
        </li>
      )}
    </>
  );
}

/**
 * Copy link, which the head's Share does too when there is no share sheet, and the device's own sheet
 * where there is one: the web's way to hand a list on, which the app's
 * menu has no need of.
 */
function LinkItems({
  list,
  notify,
  ranked = false,
}: {
  list: PublishedList;
  notify: Notify;
  /** One's own ranking is on the board: the head's Share hands that on, and these say they are the list's. */
  ranked?: boolean;
}) {
  const { copy, refused, canShare, share } = useListLink(list);
  return (
    <>
      <li>
        <button
          type="button"
          className="menu__action"
          onClick={() => {
            copy().then(
              () => notify({ text: strings.list.linkCopied }),
              () => notify(refused()),
            );
          }}
        >
          {ranked ? strings.share.listLink : strings.list.copyLink}
        </button>
      </li>
      {canShare && !ranked && (
        <li>
          <button type="button" className="menu__action" onClick={share}>
            {strings.list.share}
          </button>
        </li>
      )}
    </>
  );
}

/**
 * About the cover picture: a house list's editor credits its cover, and the
 * credit is read here, as a card's is in About the picture. Offered only when
 * there is one.
 */
function CoverAboutItem({ list, onOpen }: { list: PublishedList; onOpen: () => void }) {
  if (list.coverAttribution === undefined || list.coverImageUrl === null) return null;
  return (
    <li>
      <button type="button" className="menu__action" aria-haspopup="dialog" onClick={onOpen}>
        {strings.credit.coverAbout}
      </button>
    </li>
  );
}

function CoverAbout({ list, onClose }: { list: PublishedList; onClose: () => void }) {
  if (list.coverAttribution === undefined) return null;
  return (
    <AboutPicture
      name={fill(strings.credit.coverOf, { name: list.title })}
      attribution={list.coverCatalogue ?? creditAsAttribution(list.coverAttribution)}
      imageUrl={list.coverImageUrl}
      onClose={onClose}
    />
  );
}

/**
 * Who else ranked the list, as the app's menu has it: "Rankings · N", the one
 * place the number is said (Danylo, 01.11.2026), opening the sheet of them.
 */
export interface RankingsEntry {
  count: number;
  open: () => void;
}

function RankingsItem({ rankings }: { rankings: RankingsEntry | null }) {
  if (rankings === null) return null;
  return (
    <li>
      <button type="button" className="menu__action" aria-haspopup="dialog" onClick={rankings.open}>
        {`${strings.rankings.title} · ${formatCount(rankings.count)}`}
      </button>
    </li>
  );
}

/**
 * One's own arrangement among the list's public rankings, Show in Rankings
 * as the offer after a game says it: in the menu once Mine is arranged, to a
 * guest as a way to sign in first. Once it is out there it is Update in
 * Rankings, which sends Mine as it is now, beside Remove from Rankings,
 * asked as the sheet's Withdraw is (Coordinator, 14.11.2026).
 */
export interface ShowMineEntry {
  signedIn: boolean;
  busy: boolean;
  show: () => void;
  /** Mine is among the list's rankings: how to take it out. */
  remove: (() => void) | null;
}

function ShowMineItem({ showMine }: { showMine: ShowMineEntry | null }) {
  const [asking, setAsking] = useState(false);
  if (showMine === null) return null;
  const { remove } = showMine;
  return (
    <>
      <li>
        <button
          type="button"
          className="menu__action"
          disabled={showMine.busy || (!showMine.signedIn && isInAppBrowser(navigator.userAgent))}
          onClick={showMine.show}
        >
          {!showMine.signedIn
            ? strings.rankings.progressSignIn
            : remove === null
              ? strings.rankings.progressShare
              : strings.rankings.updateInRankings}
        </button>
        {!showMine.signedIn && <InAppNote />}
      </li>
      {remove !== null && (
        <li>
          <button
            type="button"
            className="menu__action"
            aria-haspopup="dialog"
            disabled={showMine.busy}
            onClick={() => setAsking(true)}
          >
            {strings.rankings.removeFromRankings}
          </button>
          {asking && (
            <ConfirmDialog
              title={strings.rankings.withdrawTitle}
              body={strings.rankings.withdrawBody}
              confirmLabel={strings.rankings.withdraw}
              cancelLabel={strings.rankings.cancel}
              onCancel={() => setAsking(false)}
              onConfirm={() => {
                setAsking(false);
                remove();
              }}
            />
          )}
        </li>
      )}
    </>
  );
}

/**
 * What a visitor can do about a list besides ranking it, in the app's order:
 * see who made it, pass it on, keep it out of sight, complain. A guest
 * reports too, with no sign-in; hiding is this device's business alone.
 * Either takes the list out of sight, and the page goes back to where it was
 * opened from, as the app's screen closes. Hiding everything from the author
 * lives on their page and in the report's receipt, as in the app.
 */
function VisitorMenu({
  list,
  report,
  notify,
  saving,
  rankings,
  showMine,
  startFromScratch,
  backToAuthors,
  restoreRemoved,
  ranked,
}: VersionWays & {
  list: PublishedList;
  report: Report;
  notify: Notify;
  saving: SaveButton;
  rankings: RankingsEntry | null;
  showMine: ShowMineEntry | null;
  ranked: boolean;
}) {
  const { hideList } = useHidden();
  const leave = useLeave();
  // An editorial list has no author to show, and a snapshot without the uid no page to show them on.
  const author = isEditorial(list) || list.authorUid === "" ? null : list;

  const hideNow = () => {
    hideList({ id: list.id, title: list.title });
    leave();
  };
  const reporting = useReporting({ report, notify, onDone: leave });
  const [coverAbout, setCoverAbout] = useState(false);

  return (
    <>
      <Menu label={strings.list.more} button={<Icon name="more_vert" />}>
        <>
          <RankingsItem rankings={rankings} />
          <ShowMineItem showMine={showMine} />
          <VersionItems
            startFromScratch={startFromScratch}
            backToAuthors={backToAuthors}
            restoreRemoved={restoreRemoved}
          />
          <CardNamesItem plain />
          {author !== null && (
            <li>
              <Link
                to={`/u/${encodeURIComponent(author.authorUid)}`}
                state={{
                  author: { name: givenAuthorName(author), photoUrl: author.authorPhotoUrl },
                }}
              >
                {fill(strings.list.viewAuthor, {
                  name: givenAuthorName(author).trim() || strings.profile.someone,
                })}
              </Link>
            </li>
          )}
          <LinkItems list={list} notify={notify} ranked={ranked} />
          <CoverAboutItem list={list} onOpen={() => setCoverAbout(true)} />
          {inFeed(list) && <PinToTopItem listId={list.id} notify={notify} />}
          {/* The head's own Save button, where a phone's head has no room for it. */}
          {saving.visible && (
            <li className="list-menu__narrow">
              <button type="button" className="menu__action" onClick={saving.start}>
                {saving.label}
              </button>
            </li>
          )}
          <li>
            <button type="button" className="menu__action" onClick={hideNow}>
              {strings.list.hide}
            </button>
          </li>
          <li className="menu__divider" role="separator" />
          <li>
            <button
              type="button"
              className="menu__action menu__action--danger"
              onClick={() => reporting.start(list)}
            >
              {strings.list.report}
            </button>
          </li>
          {/* The footer waits while the pool is docked, so the privacy policy ends the menu instead. */}
          <li>
            <a className="menu__action" href="/privacy.html">
              {strings.footer.privacy}
            </a>
          </li>
        </>
      </Menu>
      {reporting.dialog}
      {coverAbout && <CoverAbout list={list} onClose={() => setCoverAbout(false)} />}
    </>
  );
}

/**
 * The one Save, in the app's words for what it does (Coordinator 22.12,
 * Codex 4; Android's table): Save a copy, Save my version once one's own
 * differs, Open saved copy once one's lists hold it, Update saved copy once
 * one's own differs from it. Filled while one's unsaved version is on the
 * board; as wide as the longer of its pair, so Share beside it stays put at
 * the first change; "On this device" under it for a guest. The bookmark
 * stands only before there is a copy, as in the app.
 */
export interface SaveButton extends SaveToMine {
  label: string;
  /** The other label of the pair, whose room the button keeps. */
  room: string;
  /** One's lists hold a copy of this list already. */
  hasCopy: boolean;
  primary: boolean;
  /** False while there is nothing to keep yet (the app's nothingToSaveYet). */
  visible: boolean;
  /** A guest's copy stays in this browser. */
  onDevice: boolean;
}

function SaveListButton({ saving }: { saving: SaveButton }) {
  if (!saving.visible) return null;
  return (
    <Button
      variant={saving.primary ? "filled" : "tonal"}
      {...(!saving.hasCopy && { icon: "bookmark" as const })}
      className={saving.primary ? "list-head__save list-head__save--primary" : "list-head__save"}
      onClick={saving.start}
    >
      <span className="save-label">
        <span className="save-label__words">{saving.label}</span>
        <span className="save-label__words save-label__room" aria-hidden="true">
          {saving.room}
        </span>
        {saving.onDevice && <span className="save-label__where">{strings.list.onDevice}</span>}
      </span>
    </Button>
  );
}

/**
 * A visitor's head: Save as a button beside Share, the menu with the rest. One saving flow serves the button and the
 * menu's copy of it.
 */
export function VisitorTools({
  list,
  report,
  notify,
  saving,
  rankings = null,
  showMine = null,
  startFromScratch = null,
  backToAuthors = null,
  restoreRemoved = null,
  ranking = null,
}: {
  list: PublishedList;
  report: Report;
  notify: Notify;
  saving: SaveButton;
  rankings?: RankingsEntry | null;
  /** Mine among the list's rankings, once there is a Mine to show. */
  showMine?: ShowMineEntry | null;
  startFromScratch?: (() => void) | null;
  backToAuthors?: BackToAuthors | null;
  restoreRemoved?: RestoreRemoved | null;
  /** One's own arrangement, while it is what the board shows: Share hands it on. */
  ranking?: (OwnRanking & { link: RankingLink }) | null;
}) {
  return (
    <>
      <SaveListButton saving={saving} />
      <ShareButton list={list} notify={notify} ranking={ranking} />
      <VisitorMenu
        list={list}
        report={report}
        notify={notify}
        saving={saving}
        rankings={rankings}
        showMine={showMine}
        startFromScratch={startFromScratch}
        backToAuthors={backToAuthors}
        restoreRemoved={restoreRemoved}
        ranked={ranking !== null}
      />
    </>
  );
}

type Deleting =
  | { status: "closed" }
  | { status: "asking" }
  | { status: "busy" }
  | { status: "failed"; error: ApiError };

/**
 * The author's own menu: the link, and taking the list down. The board it was
 * published from stays, here and on the phone, and is its own again.
 */
function AuthorMenu({
  list,
  unpublish,
  notify,
  rankings,
  repository,
}: {
  list: PublishedList;
  unpublish: Unpublish;
  notify: Notify;
  rankings: RankingsEntry | null;
  repository: BoardsRepository;
}) {
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState<Deleting>({ status: "closed" });
  const busy = deleting.status === "busy";

  // The list's page goes from the history with the list: Back from one's
  // lists must not show its author the apology meant for a visitor sent a dead link.
  const gone = () => {
    forgetPublished(list.id, repository, Date.now());
    void navigate("/b", { replace: true });
  };
  const confirm = () => {
    setDeleting({ status: "busy" });
    unpublish(list.id).then(gone, (reason: unknown) => {
      const error = errorOf(reason);
      // Already gone is what was asked for.
      if (error.kind === "notFound") gone();
      else setDeleting({ status: "failed", error });
    });
  };
  const close = useCallback(() => setDeleting({ status: "closed" }), []);

  return (
    <>
      <Menu label={strings.list.more} button={<Icon name="more_vert" />}>
        <>
          <RankingsItem rankings={rankings} />
          <CardNamesItem plain />
          {/* Held, the link answers nobody else yet: it is not handed out. */}
          {list.underReview !== true && <LinkItems list={list} notify={notify} />}
          {inFeed(list) && <PinToTopItem listId={list.id} notify={notify} />}
          <li>
            <button
              type="button"
              className="menu__action menu__action--danger"
              onClick={() => setDeleting({ status: "asking" })}
            >
              {strings.list.delete}
            </button>
          </li>
        </>
      </Menu>
      {deleting.status !== "closed" && (
        <ConfirmDialog
          narrow
          title={strings.list.deleteTitle}
          body={fill(strings.list.deleteBody, { title: list.title })}
          confirmLabel={strings.list.delete}
          busyLabel={strings.list.deleting}
          cancelLabel={strings.list.keepIt}
          busy={busy}
          trouble={
            deleting.status === "failed" && (
              <p className="dialog__bar" role="alert">
                <Icon name="cloud_off" className="dialog__bar-icon" />
                {deleting.error.kind === "offline"
                  ? strings.list.deleteOffline
                  : strings.list.deleteFailed}
              </p>
            )
          }
          onConfirm={confirm}
          onCancel={close}
        />
      )}
    </>
  );
}

/**
 * The author's head: Save my list for the board the list is changed on, or
 * Saved once one's lists have it, the link, the menu. One's own list has no
 * version of one's own beside it. A list held for a moderator has no link to give: it
 * answers nobody else until a moderator looks.
 */
export function AuthorTools({
  list,
  unpublish,
  notify,
  rankings = null,
  repository = site,
}: {
  list: PublishedList;
  unpublish: Unpublish;
  notify: Notify;
  rankings?: RankingsEntry | null;
  /** The boards one of which may have published the list. */
  repository?: BoardsRepository;
}) {
  // The board of one's own list is made from it once, after the account's boards are in.
  useBoards(repository);
  const board = boardOfList(repository, list.id);
  return (
    <>
      <Link
        className="btn btn--tonal"
        to={
          board === null
            ? `/b/new?list=${encodeURIComponent(list.id)}`
            : `/b/${encodeURIComponent(board.uid)}`
        }
      >
        <Icon name={board === null ? "bookmark" : "check"} className="btn__icon" />
        <span>{board === null ? strings.list.saveMyList : strings.list.saved}</span>
      </Link>
      {list.underReview !== true && <ShareButton list={list} notify={notify} />}
      <AuthorMenu
        list={list}
        unpublish={unpublish}
        notify={notify}
        rankings={rankings}
        repository={repository}
      />
    </>
  );
}

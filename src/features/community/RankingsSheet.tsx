import { MediaImage } from "../../ui/MediaImage";
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ReaderRanking } from "../../api/community";
import type { PublishedList } from "../../api/types";
import { isEditorial } from "../../lib/editorial";
import { formatLocale, fill, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { Skeleton } from "../../ui/Skeleton";
import { useModal } from "../../ui/useModal";
import { useSession } from "../../app/session";
import { signInFailedText } from "../../app/signInFailure";
import { searchAgainAt } from "../../lib/searchLimit";
import { placedOn, readerName } from "./rankings";
import type { LikeTrouble, Rankings } from "./useRankings";
import { initialOf } from "../../lib/initial";
import "./rankings.css";
import { ReloadButton } from "../../ui/ReloadButton";
import { uncheckedText } from "../../ui/unchecked";

interface RankingsSheetProps {
  list: PublishedList;
  rankings: Rankings;
  /** Whose placing the left half of the switch shows: a reader's uid, or null for the author's. */
  chosen: string | null;
  /**
   * The board shows the reader's own Mine, not the switch's left half: the
   * check is on their own row, or on none when Mine is not among them.
   */
  showingMine?: boolean;
  onChoose: (ranking: ReaderRanking | null) => void;
  onWithdraw: () => void;
  /** Reports somebody else's ranking to staff; no Report where not given. */
  onReport?: (ranking: ReaderRanking) => void;
  onClose: () => void;
}

/** A photo, or the name's letter when there is none or it does not load: Google's links expire. */
function Face({ name, photoUrl }: { name: string | null; photoUrl: string | null }) {
  const [broken, setBroken] = useState(false);
  return photoUrl !== null && photoUrl.trim() !== "" && !broken ? (
    <MediaImage
      className="rankings__face"
      src={photoUrl}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
    />
  ) : (
    <span className="rankings__face rankings__face--initial" aria-hidden="true">
      {name === null ? <Icon name="person" /> : initialOf(name)}
    </span>
  );
}

interface RowProps {
  /** Null for a reader with no name, who is "Someone" in the reader's language. */
  name: string | null;
  photoUrl: string | null;
  /** In place of a face: the house's lists have the app's mark. */
  mark?: boolean;
  /** The day it was placed; nothing for a date the backend never wrote. */
  when: number;
  selected: boolean;
  onClick: () => void;
  pill?: string;
  /** Beside the row, never inside its button: a second press of its own. */
  trailing?: ReactNode;
}

function Row({ name, photoUrl, mark = false, when, selected, onClick, pill, trailing }: RowProps) {
  return (
    <li className="rankings__item">
      <button
        type="button"
        className="rankings__row"
        aria-current={selected ? "true" : undefined}
        onClick={onClick}
      >
        {mark ? (
          <img className="rankings__face rankings__face--mark" src="/mark.png" alt="" />
        ) : (
          <Face name={name} photoUrl={photoUrl} />
        )}
        <span className="rankings__text">
          <span className="rankings__name">
            <bdi className="rankings__name-text">{name ?? strings.profile.someone}</bdi>
            {pill !== undefined && <span className="rankings__pill">{pill}</span>}
          </span>
          {when > 0 && <span className="rankings__when">{placedOn(when)}</span>}
        </span>
        {selected && <Icon name="check" className="rankings__check" />}
      </button>
      {trailing}
    </li>
  );
}

/**
 * The thumbs-up beside somebody's ranking (K2): pressed, it is liked; how many
 * others like it is never said. A toggle, so a screen reader hears its state.
 */
function LikeButton({
  name,
  liked,
  onPress,
}: {
  name: string | null;
  liked: boolean;
  onPress: () => void;
}) {
  const label =
    name === null ? strings.rankings.likeUnnamed : fill(strings.rankings.like, { name });
  return (
    <button
      type="button"
      className={liked ? "rankings__like rankings__like--on" : "rankings__like"}
      aria-pressed={liked}
      aria-label={label}
      title={label}
      onClick={onPress}
    >
      <Icon name="thumb_up" />
    </button>
  );
}

/**
 * Reporting somebody's ranking to staff (audit WB11): a flag beside its like,
 * opening the report dialog over the sheet.
 */
function ReportButton({ name, onPress }: { name: string | null; onPress: () => void }) {
  const label =
    name === null ? strings.rankings.reportUnnamed : fill(strings.rankings.report, { name });
  return (
    <button
      type="button"
      className="rankings__report"
      aria-label={label}
      title={label}
      onClick={onPress}
    >
      <Icon name="flag" />
    </button>
  );
}

/** What a like that did not go through says, beside the ranking it was for. */
function likeTroubleText(trouble: LikeTrouble, now?: number): string {
  switch (trouble.kind) {
    case "signIn":
      return strings.rankings.likeSignIn;
    // A ban says what publishing says: the same moderator's decision.
    case "banned":
      return trouble.until === null
        ? strings.new.failedBanned
        : fill(strings.new.failedBannedUntil, {
            date: new Intl.DateTimeFormat(formatLocale(), { dateStyle: "long" }).format(
              trouble.until,
            ),
          });
    case "gone":
      return strings.rankings.likeGone;
    case "limit":
      return trouble.retryAt === null
        ? strings.rankings.likeLimitSoon
        : fill(strings.rankings.likeLimit, { time: searchAgainAt(trouble.retryAt, now) });
    case "unchecked":
      return uncheckedText();
    case "failed":
      return strings.rankings.likeFailed;
  }
}

/** A guest's like: sign in first, offered where they pressed. */
function LikeSignIn({ onClose }: { onClose: () => void }) {
  const { signIn } = useSession();
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  // What went wrong, said by its reason: a blocked Google window names the way out.
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <li className="rankings__ask rankings__ask--sign-in" role="group" aria-labelledby={titleId}>
      <p id={titleId} className="rankings__ask-title">
        {strings.rankings.likeSignIn}
      </p>
      {failed !== null && (
        <p className="rankings__trouble" role="alert">
          {failed}
        </p>
      )}
      <div className="rankings__ask-actions">
        <button type="button" className="btn btn--text" disabled={busy} onClick={onClose}>
          <span>{strings.rankings.progressLater}</span>
        </button>
        <button
          type="button"
          className="btn btn--tonal"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setFailed(null);
            void signIn().then((outcome) => {
              setBusy(false);
              if (outcome.kind === "failed") setFailed(signInFailedText(outcome.code));
              else onClose();
            });
          }}
        >
          <span>{strings.nav.signIn}</span>
        </button>
      </div>
    </li>
  );
}

/** "Withdraw your ranking?", asked where the button was, with Cancel taking the focus. */
function WithdrawAsk({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  const titleId = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);
  return (
    <li className="rankings__ask" role="group" aria-labelledby={titleId}>
      <p id={titleId} className="rankings__ask-title">
        {strings.rankings.withdrawTitle}
      </p>
      <p className="rankings__ask-body">{strings.rankings.withdrawBody}</p>
      <div className="rankings__ask-actions">
        <button ref={cancel} type="button" className="btn btn--text" onClick={onCancel}>
          <span>{strings.rankings.cancel}</span>
        </button>
        <button type="button" className="btn dialog__danger" onClick={onConfirm}>
          <span>{strings.rankings.withdraw}</span>
        </button>
      </div>
    </li>
  );
}

/**
 * The people who placed this list's cards their own way, in the backend's
 * order (K1): the author first, then the most liked, the newer first among
 * equals, this reader's own in its place with You. Choosing one shows their
 * placing on the board; everybody else's has a like beside it. A side sheet on a wide screen, a bottom sheet on a
 * narrow one; Escape, the cross and a press outside close it.
 */
export function RankingsSheet({
  list,
  rankings,
  chosen,
  showingMine = false,
  onChoose,
  onWithdraw,
  onReport,
  onClose,
}: RankingsSheetProps) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  const { state, open, more, like, askSignIn, dismissTrouble } = rankings;
  const { account } = useSession();
  const signedIn = account?.kind === "signedIn";
  // The first row's name, as the app gives it (20.11.2026): the house's lists
  // are TierYourLife's, with the app's mark; one with no name is Anonymous.
  // An author who never gave a name is Someone, like a reader (audit BU12).
  const house = isEditorial(list);
  const missing = !house && list.authorNameMissing === true;
  const unnamed = !house && !missing && list.authorName.trim() === "";
  // A list its author placed nothing on is nobody's ranking: its row would
  // show an empty board (the Designer's rule, 20.11.2026; the app's too).
  const authorRow = list.items.some((item) => item.tierIndex != null);
  const trouble = state.likeTrouble;

  useModal(box, onClose);
  // Read when the sheet first opens, and again after one's own was put where
  // only the backend knows its place; a list nobody opens the sheet of costs nothing.
  // A sheet opened again after a failed read tries once more by itself.
  useEffect(() => open(), [open]);
  const idle = state.status === "idle";
  useEffect(() => {
    if (idle) open();
  }, [idle, open]);
  // Opened again after choosing somebody further down, the sheet starts at them.
  useEffect(() => {
    box.current
      ?.querySelector<HTMLElement>(".rankings__row[aria-current]")
      ?.scrollIntoView?.({ block: "nearest" });
  }, []);

  // Show more hands the focus to the first reader it brought, so the keyboard
  // reads on from there; after the last page the button is gone anyway.
  const firstNew = useRef<number | null>(null);
  const showMore = () => {
    firstNew.current = box.current?.querySelectorAll(".rankings__row").length ?? null;
    more();
  };
  const shown = state.rankings.length;
  const loadingMore = state.more === "loading";
  useEffect(() => {
    const at = firstNew.current;
    if (at === null || loadingMore) return;
    firstNew.current = null;
    box.current?.querySelectorAll<HTMLElement>(".rankings__row")[at]?.focus();
  }, [shown, loadingMore]);

  return createPortal(
    <div className="scrim rankings-scrim" onClick={onClose}>
      <div
        ref={box}
        className="rankings"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="rankings__head">
          <h2 id={titleId} className="rankings__title">
            {strings.rankings.title}
          </h2>
          <button
            type="button"
            className="rankings__close"
            aria-label={strings.rankings.close}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        <p className="rankings__body">{strings.rankings.body}</p>
        <ul className="rankings__rows">
          {/* The author's arrangement is the list's own, drawn from it. */}
          {authorRow && (
            <Row
              name={
                house ? "TierYourLife" : unnamed ? strings.rankings.anonymous : readerName(list)
              }
              photoUrl={house || unnamed ? null : list.authorPhotoUrl}
              mark={house}
              when={list.updatedAt}
              selected={!showingMine && chosen === null}
              pill={strings.rankings.author}
              onClick={() => onChoose(null)}
            />
          )}
          {/* The list's own arrangement apart from its readers', whom the menu's
              "Rankings · N" and the head's link count (artboard 36). */}
          {authorRow && state.rankings.length > 0 && (
            <li className="rankings__divider" role="separator" />
          )}
          {state.rankings.map((ranking) => {
            const name = readerName(ranking);
            const gone = state.gone.includes(ranking.uid);
            const troubled = trouble !== null && trouble.uid === ranking.uid;
            return (
              <Fragment key={ranking.uid}>
                <Row
                  name={name}
                  photoUrl={ranking.authorPhotoUrl}
                  when={ranking.updatedAtMs}
                  selected={showingMine ? ranking.mine : chosen === ranking.uid}
                  pill={ranking.mine ? strings.rankings.you : undefined}
                  onClick={() => onChoose(ranking)}
                  trailing={
                    ranking.mine ? (
                      !asking && (
                        <button
                          type="button"
                          className="btn rankings__withdraw"
                          onClick={() => setAsking(true)}
                        >
                          <span>{strings.rankings.withdraw}</span>
                        </button>
                      )
                    ) : gone ? null : (
                      <>
                        <LikeButton
                          name={name}
                          liked={ranking.likedByMe === true}
                          onPress={() => (signedIn ? like(ranking.uid) : askSignIn(ranking.uid))}
                        />
                        {/* Nobody reports the author's own placing here: it is the list's. */}
                        {onReport !== undefined && ranking.uid !== list.authorUid && (
                          <ReportButton name={name} onPress={() => onReport(ranking)} />
                        )}
                      </>
                    )
                  }
                />
                {/* Said beside the row that came back, not under a long list of readers. */}
                {ranking.mine && state.withdrawFailed && (
                  <li>
                    <p className="rankings__trouble" role="alert">
                      {strings.rankings.withdrawFailed}
                    </p>
                  </li>
                )}
                {ranking.mine && asking && (
                  <WithdrawAsk
                    onCancel={() => setAsking(false)}
                    onConfirm={() => {
                      setAsking(false);
                      onWithdraw();
                    }}
                  />
                )}
                {troubled &&
                  (trouble.kind === "signIn" ? (
                    <LikeSignIn onClose={dismissTrouble} />
                  ) : (
                    <li>
                      <p className="rankings__trouble" role="alert">
                        {likeTroubleText(trouble)}
                        {trouble.kind === "unchecked" && <ReloadButton />}
                      </p>
                    </li>
                  ))}
              </Fragment>
            );
          })}
        </ul>
        {!authorRow && state.status === "ready" && state.rankings.length === 0 && (
          <p className="rankings__empty">{strings.rankings.empty}</p>
        )}
        {state.status === "loading" && (
          <div className="rankings__waiting" aria-busy="true">
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} height="40px" className="rankings__skeleton" />
            ))}
          </div>
        )}
        {state.status === "failed" && (
          <div className="rankings__foot">
            <p className="rankings__trouble" role="alert">
              {strings.rankings.failed}
            </p>
            <Button variant="tonal" icon="refresh" onClick={open}>
              {strings.list.tryAgain}
            </Button>
          </div>
        )}
        {state.status === "ready" && state.next !== null && (
          <div className="rankings__foot">
            {state.more === "failed" && (
              <p className="rankings__trouble" role="alert">
                {strings.feed.moreFailed}
              </p>
            )}
            {/* Not disabled while it loads: a disabled button drops the focus to the page. */}
            <button
              type="button"
              className="btn btn--tonal"
              aria-disabled={state.more === "loading"}
              onClick={state.more === "loading" ? undefined : showMore}
            >
              <span>{state.more === "loading" ? strings.feed.loadingMore : strings.feed.more}</span>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

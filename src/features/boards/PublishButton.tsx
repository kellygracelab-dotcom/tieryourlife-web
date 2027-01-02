import { strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import type { IconName } from "../../ui/icons";
import { isBehind, isOut, liveItems, type Board } from "./model";
import type { CompareKind, RunDone } from "./publicationRuns";
import "./boards.css";
import "./publishing.css";

/** What the board's header offers to send out, or shows of what is out. */
export type PublishKind = "publish" | "update" | "share" | "published";

/**
 * The header's offer: one's own list not out goes out (Publish); a copy of
 * somebody else's list goes into that list's Rankings (Show in Rankings);
 * out with changes not sent, Update; out and up to date, Published, which
 * opens the window with its link and Take it down. Nothing on an empty board
 * or the house's.
 */
export function publishKindOf(
  board: Board,
  house: boolean,
  /** The words shown on its cards are behind, whatever the board itself says (DESIGN «Показать мои мысли»). */
  thoughtsBehind = false,
): PublishKind | null {
  if (house || liveItems(board).length === 0) return null;
  if (isOut(board)) return isBehind(board) || thoughtsBehind ? "update" : "published";
  return board.takenFrom !== null ? "share" : "publish";
}

const LOOKS: Record<PublishKind, { icon: IconName; word: string }> = {
  publish: { icon: "publish", word: strings.new.publish },
  update: { icon: "refresh", word: strings.boards.update },
  share: { icon: "leaderboard", word: strings.rankings.progressShare },
  published: { icon: "check_circle", word: strings.boards.publishedStatus },
};

interface PublishButtonProps {
  kind: PublishKind;
  /** Every card placed: the board's main step now, filled; Play stays outlined beside it. */
  main: boolean;
  /** On its way: a ring in place of the icon, the button as wide as before. */
  busy?: boolean;
  /**
   * On its way as an Update of the list already out: Updating… while it is,
   * whatever the board looks like meanwhile (QA 14.12, H8). Without it, the
   * kind tells.
   */
  updating?: boolean;
  /** On its way, but waiting for a connection to try again (BRIEF, 4). */
  waiting?: boolean;
  /** On its way for over a minute: its hint says the person may go on (BRIEF, 2). */
  long?: boolean;
  /**
   * How the last Update ended, said for a moment (Designer, 14.12): Updated,
   * then Up to date. Not while there is something to send again.
   */
  done?: RunDone | null;
  /**
   * An Update met the list saying something else, and the comparison was
   * closed: the dot says so when pointed at, in the comparison's title.
   */
  changedElsewhere?: CompareKind | null;
  onClick: () => void;
}

/**
 * Beside Play on the board's header (Danylo's canvas, 16.11.2026). Publish
 * opens the Publish window, tonal while cards wait in the pool and filled
 * once all are placed; Show in Rankings opens it for a copy of somebody
 * else's list; Update sends the changes at once, its dot saying there are
 * some; Published is quiet and opens the window with the link and Take it
 * down. While a publish is on its way in the background the ring turns in
 * the button, which takes no press (BRIEF, 1); without a connection it says it
 * waits for one. Its word is always in sight, on a phone too.
 */
export function PublishButton({
  kind,
  main,
  busy = false,
  updating = kind === "update",
  waiting = false,
  long = false,
  done = null,
  changedElsewhere = null,
  onClick,
}: PublishButtonProps) {
  const said = busy || kind === "update" ? null : done;
  const { icon, word } =
    said === "updated"
      ? { icon: "check" as IconName, word: strings.updateFlow.updated }
      : said === "upToDate"
        ? { icon: "check_circle" as IconName, word: strings.updateFlow.upToDate }
        : LOOKS[kind];
  const look =
    said === "updated"
      ? "btn--tonal"
      : kind === "published" || said === "upToDate"
        ? "btn--text publish-button--quiet"
        : main && kind === "publish"
          ? "btn--filled publish-button--main"
          : kind === "update"
            ? "btn--filled publish-button--update"
            : "btn--tonal";
  return (
    <button
      type="button"
      className={`btn publish-button ${look}${kind === "share" && !busy ? " publish-button--share" : ""}`}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      title={
        busy && long && !waiting
          ? strings.boards.stillUpdating
          : kind === "update" && !busy && changedElsewhere !== null
            ? changedElsewhere === "baseUnknown"
              ? strings.updateFlow.unknownTitle
              : strings.updateFlow.conflictTitle
            : undefined
      }
      onClick={busy ? undefined : onClick}
    >
      {busy && waiting ? (
        <Icon name="cloud_off" className="btn__icon" />
      ) : busy ? (
        <span className="publish-ring" aria-hidden="true" />
      ) : (
        <Icon name={icon} className="btn__icon" />
      )}
      <span className="publish-button__word">
        {busy && waiting
          ? strings.boards.waitingConnection
          : busy
            ? updating
              ? strings.boards.updating
              : strings.boards.publishing
            : word}
      </span>
      {kind === "update" && !busy && (
        <span
          className={
            changedElsewhere !== null
              ? "publish-button__dot publish-button__dot--elsewhere"
              : "publish-button__dot"
          }
          aria-hidden="true"
        />
      )}
    </button>
  );
}

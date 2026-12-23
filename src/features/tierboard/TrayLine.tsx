import type { ReactNode, RefObject } from "react";
import { strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { useHeadShareAway } from "./headShare";

interface TrayLineProps {
  /**
   * Why the tray is empty: every card placed, somebody else's ranking nobody
   * has touched yet, or a list with no card at all.
   */
  says: "allPlaced" | "untouched" | "noCards";
  /** Null while there is nothing to take back. */
  onUndo: (() => void) | null;
  /** The page's Share once more, for while its own is out of sight; it keeps its room meanwhile. */
  share?: ReactNode;
  /** The tray itself: the head's Share behind it is out of sight too. */
  tray: RefObject<HTMLElement | null>;
  /** Null where no card can be added. */
  add: { open: boolean; onClick: (event: { currentTarget: HTMLElement }) => void } | null;
}

/** The tray's Share, on its own so that a scroll draws it and not the board. */
function TrayShare({
  tray,
  children,
}: {
  tray: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const away = useHeadShareAway(tray);
  return (
    <span className={away ? "tray-line__share tray-line__share--on" : "tray-line__share"}>
      {children}
    </span>
  );
}

/**
 * A phone's tray with no card left in it, one line (UX review of 23.12, item
 * 7; the same on the app): what it means, Undo, and a plus for the Add window.
 */
export function TrayLine({ says, onUndo, share, tray, add }: TrayLineProps) {
  return (
    <div className="tray-line">
      {says === "untouched" ? (
        <p className="tray-line__hint">
          <strong>{strings.rank.trayRankIt}</strong> <span>{strings.rank.trayDragAny}</span>
        </p>
      ) : (
        <p className="pool__done-title tray-line__title">
          {says === "allPlaced" && <Icon name="check_circle" className="pool__done-icon" />}
          {says === "allPlaced" ? strings.rank.trayAllPlaced : strings.rank.noCards}
        </p>
      )}
      {share !== undefined && <TrayShare tray={tray}>{share}</TrayShare>}
      {onUndo !== null && (
        <Button icon="undo" className="ranking__undo tray-line__undo" onClick={onUndo}>
          {strings.rank.undo}
        </Button>
      )}
      {add !== null && (
        <button
          type="button"
          className="btn btn--tonal pool__add tray-line__add"
          aria-label={strings.new.add}
          title={strings.new.add}
          aria-expanded={add.open}
          onClick={add.onClick}
        >
          <Icon name="add" />
        </button>
      )}
    </div>
  );
}

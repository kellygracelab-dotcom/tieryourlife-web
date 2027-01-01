import { siteOrigin } from "../../lib/links";
import { fill, strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { liveItems, rankedTiers, type Board } from "./model";

/** The address a published board's list is seen at. */
export const listAddressOf = (listId: string): string =>
  `${siteOrigin()}/l/${encodeURIComponent(listId)}`;

/**
 * The line a share sheet carries with the link (Marketing, 23.11): the top
 * tier's first three named cards and a question, "My S tier: A, B, C. What's
 * yours?"; the first tier with a named card when the top one has none; the
 * question alone when nothing is placed.
 */
export function hookLine(board: Board): string {
  const items = liveItems(board);
  for (const tier of rankedTiers(board)) {
    const names = items
      .filter((item) => item.tierUid === tier.uid && item.title.trim() !== "")
      .slice(0, 3)
      .map((item) => item.title.trim());
    if (names.length > 0) {
      return fill(strings.share.hook, { tier: tier.label, names: names.join(", ") });
    }
  }
  return strings.share.question;
}

/** Share on a board: one press opens the window with the picture and the link (BoardShare.tsx). */
export function ShareButton({
  filled,
  open,
  onOpen,
  inTray = false,
}: {
  /** Filled while the list is out and up to date; outlined beside Publish or Update. */
  filled: boolean;
  open: boolean;
  onOpen: () => void;
  /** The same Share in a phone's folded tray, there while the head's is out of sight. */
  inTray?: boolean;
}) {
  return (
    <button
      type="button"
      {...(inTray
        ? { className: "btn btn--text share-button tray-line__icon", title: strings.share.button }
        : {
            className: `btn share-button ${filled ? "btn--filled" : "btn--outlined"}`,
            "data-share": true,
          })}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={(event) => {
        // Safari focuses no button it presses, and the window hands the focus back to it.
        event.currentTarget.focus();
        onOpen();
      }}
    >
      <Icon name="share" className="btn__icon" />
      <span className="share-button__word">{strings.share.button}</span>
    </button>
  );
}

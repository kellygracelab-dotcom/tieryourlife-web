import { useState } from "react";
import { loadListAsWritten } from "../../lib/api";
import { copyText } from "../../lib/copyText";
import { drawLinkPicture } from "../../lib/linkPicture";
import { siteOrigin } from "../../lib/links";
import { shared } from "../../lib/usageEvents";
import { strings } from "../../strings";
import { copyByHand } from "../../ui/copyByHand";
import type { SnackbarNotice } from "../../ui/Snackbar";
import { ShareList, type ListLink } from "../ranking/ShareList";
import { ShareRanking, type OwnRanking } from "../ranking/ShareRanking";
import type { Shared } from "../ranking/share";
import { isBehind, type Board } from "./model";
import { arrangedOf } from "./rankingLink";
import { hookLine, listAddressOf } from "./ShareButton";

/** Somebody else's list as this person has it, not sent out as a list of their own. */
export const isCopyOfList = (board: Board): boolean =>
  board.takenFrom !== null && board.publishedId === null;

/** The list a board is out as, at an address that opens: not while a moderator holds it. */
const outAs = (board: Board): string | null =>
  board.heldForReview === true ? null : board.publishedId;

/** What the picture of a board is drawn from, and whose it says it is. */
export function sharedOf(
  board: Board,
  { list, rows }: OwnRanking,
  /** The account's name, which a list out under it carries. */
  name: string | null,
  /** The house's list this board edits; undefined for a board of one's own. */
  house?: string | null,
): Shared {
  const mine = house === undefined && isCopyOfList(board);
  const listId = house === undefined ? outAs(board) : house;
  return {
    list:
      house === undefined && !mine
        ? { ...list, authorName: board.anonymous ? "" : (name ?? "") }
        : list,
    rows,
    address: listId === null ? siteOrigin() : listAddressOf(listId),
    mine,
    unpublished: house === undefined && !mine && board.publishedId === null,
  };
}

interface BoardShareProps {
  board: Board;
  drawing: OwnRanking;
  /** Whose it is: the account, or null for a guest. */
  owner: string | null;
  name: string | null;
  house?: string | null;
  /** The list's copy in one's lists, which may be another board than this one. */
  copy: string | null;
  /** Just published for the link's sake. */
  fresh?: boolean;
  onPublish: () => void;
  onShowInRankings?: () => void;
  notify: (notice: SnackbarNotice) => void;
  onLink: () => void;
  onSignIn: () => void;
  onClose: () => void;
}

/**
 * Share on a board, from its head or from Your lists: a list of one's own
 * with its link or the way to one, and a copy of somebody else's with the
 * link to one's ranking. The board's address opens for nobody else, so a
 * copy is handed on by that link.
 */
export function BoardShare({
  board,
  drawing,
  owner,
  name,
  house,
  copy,
  fresh = false,
  onPublish,
  onShowInRankings,
  notify,
  onLink,
  onSignIn,
  onClose,
}: BoardShareProps) {
  // As it stood at the press: the window's picture and link do not change under it.
  const [at] = useState({ board, drawing });
  const onSaid = (text: string) => notify({ text });
  const sourceId = at.board.takenFrom;
  if (house === undefined && sourceId !== null && isCopyOfList(at.board)) {
    const address = listAddressOf(sourceId);
    return (
      <ShareRanking
        ranking={at.drawing}
        link={{
          listId: sourceId,
          at: { version: board.uid, copy },
          arranged: () => loadListAsWritten(sourceId).then((list) => arrangedOf(at.board, list)),
          owner,
          onChange: onLink,
          onSignIn,
        }}
        address={address}
        onCopyLink={() => {
          void drawLinkPicture(address);
          copyText(address).then(
            () => {
              shared("link");
              notify({ text: strings.list.linkCopied });
            },
            () => notify(copyByHand(address)),
          );
        }}
        onShowInRankings={onShowInRankings}
        onSaid={onSaid}
        onClose={onClose}
      />
    );
  }
  const out = house === undefined ? outAs(at.board) : house;
  const link: ListLink =
    out !== null
      ? {
          kind: "out",
          hook: hookLine(at.board),
          behind: house === undefined && isBehind(board),
          fresh,
        }
      : house === undefined && at.board.publishedId === null
        ? { kind: "publish", onPublish }
        : { kind: "none" };
  return (
    <ShareList
      ranking={sharedOf(at.board, at.drawing, name, house)}
      link={link}
      onSaid={onSaid}
      onClose={onClose}
    />
  );
}

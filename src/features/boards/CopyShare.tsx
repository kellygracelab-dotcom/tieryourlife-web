import { useState } from "react";
import { loadListAsWritten } from "../../lib/api";
import { copyText } from "../../lib/copyText";
import { drawLinkPicture } from "../../lib/linkPicture";
import { shared } from "../../lib/usageEvents";
import { strings } from "../../strings";
import { copyByHand } from "../../ui/copyByHand";
import type { SnackbarNotice } from "../../ui/Snackbar";
import { ShareRanking, type OwnRanking } from "../ranking/ShareRanking";
import type { Board } from "./model";
import { arrangedOf } from "./rankingLink";
import { listAddressOf } from "./ShareButton";

/**
 * Share on one's copy of somebody else's list, the same window as on the
 * list's own page: the board's address opens for nobody else, so what is
 * handed on is one's ranking by its link.
 */
export function CopyShare({
  board,
  sourceId,
  drawing,
  copy,
  owner,
  anchor,
  notify,
  onChange,
  onSignIn,
  onClose,
}: {
  board: Board;
  sourceId: string;
  drawing: OwnRanking;
  /** The list's copy in one's lists, which may be another board than this one. */
  copy: string | null;
  owner: string | null;
  anchor: HTMLElement;
  notify: (notice: SnackbarNotice) => void;
  onChange: () => void;
  onSignIn: () => void;
  onClose: () => void;
}) {
  // As it stood at the press: the window's picture and link do not change under it.
  const [at] = useState({ board, drawing });
  const address = listAddressOf(sourceId);
  return (
    <ShareRanking
      ranking={at.drawing}
      link={{
        listId: sourceId,
        at: { version: board.uid, copy },
        arranged: () => loadListAsWritten(sourceId).then((list) => arrangedOf(at.board, list)),
        owner,
        onChange,
        onSignIn,
      }}
      address={address}
      anchor={anchor}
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
      onSaid={(text) => notify({ text })}
      onClose={onClose}
    />
  );
}

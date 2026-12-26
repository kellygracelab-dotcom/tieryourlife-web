import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PublishedList } from "../../api/types";
import { strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { Skeleton } from "../../ui/Skeleton";
import { useModal } from "../../ui/useModal";
import { copiesPictures, copyPicture, sendsPictures } from "./handing";
import { drawRanking, handRanking } from "./share";
import "./sharing.css";

/** One's own arrangement of a list, as it stands on the board. */
export interface OwnRanking {
  list: PublishedList;
  rows: readonly (readonly number[])[];
}

interface ShareRankingProps {
  ranking: OwnRanking;
  /** The list's own link: it goes with the picture to a phone's share sheet. */
  address: string;
  /** The Share button the window stands under on a wide screen. */
  anchor: HTMLElement;
  /** Copies the list's link, and says so. */
  onCopyLink: () => void;
  /** Says what became of the picture, once the window is gone. */
  onSaid: (text: string) => void;
  onClose: () => void;
}

/** The room between the button and the window, and between the window and the screen's edges. */
const GAP = 8;

/**
 * The ranking drawn as the window opens, and again when a press asks for it
 * after a failure. `picture` answers at once with the one drawn or under way:
 * a press never starts a second.
 */
function useDrawn({ list, rows }: OwnRanking, address: string) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const current = useRef<Promise<Blob> | null>(null);

  const picture = useCallback((): Promise<Blob> => {
    if (current.current !== null) return current.current;
    setFailed(false);
    const drawing = drawRanking(list, rows, address);
    current.current = drawing;
    drawing.then(
      (blob) => {
        if (current.current === drawing) setUrl(URL.createObjectURL(blob));
      },
      () => {
        if (current.current !== drawing) return;
        current.current = null;
        setFailed(true);
      },
    );
    return drawing;
  }, [list, rows, address]);

  useEffect(() => {
    void picture().catch(() => undefined);
    return () => {
      current.current = null;
    };
  }, [picture]);
  useEffect(() => () => void (url !== null && URL.revokeObjectURL(url)), [url]);

  return { url, failed, picture };
}

/**
 * Share on somebody else's list once one's own ranking is on the board (UX
 * review of 23.12, item 2): the picture of one's own tiers, to save, to copy,
 * or on a phone to send; under a line the link, which says it opens the list
 * without them. A small window under the button, a sheet from the bottom on a
 * phone. Escape, Back, the cross and a press outside close it, and the focus
 * goes back to Share.
 */
export function ShareRanking({
  ranking,
  address,
  anchor,
  onCopyLink,
  onSaid,
  onClose,
}: ShareRankingProps) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const { url, failed, picture } = useDrawn(ranking, address);
  const [busy, setBusy] = useState(false);
  const [sends] = useState(sendsPictures);
  const [copies] = useState(copiesPictures);
  const { title } = ranking.list;
  useModal(box, onClose, ".share-ranking__main");

  // Closed while the picture was drawn: nothing is saved or sent after that.
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  // Under the button, its end at the button's end, and always whole in the
  // screen; a phone's sheet pays no heed to it (sharing.css).
  useLayoutEffect(() => {
    const place = () => {
      const window_ = box.current;
      if (window_ === null) return;
      const button = anchor.getBoundingClientRect();
      const { clientWidth, clientHeight } = document.documentElement;
      const { offsetWidth: width, offsetHeight: height } = window_;
      const rtl = getComputedStyle(anchor).direction === "rtl";
      const left = rtl ? button.left : button.right - width;
      const within = (at: number, size: number, room: number) =>
        Math.max(GAP, Math.min(at, room - size - GAP));
      window_.style.left = `${within(left, width, clientWidth)}px`;
      window_.style.top = `${within(button.bottom + GAP, height, clientHeight)}px`;
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { passive: true });
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
    };
  }, [anchor]);

  const hand = () => {
    if (busy) return;
    // Safari focuses no button it presses, and the picture shown over the window hands the focus back.
    box.current?.querySelector<HTMLElement>(".share-ranking__main")?.focus();
    setBusy(true);
    picture()
      .then((blob) => (open.current ? handRanking(blob, title, address) : "closed"))
      .then(
        (how) => {
          if (!open.current) return;
          setBusy(false);
          // The share sheet closed again, or the picture over it all to be saved by
          // hand: the window is still there to choose something else.
          if (how === "closed" || how === "held") return;
          onClose();
          if (how === "saved") onSaid(strings.boards.imageSaved);
        },
        // The window says the picture could not be made; the next press tries again.
        () => setBusy(false),
      );
  };
  const copy = () => {
    copyPicture(picture()).then(
      () => {
        if (open.current) onClose();
        onSaid(strings.share.pictureCopied);
      },
      // The clipboard said no: saved instead, which the page says.
      () => {
        if (open.current) hand();
      },
    );
  };

  return createPortal(
    <div className="scrim share-ranking-scrim" onClick={onClose}>
      <div
        ref={box}
        className="share-ranking"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="share-ranking__head">
          <h2 id={titleId} className="share-ranking__title">
            {strings.share.rankingTitle}
          </h2>
          <button
            type="button"
            className="share-ranking__close"
            aria-label={strings.rankings.close}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="share-ranking__body">
          {/* The frame is the picture's size from the start: nothing moves when it comes. */}
          <div className="share-ranking__frame">
            {url !== null ? (
              <img
                className="share-ranking__picture"
                src={url}
                alt={`${strings.shareCard.mine} · ${title}`}
              />
            ) : (
              !failed && <Skeleton height="100%" />
            )}
          </div>
          <div className="share-ranking__side">
            <Button
              variant="filled"
              className="share-ranking__main"
              aria-disabled={busy}
              onClick={hand}
            >
              {busy && url === null
                ? strings.rank.downloading
                : sends
                  ? strings.list.share
                  : strings.share.savePicture}
            </Button>
            {copies && (
              <Button className="share-ranking__copy" onClick={copy}>
                {strings.share.copyPicture}
              </Button>
            )}
            {failed ? (
              <p className="share-ranking__note share-ranking__note--failed" role="alert">
                {strings.rank.downloadFailed}
              </p>
            ) : (
              <p className="share-ranking__note">{strings.share.pictureNote}</p>
            )}
          </div>
        </div>
        <button
          type="button"
          className="share-ranking__link"
          onClick={() => {
            onClose();
            onCopyLink();
          }}
        >
          <Icon name="link" />
          <span className="share-ranking__link-text">
            <span className="share-ranking__link-title">{strings.list.copyLink}</span>
            <span className="share-ranking__link-note">{strings.share.linkNote}</span>
          </span>
        </button>
      </div>
    </div>,
    document.body,
  );
}

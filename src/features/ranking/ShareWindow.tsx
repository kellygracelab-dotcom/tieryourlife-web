import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { shared } from "../../lib/usageEvents";
import { strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import type { IconName } from "../../ui/icons";
import { onRadioKeys } from "../../ui/radioKeys";
import { useModal } from "../../ui/useModal";
import { wholeText } from "../../ui/wholeText";
import {
  copiesPictures,
  copyPicture,
  inAnotherApp,
  keepPicture,
  sendPicture,
  type Ways,
} from "./handing";
import { kindsFor, PICTURE_WIDTH, pictureHeight, type PictureKind } from "./picturePlan";
import { placedIn, type Shared } from "./share";
import { useDrawing } from "./useDrawing";
import "./sharing.css";

/** How long a button says what it did. */
export const DONE_MS = 2_000;

/** The link's part of the window: what its button does, and the words around it. */
export interface LinkPart {
  /** To the phone's share sheet, or on the clipboard: as the ways here are. */
  press: () => void;
  busy: boolean;
  /** Said and heard, but nothing comes of a press: there can be no link. */
  blocked?: boolean;
  /** On the clipboard a moment ago. */
  copied: boolean;
  /** To be read, and copied by hand where the browser refused. */
  address: { url: string; label: string; refused: boolean } | null;
  note: string | null;
  failure?: ReactNode;
}

interface ShareWindowProps {
  ranking: Shared;
  ways: Ways;
  /** The picture's alt and the sheet's title. */
  name: string;
  link: LinkPart | null;
  /** In the link's place on a list that is not out: the way to publish it. */
  publish?: () => void;
  /** What is to be known before anything is pressed. */
  first?: ReactNode;
  /** More about the link, each in a row of its own. */
  rows?: ReactNode;
  /** The address that goes with the picture to the share sheet. */
  address: string;
  /** Says what became of the picture on the page's own notice. */
  onSaid: (text: string) => void;
  onClose: () => void;
}

/** True for a while after `mark`, so a button can say what it did. */
export function useMoment(): [boolean, () => void] {
  const [round, setRound] = useState(0);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (round === 0) return;
    const timer = setTimeout(() => setOn(false), DONE_MS);
    return () => clearTimeout(timer);
  }, [round]);
  return [
    on,
    () => {
      setOn(true);
      setRound((count) => count + 1);
    },
  ];
}

/** A button of the window: its icon gives way to a ring while it waits, and to a check once done. */
function Act({
  icon,
  text,
  done = null,
  others = [],
  main = false,
  busy = false,
  blocked = false,
  className = "",
  onPress,
}: {
  icon: IconName;
  text: string;
  /** What it did, said on it for a moment. */
  done?: string | null;
  /** What else it says at times: it is as wide as the longest from the start, and the row stays as it is. */
  others?: readonly string[];
  main?: boolean;
  busy?: boolean;
  blocked?: boolean;
  className?: string;
  onPress: () => void;
}) {
  const said = done ?? text;
  return (
    <button
      type="button"
      className={`btn ${main ? "btn--filled" : "btn--outlined"} share-window__act ${className}`}
      aria-busy={busy || undefined}
      aria-disabled={blocked || busy || undefined}
      onClick={(event) => {
        // Safari focuses no button it presses, and what opens over the window hands the focus back to it.
        event.currentTarget.focus();
        if (!blocked && !busy) onPress();
      }}
    >
      <span className="share-window__words">
        <span className="share-window__said">
          {busy ? (
            <span className="share-window__ring" aria-hidden="true" />
          ) : (
            <Icon name={done === null ? icon : "check"} className="btn__icon" />
          )}
          <span>{said}</span>
        </span>
        {others
          .filter((one) => one !== said)
          .map((one) => (
            <span key={one} className="share-window__said" aria-hidden="true">
              <Icon name={icon} className="btn__icon" />
              <span>{one}</span>
            </span>
          ))}
      </span>
    </button>
  );
}

/** A row under the line: an icon, what it does, and what comes of it. */
export function ShareRow({
  icon,
  title,
  note,
  onPress,
}: {
  icon: IconName;
  title: string;
  note?: string;
  onPress: () => void;
}) {
  return (
    <button type="button" className="share-window__row" onClick={onPress}>
      <Icon name={icon} />
      <span className="share-window__row-text">
        <span className="share-window__row-title">{title}</span>
        {note !== undefined && <span className="share-window__row-note">{note}</span>}
      </span>
    </button>
  );
}

function Kinds({
  kinds,
  kind,
  onKind,
}: {
  kinds: readonly PictureKind[];
  kind: PictureKind;
  onKind: (kind: PictureKind) => void;
}) {
  return (
    // oxlint-disable-next-line jsx-a11y/interactive-supports-focus -- the radios inside take the focus, one Tab stop for the group
    <div
      className="segmented share-window__kinds"
      role="radiogroup"
      aria-label={strings.share.rankingTitle}
      onKeyDown={onRadioKeys}
    >
      {kinds.map((one) => (
        <button
          key={one}
          type="button"
          role="radio"
          className="segmented__option"
          aria-checked={one === kind}
          tabIndex={one === kind ? 0 : -1}
          onClick={() => onKind(one)}
        >
          {one === kind && <Icon name="check" className="segmented__check" />}
          <span className="segmented__text">{strings.share[one]}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Share, one window for every list (Danylo, 01.01.2027): the picture of the
 * whole list at once, and the link beside it. Everybody can hand on the
 * picture; a list that is not out gets its link by being published. What the
 * buttons do is the browser's to decide (handing.ts), how they stand is the
 * width's (sharing.css). It opens before the picture is drawn and keeps its
 * shape while it is. Escape, Back, the cross and a press outside close it,
 * and the focus goes back to Share.
 */
export function ShareWindow({
  ranking,
  ways,
  name,
  link,
  publish,
  first,
  rows,
  address,
  onSaid,
  onClose,
}: ShareWindowProps) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const full = useRef<HTMLButtonElement>(null);
  const counts = ranking.rows.map((row) => row.length);
  const kinds = kindsFor(placedIn(ranking.rows));
  const [kind, setKind] = useState<PictureKind>(kinds[0]);
  const { now, picture } = useDrawing(ranking, kind);
  const [busy, setBusy] = useState<"copy" | "save" | "send" | null>(null);
  const [copied, markCopied] = useMoment();
  const [copies, setCopies] = useState(() => ways === "clipboard" && copiesPictures());
  useModal(box, onClose, ".share-window__act");

  // Closed while the picture was drawn: nothing is saved or sent after that.
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const { title } = ranking.list;
  const counted = () => shared("image", ranking.unpublished);

  const save = async () => {
    setBusy("save");
    try {
      const { jpeg } = await picture();
      if (!open.current) return;
      const how = await keepPicture(jpeg, title);
      counted();
      if (how === "saved") onSaid(strings.boards.imageSaved);
    } catch {
      // The window says the picture could not be made; the next press tries again.
    } finally {
      setBusy(null);
    }
  };
  const copy = () => {
    setBusy("copy");
    // In the press itself, with the picture still on its way (Safari).
    copyPicture(picture().then(({ png }) => png()))
      .then(
        () => {
          counted();
          if (open.current) markCopied();
        },
        async () => {
          const made = await picture().catch(() => null);
          // The clipboard said no: saved instead, and Copy is not offered again.
          if (made === null || !open.current) return;
          setCopies(false);
          await save();
        },
      )
      .finally(() => setBusy(null));
  };
  const send = async () => {
    setBusy("send");
    try {
      const { jpeg } = await picture();
      if (!open.current) return;
      const how = await sendPicture(jpeg, title, address);
      if (how === "sent") counted();
      // Too long after the press for the sheet: the picture is ready now, and the next one opens it at once.
      if (how === "refused") await save();
    } catch {
      // As for a picture to be saved.
    } finally {
      setBusy(null);
    }
  };
  const ready = now?.status === "done";
  const look = () => {
    // What opens over the window hands the focus back to it, from a press on the picture too.
    full.current?.focus();
    if (!ready) return;
    void Promise.all([picture(), import("./HeldPicture")]).then(
      ([{ jpeg }, { showPicture }]) => {
        if (open.current) return showPicture(jpeg, name, { toHold: inAnotherApp() });
      },
      () => undefined,
    );
  };

  const height = now?.height ?? pictureHeight(kind, counts);
  // The place is for the widest of the two, and stays as it is when a name takes two lines.
  const lowest = Math.min(...kinds.map((one) => pictureHeight(one, counts)));
  const linkButton =
    link === null ? null : (
      <Act
        className="share-window__link"
        icon="link"
        text={
          link.busy
            ? strings.share.makingLink
            : ways === "sheet"
              ? strings.share.shareLink
              : strings.list.copyLink
        }
        done={link.copied ? strings.list.linkCopied : null}
        others={[
          ways === "sheet" ? strings.share.shareLink : strings.list.copyLink,
          strings.share.makingLink,
          ...(ways === "sheet" ? [] : [strings.list.linkCopied]),
        ]}
        busy={link.busy}
        blocked={link.blocked}
        onPress={link.press}
      />
    );
  const publishButton =
    publish === undefined ? null : (
      <Act
        className="share-window__publish"
        icon="publish"
        text={strings.share.publishForLink}
        onPress={publish}
      />
    );
  const saveButton = (main: boolean) => (
    <Act
      className="share-window__save"
      icon="download"
      text={strings.share.savePicture}
      main={main}
      busy={busy === "save"}
      onPress={() => void save()}
    />
  );
  const note = publish !== undefined ? strings.share.publishSeen : link === null ? null : link.note;
  const noteLine = note !== null && (
    <p className="share-window__note">
      <Icon name={publish === undefined ? "link" : "public"} />
      <span>{note}</span>
    </p>
  );
  const linkMore = link !== null && (
    <>
      {link.failure}
      {link.address !== null && (
        <div className="share-window__made">
          {link.address.refused && (
            <p className="share-window__by-hand" role="status">
              {strings.share.copyByHand}
            </p>
          )}
          <label className="share-window__address">
            <Icon name="link" />
            <input
              dir="ltr"
              value={link.address.url}
              aria-label={link.address.label}
              {...wholeText}
            />
          </label>
        </div>
      )}
    </>
  );

  return createPortal(
    <div className="scrim share-window-scrim" onClick={onClose}>
      <div
        ref={box}
        className={`share-window share-window--${ways}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={
          {
            "--picture": PICTURE_WIDTH / height,
            "--widest": PICTURE_WIDTH / lowest,
          } as CSSProperties
        }
        onClick={(event) => event.stopPropagation()}
      >
        <div className="share-window__scroll">
          <div className="share-window__head">
            <h2 id={titleId} className="share-window__title">
              {strings.share.rankingTitle}
            </h2>
            <button
              type="button"
              className="share-window__close"
              aria-label={strings.rankings.close}
              onClick={onClose}
            >
              <Icon name="close" />
            </button>
          </div>
          <div className="share-window__body">
            <div className="share-window__place">
              {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- for the mouse and the finger; the keyboard has the button beside it */}
              <div className="share-window__picture" data-ready={ready || undefined} onClick={look}>
                {now !== undefined && (
                  <span
                    key={kind}
                    className="share-window__canvas"
                    ref={(node) => node?.replaceChildren(now.canvas)}
                  />
                )}
                {now?.status === "drawing" && (
                  <span
                    className="share-window__progress"
                    role="progressbar"
                    aria-label={strings.rank.downloading}
                    aria-valuenow={Math.round(now.progress * 100)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <span style={{ width: `${now.progress * 100}%` }} />
                  </span>
                )}
              </div>
              <button
                ref={full}
                type="button"
                className="share-window__full"
                aria-label={`${strings.look.view}: ${name}`}
                aria-disabled={!ready || undefined}
                onClick={look}
              >
                <Icon name="fullscreen" />
              </button>
            </div>
            <div className="share-window__side">
              {kinds.length > 1 && <Kinds kinds={kinds} kind={kind} onKind={setKind} />}
              {/* Before the press, not after it: who will see one's own cards, or that nobody will. */}
              {first}
              {now?.status === "failed" && (
                <p className="share-window__failed" role="alert">
                  {strings.rank.downloadFailed}
                </p>
              )}
              {ways === "clipboard" ? (
                <>
                  <div className="share-window__acts">
                    {copies && (
                      <Act
                        className="share-window__copy"
                        icon="content_copy"
                        text={strings.share.copyPicture}
                        done={copied ? strings.share.pictureCopied : null}
                        others={[strings.share.copyPicture, strings.share.pictureCopied]}
                        main
                        busy={busy === "copy"}
                        onPress={copy}
                      />
                    )}
                    {saveButton(!copies)}
                  </div>
                  {(linkButton !== null || publishButton !== null) && (
                    <hr className="share-window__line" />
                  )}
                  {linkButton}
                  {publishButton}
                  {noteLine}
                  {linkMore}
                  {rows}
                </>
              ) : (
                <>
                  {/* The picture's button first, at the row's end; over the link's where the two do not fit. */}
                  <div className="share-window__acts share-window__acts--pair">
                    {ways === "sheet" ? (
                      <Act
                        className="share-window__send"
                        icon="image"
                        text={strings.share.shareImage}
                        main
                        busy={busy === "send"}
                        onPress={() => void send()}
                      />
                    ) : (
                      saveButton(true)
                    )}
                    {linkButton}
                  </div>
                  {publishButton}
                  {noteLine}
                  {linkMore}
                  {(ways === "sheet" || rows) && <hr className="share-window__line" />}
                  {ways === "sheet" && (
                    <ShareRow
                      icon="download"
                      title={strings.share.savePicture}
                      onPress={() => void save()}
                    />
                  )}
                  {rows}
                </>
              )}
              <p className="visually-hidden" role="status">
                {copied ? strings.share.pictureCopied : link?.copied ? strings.list.linkCopied : ""}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

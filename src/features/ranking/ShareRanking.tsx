import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PublishedList } from "../../api/types";
import { errorOf } from "../../api/errors";
import { copyText } from "../../lib/copyText";
import { drawRankingPicture } from "../../lib/linkPicture";
import { localStorageStore, type KeyValueStore } from "../../lib/storage";
import { shared } from "../../lib/usageEvents";
import { currentLocale, fill, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { Skeleton } from "../../ui/Skeleton";
import { wholeText } from "../../ui/wholeText";
import { useModal } from "../../ui/useModal";
import { rankFailureText } from "./failureText";
import { copiesPictures, copyPicture, onPhone, sendsPictures } from "./handing";
import {
  linkMadeFor,
  rankingAddress,
  saveLinkAsFar,
  showsAnother,
  turnLinkOff,
  type Arranged,
  type NoLink,
} from "./link";
import { drawRanking, handRanking } from "./share";
import type { VersionHere } from "./version";
import "./sharing.css";
import { ReloadButton } from "../../ui/ReloadButton";
import { uncheckedText } from "../../ui/unchecked";
import { leavingToShare, reloadedToShare, reloadToShare } from "../../lib/shareAgain";

/** One's own arrangement of a list, as it stands on the board. */
export interface OwnRanking {
  list: PublishedList;
  rows: readonly (readonly number[])[];
}

/** The link to one's own arrangement: what it is made from, and whose. */
export interface RankingLink {
  listId: string;
  /** The version of the person's on the page. */
  at: VersionHere;
  /** The arrangement by the list as it is now, or why it can have no link. */
  arranged: () => Promise<Arranged | NoLink>;
  /** The account's uid, null for a guest. */
  owner: string | null;
  /** The link was made, changed or turned off: the page shows its address, or its own again. */
  onChange: () => void;
  /** A guest's way to a link with cards of their own. */
  onSignIn: () => void;
}

interface ShareRankingProps {
  ranking: OwnRanking;
  link: RankingLink;
  /** The list's own link: it goes with the picture to a phone's share sheet. */
  address: string;
  /** The Share button the window stands under on a wide screen. */
  anchor: HTMLElement;
  /** Copies the list's link, and says so; null where the list is no more. */
  onCopyLink: (() => void) | null;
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

/** The press came before the window could say what the link leaves out: it says so now, and waits for another. */
class ToldFirst extends Error {}

type LinkState =
  | { status: "idle" | "making" }
  /** In the window, to be read, and on the clipboard unless the browser refused it. */
  | { status: "made"; address: string; copied: boolean; bare: boolean }
  | { status: "failed"; text: string }
  /** The browser's check failed: only the page loaded again can make a link. */
  | { status: "unchecked" };

/**
 * One's own link. What it would say is read as the window opens, so the
 * window can tell what it leaves out; nothing is sent before the press.
 */
function useOwnLink({ listId, at, arranged, owner, onChange }: RankingLink, store: KeyValueStore) {
  const [made, setMade] = useState(() => linkMadeFor(store, listId, owner));
  const [state, setState] = useState<LinkState>({ status: "idle" });
  // The page takes up to three seconds to go (reloadAfresh.ts): a link made
  // meanwhile would be gone from sight with it.
  const [leaving, setLeaving] = useState(leavingToShare);
  const [plan, setPlan] = useState<Arranged | NoLink | null>(null);
  const reading = useRef<Promise<[Arranged | NoLink, boolean]> | null>(null);
  // Its link shows another version now, and the press would change that.
  const [another, setAnother] = useState(false);
  const [{ ask, here }] = useState(() => ({ ask: arranged, here: at }));
  const read = useCallback(() => {
    if (reading.current !== null) return reading.current;
    const asked = Promise.all([
      ask().catch((reason: unknown): NoLink => {
        if (errorOf(reason).kind === "notFound") return "gone";
        reading.current = null;
        throw reason;
      }),
      showsAnother(store, listId, owner, here).catch(() => false),
    ]);
    reading.current = asked;
    asked.then(
      ([now, other]) => {
        setPlan(now);
        setAnother(other);
      },
      () => undefined,
    );
    return asked;
  }, [ask, here, listId, owner, store]);
  useEffect(() => void read().catch(() => undefined), [read]);

  const copy = () => {
    if (state.status === "making" || leaving) return;
    setState({ status: "making" });
    const told = plan !== null;
    const saving = read().then(async ([now, other]) => {
      if (typeof now === "string" || (!told && (other || planNotes(now, owner).length > 0)))
        throw new ToldFirst();
      const { code, unseen } = await saveLinkAsFar({ ...now, from: here.version }, owner, store);
      setMade(code);
      setAnother(false);
      onChange();
      const address = rankingAddress(code);
      void drawRankingPicture(code, currentLocale());
      return { address, bare: unseen > 0 };
    });
    const copying = copyText(saving.then(({ address }) => address)).then(
      () => true,
      () => false,
    );
    saving.then(
      async ({ address, bare }) => {
        const copied = await copying;
        if (copied) shared("link");
        setState({ status: "made", address, copied, bare });
      },
      (reason: unknown) => {
        if (reason instanceof ToldFirst) return setState({ status: "idle" });
        const error = errorOf(reason);
        if (error.kind === "appUnverified")
          return setState(
            reloadedToShare()
              ? { status: "failed", text: strings.share.linkUnchecked }
              : { status: "unchecked" },
          );
        setState({
          status: "failed",
          text:
            error.kind === "banned" || error.kind === "offline" || error.kind === "tooLarge"
              ? rankFailureText(error)
              : error.kind === "tooManyRequests" || error.kind === "unavailable"
                ? strings.share.linkLimit
                : strings.share.linkFailed,
        });
      },
    );
  };
  const off = async () => {
    if (made === null) return;
    await turnLinkOff(made, listId, store);
    setMade(null);
    setState({ status: "idle" });
    onChange();
  };
  const reload = () => {
    setLeaving(true);
    reloadToShare(listId);
  };
  return { made, state, plan, another, leaving, copy, off, reload };
}

/** Turns the link off, asked once more in the same place: its address never comes back. */
function TurnOff({
  off,
  onOff,
  onReload,
  guest,
}: {
  off: () => Promise<void>;
  onReload: () => void;
  onOff: () => void;
  /** Theirs to turn off in this browser alone, which is said beside the button. */
  guest: boolean;
}) {
  const [step, setStep] = useState<"closed" | "asking" | "busy" | "failed" | "unchecked">("closed");
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (step === "asking") first.current?.focus();
  }, [step]);
  if (step === "closed")
    return (
      <>
        <button type="button" className="share-ranking__off" onClick={() => setStep("asking")}>
          {strings.share.turnOff}
        </button>
        {guest && <p className="share-ranking__note">{strings.share.turnOffGuest}</p>}
      </>
    );
  if (step === "unchecked")
    return (
      <p className="share-ranking__note share-ranking__note--failed" role="alert">
        {uncheckedText()}
        <ReloadButton onClick={onReload} />
      </p>
    );
  return (
    <div className="share-ranking__asking">
      <p className="share-ranking__note" role={step === "failed" ? "alert" : undefined}>
        {step === "failed" ? strings.share.turnOffFailed : strings.share.turnOffAsk}
      </p>
      <span className="share-ranking__answers">
        <Button onClick={() => setStep("closed")}>{strings.rank.cancel}</Button>
        <button
          ref={first}
          type="button"
          className="btn btn--tonal"
          aria-disabled={step === "busy"}
          onClick={() => {
            if (step === "busy") return;
            setStep("busy");
            off().then(onOff, (reason: unknown) =>
              setStep(
                errorOf(reason).kind === "appUnverified" && !reloadedToShare()
                  ? "unchecked"
                  : "failed",
              ),
            );
          }}
        >
          {strings.share.turnOff}
        </button>
      </span>
    </div>
  );
}

/** Why there can be no link: a guest's shows the list's cards alone, so one of those has to be placed. */
function noLinkFor(plan: Arranged | NoLink | null, owner: string | null): NoLink | null {
  if (plan === null || typeof plan === "string") return plan;
  const { rows, count } = plan;
  return owner === null && !rows.some((row) => row.some((at) => at < count)) ? "empty" : null;
}

/**
 * Who will see one's own cards, or that the link leaves them out; or why there
 * is no link. `bare`: it was made without them, the server not taking them.
 */
function planNotes(plan: Arranged | NoLink | null, owner: string | null, bare = false): string[] {
  const none = noLinkFor(plan, owner);
  const own = plan === null || typeof plan === "string" ? 0 : plan.own.length;
  const over = plan === null || typeof plan === "string" ? 0 : plan.over;
  const hidden = owner === null || bare;
  const unseen = hidden ? own + over : over;
  return [
    ...(none === "gone" ? [strings.share.noLinkGone] : []),
    ...(none === "empty" ? [strings.share.noLinkEmpty] : []),
    ...(!hidden && own > 0 ? [strings.share.ownSeen] : []),
    ...(unseen > 0 ? [fill(strings.share.ownUnseen, { n: unseen })] : []),
  ];
}

/**
 * Share on somebody else's list once one's own ranking is on the board (UX
 * review of 23.12, item 2), and on one's copy of it: the link to one's own
 * arrangement first (Danylo, 26.12.2026: the link opened the original), the
 * picture of it to save, to copy, or on a phone to send; under a line the
 * list's own link, which says it opens the list without them. A small window
 * under the button, a sheet from the bottom on a phone. Escape, Back, the
 * cross and a press outside close it, and the focus goes back to Share.
 */
export function ShareRanking({
  ranking,
  link,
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
  const own = useOwnLink(link, localStorageStore);
  const { state, plan } = own;
  const blocked = noLinkFor(plan, link.owner) !== null;
  const notes = [
    ...(own.another && !blocked ? [strings.share.otherVersion] : []),
    ...planNotes(plan, link.owner, state.status === "made" && state.bare),
  ];
  const signsIn =
    link.owner === null && plan !== null && typeof plan !== "string" && plan.own.length > 0;
  const [sheet] = useState(() => onPhone() && typeof navigator.share === "function");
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
    // It grows with the address and the questions in it, and stays whole in the screen.
    const grown = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (box.current !== null) grown?.observe(box.current);
    window.addEventListener("scroll", place, { passive: true });
    return () => {
      grown?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
    };
  }, [anchor]);

  const hand = () => {
    if (busy) return;
    // Safari focuses no button it presses, and the picture shown over the window hands the focus back.
    box.current?.querySelector<HTMLElement>(".share-ranking__image")?.focus();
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
        {/* Before the press, not after it: who will see one's own cards, or that nobody will. */}
        {notes.length > 0 && (
          <div className="share-ranking__first" aria-live="polite">
            <Icon name="info" />
            <div>
              {notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
              {signsIn && (
                <>
                  <p>{strings.share.signInOwn}</p>
                  <Button
                    variant="tonal"
                    onClick={() => {
                      onClose();
                      link.onSignIn();
                    }}
                  >
                    {strings.nav.signIn}
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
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
              icon="link"
              className="share-ranking__main"
              aria-disabled={blocked || own.leaving || state.status === "making"}
              onClick={() => {
                if (!blocked) own.copy();
              }}
            >
              {state.status === "making" ? strings.share.makingLink : strings.list.copyLink}
            </Button>
            {!blocked && <p className="share-ranking__note">{strings.share.mineNote}</p>}
            <Button className="share-ranking__image" aria-disabled={busy} onClick={hand}>
              {busy && url === null
                ? strings.rank.downloading
                : sends
                  ? strings.boards.shareImage
                  : strings.share.savePicture}
            </Button>
            {copies && (
              <Button className="share-ranking__copy" onClick={copy}>
                {strings.share.copyPicture}
              </Button>
            )}
            {failed && (
              <p className="share-ranking__note share-ranking__note--failed" role="alert">
                {strings.rank.downloadFailed}
              </p>
            )}
          </div>
        </div>
        {state.status === "failed" && (
          <p className="share-ranking__note share-ranking__note--failed" role="alert">
            {state.text}
          </p>
        )}
        {state.status === "unchecked" && (
          <p className="share-ranking__note share-ranking__note--failed" role="alert">
            {uncheckedText()}
            <ReloadButton onClick={own.reload} />
          </p>
        )}
        {state.status === "made" && (
          <div className="share-ranking__made">
            <p className="share-ranking__said" role="status">
              {state.copied ? (
                <>
                  <Icon name="check_circle" className="share-ranking__ok" />
                  {strings.list.linkCopied}
                </>
              ) : (
                strings.share.copyByHand
              )}
            </p>
            <span className="share-ranking__sending">
              <label className="share-ranking__address">
                <Icon name="link" />
                <input
                  dir="ltr"
                  value={state.address}
                  aria-label={strings.share.mineAddress}
                  {...wholeText}
                />
              </label>
              {sheet && (
                <Button
                  variant="tonal"
                  onClick={() => {
                    // Closing the sheet is not a failure: nothing is said.
                    void navigator.share({ title, url: state.address }).then(
                      () => shared("link"),
                      () => undefined,
                    );
                  }}
                >
                  {strings.list.share}
                </Button>
              )}
            </span>
          </div>
        )}
        {own.made !== null && link.owner !== null && (
          <p className="share-ranking__note">{strings.share.ownLater}</p>
        )}
        {own.made !== null && (
          <TurnOff
            guest={link.owner === null}
            off={own.off}
            onReload={own.reload}
            onOff={() => {
              onClose();
              onSaid(strings.share.turnedOff);
            }}
          />
        )}
        {onCopyLink !== null && plan !== "gone" && (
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
              <span className="share-ranking__link-title">{strings.share.listLink}</span>
              <span className="share-ranking__link-note">{strings.share.linkNote}</span>
            </span>
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}

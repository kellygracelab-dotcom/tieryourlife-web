import { useCallback, useEffect, useRef, useState } from "react";
import type { PublishedList } from "../../api/types";
import { errorOf } from "../../api/errors";
import { copyText } from "../../lib/copyText";
import { drawRankingPicture } from "../../lib/linkPicture";
import { leavingToShare, reloadedToShare, reloadToShare } from "../../lib/shareAgain";
import { localStorageStore, type KeyValueStore } from "../../lib/storage";
import { shared } from "../../lib/usageEvents";
import { currentLocale, fill, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { ReloadButton } from "../../ui/ReloadButton";
import { uncheckedText } from "../../ui/unchecked";
import { rankFailureText } from "./failureText";
import { sendLink, waysHere } from "./handing";
import {
  linkMadeFor,
  rankingAddress,
  saveLinkAsFar,
  showsAnother,
  turnLinkOff,
  type Arranged,
  type NoLink,
} from "./link";
import { ShareRow, ShareWindow, useMoment } from "./ShareWindow";
import type { VersionHere } from "./version";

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
  /** The list's own link: it goes with the picture until there is one's own. */
  address: string;
  /** Copies the list's link, and says so; null where the list is no more. */
  onCopyLink: (() => void) | null;
  /** On a phone, whose head has no room for it: one's rows among the list's rankings. */
  onShowInRankings?: () => void;
  /** Says what became of the picture, and of the link turned off. */
  onSaid: (text: string) => void;
  onClose: () => void;
}

/** The press came before the window could say what the link leaves out: it says so now, and waits for another. */
class ToldFirst extends Error {}

/** What became of a link made: on the clipboard or sent, kept from both by the browser, or waiting for a press. */
type Handed = "handed" | "refused" | "waiting";

type LinkState =
  | { status: "idle" | "making" }
  /** In the window, to be read, and on the clipboard unless the browser refused it. */
  | { status: "made"; address: string; handed: Handed; bare: boolean }
  | { status: "failed"; text: string }
  /** The browser's check failed: only the page loaded again can make a link. */
  | { status: "unchecked" };

/**
 * One's own link. What it would say is read as the window opens, so the
 * window can tell what it leaves out; nothing is sent before the press.
 */
function useOwnLink(
  { listId, at, arranged, owner, onChange }: RankingLink,
  title: string,
  bySheet: boolean,
  store: KeyValueStore,
) {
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

  const [copied, markCopied] = useMoment();
  const handOn = async (address: string, copying: Promise<boolean> | null): Promise<Handed> => {
    if (copying !== null) {
      if (!(await copying)) return "refused";
      markCopied();
    } else {
      const sent = await sendLink({ title, url: address });
      if (sent === "closed") return "handed";
      // Too long after the press for the sheet: the link is there now, and the next press opens it at once.
      if (sent !== "sent") return sent === "late" ? "waiting" : "refused";
    }
    shared("link");
    return "handed";
  };
  const copying = (address: string | Promise<string>) =>
    bySheet
      ? null
      : copyText(address).then(
          () => true,
          () => false,
        );
  const press = () => {
    if (state.status === "making" || leaving) return;
    // Made in this window, which nothing changes under: handed on again as it is.
    if (state.status === "made") {
      const { address } = state;
      void handOn(address, copying(address)).then((handed) =>
        setState((now) => (now.status === "made" ? { ...now, handed } : now)),
      );
      return;
    }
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
    const onClipboard = copying(saving.then(({ address }) => address));
    saving.then(
      async ({ address, bare }) => {
        setState({
          status: "made",
          address,
          handed: await handOn(address, onClipboard),
          bare,
        });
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
  return { made, state, plan, another, leaving, copied, press, off, reload };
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
      <ShareRow
        icon="link_off"
        title={strings.share.turnOff}
        note={guest ? strings.share.turnOffGuest : strings.share.turnOffNote}
        onPress={() => setStep("asking")}
      />
    );
  if (step === "unchecked")
    return (
      <p className="share-window__failed" role="alert">
        {uncheckedText()}
        <ReloadButton onClick={onReload} />
      </p>
    );
  return (
    <div className="share-window__asking">
      <p className="share-window__note" role={step === "failed" ? "alert" : undefined}>
        {step === "failed" ? strings.share.turnOffFailed : strings.share.turnOffAsk}
      </p>
      <span className="share-window__answers">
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
 * review of 23.12, item 2), and on one's copy of it: the window every list
 * has (ShareWindow.tsx), its link the one to one's own arrangement (Danylo,
 * 26.12.2026: the link opened the original), the list's own link and the way
 * to turn one's own off in the rows under it.
 */
export function ShareRanking({
  ranking,
  link,
  address,
  onCopyLink,
  onShowInRankings,
  onSaid,
  onClose,
}: ShareRankingProps) {
  const { title } = ranking.list;
  const [ways] = useState(waysHere);
  const own = useOwnLink(link, title, ways === "sheet", localStorageStore);
  const { state, plan } = own;
  // The same object while the window is open: it is what the picture is drawn from.
  const [drawn] = useState(() => ({ ...ranking, address, mine: true }));
  const blocked = noLinkFor(plan, link.owner) !== null;
  const notes = [
    ...(own.another && !blocked ? [strings.share.otherVersion] : []),
    ...planNotes(plan, link.owner, state.status === "made" && state.bare),
  ];
  const signsIn =
    link.owner === null && plan !== null && typeof plan !== "string" && plan.own.length > 0;
  const button = ways === "sheet" ? strings.share.shareLink : strings.list.copyLink;

  return (
    <ShareWindow
      ranking={drawn}
      ways={ways}
      name={`${strings.shareCard.mine} · ${title}`}
      address={state.status === "made" ? state.address : address}
      link={{
        press: own.press,
        busy: state.status === "making",
        blocked: blocked || own.leaving,
        copied: own.copied,
        address:
          state.status === "made" && state.handed !== "handed"
            ? {
                url: state.address,
                label: strings.share.mineAddress,
                refused: state.handed === "refused",
              }
            : null,
        note: blocked ? null : strings.share.mineNote,
        failure:
          state.status === "failed" ? (
            <p className="share-window__failed" role="alert">
              {state.text}
            </p>
          ) : state.status === "unchecked" ? (
            <p className="share-window__failed" role="alert">
              {uncheckedText()}
              <ReloadButton onClick={own.reload} />
            </p>
          ) : undefined,
      }}
      first={
        notes.length > 0 && (
          <div className="share-window__first" aria-live="polite">
            <Icon name="info" />
            <div>
              {notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
              {signsIn && (
                <>
                  <p>{strings.share.signInOwn}</p>
                  <Button
                    variant="outlined"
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
        )
      }
      rows={
        <>
          {own.made !== null && link.owner !== null && (
            <p className="share-window__later">{fill(strings.share.ownLater, { button })}</p>
          )}
          {onCopyLink !== null && plan !== "gone" && (
            <ShareRow
              icon="format_list_bulleted"
              title={strings.share.listLink}
              note={strings.share.linkNote}
              onPress={onCopyLink}
            />
          )}
          {onShowInRankings !== undefined && (
            <ShareRow
              icon="leaderboard"
              title={strings.rankings.progressShare}
              note={strings.share.rankingsNote}
              onPress={() => {
                onClose();
                onShowInRankings();
              }}
            />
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
        </>
      }
      onSaid={onSaid}
      onClose={onClose}
    />
  );
}

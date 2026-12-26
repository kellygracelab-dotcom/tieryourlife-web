import { useEffect, useRef, useState } from "react";
import { errorOf } from "../api/errors";
import {
  BAN_LENGTHS,
  type BanLength,
  type QueuedSubject,
  type SubjectDecision,
} from "../api/moderation";
import type { StaffTarget } from "../api/community";
import { initialOf } from "../lib/initial";
import { fill, plural, strings } from "../strings";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { MediaImage } from "../ui/MediaImage";
import { REASON_TEXT } from "../features/community/reasons";
import { BAN_TEXT, BANNED_FOR, ForeverDialog } from "../features/moderation/bans";
import { agoText, reasonCounts } from "../features/moderation/queue";

/** Staff's decision on a person or a thing of theirs, sent with the target the queue gave. */
export type SettleSubject = (
  target: StaffTarget,
  decision: SubjectDecision,
  ban: BanLength | null,
) => Promise<void>;

/** Notes shown before "Show N more notes", as on a list's card. */
const NOTES_SHOWN = 3;

type Decision = { kind: "dismiss" } | { kind: "takedown"; ban: BanLength | null };

type Deciding =
  | { status: "idle" }
  | { status: "choosingBan"; ban: BanLength | null }
  | { status: "confirmForever" }
  | { status: "acting" }
  // Kept, so Try again sends it again; staff are the owner's alone to judge.
  | { status: "failed"; decision: Decision; staff: boolean };

const KIND_TEXT: Record<QueuedSubject["kind"], string> = {
  ranking: strings.mod.kindRanking,
  author: strings.mod.kindPerson,
  avatar: strings.mod.kindPhoto,
};

function nameOf(item: QueuedSubject): string {
  return item.name.trim() || strings.profile.someone;
}

/** What the row is called: a ranking by whose it is, a person or a face by the name. */
function titleOf(item: QueuedSubject): string {
  return item.kind === "ranking"
    ? fill(strings.mod.rankingOf, { name: nameOf(item) })
    : nameOf(item);
}

const TAKE_DOWN_TEXT: Record<QueuedSubject["kind"], string> = {
  ranking: strings.mod.takeDownRanking,
  avatar: strings.mod.takeDownPhoto,
  author: strings.mod.banPerson,
};

const CONSEQUENCE: Record<QueuedSubject["kind"], string> = {
  ranking: strings.mod.consequenceRanking,
  avatar: strings.mod.consequencePhoto,
  author: strings.mod.consequencePerson,
};

/**
 * A ranking, a person or a face in the reports queue (audit WB33): what it is,
 * whose, why and how often. Dismiss drops its reports; taking a ranking down
 * withdraws it, a face's removes it, each with a ban if wanted; a person is
 * taken down only by a ban, so their action asks how long. The row goes once
 * the server took the decision, and stays with a Try again when it did not.
 */
export function SubjectCard({
  item,
  blur,
  now,
  settle,
  onDone,
}: {
  item: QueuedSubject;
  blur: boolean;
  now: number;
  settle: SettleSubject;
  onDone: (notice: string) => void;
}) {
  const [deciding, setDeciding] = useState<Deciding>({ status: "idle" });
  const [revealed, setRevealed] = useState(false);
  const [allNotes, setAllNotes] = useState(false);
  const acting = deciding.status === "acting";
  const choosing = deciding.status === "choosingBan" || deciding.status === "confirmForever";
  const person = item.kind === "author";
  const name = nameOf(item);
  const title = useRef<HTMLHeadingElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const takeDownButton = useRef<HTMLButtonElement>(null);
  // As on a list's card: into the ban chosen on the way in, back to the button on the way out.
  const wasChoosing = useRef(false);
  useEffect(() => {
    if (choosing && !wasChoosing.current) {
      panel.current?.querySelector<HTMLElement>("[aria-pressed='true']")?.focus();
    } else if (!choosing && wasChoosing.current) {
      (deciding.status === "idle" ? takeDownButton.current : title.current)?.focus();
    }
    wasChoosing.current = choosing;
  }, [choosing, deciding.status]);
  const notes = allNotes ? item.notes : item.notes.slice(0, NOTES_SHOWN);
  const photo = item.photoUrl !== null && item.photoUrl.trim() !== "" ? item.photoUrl : null;

  const decide = (decision: Decision) => {
    setDeciding({ status: "acting" });
    const ban = decision.kind === "takedown" ? decision.ban : null;
    settle(item.target, decision.kind, ban).then(
      () => onDone(noticeOf(decision)),
      (reason: unknown) =>
        setDeciding({
          status: "failed",
          decision,
          staff: errorOf(reason).kind === "targetIsModerator",
        }),
    );
  };

  const noticeOf = (decision: Decision): string => {
    if (decision.kind === "dismiss") return strings.mod.dismissed;
    const { ban } = decision;
    if (ban !== null) {
      return person
        ? fill(strings.mod.personBanned, { name, length: BANNED_FOR[ban] })
        : fill(strings.mod.takenDownBanned, { name, length: BANNED_FOR[ban] });
    }
    return item.kind === "ranking" ? strings.mod.rankingWithdrawn : strings.mod.photoRemoved;
  };

  const again = (decision: Decision) => {
    title.current?.focus();
    decide(decision);
  };

  // A person's ban starts at a week; a ranking or a face goes without one unless chosen.
  const open = () => setDeciding({ status: "choosingBan", ban: person ? "week" : null });

  const commit = () => {
    if (deciding.status !== "choosingBan") return;
    // A person is taken down by a ban: there is no "no ban" for them.
    if (person && deciding.ban === null) return;
    if (deciding.ban === "forever") setDeciding({ status: "confirmForever" });
    else decide({ kind: "takedown", ban: deciding.ban });
  };

  const bans: readonly (BanLength | null)[] = person ? BAN_LENGTHS : [null, ...BAN_LENGTHS];
  const link =
    item.linkCode !== undefined
      ? { to: `/r/${encodeURIComponent(item.linkCode)}`, text: strings.mod.openLink }
      : item.kind === "ranking" && item.listId !== null
        ? { to: `/l/${encodeURIComponent(item.listId)}`, text: strings.mod.openList }
        : { to: `/u/${encodeURIComponent(item.uid)}`, text: strings.mod.openProfile };

  return (
    <li className={acting ? "queue__card queue__card--acting" : "queue__card"}>
      {deciding.status === "failed" && (
        <p className="queue__bar" role="alert">
          <Icon name="cloud_off" className="queue__bar-icon" />
          {deciding.staff ? strings.mod.staffSubject : strings.mod.failedDecision}
          {!deciding.staff && (
            <button type="button" className="queue__retry" onClick={() => again(deciding.decision)}>
              {strings.mod.tryAgain}
            </button>
          )}
        </p>
      )}
      <div className="queue__body">
        <button
          type="button"
          className={blur && !revealed ? "queue__cover queue__cover--blurred" : "queue__cover"}
          aria-label={blur && !revealed ? strings.mod.revealCover : strings.mod.cover}
          onClick={() => setRevealed(true)}
          disabled={!blur || revealed}
        >
          {photo !== null ? (
            <MediaImage src={photo} alt="" loading="lazy" referrerPolicy="no-referrer" />
          ) : (
            <span className="queue__cover-none">{initialOf(name)}</span>
          )}
          {blur && !revealed && <Icon name="visibility_off" className="queue__cover-icon" />}
        </button>
        <div className="queue__text">
          <h4 ref={title} className="queue__title" tabIndex={-1}>
            <bdi>{titleOf(item)}</bdi>
          </h4>
          <div className="queue__pills">
            <span className="queue__pill">{KIND_TEXT[item.kind]}</span>
            <span className="queue__pill queue__pill--count">
              {plural(strings.mod.reportCount, item.reportCount)}
            </span>
            {item.gone && <span className="queue__pill">{strings.mod.withdrawnPill}</span>}
          </div>
          <div className="queue__reasons">
            {reasonCounts(item.reasons).map(({ reason, count }) => (
              <p key={reason} className="queue__reason">
                <strong>{count}</strong> · {REASON_TEXT[reason]}
              </p>
            ))}
            {notes.map((note, index) => (
              <p key={index} className="queue__note">
                <Icon name="format_quote" className="queue__note-icon" />
                {note}
              </p>
            ))}
            {!allNotes && item.notes.length > NOTES_SHOWN && (
              <button type="button" className="queue__more" onClick={() => setAllNotes(true)}>
                {plural(strings.mod.moreNotes, item.notes.length - NOTES_SHOWN)}
              </button>
            )}
            <p className="queue__when">{agoText(item.newestAtMs, now)}</p>
          </div>
          <p className="queue__consequence">{CONSEQUENCE[item.kind]}</p>

          {choosing ? (
            <div
              ref={panel}
              className="queue__panel"
              role="group"
              aria-label={person ? fill(strings.mod.banHowLong, { name }) : strings.mod.banQuestion}
              onKeyDown={(event) => {
                if (event.key === "Escape" && deciding.status === "choosingBan") {
                  event.preventDefault();
                  setDeciding({ status: "idle" });
                }
              }}
            >
              <p className="queue__panel-line">
                {person ? fill(strings.mod.banHowLong, { name }) : strings.mod.banQuestion}
              </p>
              <div className="queue__chips">
                {bans.map((ban) => (
                  <button
                    key={ban ?? "none"}
                    type="button"
                    className="queue__chip"
                    aria-pressed={deciding.status === "choosingBan" && deciding.ban === ban}
                    onClick={() => setDeciding({ status: "choosingBan", ban })}
                  >
                    {ban === null ? strings.mod.banNone : BAN_TEXT[ban]}
                  </button>
                ))}
              </div>
              <div className="queue__panel-actions">
                <Button onClick={() => setDeciding({ status: "idle" })}>
                  {strings.mod.cancel}
                </Button>
                <button type="button" className="btn dialog__danger" onClick={commit}>
                  <span>{TAKE_DOWN_TEXT[item.kind]}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="queue__actions">
              <Button
                variant="tonal"
                icon="check"
                onClick={() => decide({ kind: "dismiss" })}
                disabled={acting}
              >
                {strings.mod.dismiss}
              </Button>
              <button
                ref={takeDownButton}
                type="button"
                className="btn dialog__danger"
                onClick={open}
                disabled={acting}
              >
                <Icon name="visibility_off" className="btn__icon" />
                <span>{acting ? strings.mod.acting : TAKE_DOWN_TEXT[item.kind]}</span>
              </button>
              <a
                className="btn btn--text queue__open"
                href={link.to}
                target="_blank"
                rel="noopener"
              >
                <span>{link.text}</span>
              </a>
            </div>
          )}
        </div>
      </div>
      {deciding.status === "confirmForever" && (
        <ForeverDialog
          name={name}
          onCancel={() => setDeciding({ status: "choosingBan", ban: "forever" })}
          onConfirm={() => decide({ kind: "takedown", ban: "forever" })}
        />
      )}
    </li>
  );
}

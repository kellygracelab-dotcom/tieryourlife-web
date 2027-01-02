import { useCallback, useEffect, useRef, useState } from "react";
import type { HeldUpdate, HeldWhy } from "../../api/admin";
import { errorOf } from "../../api/errors";
import type { ListSummary, PublishedList } from "../../api/types";
import { useSession } from "../../app/session";
import { approveUpdate, loadHeldUpdate, loadHeldUpdates, refuseUpdate } from "../../lib/api";
import { useResource } from "../../lib/useResource";
import { fill, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { MediaImage } from "../../ui/MediaImage";
import { Snackbar, type SnackbarNotice } from "../../ui/Snackbar";
import { updateTexts } from "../moderation/cardTexts";
import { agoText } from "../moderation/queue";
import { useCardTexts } from "../moderation/useCardTexts";
import { noteAdminDecision } from "./useAdminCounts";
import { publishedAt } from "../../../functions/src/publicMedia";
import "../../pages/ModerationPage.css";
import "./updates.css";

export type LoadUpdates = () => Promise<{ updates: HeldUpdate[] }>;
export type LoadUpdate = (id: string) => Promise<HeldUpdate<PublishedList>>;
export type ApproveUpdate = (id: string, revision: number) => Promise<void>;
export type RefuseUpdate = (id: string, reason: string, revision: number) => Promise<void>;

/** The longest a reason may be, as the backend takes it (CONTRACT, Updates held for staff). */
export const REASON_LIMIT = 500;

type Decision = { kind: "approve" } | { kind: "refuse"; reason: string };

type Deciding =
  | { status: "idle" }
  | { status: "writing"; reason: string }
  | { status: "acting" }
  // What was decided is kept, so Try again sends it again, reason and all.
  | { status: "failed"; decision: Decision };

/** Whose: the name the list carries, or the one staff are told when it carries none. */
function authorOf(item: HeldUpdate): string {
  const list = item.after;
  if (list.anonymous !== true) return list.authorName || strings.admin.anonymousAuthor;
  return item.publishedBy !== null
    ? fill(strings.admin.anonymousOf, { name: item.publishedBy.name })
    : strings.admin.anonymousAuthor;
}

/** The list's own picture as staff knows it: the collage or cover, else its first preview. */
function Cover({ list, collage }: { list: ListSummary; collage: boolean }) {
  const src =
    (collage ? list.collageUrl : null) ?? list.coverImageUrl ?? list.previewImages[0] ?? null;
  return (
    <span className="queue__cover updates__cover" aria-hidden="true">
      {src !== null ? (
        <MediaImage src={src} alt="" loading="lazy" />
      ) : (
        <span className="queue__cover-none">{list.title}</span>
      )}
    </span>
  );
}

/** One side: the list as everybody sees it now, or as the Update would show it. */
function Side({ label, list, collage }: { label: string; list: ListSummary; collage: boolean }) {
  return (
    <figure className="updates__side">
      <figcaption className="updates__label">{label}</figcaption>
      <Cover list={list} collage={collage} />
      <p className="updates__title">{list.title}</p>
      <p className="updates__meta">{plural(strings.boards.cards, list.itemCount)}</p>
      {/* The Update has no collage of its own: its previews are what it would show. */}
      {!collage && list.previewImages.length > 0 && (
        <span className="updates__previews" aria-hidden="true">
          {list.previewImages.slice(0, 4).map((src) => (
            <MediaImage key={src} src={src} alt="" loading="lazy" />
          ))}
        </span>
      )}
    </figure>
  );
}

/** A picture on the edge: blurred until staff choose to look. */
function EdgePicture({ listId, name }: { listId: string; name: string }) {
  const [shown, setShown] = useState(false);
  return (
    <button
      type="button"
      className={shown ? "updates__edge" : "updates__edge updates__edge--blurred"}
      aria-label={strings.admin.showPicture}
      aria-pressed={shown}
      onClick={() => setShown((was) => !was)}
    >
      <MediaImage src={publishedAt(`published/${listId}/${name}`, "original")} alt="" />
    </button>
  );
}

const score = (value: number) => value.toFixed(2);

/** Why it waits: its words' score, and each picture on the edge with SafeSearch's words. */
function Why({ listId, why }: { listId: string; why: HeldWhy }) {
  const said = strings.admin.likelihood;
  const word = (value: string) => said[value as keyof typeof said] ?? said.UNKNOWN;
  return (
    <ul className="updates__why">
      {why.words !== null && (
        <li>{fill(strings.admin.updateWhyWords, { score: score(why.words.sexual) })}</li>
      )}
      {why.texts !== null && why.texts.sexual !== null && (
        <li>{fill(strings.thoughts.whyTexts, { score: score(why.texts.sexual) })}</li>
      )}
      {why.texts?.unchecked === true && <li>{strings.thoughts.whyUnchecked}</li>}
      {why.pictures.map((picture) => (
        <li key={picture.name} className="updates__why-picture">
          <EdgePicture listId={listId} name={picture.name} />
          <span>
            {fill(strings.admin.updateWhyPicture, {
              adult: word(picture.adult),
              racy: word(picture.racy),
              violence: word(picture.violence),
            })}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A list's cards by tier, words only: what changed is read side by side. */
function Cards({ list }: { list: PublishedList }) {
  const rows = [
    ...list.tiers.map((tier, at) => ({
      label: tier.label,
      cards: list.items.filter((item) => item.tierIndex === at),
    })),
    { label: "", cards: list.items.filter((item) => item.tierIndex == null) },
  ].filter((row) => row.cards.length > 0);
  return (
    <dl className="updates__cards">
      {rows.map((row, at) => (
        <div key={at} className="updates__row">
          <dt>{row.label || "·"}</dt>
          <dd>{row.cards.map((card) => card.title).join(", ")}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Both versions read whole, asked for when staff want to compare the cards. */
function Compare({ id, load }: { id: string; load: LoadUpdate }) {
  const loadOne = useCallback(() => load(id), [id, load]);
  const { state, retry } = useResource(id, loadOne);
  if (state.status === "loading") return <p className="updates__loading" aria-busy="true" />;
  if (state.status === "error") {
    return (
      <p className="updates__trouble" role="alert">
        {strings.admin.cardsFailed}{" "}
        <button type="button" className="queue__retry" onClick={retry}>
          {strings.mod.tryAgain}
        </button>
      </p>
    );
  }
  return (
    <div className="updates__compare">
      <div>
        <p className="updates__label">{strings.admin.updateNow}</p>
        <Cards list={state.value.before} />
      </div>
      <div>
        <p className="updates__label">{strings.admin.updateNew}</p>
        <Cards list={state.value.after} />
      </div>
    </div>
  );
}

function UpdateCard({
  item,
  now,
  approve,
  refuse,
  loadOne,
  onDone,
  onChanged,
}: {
  item: HeldUpdate;
  now: number;
  approve: ApproveUpdate;
  refuse: RefuseUpdate;
  loadOne: LoadUpdate;
  onDone: (notice: string) => void;
  onChanged: () => void;
}) {
  const [deciding, setDeciding] = useState<Deciding>({ status: "idle" });
  const [comparing, setComparing] = useState(false);
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  });
  // Nothing in the queue says whether it has new words: only the Update read whole does.
  const loadTexts = useCallback(async () => {
    const whole = await loadOne(item.id);
    // Another one was sent meanwhile: these words are not of the version on the card.
    if (whole.revision > item.revision) changed.current();
    if (whole.revision !== item.revision) throw new Error("Another Update");
    return updateTexts(whole);
  }, [loadOne, item.id, item.revision]);
  const edgy = item.why.pictures.map((picture) => picture.name);
  const texts = useCardTexts({
    load: loadTexts,
    expected: item.why.texts !== null,
    blurs: (url) => edgy.some((name) => url.includes(name)),
  });
  const acting = deciding.status === "acting";
  const title = useRef<HTMLHeadingElement>(null);
  const reasonField = useRef<HTMLTextAreaElement>(null);
  const refuseButton = useRef<HTMLButtonElement>(null);
  const writing = deciding.status === "writing";
  // The reason takes the place of the buttons: the focus goes into it and back.
  const wasWriting = useRef(false);
  useEffect(() => {
    if (writing && !wasWriting.current) reasonField.current?.focus();
    else if (!writing && wasWriting.current && deciding.status === "idle") {
      refuseButton.current?.focus();
    }
    wasWriting.current = writing;
  }, [writing, deciding.status]);

  const settle = (work: Promise<void>, notice: string, decision: Decision) => {
    setDeciding({ status: "acting" });
    work.then(
      () => onDone(notice),
      (reason: unknown) => {
        // The author sent a newer one meanwhile: the queue is read again, nothing decided.
        if (errorOf(reason).kind === "updateChanged") onChanged();
        else setDeciding({ status: "failed", decision });
      },
    );
  };

  const doApprove = () =>
    settle(approve(item.id, item.revision), strings.admin.updateApproved, { kind: "approve" });
  const doRefuse = (reason: string) =>
    settle(refuse(item.id, reason, item.revision), strings.admin.updateRefusedDone, {
      kind: "refuse",
      reason,
    });
  const again = (decision: Decision) => {
    title.current?.focus();
    if (decision.kind === "approve") doApprove();
    else doRefuse(decision.reason);
  };
  const reason = deciding.status === "writing" ? deciding.reason.trim() : "";

  return (
    <li className={acting ? "queue__card queue__card--acting" : "queue__card"}>
      {deciding.status === "failed" && (
        <p className="queue__bar" role="alert">
          <Icon name="cloud_off" className="queue__bar-icon" />
          {strings.mod.failedDecision}
          <button type="button" className="queue__retry" onClick={() => again(deciding.decision)}>
            {strings.mod.tryAgain}
          </button>
        </p>
      )}
      <div className="updates__body">
        <h3 ref={title} className="queue__title" tabIndex={-1}>
          {item.after.title}
        </h3>
        <p className="queue__byline">{fill(strings.card.by, { name: authorOf(item) })}</p>
        <p className="queue__when">
          {fill(strings.admin.updateSent, { when: agoText(item.submittedAt, now) })}
        </p>
        <div className="updates__sides">
          <Side label={strings.admin.updateNow} list={item.before} collage />
          <Icon name="chevron_right" className="updates__arrow" />
          <Side label={strings.admin.updateNew} list={item.after} collage={false} />
        </div>
        <Why listId={item.id} why={item.why} />
        {texts.block}
        <button
          type="button"
          className="btn btn--text updates__toggle"
          aria-expanded={comparing}
          onClick={() => setComparing((was) => !was)}
        >
          <span>{comparing ? strings.admin.hideCards : strings.admin.compareCards}</span>
        </button>
        {comparing && <Compare id={item.id} load={loadOne} />}

        {deciding.status === "writing" ? (
          <div
            className="queue__panel"
            role="group"
            aria-label={strings.admin.refuseUpdate}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                setDeciding({ status: "idle" });
              }
            }}
          >
            <label className="updates__reason">
              <span>{strings.admin.refuseReason}</span>
              <textarea
                ref={reasonField}
                value={deciding.reason}
                maxLength={REASON_LIMIT}
                rows={3}
                onChange={(event) => setDeciding({ status: "writing", reason: event.target.value })}
              />
            </label>
            <div className="queue__panel-actions">
              <Button onClick={() => setDeciding({ status: "idle" })}>{strings.mod.cancel}</Button>
              <button
                type="button"
                className="btn dialog__danger"
                disabled={reason === ""}
                onClick={() => doRefuse(reason)}
              >
                <span>{strings.admin.refuseSend}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="queue__actions">
            <Button
              variant="tonal"
              icon="check"
              onClick={doApprove}
              disabled={acting || !texts.ready}
            >
              {strings.admin.approveUpdate}
            </Button>
            <button
              ref={refuseButton}
              type="button"
              className="btn dialog__danger"
              onClick={() => setDeciding({ status: "writing", reason: "" })}
              disabled={acting}
            >
              <Icon name="close" className="btn__icon" />
              <span>{acting ? strings.mod.acting : strings.admin.refuseUpdate}</span>
            </button>
            <a
              className="btn btn--text queue__open"
              href={`/l/${encodeURIComponent(item.id)}`}
              target="_blank"
              rel="noopener"
            >
              <span>{strings.mod.openList}</span>
            </a>
          </div>
        )}
      </div>
    </li>
  );
}

function Queue({
  uid,
  load,
  loadOne,
  approve,
  refuse,
}: {
  uid: string;
  load: LoadUpdates;
  loadOne: LoadUpdate;
  approve: ApproveUpdate;
  refuse: RefuseUpdate;
}) {
  // Read again when an author sent a newer Update while staff looked.
  const [round, setRound] = useState(0);
  const loadFor = useCallback(() => load(), [load]);
  const { state, retry } = useResource(`${uid}:${round}`, loadFor);
  const [gone, setGone] = useState<readonly string[]>([]);
  const [now] = useState(() => Date.now());
  const [notice, setNotice] = useState<SnackbarNotice | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);
  const count = useRef<HTMLParagraphElement>(null);

  if (state.status === "loading") {
    return (
      <div className="queue queue--loading" aria-busy="true" aria-label={strings.admin.updates} />
    );
  }
  if (state.status === "error") {
    return (
      <div className="queue__trouble" role="alert">
        <p>{strings.admin.updatesFailed}</p>
        <Button variant="filled" icon="refresh" onClick={retry}>
          {strings.mod.tryAgain}
        </Button>
      </div>
    );
  }

  // The longest waiting first, as the backend sends them.
  const items = state.value.updates.filter((item) => !gone.includes(`${item.id}@${item.revision}`));
  const onDone = (item: HeldUpdate, text: string) => {
    setGone((ids) => [...ids, `${item.id}@${item.revision}`]);
    noteAdminDecision();
    setNotice({ text });
    count.current?.focus();
  };
  const onChanged = () => {
    setNotice({ text: strings.admin.updateChanged });
    setRound((was) => was + 1);
  };

  return (
    <>
      <div className="mod__head">
        <p ref={count} className="mod__count" tabIndex={-1}>
          {items.length === 0
            ? strings.admin.updatesEmptyTitle
            : plural(strings.admin.updatesCount, items.length)}
        </p>
      </div>
      {items.length === 0 ? (
        <div className="mod__empty">
          <Icon name="schedule" className="mod__empty-icon" />
          <p className="mod__empty-title">{strings.admin.updatesEmptyTitle}</p>
          <p className="mod__empty-body">{strings.admin.updatesEmptyBody}</p>
        </div>
      ) : (
        <ul className="queue" aria-label={strings.admin.updates}>
          {items.map((item) => (
            <UpdateCard
              key={`${item.id}@${item.revision}`}
              item={item}
              now={now}
              approve={approve}
              refuse={refuse}
              loadOne={loadOne}
              onDone={(text) => onDone(item, text)}
              onChanged={onChanged}
            />
          ))}
        </ul>
      )}
      <Snackbar notice={notice} onDone={clearNotice} />
    </>
  );
}

/**
 * Updates of lists people see, held for staff because their words or a new
 * picture are worth a look (Danylo's decision of 29.11.2026; CONTRACT,
 * Updates held for staff). Everybody sees the list as it was until staff
 * decide: Approve lets the Update out, Refuse drops it and tells its author why.
 */
export function UpdatesPane({
  load = loadHeldUpdates,
  loadOne = loadHeldUpdate,
  approve = approveUpdate,
  refuse = refuseUpdate,
}: {
  load?: LoadUpdates;
  loadOne?: LoadUpdate;
  approve?: ApproveUpdate;
  refuse?: RefuseUpdate;
}) {
  const { account } = useSession();
  return (
    <section className="mod">
      <h2 className="mod__title">{strings.admin.updates}</h2>
      {account?.kind === "signedIn" && (
        <Queue uid={account.uid} load={load} loadOne={loadOne} approve={approve} refuse={refuse} />
      )}
    </section>
  );
}

import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { errorOf, type ApiError } from "../../api/errors";
import type {
  PushAudience,
  PushMessage,
  PushOpens,
  PushPerson,
  PushPreview,
  PushSend,
  PushSent,
  PushTo,
} from "../../api/push";
import { findPushPeople, loadPushHistory, previewPush, sendPush } from "../../lib/api";
import { initialOf } from "../../lib/initial";
import { LOCALE_NAMES, LOCALES, isLocale, type Locale } from "../../lib/locale";
import { useResource } from "../../lib/useResource";
import { fill, formatLocale, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { ConfirmDialog } from "../../ui/ConfirmDialog";
import { MediaImage } from "../../ui/MediaImage";
import { onRadioKeys, radioTabIndex } from "../../ui/radioKeys";
import { Snackbar, type SnackbarNotice } from "../../ui/Snackbar";
import { ListPicker, type ListPickerDeps, type PickedList } from "./ListPicker";
import { PaneLoading } from "./PaneLoading";
import { PhonePreview } from "./PhonePreview";
import { isPushUid, uidOfProfileLink } from "./pushLinks";
import "./push.css";

export interface NotificationsDeps {
  people: (ask: { q: string } | { uid: string }) => Promise<PushPerson[]>;
  preview: (audience: PushAudience) => Promise<PushPreview>;
  send: (
    audience: PushAudience,
    message: PushMessage,
    previewId: string | null,
  ) => Promise<PushSent>;
  history: () => Promise<PushSend[]>;
  lists?: ListPickerDeps;
}

const notificationsDeps: NotificationsDeps = {
  people: findPushPeople,
  preview: previewPush,
  send: sendPush,
  history: loadPushHistory,
};

/** How long the person field waits after the last key before it asks. */
export const FIND_PERSON_AFTER_MS = 300;

const TITLE_MAX = 40;
const BODY_MAX = 120;

const dateTime = (ms: number) =>
  new Intl.DateTimeFormat(formatLocale(), { dateStyle: "medium", timeStyle: "short" }).format(ms);

/** One pill of radios, one Tab stop, as the theme switch is. */
function Segments<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; text: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const chosen = options.some((option) => option.value === value);
  return (
    // oxlint-disable-next-line jsx-a11y/interactive-supports-focus -- the radios inside take the focus, one Tab stop for the group
    <div
      className="push-seg"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(event) => onRadioKeys(event)}
    >
      {options.map((option, at) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          tabIndex={radioTabIndex(option.value === value, at === 0, !chosen)}
          className="push-seg__option"
          onClick={() => onChange(option.value)}
        >
          {option.text}
        </button>
      ))}
    </div>
  );
}

function Face({ photoUrl, name }: { photoUrl: string | null; name: string }) {
  return photoUrl !== null ? (
    <MediaImage className="admin-people__face" src={photoUrl} alt="" loading="lazy" />
  ) : (
    <span className="admin-people__face admin-people__face--initial" aria-hidden="true">
      {initialOf(name)}
    </span>
  );
}

type Found =
  { words: string; status: "ready"; people: PushPerson[] } | { words: string; status: "failed" };

/**
 * "Find a person": a name of two letters or more, or a link to their profile.
 * The one chosen stands as a card with how many of their phones take it.
 */
function PersonPicker({
  person,
  onChange,
  people,
}: {
  person: PushPerson | null;
  onChange: (person: PushPerson | null) => void;
  people: NotificationsDeps["people"];
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const hintId = useId();
  const words = query.trim();
  const linked = uidOfProfileLink(words);

  useEffect(() => {
    if (person !== null) return;
    if (linked === null && words.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      people(linked !== null ? { uid: linked } : { q: words }).then(
        (answer) => {
          if (!current) return;
          // A profile link names one person: chosen at once.
          if (linked !== null && answer[0] !== undefined && answer.length === 1)
            onChange(answer[0]);
          else setFound({ words, status: "ready", people: answer });
        },
        () => current && setFound({ words, status: "failed" }),
      );
    }, FIND_PERSON_AFTER_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [words, linked, person, people, onChange]);

  if (person !== null) {
    return (
      <div className="push-person">
        <Face photoUrl={person.photoUrl} name={person.name} />
        <span className="admin-people__text">
          <span className="admin-people__name">{person.name || strings.profile.someone}</span>
          <span className={person.phones === 0 ? "push-person__none" : "admin-people__meta"}>
            {person.phones === 0
              ? strings.push.noPhones
              : plural(strings.push.phones, person.phones)}
          </span>
        </span>
        <Button
          onClick={() => {
            setQuery("");
            setFound(null);
            onChange(null);
          }}
        >
          {strings.push.change}
        </Button>
      </div>
    );
  }

  const answer = found !== null && found.words === words ? found : null;
  return (
    <div className="push-field">
      <label className="field">
        <span className="visually-hidden">{strings.push.findPerson}</span>
        <input
          type="search"
          placeholder={strings.push.findPerson}
          aria-describedby={hintId}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <span id={hintId} className="field__label">
        {strings.push.findPersonHint}
      </span>
      {answer?.status === "failed" && (
        <p className="admin__bar" role="alert">
          {strings.push.findFailed}
        </p>
      )}
      {answer?.status === "ready" && answer.people.length === 0 && (
        <p className="admin-pane__note" role="status">
          {fill(strings.push.nobodyFound, { q: words })}
        </p>
      )}
      {answer?.status === "ready" && answer.people.length > 0 && (
        <ul className="admin-people admin-people--found" aria-label={strings.push.findPerson}>
          {answer.people.map((one) => (
            <li key={one.uid}>
              <button
                type="button"
                className="push-person push-person--choice"
                onClick={() => onChange(one)}
              >
                <Face photoUrl={one.photoUrl} name={one.name} />
                <span className="admin-people__text">
                  <span className="admin-people__name">{one.name || strings.profile.someone}</span>
                  <span className="admin-people__meta">
                    {one.phones === 0
                      ? strings.push.noPhones
                      : plural(strings.push.phones, one.phones)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Who a sending in the history went to: Me, the person's name, everybody, or those who searched. */
function toText(send: PushSend): string {
  switch (send.to) {
    case "me":
      return strings.push.me;
    case "person":
      return send.toName || strings.profile.someone;
    case "everyone":
      return send.lang !== undefined && isLocale(send.lang)
        ? `${strings.push.everyoneShort} · ${LOCALE_NAMES[send.lang]}`
        : strings.push.everyoneShort;
    case "searchers":
      return plural(strings.push.toSearchers, send.people ?? 0);
  }
}

/** What went wrong with a sending, in the owner's words; a count out of date is made again. */
export function pushTrouble(error: ApiError): string {
  switch (error.kind) {
    case "pushNotAllowed":
      return strings.push.notAllowed;
    case "pushRefused":
      if (error.code === "NO_DEVICES") return strings.push.noPhones;
      if (error.code === "NOBODY_WAITS") return strings.push.nobodyWaits;
      return strings.push.countAgain;
    case "tooManyRequests":
      return error.retryAt !== undefined
        ? fill(strings.push.tooSoon, { when: dateTime(error.retryAt) })
        : strings.push.failed;
    case "tooLarge":
      return strings.push.tooMany;
    case "invalid":
      return error.field === "listId" ? strings.push.listRefused : strings.push.failed;
    default:
      return strings.push.failed;
  }
}

type Counted =
  | { key: string; status: "loading" }
  | { key: string; status: "ready"; value: PushPreview }
  | { key: string; status: "failed" };

const keyOf = (audience: PushAudience | null): string =>
  audience === null
    ? ""
    : audience.to === "person"
      ? `person:${audience.uid}`
      : audience.to === "everyone"
        ? `everyone:${audience.lang ?? ""}`
        : "me";

/**
 * The owner's pushes to Android phones (Designer's brief of 11.12, evening, П3):
 * to Me, to one person or to everyone on Android, in one language or all, with
 * where a tap leads, a preview of the notification, how many phones it goes to,
 * Send to me first, a confirmation for anybody else, and the last twenty sent.
 * A pane only the owner sees; the backend refuses anybody else anyway.
 */
export function NotificationsPane({
  deps = notificationsDeps,
  now = Date.now,
}: {
  deps?: NotificationsDeps;
  now?: () => number;
}) {
  const [params] = useSearchParams();
  const askedUid = params.get("uid");
  const [to, setTo] = useState<PushTo>(isPushUid(askedUid) ? "person" : "me");
  const [person, setPerson] = useState<PushPerson | null>(null);
  const [askedNobody, setAskedNobody] = useState(false);
  const [lang, setLang] = useState<Locale | "">("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [opens, setOpens] = useState<PushOpens>("home");
  const [list, setList] = useState<PickedList | null>(null);
  const [counted, setCounted] = useState<Counted | null>(null);
  const [countRound, setCountRound] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [notice, setNotice] = useState<SnackbarNotice | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);
  const [historyRound, setHistoryRound] = useState(0);
  const loadHistory = useCallback(() => deps.history(), [deps]);
  const history = useResource(`push-history-${historyRound}`, loadHistory);

  // "Send a notification" from somebody's page, a list or a report: that person, chosen.
  const { people } = deps;
  useEffect(() => {
    if (!isPushUid(askedUid)) return;
    let current = true;
    people({ uid: askedUid }).then(
      (found) => {
        if (!current) return;
        if (found[0] !== undefined) setPerson(found[0]);
        else setAskedNobody(true);
      },
      () => current && setAskedNobody(true),
    );
    return () => {
      current = false;
    };
  }, [askedUid, people]);

  const audience: PushAudience | null =
    to === "me"
      ? { to: "me" }
      : to === "person"
        ? person === null
          ? null
          : { to: "person", uid: person.uid }
        : { to: "everyone", lang: lang === "" ? null : lang };
  const audienceKey = keyOf(audience);

  // The phones are counted again when the audience changes, and after each sending.
  const { preview } = deps;
  useEffect(() => {
    if (audience === null) return;
    let current = true;
    const key = audienceKey;
    setCounted({ key, status: "loading" });
    preview(audience).then(
      (value) => current && setCounted({ key, status: "ready", value }),
      () => current && setCounted({ key, status: "failed" }),
    );
    return () => {
      current = false;
    };
    // The key stands for the audience, which is a new object each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audienceKey, countRound, preview]);

  const count = counted !== null && counted.key === audienceKey ? counted : null;
  const ready = count?.status === "ready" ? count.value : null;
  const titleMax = ready?.limits.titleMax ?? TITLE_MAX;
  const bodyMax = ready?.limits.bodyMax ?? BODY_MAX;
  const nextAt = ready !== null && ready.nextAllowedAtMs > now() ? ready.nextAllowedAtMs : null;

  const chooseTo = (next: PushTo) => {
    setTo(next);
    setTrouble(null);
    // Only a push to oneself may open the admin.
    if (next !== "me" && opens === "admin") setOpens("home");
  };

  const message: PushMessage = {
    title: title.trim(),
    body: text.trim(),
    opens,
    ...(opens === "list" && list !== null ? { listId: list.id } : {}),
  };
  const written =
    message.title !== "" &&
    message.body !== "" &&
    [...message.title].length <= titleMax &&
    [...message.body].length <= bodyMax &&
    (opens !== "list" || list !== null);
  const canSend =
    written && audience !== null && ready !== null && ready.devices > 0 && nextAt === null;

  const fail = (reason: unknown) => {
    const error = errorOf(reason);
    setTrouble(pushTrouble(error));
    // A count used up, out of date or never made is made again, for the next press.
    if (error.kind === "pushRefused" || error.kind === "pushNotAllowed")
      setCountRound((n) => n + 1);
  };

  const sendNow = (target: PushAudience, previewId: string | null, first: boolean) => {
    setBusy(true);
    setTrouble(null);
    deps.send(target, message, previewId).then(
      (sent) => {
        setBusy(false);
        setConfirming(false);
        setNotice({ text: plural(strings.push.sent, sent.sent) });
        setHistoryRound((n) => n + 1);
        if (!first) {
          // Each sending counts against the next and uses up its count: both asked again.
          setCountRound((n) => n + 1);
          setTitle("");
          setText("");
        }
      },
      (reason: unknown) => {
        setBusy(false);
        setConfirming(false);
        fail(reason);
      },
    );
  };

  const onSend = () => {
    if (audience === null || ready === null) return;
    if (audience.to === "me") return sendNow(audience, null, false);
    // A count for everybody is good for ten minutes: an old one is made again first.
    if (audience.to === "everyone" && (ready.expiresAtMs ?? Infinity) <= now()) {
      setTrouble(strings.push.countAgain);
      setCountRound((n) => n + 1);
      return;
    }
    setTrouble(null);
    setConfirming(true);
  };

  const opensChoices: { value: PushOpens; text: string }[] = [
    { value: "home", text: strings.push.home },
    { value: "community", text: strings.push.community },
    { value: "list", text: strings.push.aList },
    ...(to === "me" ? [{ value: "admin" as const, text: strings.push.admin }] : []),
  ];

  let reach: ReactNode = null;
  if (audience !== null) {
    reach =
      count === null || count.status === "loading" ? (
        <p className="push-reach" role="status">
          {strings.push.counting}
        </p>
      ) : count.status === "failed" ? (
        <p className="push-reach push-reach--trouble" role="status">
          {strings.push.countFailed}{" "}
          <button type="button" className="push-link" onClick={() => setCountRound((n) => n + 1)}>
            {strings.feed.tryAgain}
          </button>
        </p>
      ) : count.value.devices === 0 ? (
        <p className="push-reach push-reach--trouble" role="status">
          {strings.push.noPhones}
        </p>
      ) : (
        <p className="push-reach" role="status">
          {plural(strings.push.goesTo, count.value.devices)}
          {nextAt !== null && <> · {fill(strings.push.nextAt, { when: dateTime(nextAt) })}</>}
        </p>
      );
  }

  return (
    <section className="admin-pane push" aria-labelledby="admin-push">
      <header className="admin-pane__head">
        <h2 id="admin-push" className="admin-pane__title">
          {strings.push.pane}
        </h2>
        <p className="admin-pane__count">{strings.push.paneNote}</p>
      </header>

      <div className="push-form">
        <div className="push-field">
          <span className="field__label">{strings.push.to}</span>
          <Segments
            label={strings.push.to}
            value={to}
            onChange={chooseTo}
            options={[
              { value: "me", text: strings.push.me },
              { value: "person", text: strings.push.person },
              { value: "everyone", text: strings.push.everyone },
            ]}
          />
        </div>

        {to === "person" && (
          <>
            {askedNobody && person === null && (
              <p className="admin-pane__note" role="status">
                {fill(strings.push.nobodyFound, { q: askedUid ?? "" })}
              </p>
            )}
            <PersonPicker person={person} onChange={setPerson} people={deps.people} />
          </>
        )}

        {to === "everyone" && (
          <label className="field">
            <span className="field__label">{strings.push.language}</span>
            <select value={lang} onChange={(event) => setLang(event.target.value as Locale | "")}>
              <option value="">{strings.push.allLanguages}</option>
              {LOCALES.map((tag) => (
                <option key={tag} value={tag}>
                  {LOCALE_NAMES[tag]}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="field">
          <span className="field__label">{strings.push.title}</span>
          <input
            type="text"
            value={title}
            maxLength={titleMax}
            onChange={(event) => setTitle(event.target.value.replace(/\n/g, " "))}
          />
          <span className="field__counter" aria-hidden="true">
            {[...title].length} / {titleMax}
          </span>
        </label>

        <label className="field">
          <span className="field__label">{strings.push.text}</span>
          <textarea
            value={text}
            maxLength={bodyMax}
            rows={3}
            onChange={(event) => setText(event.target.value)}
          />
          <span className="field__counter" aria-hidden="true">
            {[...text].length} / {bodyMax}
          </span>
        </label>

        <div className="push-field">
          <span className="field__label">{strings.push.opens}</span>
          <Segments
            label={strings.push.opens}
            value={opens}
            onChange={setOpens}
            options={opensChoices}
          />
        </div>
        {opens === "list" && <ListPicker value={list} onChange={setList} deps={deps.lists} />}

        <PhonePreview title={title} text={text} />
        {reach}

        {trouble !== null && (
          <p className="admin__bar" role="alert">
            {trouble}
          </p>
        )}

        <div className="push-actions">
          {to !== "me" && (
            <Button
              variant="outlined"
              disabled={!written || busy}
              onClick={() => sendNow({ to: "me" }, null, true)}
            >
              {strings.push.sendToMeFirst}
            </Button>
          )}
          <Button variant="filled" disabled={!canSend || busy} onClick={onSend}>
            {busy && !confirming ? strings.push.sending : strings.push.send}
          </Button>
        </div>
      </div>

      <section className="push-history" aria-labelledby="admin-push-history">
        <h3 id="admin-push-history" className="push-history__title">
          {strings.push.history}
        </h3>
        {history.state.status === "loading" ? (
          <PaneLoading />
        ) : history.state.status === "error" ? (
          <div className="admin__trouble" role="alert">
            <p>{strings.push.historyFailed}</p>
            <Button variant="tonal" icon="refresh" onClick={history.retry}>
              {strings.feed.tryAgain}
            </Button>
          </div>
        ) : history.state.value.length === 0 ? (
          <p className="admin-pane__note">{strings.push.historyNone}</p>
        ) : (
          <ul className="admin-topics">
            {history.state.value.map((send) => (
              <li key={send.id} className="admin-topics__row">
                <span className="admin-topics__text">
                  <span className="admin-topics__name">{send.title ?? strings.push.ownWords}</span>
                  <span className="admin-topics__meta">
                    {[dateTime(send.atMs), toText(send), plural(strings.push.sent, send.sent)].join(
                      " · ",
                    )}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {confirming && audience !== null && ready !== null && (
        <ConfirmDialog
          title={
            audience.to === "person" && person !== null
              ? fill(strings.push.confirmPerson, { name: person.name || strings.profile.someone })
              : plural(strings.push.confirmPhones, ready.devices)
          }
          body={strings.push.cantTakeBack}
          confirmLabel={strings.push.sendNow}
          busyLabel={strings.push.sending}
          cancelLabel={strings.push.cancel}
          tone="plain"
          narrow
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={() => sendNow(audience, ready.previewId ?? null, false)}
        />
      )}
      <Snackbar notice={notice} onDone={clearNotice} />
    </section>
  );
}

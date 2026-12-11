import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { errorOf } from "../../api/errors";
import type { SearchNotice } from "../../api/push";
import { previewSearchNotice, sendSearchNotice } from "../../lib/api";
import { fill, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { useModal } from "../../ui/useModal";
import { ListPicker, type ListPickerDeps, type PickedList } from "./ListPicker";
import { PhonePreview } from "./PhonePreview";
import { pushTrouble } from "./NotificationsPane";
import "./push.css";

export interface SearchNoticeDeps {
  preview: (searches: readonly string[]) => Promise<{ people: number; devices: number }>;
  send: (notice: SearchNotice) => Promise<{ people: number; devices: number; sent: number }>;
  lists?: ListPickerDeps;
}

export const searchNoticeDeps: SearchNoticeDeps = {
  preview: previewSearchNotice,
  send: sendSearchNotice,
};

/** The backend tells at most ten searches at once. */
export const NOTICE_SEARCHES_MAX = 10;
const TITLE_MAX = 40;
const BODY_MAX = 120;

type Counted =
  | { key: string; status: "loading" }
  | { key: string; status: "ready"; people: number }
  | { key: string; status: "failed" };

/**
 * "Notify them…" (Designer's brief of 11.12, П4): the list made for a search
 * people wait for, and similar searches told with it. The title and the text
 * left as they are go out as each phone's own words in its own language; once
 * the owner changes them, the owner's words go as they are. "Goes to {n}
 * people", then "Send to {n} people?" before anything goes.
 */
export function SearchNoticeDialog({
  first,
  waiting,
  deps = searchNoticeDeps,
  onSent,
  onCancel,
}: {
  /** The search whose Notify them… was pressed. */
  first: string;
  /** Every search somebody waits for, to tell with it. */
  waiting: readonly string[];
  deps?: SearchNoticeDeps;
  onSent: (sent: { people: number; sent: number }) => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<readonly string[]>([first]);
  const [list, setList] = useState<PickedList | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [body, setBody] = useState<string | null>(null);
  const [counted, setCounted] = useState<Counted | null>(null);
  const [step, setStep] = useState<"form" | "confirm">("form");
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useModal(box, () => {
    if (!busy) onCancel();
  });

  const key = chosen.join("\n");
  const { preview } = deps;
  useEffect(() => {
    if (chosen.length === 0) return;
    let current = true;
    setCounted({ key, status: "loading" });
    preview(chosen).then(
      (answer) => current && setCounted({ key, status: "ready", people: answer.people }),
      () => current && setCounted({ key, status: "failed" }),
    );
    return () => {
      current = false;
    };
    // The key stands for the searches chosen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, round, preview]);

  const count = counted !== null && counted.key === key ? counted : null;
  const people = count?.status === "ready" ? count.people : null;
  const defaultTitle = list === null ? "" : fill(strings.push.defaultTitle, { name: list.title });
  const shownTitle = title ?? defaultTitle;
  const shownBody = body ?? strings.push.defaultText;
  // Words left as they were are the phones' own; anything else is the owner's.
  const ownTitle =
    title !== null && title.trim() !== "" && title.trim() !== defaultTitle ? title.trim() : null;
  const ownBody =
    body !== null && body.trim() !== "" && body.trim() !== strings.push.defaultText
      ? body.trim()
      : null;
  const fits =
    (ownTitle === null || [...ownTitle].length <= TITLE_MAX) &&
    (ownBody === null || [...ownBody].length <= BODY_MAX);
  const canSend = list !== null && chosen.length > 0 && people !== null && people > 0 && fits;

  const toggle = (q: string) =>
    setChosen((before) =>
      before.includes(q)
        ? before.filter((one) => one !== q)
        : before.length < NOTICE_SEARCHES_MAX
          ? [...before, q]
          : before,
    );

  const send = () => {
    if (list === null) return;
    setBusy(true);
    setTrouble(null);
    deps.send({ searches: chosen, listId: list.id, title: ownTitle, body: ownBody }).then(
      (answer) => {
        setBusy(false);
        onSent({ people: answer.people, sent: answer.sent });
      },
      (reason: unknown) => {
        setBusy(false);
        setStep("form");
        setTrouble(pushTrouble(errorOf(reason)));
        setRound((n) => n + 1);
      },
    );
  };

  return createPortal(
    <div className="scrim" onClick={busy ? undefined : onCancel}>
      <div
        ref={box}
        className="dialog push-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="push-notice-title"
        onClick={(event) => event.stopPropagation()}
      >
        {step === "confirm" && people !== null ? (
          <>
            <h2 id="push-notice-title" className="dialog__title">
              {plural(strings.push.confirmPeople, people)}
            </h2>
            <p className="dialog__body">{strings.push.cantTakeBack}</p>
            <div className="dialog__actions">
              <Button disabled={busy} onClick={() => setStep("form")}>
                {strings.push.cancel}
              </Button>
              <Button variant="filled" disabled={busy} onClick={send}>
                {busy ? strings.push.sending : strings.push.sendNow}
              </Button>
            </div>
          </>
        ) : (
          <>
            <h2 id="push-notice-title" className="dialog__title">
              {strings.push.notifyThem.replace(/…$/, "")}
            </h2>
            <fieldset className="push-searches">
              <legend className="field__label">{strings.push.searches}</legend>
              {waiting.map((q) => (
                <label key={q}>
                  <input
                    type="checkbox"
                    checked={chosen.includes(q)}
                    disabled={!chosen.includes(q) && chosen.length >= NOTICE_SEARCHES_MAX}
                    onChange={() => toggle(q)}
                  />
                  <span>{q}</span>
                </label>
              ))}
            </fieldset>
            <ListPicker value={list} onChange={setList} deps={deps.lists} />
            <label className="field">
              <span className="field__label">{strings.push.title}</span>
              <input
                type="text"
                value={shownTitle}
                maxLength={Math.max(TITLE_MAX, [...defaultTitle].length)}
                onChange={(event) => setTitle(event.target.value.replace(/\n/g, " "))}
              />
            </label>
            <label className="field">
              <span className="field__label">{strings.push.text}</span>
              <textarea
                value={shownBody}
                maxLength={BODY_MAX}
                rows={3}
                onChange={(event) => setBody(event.target.value)}
              />
            </label>
            {ownTitle === null && ownBody === null && (
              <p className="admin-pane__note">{strings.push.ownLanguage}</p>
            )}
            <PhonePreview title={shownTitle} text={shownBody} />
            <p className="push-reach" role="status">
              {count === null || count.status === "loading"
                ? strings.push.counting
                : count.status === "failed"
                  ? strings.push.countFailed
                  : plural(strings.push.goesToPeople, count.people)}
            </p>
            {trouble !== null && (
              <p className="admin__bar" role="alert">
                {trouble}
              </p>
            )}
            <div className="dialog__actions">
              <Button onClick={onCancel}>{strings.push.cancel}</Button>
              <Button variant="filled" disabled={!canSend} onClick={() => setStep("confirm")}>
                {strings.push.send}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

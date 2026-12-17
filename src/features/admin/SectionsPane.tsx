import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { useBlocker } from "react-router";
import type { AdminRole, AdminSections } from "../../api/admin";
import { ApiFailure, errorOf } from "../../api/errors";
import type { SectionStats } from "../../api/sections";
import { loadAdminSections, saveSectionOrder } from "../../lib/api";
import { useResource } from "../../lib/useResource";
import { fill, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { PaneLoading } from "./PaneLoading";
import { Snackbar, type SnackbarNotice } from "../../ui/Snackbar";
import { useModal } from "../../ui/useModal";
import { sectionOf, sectionStyle, type Section } from "../sections/model";
import type { EditorDeps } from "../sections/editorDeps";
import { SectionBackdrop } from "../sections/SectionBackdrop";
import { SectionEditor } from "../sections/SectionEditor";
import { sectionsStore } from "../sections/useSections";
import {
  carried,
  changesOf,
  isChanged,
  LOCKED,
  moveRow,
  saveOf,
  setShown,
  type OrderRow,
} from "./order";
import { sectionWrites, type SectionWrites } from "./sectionWrites";

export interface SectionsPaneDeps {
  load: () => Promise<AdminSections>;
  save: (
    ids: string[],
    hidden: string[],
    version: number | undefined,
  ) => Promise<{ version: number }>;
}

const paneDeps: SectionsPaneDeps = { load: loadAdminSections, save: saveSectionOrder };

/** A quiet read of the order's version: the one it replaces and the one it read. */
type VersionRead = { from: number | undefined; to: number | undefined } | null;

/** How near the window's edge a dragged row scrolls the page, and by how much a move. */
const SCROLL_EDGE = 64;
const SCROLL_STEP = 16;

/** Rows from what the backend sent, waiting and merged sections left to the queue. */
function rowsOf(answer: AdminSections): OrderRow[] {
  const listed = answer.sections.filter(
    (one) => one.status === undefined || one.status === "approved",
  );
  // The order saved here, by place: the backend's own order puts the sections
  // the reader follows first, and a followed one came back to the top after
  // every Save. Places tie only for sections never placed, kept as sent.
  const placed = listed
    .map((one, at) => ({ one, at }))
    .sort(
      (a, b) =>
        (a.one.rank ?? Number.MAX_SAFE_INTEGER) - (b.one.rank ?? Number.MAX_SAFE_INTEGER) ||
        a.at - b.at,
    )
    .map(({ one }) => one);
  const rows = placed.map((one) => ({ id: one.id, shown: one.hidden !== true }));
  // Other closes the list whatever the backend's order says.
  return [...rows.filter((row) => row.id !== LOCKED), ...rows.filter((row) => row.id === LOCKED)];
}

function summaryOf(saved: readonly OrderRow[], edited: readonly OrderRow[]): string {
  const changes = changesOf(saved, edited);
  const parts = [
    ...(changes.moved ? [strings.admin.changedOrder] : []),
    ...(changes.toggled > 0 ? [plural(strings.admin.changedShown, changes.toggled)] : []),
  ];
  return fill(strings.admin.unsaved, { what: parts.join(strings.admin.and) });
}

/**
 * Leaving with changes not saved: a question the keyboard is taken into,
 * with Stay first, and Escape or a click outside it are Stay too.
 */
function LeaveDialog({ stay, leave }: { stay: () => void; leave: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useModal(box, stay);
  return createPortal(
    <div className="scrim" onClick={stay}>
      <div
        ref={box}
        className="dialog dialog--narrow"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="admin-leave-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="admin-leave-title" className="dialog__title">
          {strings.admin.leaveTitle}
        </h2>
        <div className="dialog__actions">
          <Button onClick={stay}>{strings.admin.stay}</Button>
          <Button variant="filled" onClick={leave}>
            {strings.admin.leave}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

interface SectionsPaneProps {
  adminRole: AdminRole;
  deps?: SectionsPaneDeps;
  /** The owner's New section and Edit, and what their form leans on. */
  writes?: SectionWrites;
  editor?: EditorDeps;
}

type Editing = { kind: "create" } | { kind: "edit"; id: string } | null;

/**
 * The order of the sections and which are shown, for the site and the app,
 * kept by one Save: the order is one decision, so it is written whole, and a
 * Save made over somebody else's is refused rather than lost.
 */
export function SectionsPane({
  adminRole: role,
  deps = paneDeps,
  writes = sectionWrites,
  editor,
}: SectionsPaneProps) {
  const [round, setRound] = useState(0);
  const load = useCallback(() => deps.load(), [deps]);
  const { state } = useResource(String(round), load);
  const answer = state.status === "ready" ? state.value : null;
  const [saved, setSaved] = useState<OrderRow[] | null>(null);
  const [edited, setEdited] = useState<OrderRow[] | null>(null);
  const [version, setVersion] = useState<number | undefined>(undefined);
  const [lifted, setLifted] = useState<{ id: string; from: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<SnackbarNotice | null>(null);
  const [announce, setAnnounce] = useState("");
  const clearNotice = useCallback(() => setNotice(null), []);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const listRef = useRef<HTMLOListElement>(null);
  // The row a pointer holds: where in it the pointer took it, and where the pointer is now.
  const drag = useRef<{ id: string; grab: number; y: number } | null>(null);
  // The quiet read of the version after an edit, while it is on the way: a Save
  // pressed meanwhile waits for it. It answers the version it read and the one
  // it replaces, or null when the order moved elsewhere and the old one stays.
  const reading = useRef<Promise<VersionRead> | null>(null);
  // The version an edit moved past when the quiet read of the new one failed:
  // while it is still the one held, Save reads the order before it sends, so
  // one's own edit is not taken for somebody else's change. QA W53.
  const staleVersion = useRef<{ version: number | undefined } | null>(null);

  // The held row sits under the pointer, inside the list, while the others keep
  // their places; the answer is its middle, measured from the list's top.
  const place = useCallback((): number | null => {
    const held = drag.current;
    const list = listRef.current;
    const node = held === null ? undefined : rowRefs.current.get(held.id);
    if (held === null || list === null || node === undefined) return null;
    const room = list.clientHeight - node.offsetHeight;
    const top = Math.min(Math.max(held.y - held.grab - list.getBoundingClientRect().top, 0), room);
    node.style.transform = `translateY(${top - node.offsetTop}px)`;
    return top + node.offsetHeight / 2;
  }, []);
  const [editing, setEditing] = useState<Editing>(null);
  // What an edit made of a section, shown at once without asking for the whole order again.
  const [edits, setEdits] = useState<ReadonlyMap<string, SectionStats>>(new Map());
  // A section created by hand is read back with the order; edits not yet saved stay on top.
  const [carrying, setCarrying] = useState(false);
  // A row that changed places under the pointer moves back under it before the frame is drawn.
  useLayoutEffect(() => {
    place();
  }, [edited, place]);

  // A fresh answer becomes what is saved and what is being edited.
  const [seen, setSeen] = useState<AdminSections | null>(null);
  if (answer !== null && answer !== seen) {
    setSeen(answer);
    const rows = rowsOf(answer);
    setSaved(rows);
    setEdited(carrying && saved !== null && edited !== null ? carried(rows, saved, edited) : rows);
    setCarrying(false);
    setEdits(new Map());
    setVersion(answer.version ?? undefined);
    setConflict(false);
  }

  const owner = role === "owner";
  const changed = saved !== null && edited !== null && isChanged(changesOf(saved, edited));

  // Leaving with changes asks first: another pane, a link, or the tab itself.
  const blocker = useBlocker(changed);
  useEffect(() => {
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  // A failed answer leaves no rows behind it, so it is said before the wait is.
  if (state.status === "error") {
    return (
      <div className="admin__trouble" role="alert">
        <p>{strings.admin.failed}</p>
        <Button variant="tonal" icon="refresh" onClick={() => setRound((n) => n + 1)}>
          {strings.feed.tryAgain}
        </Button>
      </div>
    );
  }
  if (state.status === "loading" || edited === null || saved === null || answer === null) {
    return <PaneLoading />;
  }

  const statsOf = (id: string): SectionStats | undefined =>
    edits.get(id) ?? answer.sections.find((one) => one.id === id);
  const byId = new Map(answer.sections.map((one) => [one.id, sectionOf(edits.get(one.id) ?? one)]));
  const section = (id: string): Section | undefined => byId.get(id);
  const editingStats = editing?.kind === "edit" ? statsOf(editing.id) : undefined;
  const nameOf = (id: string) => section(id)?.name ?? id;

  const move = (from: number, to: number) => {
    const next = moveRow(edited, from, to);
    setEdited(next);
    const id = edited[from]?.id ?? "";
    const at = next.findIndex((row) => row.id === id);
    setAnnounce(fill(strings.admin.movedTo, { name: nameOf(id), n: at + 1, total: next.length }));
  };

  const onHandleKey = (event: KeyboardEvent, index: number, id: string) => {
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      move(index, index + (event.key === "ArrowUp" ? -1 : 1));
      return;
    }
    if (event.key === " ") {
      event.preventDefault();
      setLifted(lifted?.id === id ? null : { id, from: index });
      return;
    }
    // The arrows and Escape belong to the lifted row's own handle.
    if (lifted?.id !== id) return;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      move(index, index + (event.key === "ArrowUp" ? -1 : 1));
    } else if (event.key === "Escape") {
      event.preventDefault();
      move(index, lifted.from);
      setLifted(null);
    }
  };

  // A drag: a mouse takes a row anywhere but its controls, a finger by the
  // handle, so the page still scrolls under a thumb. The row follows the
  // pointer and takes the place of whichever row its middle passes. The list
  // holds the pointer, not the row: a row moving down is taken out and put
  // back by React, and the browser lets go of a pointer its node held.
  const onPointerDown = (event: PointerEvent<HTMLLIElement>, index: number, id: string) => {
    if (event.button !== 0) return;
    const target = event.target as Element;
    const byHandle = target.closest(".admin-order__handle") !== null;
    const byRow =
      event.pointerType === "mouse" && target.closest("button, input, label, a") === null;
    if (!byHandle && !byRow) return;
    if (byRow) event.preventDefault();
    const node = event.currentTarget;
    listRef.current?.setPointerCapture(event.pointerId);
    drag.current = { id, grab: event.clientY - node.getBoundingClientRect().top, y: event.clientY };
    setLifted({ id, from: index });
  };
  const onPointerMove = (event: PointerEvent<HTMLOListElement>) => {
    const held = drag.current;
    if (held === null || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    held.y = event.clientY;
    // Near the window's edge the page scrolls along, for a list longer than the window.
    if (event.clientY < SCROLL_EDGE) window.scrollBy(0, -SCROLL_STEP);
    else if (event.clientY > window.innerHeight - SCROLL_EDGE) window.scrollBy(0, SCROLL_STEP);
    const middle = place();
    if (middle === null) return;
    const from = edited.findIndex((row) => row.id === held.id);
    const to = edited.filter((row) => {
      const node = row.id === held.id ? undefined : rowRefs.current.get(row.id);
      return node !== undefined && node.offsetTop + node.offsetHeight / 2 < middle;
    }).length;
    if (to !== from) move(from, to);
  };
  const onPointerUp = () => {
    const held = drag.current;
    if (held === null) return;
    drag.current = null;
    rowRefs.current.get(held.id)?.style.removeProperty("transform");
    setLifted(null);
  };

  const save = () => {
    setSaving(true);
    setFailed(false);
    const { ids, hidden } = saveOf(edited);
    const waiting = reading.current ?? Promise.resolve(null);
    const was = { version, rows: saved };
    const against = waiting.then((read) => {
      if (read !== null && read.from === version) return read.to;
      if (staleVersion.current === null || staleVersion.current.version !== version) {
        return version;
      }
      // The version after one's own edit is not known: read it now. The
      // order moved elsewhere meanwhile is a conflict; a read that fails
      // says only that the Save did not go.
      return deps.load().then((fresh) => {
        if (isChanged(changesOf(was.rows, rowsOf(fresh)))) {
          throw new ApiFailure({ kind: "conflict" });
        }
        staleVersion.current = null;
        return fresh.version ?? undefined;
      });
    });
    against
      .then((sent) => deps.save(ids, hidden, sent))
      .then(
        (answered) => {
          setSaving(false);
          setSaved(edited);
          setVersion(answered.version);
          setNotice({ text: strings.admin.orderSaved });
          // The front page reads the sections again, in the new order.
          sectionsStore.invalidate();
        },
        (reason: unknown) => {
          setSaving(false);
          const error = errorOf(reason);
          if (error.kind === "conflict") setConflict(true);
          else setFailed(true);
        },
      );
  };

  const hiddenCount = edited.filter((row) => !row.shown).length;
  return (
    <section className="admin-pane" aria-labelledby="admin-sections">
      <header className="admin-pane__head">
        <h2 id="admin-sections" className="admin-pane__title">
          {strings.admin.sections}
        </h2>
        <p className="admin-pane__count">
          {[
            plural(strings.sections.count, edited.length),
            ...(hiddenCount > 0 ? [plural(strings.admin.hiddenCount, hiddenCount)] : []),
          ].join(" · ")}
        </p>
        {owner && (
          <Button variant="tonal" icon="add" onClick={() => setEditing({ kind: "create" })}>
            {strings.admin.newSection}
          </Button>
        )}
      </header>
      {!owner && <p className="admin-pane__note">{strings.admin.viewOnly}</p>}
      <ol
        ref={listRef}
        className={owner ? "admin-order admin-order--owner" : "admin-order"}
        {...(owner ? { onPointerMove, onPointerUp, onPointerCancel: onPointerUp } : {})}
      >
        {edited.map((row, index) => {
          const one = section(row.id);
          const locked = row.id === LOCKED;
          return (
            <li
              key={row.id}
              ref={(node) => {
                if (node === null) rowRefs.current.delete(row.id);
                else rowRefs.current.set(row.id, node);
              }}
              className={[
                "admin-order__row",
                row.shown ? "" : "admin-order__row--hidden",
                lifted?.id === row.id ? "admin-order__row--lifted" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              {...(owner && !locked
                ? {
                    onPointerDown: (event: PointerEvent<HTMLLIElement>) =>
                      onPointerDown(event, index, row.id),
                  }
                : {})}
            >
              {owner && !locked ? (
                <button
                  type="button"
                  className="admin-order__handle"
                  aria-label={fill(strings.admin.move, { name: nameOf(row.id) })}
                  aria-pressed={lifted?.id === row.id}
                  onKeyDown={(event) => onHandleKey(event, index, row.id)}
                  // Tabbing on puts the row down where it is. A row moved by
                  // the arrows is taken out and put back, and its blur names
                  // nothing to go to: that keeps it lifted.
                  onBlur={(event) => {
                    if (event.relatedTarget !== null && drag.current === null) {
                      setLifted((before) => (before?.id === row.id ? null : before));
                    }
                  }}
                >
                  <Icon name="drag_indicator" />
                </button>
              ) : (
                <span className="admin-order__handle admin-order__handle--still" aria-hidden="true">
                  <Icon name={locked ? "lock" : "drag_indicator"} />
                </span>
              )}
              <span className="admin-order__number">{index + 1}</span>
              {one !== undefined && (
                <span
                  className={
                    one.picture === null
                      ? "admin-order__thumb"
                      : "admin-order__thumb admin-order__thumb--pictured"
                  }
                  style={sectionStyle(one)}
                  aria-hidden="true"
                >
                  <SectionBackdrop section={one} />
                  <Icon name={one.icon} />
                </span>
              )}
              <span className="admin-order__text">
                <span className="admin-order__name">{nameOf(row.id)}</span>
                <span className="admin-order__meta">
                  {row.shown
                    ? [
                        plural(strings.sections.lists, one?.listCount ?? 0),
                        plural(strings.sections.followers, one?.followerCount ?? 0),
                      ].join(" · ")
                    : strings.admin.hiddenLine}
                </span>
              </span>
              {owner && !locked && (
                <label className="admin-switch">
                  <span className="admin-switch__label">{strings.admin.shown}</span>
                  <input
                    type="checkbox"
                    role="switch"
                    className="switch"
                    checked={row.shown}
                    aria-label={fill(strings.admin.shownOf, { name: nameOf(row.id) })}
                    onChange={(event) => setEdited(setShown(edited, row.id, event.target.checked))}
                  />
                </label>
              )}
              {owner && (
                <button
                  type="button"
                  className="admin-order__edit"
                  aria-label={fill(strings.admin.editOf, { name: nameOf(row.id) })}
                  title={strings.admin.edit}
                  onClick={() => setEditing({ kind: "edit", id: row.id })}
                >
                  <Icon name="edit" />
                </button>
              )}
            </li>
          );
        })}
      </ol>
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>

      {(changed || conflict) && (
        <div className="admin-save" role="region" aria-label={strings.admin.unsavedRegion}>
          {conflict ? (
            <>
              <p className="admin-save__text" role="alert">
                {strings.admin.conflict}
              </p>
              <Button onClick={() => setRound((n) => n + 1)}>{strings.admin.reload}</Button>
            </>
          ) : (
            <>
              <p className="admin-save__text">
                {failed ? strings.admin.saveFailed : summaryOf(saved, edited)}
              </p>
              <Button
                onClick={() => {
                  setEdited(saved);
                  // What failed to save is gone too: the next change is only unsaved.
                  setFailed(false);
                }}
                disabled={saving}
              >
                {strings.admin.discard}
              </Button>
              <Button variant="filled" onClick={save} disabled={saving}>
                {saving ? strings.admin.saving : strings.admin.save}
              </Button>
            </>
          )}
        </div>
      )}

      {blocker.state === "blocked" && (
        <LeaveDialog stay={() => blocker.reset()} leave={() => blocker.proceed()} />
      )}

      {editing?.kind === "create" && (
        <SectionEditor
          mode="create"
          send={writes.create}
          deps={editor}
          onClose={() => setEditing(null)}
          onDone={(made) => {
            setEditing(null);
            setNotice({ text: fill(strings.admin.sectionCreated, { name: sectionOf(made).name }) });
            // Read back with the order, at its end before Other; nothing to Save for it.
            setCarrying(true);
            setRound((n) => n + 1);
            sectionsStore.invalidate();
          }}
        />
      )}
      {editingStats !== undefined && (
        <SectionEditor
          mode="edit"
          section={editingStats}
          send={(changes) => writes.edit(editingStats.id, changes)}
          deps={editor}
          onClose={() => setEditing(null)}
          onDone={(stored) => {
            setEditing(null);
            setEdits(new Map(edits).set(stored.id, stored));
            setNotice({ text: fill(strings.admin.sectionSaved, { name: sectionOf(stored).name }) });
            sectionsStore.invalidate();
            // The backend counts an edit of a section as a change of the order's
            // version, and the edit's answer does not say the new one: without it
            // the next Save said somebody else had changed the order. The version
            // is read again quietly, and taken only while the order is still the
            // one this pane read, so a real change from another tab still stops
            // the Save.
            // A Save pressed before the read is back waits for it.
            const was = { version, rows: saved };
            const read = deps.load().then(
              (fresh) =>
                isChanged(changesOf(was.rows, rowsOf(fresh)))
                  ? null
                  : { from: was.version, to: fresh.version ?? undefined },
              () => {
                // Not known now: the next Save reads it first.
                staleVersion.current = { version: was.version };
                return null;
              },
            );
            reading.current = read;
            void read.then((got) => {
              if (reading.current === read) reading.current = null;
              if (got === null) return;
              setVersion((now) => (now === got.from ? got.to : now));
            });
          }}
        />
      )}
      <Snackbar notice={notice} onDone={clearNotice} />
    </section>
  );
}

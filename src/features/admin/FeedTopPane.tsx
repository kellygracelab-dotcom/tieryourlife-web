import { useCallback, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { Link } from "react-router";
import type { FeedTop, FeedTopChoice, FeedTopEntry } from "../../api/admin";
import { errorOf } from "../../api/errors";
import type { ListSummary } from "../../api/types";
import { loadFeed, loadList } from "../../lib/api";
import { useResource } from "../../lib/useResource";
import { fill, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { MediaImage } from "../../ui/MediaImage";
import { PaneLoading } from "./PaneLoading";
import {
  DEFAULT_TERM,
  feedTopDeps,
  inForce,
  keptChoices,
  linkedListId,
  moveEntry,
  termLabel,
  TERMS,
  troubleOf,
  untilOf,
  untilText,
  type FeedTopDeps,
  type Term,
} from "./feedTop";
import "./feedtop.css";

export interface FeedTopPaneDeps extends FeedTopDeps {
  /** Lists in the feed whose title has the words (GET /lists?q=). */
  search: (q: string) => Promise<ListSummary[]>;
  /** One list by its id, from a pasted link. */
  byId: (id: string) => Promise<ListSummary>;
}

const paneDeps: FeedTopPaneDeps = {
  ...feedTopDeps,
  search: async (q) => (await loadFeed({ q })).lists,
  byId: (id) => loadList(id),
};

type Found =
  | { status: "idle" }
  | { status: "busy" }
  | { status: "done"; lists: ListSummary[] }
  | { status: "failed" };

/** The list's own picture at 40 × 56, as the Lists pane draws it. */
function Cover({ list }: { list: ListSummary | null }) {
  const picture = list === null ? null : (list.coverImageUrl ?? list.previewImages[0] ?? null);
  return (
    <span className="admin-list__cover" aria-hidden="true">
      {picture !== null ? (
        <MediaImage src={picture} alt="" loading="lazy" />
      ) : (
        (list?.tierColors ?? [])
          .slice(0, 5)
          .map((colour, at) => <span key={at} style={{ backgroundColor: colour }} />)
      )}
    </span>
  );
}

const authorOf = (list: ListSummary): string | null =>
  list.anonymous === true || list.authorNameMissing === true ? null : list.authorName || null;

/**
 * Feed top, the owner's alone (Designer's brief, 11.12.2026, section 3): up
 * to three lists first in Community, in the owner's order, each for a term.
 * Every change is saved at once, the whole choice in its order; a refusal
 * puts back what was there and says why.
 */
export function FeedTopPane({ deps = paneDeps }: { deps?: FeedTopPaneDeps }) {
  const [round, setRound] = useState(0);
  const load = useCallback(() => deps.load(), [deps]);
  const { state } = useResource(String(round), load);
  const answer = state.status === "ready" ? state.value : null;

  const [seen, setSeen] = useState<FeedTop | null>(null);
  const [top, setTop] = useState<FeedTop | null>(null);
  if (answer !== null && answer !== seen) {
    setSeen(answer);
    setTop(answer);
  }
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found>({ status: "idle" });
  // A row held by the pointer, and the order it makes while it moves.
  const [dragged, setDragged] = useState<{ id: string; order: FeedTopEntry[] } | null>(null);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const holding = useRef<{ id: string; order: FeedTopEntry[] } | null>(null);

  if (state.status === "error") {
    const refused = state.error.kind === "notYours";
    return (
      <div className="admin__trouble" role="alert">
        <p>{refused ? strings.feedTop.ownerOnly : strings.admin.failed}</p>
        {!refused && (
          <Button variant="tonal" icon="refresh" onClick={() => setRound((n) => n + 1)}>
            {strings.feed.tryAgain}
          </Button>
        )}
      </div>
    );
  }
  if (top === null) return <PaneLoading />;

  const nowMs = deps.now();
  const entries = dragged?.order ?? top.lists;
  const kept = keptChoices(top.lists, nowMs);
  const full = kept.length >= top.max;
  const titleOf = (entry: FeedTopEntry) => entry.list?.title ?? entry.id;

  /** Shows the change at once, sends it whole, and takes the server's answer, or puts back what was. */
  const save = (next: FeedTopEntry[], said: string) => {
    const before = top;
    setTop({ ...top, lists: next });
    setBusy(true);
    setTrouble(null);
    deps.save(keptChoices(next, deps.now()) satisfies FeedTopChoice[]).then(
      (saved) => {
        setBusy(false);
        setTop(saved);
        setAnnounce(said);
      },
      (reason: unknown) => {
        setBusy(false);
        setTop(before);
        setTrouble(troubleOf(errorOf(reason)));
      },
    );
  };

  const move = (from: number, to: number) => {
    const next = moveEntry(top.lists, from, to);
    const entry = top.lists[from];
    if (entry === undefined || to < 0 || to >= top.lists.length) return;
    save(
      next,
      fill(strings.feedTop.movedTo, { title: titleOf(entry), n: to + 1, total: next.length }),
    );
  };
  const setTerm = (index: number, term: Term) => {
    save(
      top.lists.map((entry, at) =>
        at === index ? { ...entry, untilMs: untilOf(term, deps.now()), active: true } : entry,
      ),
      strings.feedTop.saved,
    );
  };
  const unpin = (index: number) =>
    save(
      top.lists.filter((_, at) => at !== index),
      strings.feedTop.saved,
    );
  const add = (list: ListSummary) => {
    if (top.lists.some((entry) => entry.id === list.id && inForce(entry, deps.now()))) {
      setTrouble(strings.feedTop.alreadyPinned);
      return;
    }
    if (full) {
      setTrouble(strings.feedTop.limit);
      return;
    }
    const others = top.lists.filter((entry) => entry.id !== list.id);
    save(
      [
        ...others,
        {
          id: list.id,
          untilMs: untilOf(DEFAULT_TERM, deps.now()),
          active: true,
          shown: true,
          list,
        },
      ],
      strings.feedTop.saved,
    );
  };

  const find = (event: FormEvent) => {
    event.preventDefault();
    const asked = query.trim();
    if (asked === "") return;
    setFound({ status: "busy" });
    const id = linkedListId(asked);
    const lookup = id !== null ? deps.byId(id).then((list) => [list]) : deps.search(asked);
    lookup.then(
      (lists) => setFound({ status: "done", lists }),
      (reason: unknown) =>
        setFound(
          errorOf(reason).kind === "notFound"
            ? { status: "done", lists: [] }
            : { status: "failed" },
        ),
    );
  };

  // A row is taken by its handle, or by a mouse anywhere but its controls,
  // and takes the place of whichever row's middle the pointer passes; it is
  // saved where it is let go. Move up and Move down do the same by keys.
  // The held row and its order live in a ref as well: pointer moves come faster
  // than the pane draws, and each must start from the order the last one made.
  const onPointerDown = (event: PointerEvent<HTMLLIElement>, id: string) => {
    if (busy || event.button !== 0) return;
    const target = event.target as Element;
    const byHandle = target.closest(".feed-top__handle") !== null;
    const byRow =
      event.pointerType === "mouse" && target.closest("button, select, input, a, label") === null;
    if (!byHandle && !byRow) return;
    event.preventDefault();
    event.currentTarget.parentElement?.setPointerCapture(event.pointerId);
    holding.current = { id, order: top.lists };
    setDragged(holding.current);
  };
  const onPointerMove = (event: PointerEvent<HTMLOListElement>) => {
    const held = holding.current;
    if (held === null) return;
    const from = held.order.findIndex((entry) => entry.id === held.id);
    // How many of the other rows the pointer is below the middle of.
    const to = held.order.filter((entry) => {
      const node = entry.id === held.id ? undefined : rowRefs.current.get(entry.id);
      if (node === undefined) return false;
      const box = node.getBoundingClientRect();
      return box.top + box.height / 2 < event.clientY;
    }).length;
    if (to === from) return;
    holding.current = { id: held.id, order: moveEntry(held.order, from, to) };
    setDragged(holding.current);
  };
  const onPointerUp = () => {
    const held = holding.current;
    if (held === null) return;
    holding.current = null;
    setDragged(null);
    const order = held.order;
    const entry = order.find((one) => one.id === held.id);
    const moved = order.map((one) => one.id).join() !== top.lists.map((one) => one.id).join();
    if (moved && entry !== undefined) {
      const at = order.indexOf(entry);
      save(
        order,
        fill(strings.feedTop.movedTo, { title: titleOf(entry), n: at + 1, total: order.length }),
      );
    }
  };

  const statusOf = (entry: FeedTopEntry): { text: string; quiet: boolean } => {
    if (entry.list === null) return { text: strings.feedTop.gone, quiet: true };
    if (!inForce(entry, nowMs)) return { text: strings.feedTop.ended, quiet: true };
    if (!entry.shown) return { text: strings.feedTop.outOfFeed, quiet: true };
    return { text: untilText(entry.untilMs), quiet: false };
  };

  return (
    <section className="admin-pane feed-top" aria-labelledby="admin-feed-top" aria-busy={busy}>
      <header className="admin-pane__head">
        <h2 id="admin-feed-top" className="admin-pane__title">
          {strings.feedTop.pane}
        </h2>
        <p className="admin-pane__count">
          {fill(strings.feedTop.count, { n: kept.length, max: top.max })}
        </p>
      </header>
      <p className="admin-pane__note">{strings.feedTop.intro}</p>

      {entries.length === 0 ? (
        <p className="feed-top__empty">{strings.feedTop.empty}</p>
      ) : (
        <ol
          className="feed-top__rows"
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {entries.map((entry, index) => {
            const title = titleOf(entry);
            const status = statusOf(entry);
            const live = inForce(entry, nowMs);
            const author = entry.list === null ? null : authorOf(entry.list);
            return (
              <li
                key={entry.id}
                ref={(node) => {
                  if (node === null) rowRefs.current.delete(entry.id);
                  else rowRefs.current.set(entry.id, node);
                }}
                className={
                  dragged?.id === entry.id ? "feed-top__row feed-top__row--lifted" : "feed-top__row"
                }
                onPointerDown={(event) => onPointerDown(event, entry.id)}
              >
                {/* Dragged by a pointer; Move up and Move down are the keyboard's and a reader's way. */}
                <span className="feed-top__handle" aria-hidden="true">
                  <Icon name="drag_indicator" />
                </span>
                <span className="feed-top__number" aria-hidden="true">
                  {index + 1}
                </span>
                <Cover list={entry.list} />
                <span className="feed-top__text">
                  {entry.list === null ? (
                    <span className="feed-top__title">{title}</span>
                  ) : (
                    <Link className="feed-top__title" to={`/l/${encodeURIComponent(entry.id)}`}>
                      <bdi>{title}</bdi>
                    </Link>
                  )}
                  <span
                    className={
                      status.quiet ? "feed-top__meta feed-top__meta--quiet" : "feed-top__meta"
                    }
                  >
                    {author !== null && (
                      <>
                        <bdi>{author}</bdi>
                        {" · "}
                      </>
                    )}
                    {status.text}
                  </span>
                </span>
                <span className="feed-top__controls">
                  {live && entry.list !== null && (
                    <select
                      className="feed-top__term"
                      aria-label={fill(strings.feedTop.termOf, { title })}
                      disabled={busy}
                      value={entry.untilMs === null ? "noEnd" : "kept"}
                      onChange={(event) => {
                        const term = event.target.value;
                        if ((TERMS as readonly string[]).includes(term)) {
                          setTerm(index, term as Term);
                        }
                      }}
                    >
                      {entry.untilMs !== null && (
                        <option value="kept">{untilText(entry.untilMs)}</option>
                      )}
                      {TERMS.map((term) => (
                        <option key={term} value={term}>
                          {termLabel(term)}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    className="feed-top__icon"
                    aria-label={fill(strings.feedTop.moveUpOf, { title })}
                    title={strings.feedTop.moveUp}
                    disabled={busy || index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    <Icon name="arrow_upward" />
                  </button>
                  <button
                    type="button"
                    className="feed-top__icon"
                    aria-label={fill(strings.feedTop.moveDownOf, { title })}
                    title={strings.feedTop.moveDown}
                    disabled={busy || index === entries.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    <Icon name="arrow_downward" />
                  </button>
                  <button
                    type="button"
                    className="btn btn--text feed-top__unpin"
                    aria-label={fill(strings.feedTop.unpinOf, { title })}
                    disabled={busy}
                    onClick={() => unpin(index)}
                  >
                    <span>{strings.feedTop.unpin}</span>
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {trouble !== null && (
        <p className="admin__bar" role="alert">
          {trouble}
        </p>
      )}
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>

      <form className="feed-top__find" role="search" onSubmit={find}>
        <label className="field feed-top__field">
          <span className="field__label">{strings.feedTop.find}</span>
          <input
            type="search"
            value={query}
            placeholder={strings.feedTop.findHint}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <Button type="submit" variant="tonal" icon="search" disabled={found.status === "busy"}>
          {strings.feedTop.find}
        </Button>
      </form>
      {full && (
        <p className="admin-pane__note" role="status">
          {strings.feedTop.limit}
        </p>
      )}
      {found.status === "busy" && <PaneLoading />}
      {found.status === "failed" && (
        <p className="admin__bar" role="alert">
          {strings.feedTop.searchFailed}
        </p>
      )}
      {found.status === "done" &&
        (found.lists.length === 0 ? (
          <p className="admin-pane__note" role="status">
            {strings.feedTop.noneFound}
          </p>
        ) : (
          <ul className="feed-top__found" aria-label={strings.feedTop.find}>
            {found.lists.map((list) => {
              const pinned = kept.some((choice) => choice.id === list.id);
              const author = authorOf(list);
              return (
                <li key={list.id} className="admin-list">
                  <Cover list={list} />
                  <span className="admin-list__text">
                    <bdi className="admin-list__title">{list.title}</bdi>
                    {author !== null && <bdi className="admin-list__meta">{author}</bdi>}
                  </span>
                  {pinned ? (
                    <span className="admin-list__pill">
                      <Icon name="check" />
                      {strings.feedTop.featured}
                    </span>
                  ) : (
                    <Button variant="tonal" icon="add" disabled={busy} onClick={() => add(list)}>
                      {strings.feedTop.pin}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ))}
    </section>
  );
}

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { FeedTop, FeedTopEntry } from "../../api/admin";
import type { StaffListRow } from "../../api/communityAdmin";
import type { SectionStats } from "../../api/sections";
import type { ListSummary } from "../../api/types";
import { errorOf } from "../../api/errors";
import {
  loadAdminSections,
  loadFeed,
  loadFeedTop,
  loadFresh,
  loadKeptOut,
  loadList,
  saveFeedTop,
} from "../../lib/api";
import { useWidthClass } from "../../lib/useWidthClass";
import { fill, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { ConfirmDialog } from "../../ui/ConfirmDialog";
import { Icon } from "../../ui/Icon";
import { ListChip } from "../../ui/ListChip";
import type { ListChipKind } from "../../ui/listChipOf";
import { ListArt } from "../../ui/ListArt";
import { Menu } from "../../ui/Menu";
import type { SnackbarNotice } from "../../ui/Snackbar";
import { sectionOf, type Section } from "../sections/model";
import {
  DAY_MS,
  inForce,
  keptChoices,
  linkedListId,
  shortDate,
  TERMS,
  termLabel,
  untilOf,
  type Term,
} from "./feedTop";
import { FeedPreview } from "./FeedPreview";
import { houseOf, PIN_DAYS, refusalText, UNDO_MS, type ListActions } from "./listActions";
import { listHref, ListMenu } from "./ListMenu";
import { PaneLoading } from "./PaneLoading";

const words = () => strings.admin.community;

/** New shows up to four lists on top of Popular (CONTRACT, The Community tab; feed/fresh.ts). */
export const NEW_SHOWN = 4;

/** Popular's first lists, as people see them under Featured and New (BRIEF v2, section 2). */
export const POPULAR_SHOWN = 6;

export interface TopOfFeedDeps {
  feedTop: () => Promise<FeedTop>;
  saveFeedTop: (lists: readonly { id: string; untilMs: number | null }[]) => Promise<FeedTop>;
  fresh: () => Promise<ListSummary[]>;
  /** Community's first page, Popular, as a reader gets it. */
  feed: () => Promise<ListSummary[]>;
  keptOut: () => Promise<StaffListRow[]>;
  sections: () => Promise<{ sections: SectionStats[] }>;
  search: (q: string) => Promise<ListSummary[]>;
  byId: (id: string) => Promise<ListSummary>;
  now: () => number;
}

export const topOfFeedDeps: TopOfFeedDeps = {
  feedTop: loadFeedTop,
  saveFeedTop,
  fresh: loadFresh,
  // Popular as the home page reads it, by the daily score (QA 17.12, D1).
  feed: async () => (await loadFeed({ sort: "popular" })).lists,
  keptOut: loadKeptOut,
  sections: loadAdminSections,
  search: async (q) => (await loadFeed({ q })).lists,
  byId: (id) => loadList(id),
  now: Date.now,
};

type Loaded<T> = { status: "loading" } | { status: "ready"; value: T } | { status: "failed" };

/** "Mia K. · 3 days ago": who, and how long ago it went out. */
function agoOf(list: ListSummary, nowMs: number): string {
  const days = Math.max(0, Math.floor((nowMs - list.updatedAt) / DAY_MS));
  const when = days === 0 ? words().today : plural(words().daysAgo, days);
  const author = houseOf(list) ? words().house : list.authorName;
  return author ? `${author} · ${when}` : when;
}

/** A list's card in the blocks: its picture, its chip, its title and a line under it. */
function FeedCard({
  list,
  chip,
  line,
  quiet = false,
  menu,
}: {
  list: ListSummary;
  chip: ListChipKind | null;
  line: string;
  quiet?: boolean;
  menu: ReactNode;
}) {
  return (
    <li className="community-card">
      <span className="community-card__art">
        <ListArt
          cover={list.coverImageUrl}
          focus={list.coverFocus}
          previews={list.previewImages}
          previewFocus={list.previewFocus}
          collage={list.collageUrl ?? null}
          tierColors={list.tierColors}
          decorative
        />
        {/* The site's own chip, as on the card people see (ListChip, #387). */}
        {chip !== null && <ListChip kind={chip} className="community-card__chip" />}
      </span>
      <span className="community-card__text">
        <a
          className="community-card__title"
          href={listHref(list.id)}
          target="_blank"
          rel="noopener"
        >
          <bdi>{list.title}</bdi>
        </a>
        <span className="community-card__foot">
          <span
            className={
              quiet ? "community-card__line community-card__line--quiet" : "community-card__line"
            }
          >
            {line}
          </span>
          {menu}
        </span>
      </span>
    </li>
  );
}

/**
 * Top of feed (BRIEF v2, section 2; after-1, after-6): the blocks in the
 * feed's order, Featured, New, the lists kept out of New and Popular's first
 * six, and beside them the first screen as people see it, redrawn after every
 * action. Featured is the owner's; New picks itself.
 */
export function TopOfFeedTab({
  owner,
  actions,
  notify,
  changed,
  pinnedTop,
  deps = topOfFeedDeps,
}: {
  owner: boolean;
  actions: ListActions;
  notify: (notice: SnackbarNotice) => void;
  /** The last list whose marks a menu changed, anywhere in Community. */
  changed: { row: StaffListRow } | null;
  /** The Featured choice a menu's Pin to top left. */
  pinnedTop: FeedTop | null;
  deps?: TopOfFeedDeps;
}) {
  const compact = useWidthClass() === "compact";
  const [round, setRound] = useState(0);
  const [ownTop, setTop] = useState<Loaded<FeedTop> | { status: "ownerOnly" }>({
    status: "loading",
  });
  const [fresh, setFresh] = useState<Loaded<ListSummary[]>>({ status: "loading" });
  const [feed, setFeed] = useState<Loaded<ListSummary[]>>({ status: "loading" });
  const [keptOut, setKeptOut] = useState<StaffListRow[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [dating, setDating] = useState<{ entry: FeedTopEntry; term: Term } | null>(null);
  const [adding, setAdding] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const { remember } = actions;
  const top: Loaded<FeedTop> | { status: "ownerOnly" } = owner ? ownTop : { status: "ownerOnly" };

  // Featured only for the owner: a moderator is never asked (CONTRACT, Feed top).
  useEffect(() => {
    let current = true;
    const settle = <T,>(work: Promise<T>, set: (value: Loaded<T>) => void) =>
      work.then(
        (value) => current && set({ status: "ready", value }),
        () => current && set({ status: "failed" }),
      );
    if (owner) {
      deps.feedTop().then(
        (value) => {
          if (!current) return;
          setTop({ status: "ready", value });
          remember(
            value.lists.flatMap((one) => (one.marks ? [{ id: one.id, marks: one.marks }] : [])),
          );
        },
        (reason: unknown) =>
          current &&
          setTop(
            errorOf(reason).kind === "notYours" ? { status: "ownerOnly" } : { status: "failed" },
          ),
      );
    }
    void settle(deps.fresh(), setFresh);
    void settle(deps.feed(), setFeed);
    deps.keptOut().then(
      (rows) => {
        if (!current) return;
        setKeptOut(rows);
        remember(rows.map((row) => ({ id: row.id, marks: row })));
      },
      () => undefined,
    );
    deps.sections().then(
      (answer) =>
        current &&
        setSections(
          answer.sections
            .filter((one) => one.hidden !== true && (one.status ?? "approved") === "approved")
            .map((one) => sectionOf(one)),
        ),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [deps, owner, round, remember]);

  // A list's marks changed (any menu here): its chip follows at once, New and Popular are read
  // again, and until they come what is known is drawn. A pin from a menu brings the new choice.
  const [reading, setReading] = useState(0);
  const [seenChange, setSeenChange] = useState(changed);
  if (changed !== seenChange) {
    setSeenChange(changed);
    if (changed !== null) {
      const row = changed.row;
      setKeptOut((before) => [...before.filter((one) => one.id !== row.id), row]);
      setReading((n) => n + 1);
    }
  }
  const [seenTop, setSeenTop] = useState(pinnedTop);
  if (pinnedTop !== seenTop) {
    setSeenTop(pinnedTop);
    if (pinnedTop !== null) setTop({ status: "ready", value: pinnedTop });
  }
  useEffect(() => {
    if (reading === 0) return;
    let current = true;
    deps.fresh().then(
      (value) => current && setFresh({ status: "ready", value }),
      () => undefined,
    );
    deps.feed().then(
      (value) => current && setFeed({ status: "ready", value }),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [deps, reading]);

  const nowMs = deps.now();
  const entries =
    top.status === "ready"
      ? top.value.lists.filter((entry) => inForce(entry, nowMs) && entry.list !== null)
      : [];
  const max = top.status === "ready" ? top.value.max : 3;
  const featuredIds = new Set(entries.map((entry) => entry.id));
  const markOf = (list: ListSummary) =>
    actions.marksOf(list.id, {
      house: houseOf(list),
      staffPick: list.staffPick === true,
    });
  const fit = (list: ListSummary) => !markOf(list).offNew && !markOf(list).offHome;

  const newLists =
    fresh.status === "ready"
      ? fresh.value
          .filter(fit)
          .slice(0, NEW_SHOWN)
          .filter((list) => !featuredIds.has(list.id))
      : [];
  const newIds = new Set(newLists.map((list) => list.id));
  const popular =
    feed.status === "ready"
      ? feed.value.filter(
          (list) =>
            list.featured !== true &&
            !featuredIds.has(list.id) &&
            !newIds.has(list.id) &&
            !markOf(list).offHome,
        )
      : [];
  const featuredLists: ListSummary[] = entries
    .filter((entry) => entry.shown && !markOf(entry.list!).offHome)
    .map((entry) => ({ ...entry.list!, featured: true }));
  // Each card wears the Staff pick it has now, as the site's card will after the next read.
  const previewLists = [...featuredLists, ...newLists, ...popular].map((list) => ({
    ...list,
    staffPick: markOf(list).staffPick,
  }));

  // The chips: every list out of New or off the home page, as the marks are now.
  const known = new Map(keptOut.map((row) => [row.id, row]));
  const chips = [...known.values()].filter((row) => {
    const marks = actions.marksOf(row.id, row);
    return marks.offNew || marks.offHome;
  });

  const saveTop = (
    next: { id: string; untilMs: number | null }[],
    said: string,
    undo?: () => void,
  ) =>
    deps.saveFeedTop(next).then(
      (saved) => {
        setTop({ status: "ready", value: saved });
        notify({
          text: said,
          ...(undo === undefined
            ? {}
            : { ms: UNDO_MS, action: { text: words().undo, onClick: undo } }),
        });
      },
      (reason: unknown) => notify({ text: refusalText(errorOf(reason)) }),
    );

  const current = () => (top.status === "ready" ? keptChoices(top.value.lists, deps.now()) : []);

  const removeFeatured = (entry: FeedTopEntry) => {
    const before = current();
    const title = entry.list?.title ?? entry.id;
    void saveTop(
      before.filter((one) => one.id !== entry.id),
      fill(words().unpinned, { title }),
      () => void saveTop(before, words().undone),
    );
  };

  const changeDate = (entry: FeedTopEntry, term: Term) => {
    const before = current();
    const untilMs = untilOf(term, deps.now());
    const title = entry.list?.title ?? entry.id;
    void saveTop(
      before.map((one) => (one.id === entry.id ? { ...one, untilMs } : one)),
      untilMs === null
        ? fill(words().dateChangedNoEnd, { title })
        : fill(words().dateChanged, { title, date: shortDate(untilMs) }),
      () => void saveTop(before, words().undone),
    );
  };

  const addFeatured = (list: ListSummary) => {
    const before = current();
    if (before.some((one) => one.id === list.id)) {
      notify({ text: words().alreadyFeatured });
      return;
    }
    if (before.length >= max) {
      notify({ text: words().featuredFull });
      return;
    }
    const untilMs = deps.now() + PIN_DAYS * DAY_MS;
    void saveTop(
      [...before, { id: list.id, untilMs }],
      fill(words().pinned, { title: list.title, date: shortDate(untilMs) }),
      () => void saveTop(before, words().undone),
    );
  };

  const menuOf = (list: ListSummary) => (
    <ListMenu
      list={{ id: list.id, title: list.title, house: markOf(list).house }}
      marks={markOf(list)}
      actions={actions}
      owner={owner}
    />
  );

  const preview = <FeedPreview lists={previewLists} fresh={newIds} sections={sections} />;

  if (fresh.status === "failed" && feed.status === "failed") {
    return (
      <div className="admin__trouble" role="alert">
        <p>{words().loadFailed}</p>
        <Button variant="tonal" icon="refresh" onClick={() => setRound((n) => n + 1)}>
          {strings.feed.tryAgain}
        </Button>
      </div>
    );
  }

  return (
    <div className="community-top">
      <div className="community-top__blocks">
        <section className="community-block" aria-labelledby="community-featured">
          <header className="community-block__head">
            <h3 id="community-featured" className="community-block__title">
              <Icon name="star" />
              {words().featured}
            </h3>
            {top.status === "ready" && (
              <span className="community-block__note">
                {fill(words().featuredCount, { n: entries.length, max })}
                {!compact && ` · ${words().featuredNote}`}
              </span>
            )}
            {top.status === "ready" && (
              <Button
                variant={compact ? "text" : "tonal"}
                icon="add"
                className="community-block__action"
                onClick={() => setAdding((open) => !open)}
                aria-expanded={adding}
              >
                {compact ? words().add : words().addList}
              </Button>
            )}
          </header>
          {top.status === "loading" ? (
            <PaneLoading />
          ) : top.status === "ownerOnly" ? (
            <p className="community-block__empty">{words().featuredOwnerOnly}</p>
          ) : top.status === "failed" ? (
            <p className="community-block__empty" role="alert">
              {words().loadFailed}
            </p>
          ) : (
            <>
              {adding && <AddList deps={deps} onPin={addFeatured} pinned={featuredIds} />}
              <ul className="community-cards community-cards--three">
                {entries.map((entry) => {
                  const list = entry.list!;
                  const title = list.title;
                  return (
                    <FeedCard
                      key={entry.id}
                      list={list}
                      chip="featured"
                      line={
                        !entry.shown || markOf(list).offHome
                          ? words().featuredOut
                          : entry.untilMs === null
                            ? words().noEnd
                            : fill(words().until, { date: shortDate(entry.untilMs) })
                      }
                      menu={
                        <Menu
                          label={fill(words().listMenu, { title })}
                          button={<Icon name="more_vert" />}
                        >
                          <li>
                            <button
                              type="button"
                              className="menu__action"
                              onClick={() => setDating({ entry, term: "week" })}
                            >
                              {words().changeDate}
                            </button>
                          </li>
                          <li>
                            <button
                              type="button"
                              className="menu__action"
                              onClick={() => removeFeatured(entry)}
                            >
                              {words().remove}
                            </button>
                          </li>
                          <li>
                            <a
                              className="menu__action"
                              href={listHref(entry.id)}
                              target="_blank"
                              rel="noopener"
                            >
                              {words().openList}
                            </a>
                          </li>
                        </Menu>
                      }
                    />
                  );
                })}
                {Array.from({ length: Math.max(0, max - entries.length) }, (_, at) => (
                  <li key={`free-${at}`} className="community-card community-card--free">
                    <button
                      type="button"
                      className="community-card__free"
                      onClick={() => setAdding(true)}
                    >
                      <Icon name="add" />
                      {words().freePlace}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="community-block" aria-labelledby="community-new">
          <header className="community-block__head">
            <h3 id="community-new" className="community-block__title">
              {words().newTitle}
            </h3>
            <span className="community-block__note">
              {compact ? words().newNoteShort : words().newNote}
            </span>
            {!compact && <span className="community-block__hint">{words().newHint}</span>}
          </header>
          {fresh.status === "loading" ? (
            <PaneLoading />
          ) : (
            <ul className="community-cards community-cards--four">
              {newLists.map((list) => (
                <FeedCard
                  key={list.id}
                  list={list}
                  chip={markOf(list).staffPick ? "staffPick" : "new"}
                  line={agoOf(list, nowMs)}
                  quiet
                  menu={menuOf(list)}
                />
              ))}
              {newLists.length < NEW_SHOWN && (
                <li className="community-card community-card--empty">
                  <p>{words().newEmpty}</p>
                </li>
              )}
            </ul>
          )}
          {chips.length > 0 && (
            <div className="community-kept">
              <span className="community-kept__label">{words().keptOut}</span>
              <ul className="community-kept__chips">
                {chips.map((row) => {
                  const marks = actions.marksOf(row.id, row);
                  const list = { id: row.id, title: row.title, house: marks.house };
                  return (
                    <li key={row.id}>
                      <Chip
                        icon="undo"
                        className="community-kept__chip"
                        onClick={() => actions.flip(list, marks.offHome ? "home" : "new", marks)}
                      >
                        <span className="visually-hidden">
                          {fill(words().putBackOf, { title: row.title })}:{" "}
                        </span>
                        <bdi>{row.title}</bdi>
                        {marks.offHome && !compact && ` · ${words().offHomeSuffix}`}
                      </Chip>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>

        <section className="community-block" aria-labelledby="community-popular">
          <header className="community-block__head">
            <h3 id="community-popular" className="community-block__title">
              {words().popularTitle}
            </h3>
            {!compact && <span className="community-block__note">{words().popularNote}</span>}
          </header>
          {feed.status === "loading" ? (
            <PaneLoading />
          ) : (
            <ul className="community-cards community-cards--six">
              {popular.slice(0, POPULAR_SHOWN).map((list) => (
                <FeedCard
                  key={list.id}
                  list={list}
                  chip={markOf(list).staffPick ? "staffPick" : null}
                  line={houseOf(list) ? words().house : list.authorName}
                  quiet
                  menu={menuOf(list)}
                />
              ))}
            </ul>
          )}
        </section>
      </div>

      {compact ? (
        <>
          <Button
            variant="tonal"
            icon="visibility"
            className="community-top__peek"
            onClick={() => setPreviewOpen(true)}
          >
            {words().preview}
          </Button>
          {previewOpen && (
            <div
              className="community-peek"
              role="dialog"
              aria-modal="true"
              aria-label={words().preview}
            >
              <div className="community-peek__bar">
                <button
                  type="button"
                  className="section-editor__close"
                  aria-label={words().previewClose}
                  onClick={() => setPreviewOpen(false)}
                >
                  <Icon name="close" />
                </button>
                <h3 className="community-block__title">{words().preview}</h3>
              </div>
              {preview}
            </div>
          )}
        </>
      ) : (
        <aside className="community-top__preview" aria-label={words().preview}>
          {preview}
        </aside>
      )}

      {dating !== null && (
        <ConfirmDialog
          title={words().changeDate}
          tone="plain"
          narrow
          body={
            <div
              className="admin-pane__chips"
              role="group"
              aria-label={fill(words().changeDateOf, { title: dating.entry.list?.title ?? "" })}
            >
              {TERMS.map((term) => (
                <Chip
                  key={term}
                  selected={dating.term === term}
                  onClick={() => setDating({ ...dating, term })}
                >
                  {termLabel(term)}
                </Chip>
              ))}
            </div>
          }
          confirmLabel={words().save}
          cancelLabel={words().cancel}
          onCancel={() => setDating(null)}
          onConfirm={() => {
            changeDate(dating.entry, dating.term);
            setDating(null);
          }}
        />
      )}
    </div>
  );
}

type Found =
  | { status: "idle" }
  | { status: "busy" }
  | { status: "done"; lists: ListSummary[] }
  | { status: "failed" };

/** Add a list: the search the old Feed top had, by title or a pasted link, then Pin to top. */
function AddList({
  deps,
  pinned,
  onPin,
}: {
  deps: TopOfFeedDeps;
  pinned: ReadonlySet<string>;
  onPin: (list: ListSummary) => void;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found>({ status: "idle" });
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
  return (
    <div className="community-add">
      <form className="community-find" role="search" onSubmit={find}>
        <label className="field community-find__field">
          <span className="field__label">{strings.feedTop.find}</span>
          <input
            type="search"
            value={query}
            placeholder={words().findHint}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <Button type="submit" variant="tonal" icon="search" disabled={found.status === "busy"}>
          {words().find}
        </Button>
      </form>
      {found.status === "busy" && <PaneLoading />}
      {found.status === "failed" && (
        <p className="admin__bar" role="alert">
          {words().searchFailed}
        </p>
      )}
      {found.status === "done" &&
        (found.lists.length === 0 ? (
          <p className="admin-pane__note" role="status">
            {words().noneFound}
          </p>
        ) : (
          <ul className="community-find__found" aria-label={strings.feedTop.find}>
            {found.lists.map((list) => (
              <li key={list.id} className="admin-list">
                <span className="admin-list__cover" aria-hidden="true">
                  <ListArt
                    cover={list.coverImageUrl}
                    focus={list.coverFocus}
                    previews={list.previewImages}
                    collage={list.collageUrl ?? null}
                    tierColors={list.tierColors}
                    decorative
                  />
                </span>
                <span className="admin-list__text">
                  <bdi className="admin-list__title">{list.title}</bdi>
                  <bdi className="admin-list__meta">
                    {houseOf(list) ? words().house : list.authorName}
                  </bdi>
                </span>
                {pinned.has(list.id) ? (
                  <span className="admin-list__pill">
                    <Icon name="check" />
                    {strings.feedTop.featured}
                  </span>
                ) : (
                  <Button variant="tonal" icon="publish" onClick={() => onPin(list)}>
                    {words().pinToTop}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

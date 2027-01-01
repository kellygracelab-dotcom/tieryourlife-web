import {
  approvedOnly,
  OTHER,
  knownSectionName,
  sectionPath,
  sectionsNamed,
  topicNameOf,
  topicPath,
} from "../features/sections/model";
import { SEARCH_DEBOUNCE_MS, useSearchScope, type SearchScope } from "../app/searchScope";
import { usePageTitle } from "../app/pageTitle";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { Topic } from "../api/sections";
import { isSectionId, type FeedSort } from "../api/types";
import { isOutOfSight } from "../features/community/hidden";
import { useHidden } from "../features/community/useHidden";
import { NotifyMe } from "../features/asked/NotifyMe";
import { FeedGrid } from "../features/feed/FeedGrid";
import { SearchBox } from "../features/feed/SearchBox";
import { useFeed, type FeedState } from "../features/feed/useFeed";
import { useYours } from "../features/feed/yours";
import { SectionTile } from "../features/sections/SectionTile";
import { FoundTopicTiles, TopicsTrouble } from "../features/sections/TopicTiles";
import { sectionsStore, useSections, type SectionsStore } from "../features/sections/useSections";
import { findTopics, loadTopic, noteSearchMiss } from "../lib/api";
import { useResource } from "../lib/useResource";
import { fill, plural, strings } from "../strings";
import { fillNodes } from "../strings/fillNodes";
import { Chip } from "../ui/Chip";
import { Icon } from "../ui/Icon";
import { IgdbCredit } from "../ui/IgdbCredit";
import { ListCard } from "../ui/ListCard";
import "../ui/Button.css";
import "../features/sections/sections.css";
import "./SearchPage.css";

/** Typing pauses this long before the address, and the feed, follow; the bar's field waits as long. */
export { SEARCH_DEBOUNCE_MS };

interface Filters {
  q: string;
  sort: FeedSort;
  /** A section's id: any, also one no chip shows. */
  category: string | undefined;
  /** One topic: its lists alone, whatever section is asked (CONTRACT K6). */
  topic: string | undefined;
}

/**
 * The words a search sends, at most: the backend refuses a `q` over 500
 * characters (400 QUERY_TOO_LONG, since 19.11.2026), and a pasted wall of
 * text in the address finds nothing more for being longer.
 */
export const MAX_SEARCH_QUERY = 200;

/** A topic's id as the backend makes them; anything else in the address is not one. */
const TOPIC_ID = /^[A-Za-z0-9_-]{1,128}$/;

const read = (params: URLSearchParams): Filters => {
  const category = params.get("category") ?? "";
  return {
    q: (params.get("q") ?? "").trim().slice(0, MAX_SEARCH_QUERY).trim(),
    sort: params.get("sort") === "recent" ? "recent" : "popular",
    category: isSectionId(category) ? category : undefined,
    topic: TOPIC_ID.test(params.get("topic") ?? "")
      ? (params.get("topic") ?? undefined)
      : undefined,
  };
};

const write = (filters: Filters): Record<string, string> => ({
  ...(filters.q.length > 0 ? { q: filters.q } : {}),
  ...(filters.sort === "recent" ? { sort: "recent" } : {}),
  ...(filters.category !== undefined ? { category: filters.category } : {}),
  ...(filters.topic !== undefined ? { topic: filters.topic } : {}),
});

/** How many popular lists an empty search points at instead. */
const SUGGESTIONS = 3;

/** Something to open when the words led nowhere: what people rank most, in the category if one is set. */
function Suggestions({ category, name }: { category: string | undefined; name: string | null }) {
  const popular = useFeed({ category, sort: "popular" });
  const yours = useYours();
  const { hidden } = useHidden();
  // A list hidden, or everything from an author hidden, stays out of sight here too.
  const shown =
    popular.state.status === "ready"
      ? popular.state.lists.filter((list) => !isOutOfSight(hidden, list)).slice(0, SUGGESTIONS)
      : [];
  if (shown.length === 0) return null;
  const heading =
    name === null ? strings.home.popular : fill(strings.search.popularIn, { category: name });
  return (
    <section className="search__suggestions" aria-labelledby="search-popular">
      <h2 id="search-popular" className="search__subtitle">
        {heading}
      </h2>
      <ul className="feed" aria-label={heading}>
        {shown.map((list) => (
          <li key={list.id}>
            <ListCard list={list} yours={yours(list)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export type FindTopics = (q: string, section?: string) => Promise<{ topics: Topic[] }>;

const NONE = { topics: [] };
const WAITING: FeedState = { status: "loading" };

/**
 * The topics found for the words: loading until the answer is in; failed when
 * it could not be read, which is not "none" (audit WU14): the search's answer
 * is then not known to be empty, and only the topics are asked for again.
 */
type FoundTopics =
  | { status: "loading" }
  | { status: "ready"; topics: Topic[] }
  | { status: "failed"; retry: () => void };

const ASKING: FoundTopics = { status: "loading" };

/** The approved topics named like the words, next to the lists. */
function useFoundTopics(
  q: string | undefined,
  category: string | undefined,
  find: FindTopics,
): FoundTopics {
  const ask = useCallback(
    () => (q === undefined ? Promise.resolve(NONE) : find(q, category)),
    [q, category, find],
  );
  const { state, retry } = useResource(`${q ?? ""}|${category ?? ""}`, ask);
  if (state.status === "loading") return ASKING;
  if (state.status === "error") return { status: "failed", retry };
  return {
    status: "ready",
    topics: state.value.topics.filter((topic) => topic.status === "approved"),
  };
}

const NO_TOPIC = () => Promise.resolve(null);

/**
 * The topic searched in, to name it: null while it is asked for, and when
 * it cannot be read the search still keeps to it, only without its name.
 */
function useTopicSearched(id: string | undefined, one: (id: string) => Promise<Topic>) {
  const ask = useCallback(() => (id === undefined ? NO_TOPIC() : one(id)), [id, one]);
  const { state } = useResource(id ?? "", ask);
  return state.status === "ready" ? state.value : null;
}

/** How long the lists wait for the topics, or the topics for the lists. */
export const TOGETHER_MS = 1000;

/**
 * Whether what was found may be drawn. The sections, the topics and the lists
 * come up together: topics that came after the lists pushed them down from
 * under a finger by up to 700 px (27.12.2026). Neither waits for the other
 * longer than TOGETHER_MS; topics later than that go under the lists.
 */
function useTogether(key: string, lists: boolean, topics: boolean): "wait" | "over" | "under" {
  const [open, setOpen] = useState<{ key: string; topics: "over" | "under" } | null>(null);
  const opened = open?.key === key;
  if (!opened && lists && topics) setOpen({ key, topics: "over" });
  const waiting = !opened && lists !== topics;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setOpen({ key, topics: lists ? "under" : "over" }), TOGETHER_MS);
    return () => clearTimeout(timer);
  }, [waiting, key, lists]);
  return opened ? open.topics : lists && topics ? "over" : "wait";
}

export function SearchPage({
  store = sectionsStore,
  find = findTopics,
  findTopic = loadTopic,
  noteMiss = noteSearchMiss,
}: {
  store?: SectionsStore;
  find?: FindTopics;
  /** One topic by its id, to name the topic searched in. */
  findTopic?: (id: string) => Promise<Topic>;
  /** Says a search found nothing anywhere, so staff see what people look for. */
  noteMiss?: (q: string) => Promise<void>;
}) {
  const [params, setParams] = useSearchParams();
  const filters = read(params);
  const { sections, known } = useSections(store);
  const name = filters.category === undefined ? null : knownSectionName(filters.category, sections);
  const topic = useTopicSearched(filters.topic, findTopic);
  const topicHome = topic?.section ?? filters.category ?? OTHER;
  // Where the search looks, said by the field's chip; its cross widens it.
  const scope: SearchScope | null =
    filters.topic !== undefined
      ? topic === null
        ? null
        : { category: topicHome, topic: topic.id, name: topicNameOf(topic) }
      : filters.category !== undefined && name !== null
        ? { category: filters.category, name }
        : null;
  useSearchScope(scope);
  const [typed, setTyped] = useState(filters.q);
  // Words that arrive by the address — from the bar's field, or a link — go
  // into the box; the box's own words, written to the address after the pause,
  // come back unchanged and are left alone.
  const [seen, setSeen] = useState(filters.q);
  if (filters.q !== seen) {
    setSeen(filters.q);
    if (filters.q !== typed.trim()) setTyped(filters.q);
  }
  // Any words at all are a search, as in the app: one character is a whole
  // word in Japanese or Chinese (本 is Books).
  const searching = filters.q.length > 0;
  usePageTitle(searching ? fill(strings.search.title, { q: filters.q }) : strings.search.browse, {
    inBar: false,
  });

  // A search sent is a step Back returns from; a chip only narrows it, in place.
  const set = (next: Partial<Filters>) => setParams(write({ ...filters, ...next }));
  const narrow = (next: Partial<Filters>) =>
    setParams(write({ ...filters, ...next }), { replace: true });
  // Enter on the words the address already has (the pause put them there) is no new step.
  const send = (q: string) => (q.trim() === filters.q ? narrow({ q: q.trim() }) : set({ q }));

  // The wait reads the filters as they are when it ends, not as they were when
  // the typing started: a chip pressed during the pause must not be undone.
  const latest = useRef(filters);
  useEffect(() => {
    latest.current = filters;
  });

  useEffect(() => {
    if (typed.trim() === latest.current.q) return;
    const timer = setTimeout(
      () => setParams(write({ ...latest.current, q: typed.trim() }), { replace: true }),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [typed, setParams]);

  const feed = useFeed({
    q: searching ? filters.q : undefined,
    sort: filters.sort,
    category: filters.category,
    topic: filters.topic,
  });
  // Inside one topic the words look for its lists only.
  const found = useFoundTopics(
    searching && filters.topic === undefined ? filters.q : undefined,
    filters.category,
    find,
  );
  // Sections by any of their names, in any language: "аниме" finds Anime on
  // an English page. Not inside one section, where the words look for its lists.
  const namesAsked = searching && filters.category === undefined && filters.topic === undefined;
  const topicsIn = found.status !== "loading" && (!namesAsked || known);
  const together = useTogether(
    `${filters.q}|${filters.category ?? ""}|${filters.topic ?? ""}`,
    feed.state.status !== "loading",
    topicsIn,
  );
  const named =
    namesAsked && known && together !== "wait" ? sectionsNamed(sections, filters.q) : [];
  const topics = found.status === "ready" && together !== "wait" ? found.topics : [];
  const topicsFailed = found.status === "failed" && together !== "wait";
  // No lists is not yet an answer while the topics, or the sections whose
  // names the words may be, have still to say theirs; topics found, or not
  // read, are something to show already.
  const answerOpen =
    found.status === "loading" ||
    (namesAsked && !known && found.status === "ready" && found.topics.length === 0);
  const results =
    together === "wait" ||
    (feed.state.status === "ready" && feed.state.lists.length === 0 && answerOpen)
      ? WAITING
      : feed.state;

  const where =
    topic !== null && filters.topic !== undefined ? (
      <Link to={topicPath(topicHome, topic.id)}>{topicNameOf(topic)}</Link>
    ) : filters.category === undefined || name === null ? (
      <Link to="/">{strings.search.browseHome}</Link>
    ) : (
      <Link to={sectionPath(filters.category)}>{name}</Link>
    );
  const noLists = results.status === "ready" && results.lists.length === 0;
  // No lists match the words, and no section or topic is there to show
  // instead: said as it is, also when the topics could not be read.
  const noMatch = searching && noLists && topics.length === 0 && named.length === 0;
  // Nothing only when every part has answered that it has nothing: topics
  // that could not be read are not none, and no "empty search" is told (audit WU14).
  const nothing = noMatch && found.status === "ready";
  // Lists already on screen stay where they are.
  const under = together === "under" && !noLists;
  // Something besides the lists answered, or failed to: no "0 lists" line under it.
  const besides = named.length > 0 || topics.length > 0 || topicsFailed;

  // Once per search that found nothing anywhere: the address follows the
  // typing only after its pause, so this is not every keystroke.
  // Where the page's box is drawn it takes the focus on arrival. From 960 px
  // the bar's field is the search and the box is hidden: arriving with the
  // focus nowhere (the home page's box went with its page), the heading takes
  // it; arriving from the bar's field, it stays there.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement === null || document.activeElement === document.body) {
      heading.current?.focus({ preventScroll: true });
    }
    // Only on arrival: later searches keep the focus where the person put it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const noted = useRef<string | null>(null);
  useEffect(() => {
    // Nothing inside one topic is not nothing anywhere.
    if (!nothing || filters.topic !== undefined || noted.current === filters.q) return;
    noted.current = filters.q;
    noteMiss(filters.q).catch(() => undefined);
  }, [nothing, filters.q, filters.topic, noteMiss]);

  const foundBesides = (
    <>
      {named.length > 0 && (
        <section className="search__topics" aria-labelledby="search-sections">
          <h2 id="search-sections" className="search__subtitle">
            {strings.sections.sections}
          </h2>
          <nav className="sections-grid" aria-label={strings.sections.sections}>
            {named.map((section) => (
              <SectionTile key={section.id} section={section} />
            ))}
          </nav>
        </section>
      )}
      {(topics.length > 0 || topicsFailed) && (
        <section className="search__topics" aria-labelledby="search-topics">
          <h2 id="search-topics" className="search__subtitle">
            {strings.sections.topics}
          </h2>
          {found.status === "failed" ? (
            <TopicsTrouble retry={found.retry} />
          ) : (
            <FoundTopicTiles key={filters.q} topics={topics} sections={sections} />
          )}
        </section>
      )}
    </>
  );

  return (
    <section className="search">
      <SearchBox
        value={typed}
        onChange={setTyped}
        onSubmit={send}
        autoFocus
        place={scope?.name ?? null}
        onEverywhere={() => narrow({ category: undefined, topic: undefined })}
      />
      {/* Said aloud as it changes, what was asked and how much came. */}
      <div className="search__head" role="status">
        <h1 ref={heading} className="search__title" tabIndex={-1}>
          {searching ? fill(strings.search.title, { q: filters.q }) : strings.search.browse}
        </h1>
        {/* Sections or topics alone are the answer: no "0 lists" above them. */}
        {results.status === "ready" && !(noLists && (named.length > 0 || topics.length > 0)) && (
          <p className="search__count">
            {results.next === null
              ? plural(strings.search.count, results.lists.length)
              : plural(strings.search.countMore, results.lists.length)}
          </p>
        )}
      </div>
      {/* Words are matched against titles, and the backend orders those by
          title whatever is asked: an order chip would change nothing. */}
      {!searching && (
        <div className="search__chips" role="group" aria-label={strings.search.sortBy}>
          <Chip selected={filters.sort === "popular"} onClick={() => narrow({ sort: "popular" })}>
            {strings.search.mostRanked}
          </Chip>
          <Chip selected={filters.sort === "recent"} onClick={() => narrow({ sort: "recent" })}>
            {strings.search.newest}
          </Chip>
        </div>
      )}
      <div className="search__chips" role="group" aria-label={strings.search.categories}>
        <Chip
          selected={filters.category === undefined}
          onClick={() => narrow({ category: undefined, topic: undefined })}
        >
          {strings.search.all}
        </Chip>
        {/* Every section anybody may open, in the order the site draws them: Other
            last. Only once known: the nine first, in their own order, reshuffled. */}
        {(known ? approvedOnly(sections) : []).map((section) => (
          <Chip
            key={section.id}
            selected={filters.category === section.id}
            onClick={() => narrow({ category: section.id, topic: undefined })}
          >
            {section.name}
          </Chip>
        ))}
      </div>
      {noMatch ? (
        <>
          {topicsFailed && (
            <section className="search__topics" aria-labelledby="search-topics">
              <h2 id="search-topics" className="search__subtitle">
                {strings.sections.topics}
              </h2>
              <TopicsTrouble retry={found.retry} />
            </section>
          )}
          <div className="search__empty">
            <p className="search__empty-title">{fill(strings.search.nothing, { q: filters.q })}</p>
            <p className="search__empty-body">{fillNodes(strings.search.browseHint, { where })}</p>
          </div>
          {/* Told when it is made, only when pressed, as the empty search staff read (brief of 11.12, П4). */}
          {nothing && filters.topic === undefined && <NotifyMe key={filters.q} q={filters.q} />}
          <p className="search__make">
            {/* The words become the list's name, and the section searched in its section. */}
            <Link
              className="btn btn--tonal"
              to={`/b/new?${new URLSearchParams({
                title: filters.q,
                ...(filters.category !== undefined ? { category: filters.category } : {}),
              }).toString()}`}
            >
              <Icon name="add" className="btn__icon" />
              <span>{strings.search.makeThis}</span>
            </Link>
          </p>
          <Suggestions category={filters.category} name={name} />
        </>
      ) : (
        <>
          {!under && foundBesides}
          {/* Sections or topics alone are an answer: no line saying nothing was published. */}
          {besides && !under && !noLists && results.status === "ready" && (
            <h2 className="search__subtitle">{strings.profile.lists}</h2>
          )}
          {!(noLists && besides) && (
            <FeedGrid
              state={results}
              label={strings.search.results}
              retry={feed.retry}
              more={feed.more}
              hiddenNote
            />
          )}
          {under && foundBesides}
        </>
      )}
      {/* Games are among the lists nearly always: named whatever was asked (Coordinator, 01.01.2027). */}
      {results.status !== "loading" && <IgdbCredit />}
    </section>
  );
}

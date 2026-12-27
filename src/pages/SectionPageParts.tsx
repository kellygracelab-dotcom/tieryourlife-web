import { FocusedPicture } from "../ui/FocusedPicture";
import { MediaImage } from "../ui/MediaImage";
import { SectionBackdrop } from "../features/sections/SectionBackdrop";
import { Fragment, useCallback, useMemo, useRef, type ReactNode } from "react";
import { Navigate } from "react-router";
import type { ApiError } from "../api/errors";
import type { SectionStats } from "../api/sections";
import { isCategory, type FeedSort } from "../api/types";
import type { Report } from "../features/community/useReporting";
import { FeedPlaceholder } from "../features/feed/FeedGrid";
import { FeedTroubleText } from "../features/feed/FeedTrouble";
import type { LoadFeed } from "../features/feed/useFeed";
import {
  builtInSection,
  pictureFocusOf,
  sectionPath,
  sectionStyle,
  topicPath,
  sectionOf,
  servedPicture,
  topicPicture,
  type Section,
} from "../features/sections/model";
import { useColumns } from "../features/sections/TopicTiles";
import { heldSection, useSections, type SectionsStore } from "../features/sections/useSections";
import { sizedFor } from "../lib/pictureSize";
import { preloadedSection } from "../lib/preload";
import { useResource } from "../lib/useResource";
import { formatCount, strings } from "../strings";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Skeleton } from "../ui/Skeleton";
import { NotFoundPage } from "./NotFoundPage";
import type { TopicDeps } from "./SectionPageState";
import "./SectionPage.css";

/**
 * A cell of a section's head collage at its largest (SectionPage.css: four
 * across the head): its copies are offered, and the page takes the one that
 * covers the cell as drawn, not the card's original.
 */
const HEAD_CELL_BOX = { width: 300, height: 300 };

/** What a section's page and a topic's page are given, all of it replaceable in a test. */
export interface SectionPageProps {
  load?: LoadFeed;
  store?: SectionsStore;
  topics?: TopicDeps;
  /** One section by its id, for one the sections do not hold. */
  loadOne?: (id: string) => Promise<SectionStats>;
  /** Where a topic page's reports go: "Not this topic" and Report alike. */
  report?: Report;
}

/**
 * The header's art: four covers when the section has them, its own art
 * otherwise. A topic's page never borrows the section's covers: it draws the
 * topic's own picture over the section's art, which shows until the picture
 * has come, or the art alone.
 */
export function HeadArt({
  section,
  topic,
}: {
  section: Section;
  topic?: { pictureUrl?: string | null; pictureFocus?: unknown };
}) {
  const picture = topic === undefined ? null : topicPicture(topic);
  const collage = topic === undefined && section.collage.length > 0;
  return (
    <div
      className={
        collage
          ? "section-head__art"
          : `section-head__art section-head__art--own${section.picture === null ? "" : " section-head__art--pictured"}`
      }
      style={sectionStyle(section, 1600)}
      aria-hidden="true"
    >
      {collage &&
        section.collage.map((url) => (
          <MediaImage key={url} {...sizedFor(url, HEAD_CELL_BOX)} alt="" />
        ))}
      {!collage && picture === null && <SectionBackdrop section={section} width={1600} />}
      {picture !== null && topic !== undefined && (
        <FocusedPicture src={servedPicture(picture, 1600)} focus={pictureFocusOf(topic)} />
      )}
    </div>
  );
}

/** Popular or Newest, at the end of the row; the row may lead with something of its own. */
/** A block's title in the section headers' style, with its count when there is one: «TOPICS · 8». */
export function BlockTitle({ title, count }: { title: string; count?: number | null }) {
  return (
    <h2 className="section-label">
      {count === undefined || count === null ? title : `${title} · ${formatCount(count)}`}
    </h2>
  );
}

/**
 * The tier lists' row: their title at the start, their order at the end. The
 * order sorts only the lists, so it sits with them (section layout, 14.11).
 */
export function SortRow({
  sort,
  onSort,
  count,
}: {
  sort: FeedSort;
  onSort: (sort: FeedSort) => void;
  count?: number | null;
}) {
  return (
    <div className="section-sort">
      <BlockTitle title={strings.sections.tierLists} count={count} />
      <label className="section-sort__order">
        <select
          aria-label={strings.search.sortBy}
          value={sort}
          onChange={(event) => onSort(event.target.value === "recent" ? "recent" : "popular")}
        >
          <option value="popular">{strings.sections.sortPopular}</option>
          <option value="recent">{strings.sections.sortNewest}</option>
        </select>
        <Icon name="expand_more" />
      </label>
    </div>
  );
}

/*
 * A section's page while its topics and first lists are on their way (section
 * loading, 16.11): the same blocks it will have, grey and breathing together,
 * under their real titles. Each block waits for its own answer only (audit
 * BU10): lists that have come are drawn while the topics are still asked for.
 */

/**
 * Two full rows of grey topic tiles under the Topics title, as many across as
 * the topics will be, and the row of «Show all N topics» under them: with one
 * row the lists jumped down when the topics came (27.12.2026). A section read
 * here before has the places of as many as it had.
 */
export function TopicsPlaceholder({ count }: { count: number | null }) {
  const grid = useRef<HTMLDivElement>(null);
  const fold = useColumns(grid) * 2;
  return (
    <div className="section-topics">
      <div className="section-topics__head">
        <BlockTitle title={strings.sections.topics} />
        <Skeleton width="132px" height="28px" className="section-placeholder__pill" />
      </div>
      {count !== 0 && (
        <div ref={grid} className="topic-tiles" aria-hidden="true">
          {Array.from({ length: Math.min(count ?? fold, fold) }, (_, n) => (
            <Skeleton key={n} height="64px" className="section-placeholder__tile" />
          ))}
        </div>
      )}
      {(count === null || count > fold) && <div className="section-placeholder__more" />}
    </div>
  );
}

/** The lists' row, with its count when that is known, and two rows of grey cards. */
export function ListsPlaceholder({ name, count }: { name: string; count?: number | null }) {
  return (
    <>
      <div className="section-sort">
        <BlockTitle title={strings.sections.tierLists} count={count} />
        <Skeleton width="96px" height="24px" />
      </div>
      <FeedPlaceholder label={name} count={8} />
    </>
  );
}

export function SectionLoading() {
  return (
    <section className="section-page" aria-busy="true">
      <Skeleton height="200px" />
    </section>
  );
}

/** Something could not be asked about: why, and another try. */
export function SectionTrouble({ kind, retry }: { kind: ApiError["kind"]; retry: () => void }) {
  return (
    <section className="section-page">
      <div className="feed__trouble" role="alert">
        <FeedTroubleText kind={kind} />
        <Button variant="filled" icon="refresh" onClick={retry}>
          {strings.feed.tryAgain}
        </Button>
      </div>
    </section>
  );
}

interface SectionRouteProps {
  id: string;
  store: SectionsStore;
  loadOne: (id: string) => Promise<SectionStats>;
  /** The page once the section is known; drawn afresh for another section. */
  children: (section: Section) => ReactNode;
}

/**
 * The section an address names, for its own page and for its topics' pages:
 * one of the sections, one of the nine before they have answered, or else
 * asked about by its id and then held by the store, so that Follow on it
 * turns like any other.
 */
export function SectionRoute({ id, store, loadOne, children }: SectionRouteProps) {
  const snapshot = useSections(store);
  // The page came with its section (functions/src/searchPages.ts): drawn until
  // the sections have answered, and kept when they do not, over the nine
  // standing in. No count of it is known.
  const came = useMemo(() => {
    const preload = preloadedSection(id);
    return preload === null ? null : { ...sectionOf(preload.section), counted: false };
  }, [id]);
  const held = heldSection(snapshot, id);
  const answered = held?.counted === true || (snapshot.loaded && !snapshot.failed);
  const known = answered ? held : (came ?? held);
  const section = known ?? (isCategory(id) ? builtInSection(id) : null);
  // Held once the answer is in, before the page is drawn from it.
  const lookUp = useCallback(
    (one: string) =>
      loadOne(one).then((stats) => {
        store.keep(stats);
        return stats;
      }),
    [loadOne, store],
  );
  if (section !== null) return <Fragment key={section.id}>{children(section)}</Fragment>;
  // Not among the sections, which may not have answered yet: asked about on
  // its own only once they have.
  if (!snapshot.loaded && !snapshot.failed) return <SectionLoading />;
  return <UnlistedSection key={id} id={id} loadOne={lookUp} />;
}

/**
 * A section no tile shows, asked about by its id once: hidden, approved since
 * the sections were read, or merged into another, whose address it leads to
 * now. Nothing by that id is Not found. Once found, the store holds it and
 * the route draws it.
 */
function UnlistedSection({
  id,
  loadOne,
}: {
  id: string;
  loadOne: (id: string) => Promise<SectionStats>;
}) {
  const { state, retry } = useResource(id, loadOne);
  if (state.status !== "error") return <SectionLoading />;
  const { error } = state;
  // A proposal approved as a topic leads to that topic, inside the section it went into.
  if (error.kind === "merged" && error.into !== null) {
    return (
      <Navigate
        to={error.topic === null ? sectionPath(error.into) : topicPath(error.into, error.topic)}
        replace
      />
    );
  }
  if (error.kind === "notFound" || error.kind === "merged") return <NotFoundPage />;
  return <SectionTrouble kind={error.kind} retry={retry} />;
}

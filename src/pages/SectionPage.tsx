import { useState } from "react";
import { PageTitle } from "../app/pageTitle";
import { SearchScopeMark } from "../app/searchScope";
import { Navigate, useNavigate, useParams } from "react-router";
import { useSession } from "../app/session";
import type { SectionStats, Topic } from "../api/sections";
import { isCategory } from "../api/types";
import { FollowButton } from "../features/community/FollowButton";
import { FeedGrid } from "../features/feed/FeedGrid";
import { useFeed, type LoadFeed } from "../features/feed/useFeed";
import {
  builtInSection,
  sectionOf,
  sectionPath,
  topicPath,
  waitingPath,
  type Section,
} from "../features/sections/model";
import { TopicTiles, TopicsTrouble } from "../features/sections/TopicTiles";
import { SuggestTopicDialog } from "../features/sections/SuggestTopicDialog";
import {
  heldSection,
  sectionsStore,
  useSections,
  type SectionsStore,
} from "../features/sections/useSections";
import { WaitingSheet } from "../features/sections/WaitingSheet";
import { loadSection } from "../lib/api";
import { fill, strings } from "../strings";
import { GAMES } from "../../functions/src/igdbCredit";
import { IgdbCredit } from "../ui/IgdbCredit";
import { BackLink } from "../ui/BackLink";
import { Icon } from "../ui/Icon";
import { sayOnTheSite } from "../ui/siteNotice";
import {
  BlockTitle,
  HeadArt,
  ListsPlaceholder,
  SectionRoute,
  SortRow,
  TopicsPlaceholder,
  type SectionPageProps,
} from "./SectionPageParts";
import {
  topicDeps,
  useCollapsed,
  useFirstLists,
  useFollowFlow,
  useSectionTopics,
  useSort,
  useTopicCount,
  type TopicDeps,
} from "./SectionPageState";

interface SectionViewProps {
  section: Section;
  load: LoadFeed | undefined;
  store: SectionsStore;
  topics: TopicDeps;
  loadOne: (id: string) => Promise<SectionStats>;
}

function SectionView({ section, load, store, topics, loadOne }: SectionViewProps) {
  const [sort, setSort] = useSort();
  const first = useFirstLists(section.id, null, sort);
  const feed = useFeed({ category: section.id, sort }, load, undefined, undefined, first);
  const sectionTopics = useSectionTopics(section, topics);
  const { approved, waiting } = sectionTopics;
  const topicCount = useTopicCount(section.id, sectionTopics);
  const collapsed = useCollapsed();
  const { toggle, failed, overlays } = useFollowFlow();
  const [opened, setOpened] = useState<Topic | null>(null);
  const [suggesting, setSuggesting] = useState(false);

  const navigate = useNavigate();
  const followSection = (following: boolean) =>
    store.setFollowing(section.id, following).then((refused) => {
      if (refused === null) return;
      // Merged while the page was open: its follows and its address are the
      // other section's now, so the page goes there, as a reload would take it.
      if (refused.kind === "merged" && refused.into !== null) {
        const into = refused.into;
        const held =
          heldSection(store.get(), into) ?? (isCategory(into) ? builtInSection(into) : null);
        store.invalidate();
        const to = refused.topic === null ? sectionPath(into) : topicPath(into, refused.topic);
        void navigate(to, { replace: true });
        carryOver(into, following, held?.name ?? null);
        return;
      }
      failed(refused, following);
    });
  // The press is not lost: it goes to the section this one went into, as the
  // app's follow of a merged id does (the backend moved this one's followers
  // there, so an Unfollow leaves that one), and the site says so, since this
  // page has given way to that one's. A section newer than the ones this site
  // read, or a hidden one, is asked about by its id for its name; without
  // one the words name no section, never its id (QA W54).
  const carryOver = (into: string, following: boolean, held: string | null) => {
    const named =
      held !== null
        ? Promise.resolve(held)
        : loadOne(into).then(
            (stats) => sectionOf(stats).name,
            () => null,
          );
    void Promise.all([store.setFollowing(into, following), named]).then(([again, name]) => {
      const say = (known: string, unnamed: string) =>
        fill(name === null ? unnamed : known, { name: section.name, section: name ?? "" });
      if (again !== null) {
        sayOnTheSite({
          text: say(strings.sections.mergedTryAgain, strings.sections.mergedTryAgainUnnamed),
        });
      } else if (following) {
        sayOnTheSite({
          text: say(strings.sections.mergedFollowed, strings.sections.mergedFollowedUnnamed),
        });
      } else {
        sayOnTheSite({
          text: say(strings.sections.mergedUnfollowed, strings.sections.mergedUnfollowedUnnamed),
          action: {
            text: strings.sections.undo,
            onClick: () => void store.setFollowing(into, true),
          },
        });
      }
    });
  };
  // Unknown until the backend has said whom this person follows: the nine
  // standing in before then say nobody does.
  const { account } = useSession();
  const snapshot = useSections(store);
  const known =
    account?.kind === "guest" ||
    snapshot.followsKnown ||
    snapshot.extra.some((one) => one.id === section.id);
  const sectionButton = (compact: boolean) => (
    <FollowButton
      following={known ? section.following : null}
      size={compact ? "card" : "profile"}
      onClick={() => toggle(section.name, section.following, followSection)}
    />
  );
  // Says where topics come from first: a press alone makes no list.
  const suggest = (
    <button
      type="button"
      className="btn btn--text section-topics__suggest"
      aria-haspopup="dialog"
      onClick={() => setSuggesting(true)}
    >
      <Icon name="add" className="btn__icon" />
      <span>{strings.sections.suggestTopic}</span>
    </button>
  );
  const anyTopics = approved.length > 0 || waiting.length > 0;
  // The section's count of lists only once the backend has said it: one of
  // the nine standing in holds a zero that is not known (audit WU02).
  const count = section.counted ? section.listCount : null;

  return (
    <section className="section-page">
      <header className="section-head">
        <HeadArt section={section} />
        <BackLink className="section-head__back" to="/" />
        <div className="section-head__text">
          <PageTitle title={section.name} inBar={false} />
          <SearchScopeMark category={section.id} name={section.name} />
          <h1 className="section-head__name">
            <Icon name={section.icon} className="section-head__icon" />
            {section.name}
          </h1>
          {sectionButton(false)}
        </div>
      </header>
      {collapsed && (
        <div className="section-bar">
          <span className="section-bar__name">{section.name}</span>
          {sectionButton(true)}
        </div>
      )}

      {/* Topics, a line, then the tier lists with their order (section layout,
          14.11): each block under its own title, so the two never run together.
          Each waits for its own answer only: the lists are not held back by
          the topics (audit BU10). */}
      {/* Grey only while there is nothing to draw: a person's own waiting ones
          are asked for once the session is known, and come after the rest,
          which stay where they are. */}
      {sectionTopics.status === "loading" && approved.length === 0 ? (
        <TopicsPlaceholder count={topicCount} />
      ) : (
        <div className="section-topics">
          <div className="section-topics__head">
            <BlockTitle
              title={strings.sections.topics}
              count={
                sectionTopics.status !== "failed" && anyTopics
                  ? approved.length + waiting.length
                  : null
              }
            />
            {suggest}
          </div>
          {anyTopics && (
            <TopicTiles
              section={section}
              approved={approved}
              waiting={waiting}
              onOpenWaiting={setOpened}
            />
          )}
          {sectionTopics.status === "failed" && <TopicsTrouble retry={sectionTopics.retry} />}
        </div>
      )}

      <hr className="section-page__divider" />

      {feed.state.status === "loading" ? (
        <ListsPlaceholder name={section.name} count={count} />
      ) : (
        <>
          <SortRow sort={sort} onSort={setSort} count={count} />
          <FeedGrid state={feed.state} label={section.name} retry={feed.retry} more={feed.more} />
          {section.id === GAMES && <IgdbCredit />}
        </>
      )}

      {overlays}
      {opened !== null && (
        <WaitingSheet
          section={opened}
          filedIn={section.name}
          topic
          note={strings.sections.waitingOnlyYou}
          onClose={() => setOpened(null)}
        />
      )}
      {suggesting && <SuggestTopicDialog section={section} onClose={() => setSuggesting(false)} />}
    </section>
  );
}

/**
 * One section, the app's way: its header with four covers and Follow, the
 * order of its lists, then its topics as tiles that open their own pages and
 * its lists by popularity or newest first.
 */
export function SectionPage({
  load,
  store = sectionsStore,
  topics = topicDeps,
  loadOne = loadSection,
}: SectionPageProps) {
  const { id = "" } = useParams();
  return (
    <SectionRoute id={id} store={store} loadOne={loadOne}>
      {(section) =>
        // One's own waiting section has no lists and no followers yet: it
        // opens as its tile does, with the way to take it back.
        section.status === "pending" ? (
          <Navigate to={waitingPath(section.id)} replace />
        ) : (
          <SectionView
            section={section}
            load={load}
            store={store}
            topics={topics}
            loadOne={loadOne}
          />
        )
      }
    </SectionRoute>
  );
}

/** /c/:category, where sections were before they moved to the app's /s/. */
export function SectionRedirect() {
  const { category = "" } = useParams();
  return <Navigate to={sectionPath(category)} replace />;
}

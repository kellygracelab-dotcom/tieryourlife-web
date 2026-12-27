import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import type { ApiError } from "../api/errors";
import type { Topic } from "../api/sections";
import type { FeedSort } from "../api/types";
import { pageOf } from "../features/feed/firstScreen";
import type { RememberedPage } from "../features/feed/useFeed";
import { useSession } from "../app/session";
import { SignInDialog } from "../features/community/SignInDialog";
import { followRefusal } from "../features/sections/following";
import { OTHER, type Section } from "../features/sections/model";
import {
  followTopic as followTopicNow,
  loadMyTopics as loadMine,
  loadTopic as loadOneTopic,
  loadTopics as loadSectionTopics,
  unfollowTopic as unfollowTopicNow,
} from "../lib/api";
import { preloadedSection } from "../lib/preload";
import { remembered } from "../lib/remembered";
import { localStorageStore } from "../lib/storage";
import { useResource } from "../lib/useResource";
import { fill, strings } from "../strings";
import { Snackbar, type SnackbarNotice } from "../ui/Snackbar";
import { noticeOf } from "../ui/unchecked";

/** How far the page scrolls before its header folds into a bar. */
export const COLLAPSE_AT = 136;

export interface TopicDeps {
  load: (section: string) => Promise<{ topics: Topic[] }>;
  mine: () => Promise<{ topics: Topic[] }>;
  /** One topic by its id, for one the section's biggest fifty leave out. */
  one: (id: string) => Promise<Topic>;
  follow: (id: string) => Promise<unknown>;
  unfollow: (id: string) => Promise<unknown>;
}

export const topicDeps: TopicDeps = {
  load: (section) => loadSectionTopics(section, 50),
  mine: loadMine,
  one: loadOneTopic,
  follow: followTopicNow,
  unfollow: unfollowTopicNow,
};

/** Whether the page has scrolled past its header, which then folds into a bar. */
export function useCollapsed(): boolean {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    const follow = () => setCollapsed(window.scrollY > COLLAPSE_AT);
    follow();
    window.addEventListener("scroll", follow, { passive: true });
    return () => window.removeEventListener("scroll", follow);
  }, []);
  return collapsed;
}

/** Popular or Newest, kept in the address so a reload or a shared link keeps it. */
export function useSort(): [FeedSort, (sort: FeedSort) => void] {
  const [params, setParams] = useSearchParams();
  const sort: FeedSort = params.get("sort") === "recent" ? "recent" : "popular";
  const choose = (next: FeedSort) => {
    const after = new URLSearchParams(params);
    if (next === "recent") after.set("sort", "recent");
    else after.delete("sort");
    setParams(after, { replace: true });
  };
  return [sort, choose];
}

/**
 * Popular's first page as the section's page, or its [topic]'s, came with it:
 * what the feed shows until the live one, and when that one fails.
 */
export function useFirstLists(
  section: string,
  topic: string | null,
  sort: FeedSort,
): RememberedPage | null {
  const page = useMemo(() => {
    const came = preloadedSection(section);
    return came === null || came.topic !== topic ? null : pageOf(came.lists, came.nextCursor);
  }, [section, topic]);
  return sort === "popular" ? page : null;
}

export interface SectionTopics {
  /** The approved ones, the most followed first. */
  approved: Topic[];
  /** This person's own, still waiting for a moderator. */
  waiting: Topic[];
  /**
   * Loading until both have answered; failed when either could not be read,
   * which says nothing of whether the section has topics (audit BU10): only
   * ready with none means it has none.
   */
  status: "loading" | "ready" | "failed";
  /** Asks again for whichever could not be read. */
  retry: () => void;
}

/**
 * How many topics a section had when last read on this device: their places
 * are drawn as many while they come again, so a section with one or two moves
 * nothing either.
 */
const topicCounts = remembered(localStorageStore, "tyl:topicCount", 24, (kept) =>
  typeof kept === "number" && Number.isInteger(kept) && kept >= 0 ? kept : null,
);

/** That number, or null for a section not read here yet; kept anew once the topics are in. */
export function useTopicCount(section: string, topics: SectionTopics): number | null {
  const total = topics.approved.length + topics.waiting.length;
  const ready = topics.status === "ready";
  useEffect(() => {
    if (ready) topicCounts.keep(section, total);
  }, [ready, section, total]);
  return useMemo(() => topicCounts.recall(section), [section]);
}

/** A section's approved topics, and the ones this person proposed in it that still wait. */
export function useSectionTopics(section: Section, topics: TopicDeps): SectionTopics {
  const { account } = useSession();
  const signedIn = account?.kind === "signedIn";
  const loadTopics = useCallback(() => topics.load(section.id), [topics, section.id]);
  const listed = useResource(section.id, loadTopics);
  const loadMyTopics = useCallback(
    () => (signedIn ? topics.mine() : Promise.resolve({ topics: [] })),
    [topics, signedIn],
  );
  // A guest is asked nothing, as nobody is before the session is known: one key
  // for both, or their coming would put a page already drawn back to loading.
  const mine = useResource(`${section.id}:${signedIn ? account.uid : ""}`, loadMyTopics);

  // The page came with them (functions/src/searchPages.ts): drawn until the live
  // ones are here, and kept when those fail.
  const came = useMemo(() => preloadedSection(section.id)?.topics ?? null, [section.id]);
  const approved = (listed.state.status === "ready" ? listed.state.value.topics : (came ?? []))
    .filter((one) => one.status === "approved")
    .sort((a, b) => b.followerCount - a.followerCount);
  const waiting =
    mine.state.status === "ready"
      ? mine.state.value.topics.filter(
          (one) => one.status === "pending" && (one.section ?? OTHER) === section.id,
        )
      : [];
  const both = [came === null ? listed.state.status : "ready", mine.state.status];
  const retry = () => {
    if (listed.state.status === "error") listed.retry();
    if (mine.state.status === "error") mine.retry();
  };
  return {
    approved,
    waiting,
    status: both.includes("error") ? "failed" : both.includes("loading") ? "loading" : "ready",
    retry,
  };
}

type Asking = "closed" | "open" | "busy";

/** Turns a follow and settles once the backend has answered, whatever it said. */
export type ApplyFollow = (following: boolean) => Promise<unknown>;

/**
 * Follow the page's way: at once, with Undo after an unfollow, and a guest
 * asked to sign in first, the follow made right after. A press while the
 * last one is on its way does nothing: a follow and an unfollow sent
 * together could land in either order. What it draws, the dialog and the
 * snackbar, goes once at the end of the page.
 */
export function useFollowFlow() {
  const { account, signIn } = useSession();
  const signedIn = account?.kind === "signedIn";
  const [asking, setAsking] = useState<Asking>("closed");
  const [pendingFollow, setPendingFollow] = useState<(() => void) | null>(null);
  const [notice, setNotice] = useState<SnackbarNotice | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);
  const closeAsk = useCallback(() => setAsking("closed"), []);

  const failed = (error: ApiError, following: boolean) =>
    setNotice(noticeOf(error, { text: followRefusal(error, following) }));

  const sending = useRef(false);
  const send = (apply: ApplyFollow, following: boolean): boolean => {
    if (sending.current) return false;
    sending.current = true;
    void apply(following).finally(() => {
      sending.current = false;
    });
    return true;
  };

  const toggle = (name: string, following: boolean, apply: ApplyFollow) => {
    if (!signedIn) {
      setPendingFollow(() => () => send(apply, true));
      setAsking("open");
      return;
    }
    if (!send(apply, !following)) return;
    if (following) {
      setNotice({
        text: fill(strings.sections.unfollowed, { name }),
        action: { text: strings.sections.undo, onClick: () => send(apply, true) },
      });
    }
  };

  const onSignIn = () => {
    setAsking("busy");
    void signIn().then((outcome) => {
      setAsking("closed");
      if (outcome.kind === "signedIn") pendingFollow?.();
      setPendingFollow(null);
    });
  };

  const overlays = (
    <>
      <SignInDialog
        open={asking !== "closed"}
        busy={asking === "busy"}
        title={strings.follow.signInTitle}
        body={strings.sections.followSignInBody}
        onSignIn={onSignIn}
        onCancel={closeAsk}
      />
      <Snackbar notice={notice} onDone={clearNotice} />
    </>
  );

  return { toggle, failed, notify: setNotice, overlays };
}

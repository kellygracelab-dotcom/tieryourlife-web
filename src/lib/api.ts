import * as account from "../api/account";
import * as admin from "../api/admin";
import type {
  AdminCounts,
  AdminList,
  AdminListsQuery,
  ApprovalList,
  HeldUpdate,
  AdminSections,
  Candidate,
  FeedTop,
  FeedTopChoice,
  Moderator,
  PendingTopic,
  ProposedSection,
  NameCheck,
  SectionChanges,
  ListMove,
  SectionDraft,
  FinishCall,
  HouseAnswer,
  SearchMiss,
  ScheduledJobs,
  Statistics,
  StatsQuery,
  TopicApproval,
  TopicChanges,
  TopicDecision,
  TopicDraft,
} from "../api/admin";
import * as boards from "../api/boards";
import * as communityAdmin from "../api/communityAdmin";
import type {
  ListStats,
  ListStatsQuery,
  MarkChange,
  OneListStats,
  PictureLook,
  StaffListRow,
  StatsWindow,
} from "../api/communityAdmin";
import * as push from "../api/push";
import type {
  PushAudience,
  PushMessage,
  PushPerson,
  PushPreview,
  PushSend,
  PushSent,
  SearchNotice,
  SearchWaits,
} from "../api/push";
import * as settings from "../api/settings";
import * as started from "../api/started";
import type { KeepBoardRequest, KeptBoard, KeptBoardIndex } from "../api/boards";
import type { AdoptedGuest } from "../api/account";
import { createApiClient, type AccountAction, type ApiClient } from "../api/client";
import { ApiFailure, errorOf } from "../api/errors";
import * as community from "../api/community";
import type {
  Following,
  FollowState,
  RankingsPage,
  ShownRanking,
  ReportRequest,
  ReportTarget,
  StaffTarget,
  SuggestedAuthor,
  AddedCard,
} from "../api/community";
import * as listNotes from "../api/listNotes";
import type { ListNotes, NotesChange, NotesChoice, OwnListNotes } from "../api/listNotes";
import * as lists from "../api/lists";
import type { MyList, Published, PublishRequest } from "../api/lists";
import * as moderation from "../api/moderation";
import * as pictures from "../api/pictures";
import type { LinkAnswer, LinkAsk, PictureAsk, PicturePage } from "../api/pictures";
import type { LinkQuota } from "../api/linkQuota";
import type { BanLength, ReportsQueue, SubjectDecision } from "../api/moderation";
import * as rank from "../api/rank";
import * as sections from "../api/sections";
import type { SectionProposal, SectionStats, Topic } from "../api/sections";
import type { MyRankings, Ranking, SavedRanking } from "../api/rank";
import type { FeedPage, FeedQuery, ListOpenedFrom, ListSummary, PublishedList } from "../api/types";
import { currentLocale } from "../strings";
import { getFirebaseAuth, tokenProviders } from "./firebase";
import * as rules from "../api/rules";
import { withRules, type RulesDeps } from "./rulesGate";
import { noteListChanged } from "./listChanges";
import { whileWorking } from "./work";
import { preloadedList, preloadedNoRanking, preloadedRanking } from "./preload";
import { orServed } from "./servedPage";
import { rememberedSearch } from "./searchMemory";
import { limitedSearch } from "./searchLimit";
import { limitedLink } from "./linkPictures";
import { listIn, wordsLocale } from "./translated";
import { usageHeaders } from "./usageSwitch";

/**
 * Every call the pages make, bound to the client that carries this browser's
 * tokens. Each operation has one name, the same here and in api/; the few
 * that add something of their own say what.
 */
const client = createApiClient({ ...tokenProviders, clientHeaders: () => usageHeaders() });

export const api: ApiClient = {
  // A write on its way is waited for by a tab about to load a newer release.
  request: <T>(...args: Parameters<ApiClient["request"]>): Promise<T> =>
    args[0] === "GET" ? client.request<T>(...args) : whileWorking(client.request<T>(...args)),
};

type Rows = readonly (readonly number[])[];

/**
 * Whether a list is asked of the proxy again once the reader is known: the
 * page's own copy leaves out who wrote it, so only the proxy can tell someone
 * signed in that the list is theirs; or it is the reader's own, whose Update
 * a moderator may hold: its author sees that Update, the page copy the version
 * approved before it.
 */
export const preloadNeedsAccount = (id: string, reader: string): boolean => {
  const preloaded = preloadedList(id);
  if (preloaded === null) return false;
  return preloaded.anonymous === true || (reader !== "" && preloaded.authorUid === reader);
};

// What the page function already put into the HTML needs no request, and
// therefore no App Check and no guest sign-in until Finish. An account asks
// the network for a list without its author's name, which may be its own.
let handed: { from: object; locale: string; list: PublishedList } | null = null;

/**
 * The list the page itself carries, there before the first frame: a reload
 * draws the board at once, never a skeleton for a list already in the HTML.
 * The same object every time, so the page drawn from it and the page loaded
 * after it are one.
 */
export const listAtHand = (id: string, asAccount = false): PublishedList | undefined => {
  const preloaded = preloadedList(id);
  if (preloaded === null || (asAccount && preloaded.anonymous === true)) return undefined;
  const locale = currentLocale();
  if (handed === null || handed.from !== preloaded || handed.locale !== locale) {
    handed = { from: preloaded, locale, list: inReadersWords(lists.publishedListOf(preloaded)) };
  }
  return handed.list;
};

/**
 * A list with its words as written, for the admin who edits them: always the
 * proxy's copy, never the page's, which is as old as the tab and carries no
 * word an admin could have saved since. Saving translations replaces them
 * whole, so a sheet opened on anything less would wipe the rest.
 */
export const loadListAsWritten = (id: string): Promise<PublishedList> => lists.loadList(api, id);

/** A house list for the popular cards of a new list (boards/starter.ts): counted as opened nowhere. */
export const loadStarterList = (id: string): Promise<PublishedList> =>
  lists.loadStarterList(api, id);

/**
 * A list as its reader sees it: a house list comes in the reader's language,
 * one written in a language of theirs the site does not speak as written.
 * One asked as the account always comes from the proxy; the page copy stays
 * drawn meanwhile when it names its author (listAtHand). `from`: opened from
 * New or Featured, said to the proxy when it is asked.
 */
export const loadList = async (
  id: string,
  asAccount = false,
  from: ListOpenedFrom | null = null,
): Promise<PublishedList> =>
  (asAccount ? undefined : listAtHand(id)) ??
  inReadersWords(await orServed(lists.loadList(api, id, from)));

const inReadersWords = (list: PublishedList): PublishedList => listIn(list, wordsLocale(list));

/** More of a feed, a search and what one follows are not in the server's page: only a feed's first page is. */
export const loadFeed = (query: FeedQuery): Promise<FeedPage> => {
  const page = lists.loadFeed(api, query);
  const served = query.after === undefined && query.q === undefined && query.following !== true;
  return served ? orServed(page) : page;
};

export const loadFresh = (): Promise<ListSummary[]> => orServed(lists.loadFresh(api));

export const embeddedRanking = (code: string): Ranking | null => {
  const preloaded = preloadedRanking(code);
  return preloaded === null ? null : rank.rankingOf(preloaded);
};

// An account asks the network even when the page carries the public board, and
// nobody does when the page says there is no board: that is so for everybody.
export const loadRanking = (code: string, asAccount = false): Promise<Ranking> => {
  const none = preloadedNoRanking(code);
  if (none !== null) {
    return Promise.reject(
      new ApiFailure(none.off ? { kind: "linkOff", listId: none.listId } : { kind: "notFound" }),
    );
  }
  const preloaded = asAccount ? null : embeddedRanking(code);
  return preloaded === null
    ? orServed(rank.loadRanking(api, code, asAccount))
    : Promise.resolve(preloaded);
};

export const keepRanking = (listId: string, body: rank.LinkBody): Promise<SavedRanking> =>
  rank.keepRanking(api, listId, body);

export const changeRanking = (code: string, body: rank.LinkBody): Promise<unknown> =>
  rank.changeRanking(api, code, body);

/** One's own cards for a link to `listId`: public to whoever has it, so the rules come first. */
export const keepOwnCards = (
  listId: string,
  cards: readonly rank.OwnLinkCard[],
  action: AccountAction,
): Promise<{ revision: number }> =>
  withRules(() => rank.keepOwnCards(api, listId, cards, action), rulesDeps, action);

export const rearrangeRanking = (
  code: string,
  rows: Rows,
  poolOrder?: readonly number[],
): Promise<{ code: string }> => rank.rearrangeRanking(api, code, rows, poolOrder);

export const carryGuest = (guestToken: string): Promise<AdoptedGuest> =>
  account.carryGuest(api, guestToken);

export const claimKept = (code: string, claimToken: string): Promise<{ code: string }> =>
  rank.claimKept(api, code, claimToken);

export const loadMyRankings = (): Promise<MyRankings> => rank.loadMyRankings(api);

export const removeRanking = (code: string, claimToken?: string): Promise<void> =>
  rank.removeRanking(api, code, claimToken);

/**
 * Whether a ranking is still behind its link: false only when the server
 * says it is gone. Asked of the network, not of the page the site sent.
 */
export const rankingStillThere = (code: string): Promise<boolean> =>
  rank.loadRanking(api, code).then(
    () => true,
    (reason: unknown) => {
      if (errorOf(reason).kind === "notFound") return false;
      throw reason;
    },
  );

export const loadMyLists = (action?: AccountAction): Promise<{ lists: MyList[] }> =>
  lists.loadMyLists(api, action);

// The catalogues answer in the language the page is in. Once the hour's or
// the day's searches are used up, nothing more is asked until the time given.
// Words searched a moment ago are answered from memory, not asked again.
export const findPictures: (ask: PictureAsk, signal?: AbortSignal) => Promise<PicturePage> =
  rememberedSearch(
    limitedSearch((ask, signal) =>
      pictures.searchPictures(api, { ...ask, lang: currentLocale() }, signal),
    ),
    currentLocale,
  );

// A pasted list's names, ten to a request, each counted as one search (stage 2).
export const findPictureBatch = (
  ask: pictures.PictureBatchAsk,
): Promise<pictures.PictureBatchResult[]> =>
  pictures.searchPictureBatch(api, { ...ask, lang: currentLocale() });

export const keepPicture = (url: string): Promise<string> => pictures.keepPicture(api, url);

export const uploadsLeft = (count: number): Promise<pictures.UploadAllowance> =>
  pictures.uploadsLeft(api, count);

// A picture by its address; once the hour's or the day's are used up, none is
// asked for until the time given.
export const linkPicture: (ask: LinkAsk) => Promise<LinkAnswer> = limitedLink((ask) =>
  pictures.linkPicture(api, ask),
);

export const loadLinkQuota = (): Promise<LinkQuota | null> => pictures.linkQuota(api);

/** What warms a picture: the page's own fetch; a unit test has nothing to ask. */
const askQuietly: (url: string, init: RequestInit) => Promise<unknown> =
  import.meta.env.MODE === "test"
    ? async () => undefined
    : (url, init) => globalThis.fetch(url, init);

/**
 * Asks once for a new list's picture for links, without waiting: the first
 * ask draws it (some 4 s, QA 19.11) and keeps it, so the first chat a link
 * goes to gets it at once. A ranking has no picture of its own. [mark] makes
 * the address a new one: the edge and the browser keep an answer for a day, so
 * an Update asked for at the same address had nothing drawn. The server draws
 * the list as it stands, whatever the mark.
 */
export function warmShareImage(answer: Published, ask = askQuietly, mark = Date.now()): void {
  if (answer.ranking === true) return;
  try {
    void ask(`/og/l/${encodeURIComponent(answer.id)}.png?drawn=${mark}`, { priority: "low" }).catch(
      () => undefined,
    );
  } catch {
    // Nothing to warm, nothing lost.
  }
}

const warmed = (call: Promise<Published>): Promise<Published> =>
  call.then((answer) => {
    warmShareImage(answer);
    return answer;
  });

/** The account signed in here now, for a public contribution made without an action. */
const signedInUid = (): string | null => {
  try {
    const user = getFirebaseAuth().currentUser;
    return user === null || user.isAnonymous ? null : user.uid;
  } catch {
    return null;
  }
};

/** The rules for public content, accepted before each public contribution (audit WB10). */
const rulesDeps: RulesDeps = {
  load: (action) => rules.loadRules(api, action),
  accept: (version, action) => rules.acceptRules(api, version, action),
  currentUid: signedInUid,
};

export const publish = (request: PublishRequest, action?: AccountAction): Promise<Published> =>
  withRules(() => warmed(lists.publish(api, request, action)), rulesDeps, action);

/** The call, and then word that the list is no longer as any page last read it; gone already, too. */
const changing = async <T>(id: string, call: Promise<T>): Promise<T> => {
  try {
    const answer = await call;
    noteListChanged(id);
    return answer;
  } catch (reason: unknown) {
    if (errorOf(reason).kind === "notFound") noteListChanged(id);
    throw reason;
  }
};

export const republish = (
  id: string,
  request: PublishRequest,
  action?: AccountAction,
): Promise<Published> =>
  withRules(
    () => warmed(changing(id, lists.republish(api, id, request, action))),
    rulesDeps,
    action,
  );

/**
 * An Update sent only to learn which version of the list the board says (the
 * quiet probe, CONTRACT, An Update's outcome): nothing is written, so no word
 * of a change goes out, no picture is warmed, and the rules are never asked
 * about; any refusal stays with the caller.
 */
export const probeRepublish = (
  id: string,
  request: PublishRequest,
  action?: AccountAction,
): Promise<Published> => lists.republish(api, id, request, action);

/** The words an author shows on the cards of a list, for its own page alone (api/listNotes.ts). */
export const loadListNotes = (id: string): Promise<ListNotes> => listNotes.loadListNotes(api, id);

export const loadOwnListNotes = (id: string, action?: AccountAction): Promise<OwnListNotes> =>
  listNotes.loadOwnListNotes(api, id, action);

/** Turns them off or on, or hides or brings back single ones; the list itself is not written. */
export const changeListNotes = (
  id: string,
  change: NotesChange,
  action?: AccountAction,
): Promise<NotesChoice> => listNotes.changeListNotes(api, id, change, action);

export const unpublish = (id: string, action?: AccountAction): Promise<void> =>
  changing(id, lists.unpublish(api, id, action));

export const refreshPublishedAuthor = (): Promise<{ updated: number }> =>
  withRules(() => account.refreshPublishedAuthor(api), rulesDeps, undefined, false);

export const report = (id: string, request: ReportRequest): Promise<void> =>
  community.report(api, id, request);

/** A report about a ranking, a person or their face (CONTRACT, since 03.12.2026). */
export const reportSubject = (target: ReportTarget, request: ReportRequest): Promise<void> =>
  community.reportSubject(api, target, request);

export const loadReports = (): Promise<ReportsQueue> => moderation.loadReports(api);

export const settleSubject = (
  target: StaffTarget,
  decision: SubjectDecision,
  ban: BanLength | null = null,
): Promise<void> => moderation.settleSubject(api, target, decision, ban);

export const followState = (authorUid: string): Promise<FollowState> =>
  community.followState(api, authorUid);

export const followAuthor = (authorUid: string): Promise<{ following: true }> =>
  community.followAuthor(api, authorUid);

export const unfollowAuthor = (authorUid: string): Promise<{ following: false }> =>
  community.unfollowAuthor(api, authorUid);

export const loadListRankings = (
  listId: string,
  after: string | null = null,
): Promise<RankingsPage> => community.loadListRankings(api, listId, after);

export const withdrawListRanking = (listId: string, action?: AccountAction): Promise<void> =>
  community.withdrawListRanking(api, listId, action);

/**
 * A reader's finished placing, among the list's rankings where the app shows
 * them. Cards of one's own go with it (K3) as `N + k` in the rows; a placing
 * sent without them takes away any the ranking had.
 */
export const keepListRanking = (
  list: Pick<PublishedList, "id" | "items" | "tiers" | "updatedAt">,
  rows: readonly (readonly number[])[],
  action: AccountAction,
  own?: { addedCards: readonly AddedCard[]; tierLabels?: readonly (string | null)[] },
): Promise<ShownRanking> => {
  const added = own?.addedCards ?? [];
  return withRules(
    () =>
      community.keepListRanking(
        api,
        list.id,
        {
          version: list.updatedAt,
          tierLabels:
            own?.tierLabels === undefined
              ? list.tiers.map((tier) => tier.label)
              : [...own.tierLabels],
          rows: community.rowsOf(rows, list.tiers.length, list.items.length + added.length),
          ...(added.length === 0 ? {} : { addedCards: [...added] }),
        },
        action,
      ),
    rulesDeps,
    action,
  );
};

/** Likes somebody's ranking of a list, or takes the like back. */
export const likeListRanking = (
  listId: string,
  uid: string,
  like: boolean,
): Promise<{ likedByMe: boolean }> => community.likeListRanking(api, listId, uid, like);

export const loadFollowing = (): Promise<Following> => community.loadFollowing(api);

export const makeFace = (pictureId: string, upload: boolean): Promise<community.MadeFace> =>
  community.makeFace(api, pictureId, upload);
export const loadPhotoSlot = (): Promise<community.PhotoSlot | null> =>
  community.loadPhotoSlot(api);
export const removePhotoSlot = (): Promise<community.RemovedPhoto> =>
  community.removePhotoSlot(api);
export const restorePhotoSlot = (): Promise<community.RestoredPhoto> =>
  community.restorePhotoSlot(api);

export const suggestedAuthors = (): Promise<{ authors: SuggestedAuthor[] }> =>
  community.suggestedAuthors(api);

export const loadSections = (): Promise<{ sections: SectionStats[] }> =>
  orServed(sections.loadSections(api));

export const loadSection = (id: string): Promise<SectionStats> => sections.loadSection(api, id);

export const followSection = (id: string): Promise<{ following: true }> =>
  sections.followSection(api, id);

export const unfollowSection = (id: string): Promise<{ following: false }> =>
  sections.unfollowSection(api, id);

export const proposeSection = (proposal: SectionProposal): Promise<SectionStats> =>
  withRules(() => sections.proposeSection(api, proposal), rulesDeps);

export const loadProposalRoom = (): Promise<sections.ProposalRoom> =>
  sections.loadProposalRoom(api);

export const withdrawSectionProposal = (id: string): Promise<sections.Withdrawal | null> =>
  sections.withdrawSectionProposal(api, id);

export const loadTopics = (section: string, limit?: number): Promise<{ topics: Topic[] }> =>
  orServed(sections.loadTopics(api, section, limit));

export const loadAllTopics = (section: string): Promise<{ topics: Topic[] }> =>
  sections.loadAllTopics(api, section);

export const findTopics = (q: string, section?: string): Promise<{ topics: Topic[] }> =>
  sections.findTopics(api, q, section);

export const loadMyTopics = (): Promise<{ topics: Topic[] }> => sections.loadMyTopics(api);

export const loadTopic = (id: string): Promise<Topic> => sections.loadTopic(api, id);

export const followTopic = (id: string): Promise<{ following: true }> =>
  sections.followTopic(api, id);

export const unfollowTopic = (id: string): Promise<{ following: false }> =>
  sections.unfollowTopic(api, id);

export const takeDownList = (id: string, ban: BanLength | null): Promise<void> =>
  changing(id, moderation.takeDownList(api, id, ban));

export const leaveListUp = (id: string): Promise<void> => moderation.leaveListUp(api, id);

export const eraseMyAccount = (action: AccountAction): Promise<void> =>
  account.eraseMyAccount(api, action);

export const loadBoardIndex = (
  after: string | null = null,
  action?: AccountAction,
): Promise<KeptBoardIndex> => boards.loadBoardIndex(api, after, action);

export const loadKeptBoard = (uid: string, action?: AccountAction): Promise<KeptBoard> =>
  boards.loadKeptBoard(api, uid, action);

export const keepBoard = (
  uid: string,
  request: KeepBoardRequest,
  action?: AccountAction,
): Promise<boards.KeptAnswer> => boards.keepBoard(api, uid, request, action);

export const forgetBoard = (
  uid: string,
  removal: boards.Removal,
  action?: AccountAction,
): Promise<void> => boards.forgetBoard(api, uid, removal, action);

// How the site looks, kept by the account the same as on the phone: its colour, and the corner of cards with words.
export const loadLook = (): Promise<settings.AccountLook> => settings.loadLook(api);

export const keepCornerSetting = (choice: settings.CornerChoice) =>
  settings.keepCornerSetting(api, choice);

export const keepColourSetting = (choice: settings.ColourChoice): Promise<settings.ColourWritten> =>
  settings.keepColourSetting(api, choice);

export const loadStarted = (since: number | null): Promise<started.StartedPage> =>
  started.loadStarted(api, since);

export const keepStarted = (
  listId: string,
  content: started.StartedContent,
  basedOn: number | null,
): Promise<{ updatedAt: number; placed: number }> =>
  started.keepStarted(api, listId, content, basedOn);

export const forgetStarted = (
  listId: string,
  reason: Exclude<started.StartedRemoval, "evicted">,
  basedOn: number | null,
  changedAt: number,
): Promise<{ updatedAt: number }> => started.forgetStarted(api, listId, reason, basedOn, changedAt);

// The only thing "popular" counts. Once per person, and never worth failing
// a finished ranking over.
export const noteTake = (listId: string, action?: AccountAction): Promise<void> =>
  lists.recordTake(api, listId, action).then(
    () => undefined,
    () => undefined,
  );

export const loadAdminSections = (): Promise<AdminSections> => admin.loadAdminSections(api);

export const saveSectionOrder = (
  ids: string[],
  hidden: string[],
  version: number | undefined,
): Promise<{ version: number }> => admin.saveSectionOrder(api, ids, hidden, version);

export const createSection = (draft: SectionDraft): Promise<SectionStats> =>
  admin.createSection(api, draft);

export const editSection = (id: string, draft: SectionChanges): Promise<SectionStats> =>
  admin.editSection(api, id, draft);

export const deleteSection = (id: string): Promise<void> => admin.deleteSection(api, id);

export const loadSectionQueue = (): Promise<{ sections: ProposedSection[] }> =>
  admin.loadSectionQueue(api);

export const approveSection = (
  id: string,
  changes?: Partial<SectionDraft>,
): Promise<SectionStats> => admin.approveSection(api, id, changes);

export const declineSection = (id: string, note: string | null): Promise<void> =>
  admin.declineSection(api, id, note);

export const mergeSection = (id: string, into: string): Promise<void> =>
  admin.mergeSection(api, id, into);

export const approveSectionAsTopic = (
  id: string,
  approval: TopicApproval,
): Promise<{ topic: Topic | null; proposal: SectionStats | null }> =>
  admin.approveSectionAsTopic(api, id, approval);

export const finishDecision = (id: string, finish: FinishCall): Promise<unknown> =>
  admin.finishDecision(api, id, finish);

export const mergeSectionIntoTopic = (
  id: string,
  topic: string,
): Promise<{ topic: Topic | null; proposal: SectionStats | null }> =>
  admin.mergeSectionIntoTopic(api, id, topic);

export const checkSectionName = (name: string): Promise<NameCheck> =>
  admin.checkSectionName(api, name);

export const loadTopicQueue = (): Promise<{ topics: PendingTopic[] }> => admin.loadTopicQueue(api);

export const decideTopic = (id: string, decision: TopicDecision): Promise<void> =>
  admin.decideTopic(api, id, decision);

export const createTopic = (draft: TopicDraft): Promise<Topic> =>
  withRules(() => admin.createTopic(api, draft), rulesDeps);

export const editTopic = (id: string, draft: TopicChanges): Promise<Topic> =>
  admin.editTopic(api, id, draft);

export const deleteTopic = (id: string): Promise<void> => admin.deleteTopic(api, id);

export const loadModerators = (): Promise<{ moderators: Moderator[] }> => admin.loadModerators(api);

export const appointModerator = (who: {
  uid: string;
  name: string;
  photoUrl: string | null;
}): Promise<void> => admin.appointModerator(api, who);

export const removeModerator = (uid: string): Promise<void> => admin.removeModerator(api, uid);

export const findCandidates = (q: string): Promise<{ people: Candidate[] }> =>
  admin.findCandidates(api, q);

export const loadAdminCounts = (): Promise<AdminCounts> => admin.loadAdminCounts(api);

export const loadApprovals = (): Promise<{ lists: ApprovalList[] }> => admin.loadApprovals(api);

export const approveList = (id: string, options: { offHome?: boolean } = {}): Promise<void> =>
  changing(id, admin.approveList(api, id, options));

export const loadHeldUpdates = (): Promise<{ updates: HeldUpdate[] }> => admin.loadHeldUpdates(api);

export const loadHeldUpdate = (id: string): Promise<HeldUpdate<PublishedList>> =>
  admin.loadHeldUpdate(api, id);

export const approveUpdate = (id: string, revision: number): Promise<void> =>
  changing(id, admin.approveUpdate(api, id, revision));

export const refuseUpdate = (id: string, reason: string, revision: number): Promise<void> =>
  changing(id, admin.refuseUpdate(api, id, reason, revision));

export const loadAdminLists = (
  query: AdminListsQuery,
): Promise<{ lists: AdminList[]; nextCursor: string | null }> => admin.loadAdminLists(api, query);

export const moveList = (id: string, to: ListMove): Promise<void> => admin.moveList(api, id, to);

/** The owner's top of the feed (CONTRACT, Feed top): read, and saved whole. */
export const loadFeedTop = (): Promise<FeedTop> => admin.loadFeedTop(api);

export const saveFeedTop = (lists: readonly FeedTopChoice[]): Promise<FeedTop> =>
  admin.saveFeedTop(api, lists);

/** The admin's Community tab (CONTRACT, The Community tab, 17.12.2026): a list's marks. */
export const saveListMarks = (id: string, change: MarkChange): Promise<StaffListRow> =>
  communityAdmin.saveMarks(api, id, change);

export const loadKeptOut = (): Promise<StaffListRow[]> => communityAdmin.loadKeptOut(api);

export const loadListStats = (query: ListStatsQuery): Promise<ListStats> =>
  communityAdmin.loadListStats(api, query);

export const loadOneListStats = (id: string, window: StatsWindow): Promise<OneListStats> =>
  communityAdmin.loadOneListStats(api, id, window);

export const checkPictures = (urls: readonly string[]): Promise<Map<string, PictureLook | null>> =>
  communityAdmin.checkPictures(api, urls);

export const loadHouseLists = (
  after: string | null = null,
): Promise<{ lists: admin.HouseList[]; nextCursor: string | null }> =>
  admin.loadHouseLists(api, after);

export const publishAsHouse = (request: PublishRequest): Promise<HouseAnswer> =>
  admin.publishAsHouse(api, request);

export const replaceHouseList = (id: string, request: PublishRequest): Promise<HouseAnswer> =>
  admin.replaceHouseList(api, id, request);

export const takeDownHouseList = (id: string): Promise<void> => admin.takeDownHouseList(api, id);

export const saveHouseTranslations = (
  id: string,
  translations: Partial<Record<string, Partial<Record<string, string>>>>,
): Promise<void> => admin.saveHouseTranslations(api, id, translations);

export const loadSearchMisses = (): Promise<SearchMiss[]> => admin.loadSearchMisses(api);

export const loadStatistics = (query: StatsQuery): Promise<Statistics> =>
  admin.loadStatistics(api, query);

export const loadScheduledJobs = (): Promise<ScheduledJobs> => admin.loadScheduledJobs(api);

export const noteSearchMiss = (q: string): Promise<void> => community.noteSearchMiss(api, q);

/** The owner's pushes to Android phones (CONTRACT, 11.12.2026); the backend refuses anybody else. */
export const findPushPeople = (ask: { q: string } | { uid: string }): Promise<PushPerson[]> =>
  push.findPushPeople(api, ask);

export const previewPush = (audience: PushAudience): Promise<PushPreview> =>
  push.previewPush(api, audience);

export const sendPush = (
  audience: PushAudience,
  message: PushMessage,
  previewId: string | null = null,
): Promise<PushSent> => push.sendPush(api, audience, message, previewId);

export const loadPushHistory = (): Promise<PushSend[]> => push.loadPushHistory(api);

export const previewSearchNotice = (
  searches: readonly string[],
): Promise<{ people: number; devices: number }> => push.previewSearchNotice(api, searches);

export const sendSearchNotice = (
  notice: SearchNotice,
): Promise<{ id: string; people: number; devices: number; sent: number }> =>
  push.sendSearchNotice(api, notice);

/** "Notify me when it's made": a signed-in account's own waits, in the page's language. */
export const loadSearchWaits = (): Promise<SearchWaits> => push.loadSearchWaits(api);

export const waitForSearch = (q: string): Promise<{ q: string; expiresAtMs: number }> =>
  push.waitForSearch(api, q, currentLocale());

export const cancelSearchWait = (q: string): Promise<void> => push.cancelSearchWait(api, q);

export const seenSearchMade = (id: string): Promise<void> => push.seenSearchMade(api, id);

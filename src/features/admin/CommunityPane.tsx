import { useCallback, useState, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router";
import type { AdminRole, FeedTop } from "../../api/admin";
import type { StaffListRow } from "../../api/communityAdmin";
import { strings } from "../../strings";
import { Snackbar, type SnackbarNotice } from "../../ui/Snackbar";
import { useListActions, type ListActionsDeps, listActionsDeps } from "./listActions";
import { ListStatsPage } from "./ListStatsPage";
import {
  DEFAULT_PERIOD,
  ListStatsTab,
  listStatsDeps,
  type ListStatsDeps,
  type PeriodChoice,
} from "./ListStatsTab";
import { PicturesTab, type PicturesDeps, picturesDeps } from "./PicturesTab";
import { TopOfFeedTab, topOfFeedDeps, type TopOfFeedDeps } from "./TopOfFeedTab";
import "./community.css";

const words = () => strings.admin.community;

/** The three tabs, in the BRIEF's order. */
export const COMMUNITY_TABS = ["top", "pictures", "stats"] as const;
export type CommunityTab = (typeof COMMUNITY_TABS)[number];

/** Where Community opens: the pane, a tab of it, or one list's figures. */
export const COMMUNITY_PATH = "/admin/community";
export const communityPath = (tab: CommunityTab, list?: string): string =>
  tab === "top"
    ? COMMUNITY_PATH
    : `${COMMUNITY_PATH}?tab=${tab}${list === undefined ? "" : `&list=${encodeURIComponent(list)}`}`;

const tabOf = (value: string | null): CommunityTab =>
  (COMMUNITY_TABS as readonly string[]).includes(value ?? "") ? (value as CommunityTab) : "top";

const TAB_LABEL: Record<CommunityTab, () => string> = {
  top: () => words().tabTop,
  pictures: () => words().tabPictures,
  stats: () => words().tabStats,
};

export interface CommunityDeps {
  actions?: ListActionsDeps;
  top?: TopOfFeedDeps;
  pictures?: PicturesDeps;
  stats?: ListStatsDeps;
}

/**
 * Community, in place of Feed top (Designer's BRIEF v2, 17.12.2026, section
 * 1): Top of feed, Pictures and List stats, for the owner and moderators.
 * Featured and section pictures stay the owner's, as the backend has them.
 * One list menu and one snackbar serve all three tabs.
 */
export function CommunityPane({
  adminRole,
  deps = {},
}: {
  adminRole: AdminRole;
  deps?: CommunityDeps;
}) {
  const owner = adminRole === "owner";
  const [params, setParams] = useSearchParams();
  const tab = tabOf(params.get("tab"));
  const listId = tab === "stats" ? params.get("list") : null;
  const [notice, setNotice] = useState<SnackbarNotice | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);
  const [changed, setChanged] = useState<{ row: StaffListRow } | null>(null);
  const [pinnedTop, setPinnedTop] = useState<FeedTop | null>(null);
  // The period is the table's and its lists' pages' alike.
  const [period, setPeriod] = useState<PeriodChoice>(DEFAULT_PERIOD);
  const actions = useListActions({
    notify: setNotice,
    deps: deps.actions ?? listActionsDeps,
    onMarks: (row) => setChanged({ row }),
    onFeedTop: setPinnedTop,
  });

  const choose = (next: CommunityTab) =>
    setParams(next === "top" ? {} : { tab: next }, { replace: false });
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const at = COMMUNITY_TABS.indexOf(tab);
    const next = COMMUNITY_TABS[(at + step + COMMUNITY_TABS.length) % COMMUNITY_TABS.length]!;
    choose(next);
    event.currentTarget.querySelector<HTMLElement>(`#community-tab-${next}`)?.focus();
  };

  return (
    <section className="admin-pane community" aria-labelledby="admin-community">
      {listId === null && (
        <>
          <header className="community__head">
            <h2 id="admin-community" className="community__title">
              {words().pane}
            </h2>
            <p className="community__intro">{words().intro}</p>
          </header>
          <div
            className="community-tabs"
            role="tablist"
            tabIndex={-1}
            aria-label={words().pane}
            onKeyDown={onTabKey}
          >
            {COMMUNITY_TABS.map((one) => (
              <button
                key={one}
                id={`community-tab-${one}`}
                type="button"
                role="tab"
                className="community-tabs__tab"
                aria-selected={tab === one}
                aria-controls="community-panel"
                tabIndex={tab === one ? 0 : -1}
                onClick={() => choose(one)}
              >
                {TAB_LABEL[one]()}
              </button>
            ))}
          </div>
        </>
      )}
      <div
        id="community-panel"
        role={listId === null ? "tabpanel" : undefined}
        aria-labelledby={listId === null ? `community-tab-${tab}` : "admin-community"}
        className="community__panel"
      >
        {tab === "top" && (
          <TopOfFeedTab
            owner={owner}
            actions={actions}
            notify={setNotice}
            changed={changed}
            pinnedTop={pinnedTop}
            deps={deps.top ?? topOfFeedDeps}
          />
        )}
        {tab === "pictures" && (
          <PicturesTab owner={owner} notify={setNotice} deps={deps.pictures ?? picturesDeps} />
        )}
        {tab === "stats" &&
          (listId === null ? (
            <ListStatsTab
              owner={owner}
              actions={actions}
              choice={period}
              onChoice={setPeriod}
              deps={deps.stats ?? listStatsDeps}
              onOpen={(id) => setParams({ tab: "stats", list: id })}
            />
          ) : (
            <ListStatsPage
              id={listId}
              owner={owner}
              actions={actions}
              choice={period}
              deps={deps.stats ?? listStatsDeps}
              onBack={() => setParams({ tab: "stats" })}
            />
          ))}
      </div>
      <Snackbar notice={notice} onDone={clearNotice} />
    </section>
  );
}

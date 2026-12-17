import { Link, Navigate, useParams } from "react-router";
import type { AdminCounts, AdminRole } from "../api/admin";
import { useSession } from "../app/session";
import { ApprovalsPane } from "../features/admin/ApprovalsPane";
import { CommunityPane } from "../features/admin/CommunityPane";
import { HousePane } from "../features/admin/HousePane";
import { ListsPane } from "../features/admin/ListsPane";
import { ModeratorsPane } from "../features/admin/ModeratorsPane";
import { NotificationsPane } from "../features/admin/NotificationsPane";
import { ProposalsPane } from "../features/admin/ProposalsPane";
import { SectionsPane } from "../features/admin/SectionsPane";
import { StatisticsPane } from "../features/admin/StatisticsPane";
import { TopicsPane } from "../features/admin/TopicsPane";
import { UpdatesPane } from "../features/admin/UpdatesPane";
import { paneCountOf, useAdminQueues } from "../features/admin/useAdminCounts";
import { isPane, panesFor, useAdminRole, type Pane } from "../features/admin/useAdminRole";
import { useWidthClass } from "../lib/useWidthClass";
import { strings } from "../strings";
import { badgeText, waitingLabel } from "../ui/badgeText";
import { Icon } from "../ui/Icon";
import type { IconName } from "../ui/icons";
import { PaneLoading } from "../features/admin/PaneLoading";
import { ModerationPage } from "./ModerationPage";
import "../features/admin/admin.css";
import { usePageTitle } from "../app/pageTitle";

export const ADMIN_PATH = "/admin";

const PANE_LOOK: Record<Pane, { icon: IconName; label: string }> = {
  approvals: { icon: "schedule", label: strings.admin.approvals },
  updates: { icon: "history", label: strings.admin.updates },
  reports: { icon: "flag", label: strings.admin.reports },
  proposals: { icon: "inbox", label: strings.admin.proposals },
  sections: { icon: "grid_view", label: strings.admin.sections },
  community: { icon: "star", label: strings.admin.community.pane },
  topics: { icon: "label", label: strings.admin.topics },
  lists: { icon: "view_list", label: strings.admin.lists },
  house: { icon: "public", label: strings.admin.house },
  statistics: { icon: "leaderboard", label: strings.admin.statistics.title },
  moderators: { icon: "shield", label: strings.admin.moderators },
  notifications: { icon: "mail", label: strings.push.pane },
};

function PaneList({
  panes,
  current,
  counts,
}: {
  panes: readonly Pane[];
  current: Pane | null;
  counts: AdminCounts | null;
}) {
  return (
    <nav className="admin__nav" aria-label={strings.admin.title}>
      <h1 className="admin__title">{strings.admin.title}</h1>
      <ul className="admin__panes">
        {panes.map((pane) => {
          // A queue says how much waits in it, at its end; nothing at 0 (Designer, 11.12.2026).
          const waiting = paneCountOf(counts, pane);
          const count = badgeText(waiting);
          return (
            <li key={pane}>
              <Link
                className="admin__pane-link"
                to={`${ADMIN_PATH}/${pane}`}
                aria-current={pane === current ? "page" : undefined}
                aria-label={
                  count === null ? undefined : waitingLabel(PANE_LOOK[pane].label, waiting)
                }
              >
                <Icon name={PANE_LOOK[pane].icon} />
                <span>{PANE_LOOK[pane].label}</span>
                {count !== null && (
                  <span className="admin__pane-count" aria-hidden="true">
                    {count}
                  </span>
                )}
                {pane !== current && <Icon name="chevron_right" className="admin__pane-chevron" />}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function PaneBody({ pane, adminRole: role }: { pane: Pane; adminRole: AdminRole }) {
  switch (pane) {
    case "approvals":
      return <ApprovalsPane />;
    case "updates":
      return <UpdatesPane />;
    case "reports":
      return <ModerationPage adminRole={role} />;
    case "proposals":
      return <ProposalsPane adminRole={role} />;
    case "sections":
      return <SectionsPane adminRole={role} />;
    case "community":
      return <CommunityPane adminRole={role} />;
    case "topics":
      return <TopicsPane adminRole={role} />;
    case "lists":
      return <ListsPane adminRole={role} />;
    case "moderators":
      return <ModeratorsPane />;
    case "house":
      return <HousePane />;
    case "statistics":
      return <StatisticsPane />;
    case "notifications":
      return <NotificationsPane />;
  }
}

/**
 * The site in admin mode: the same header and colours, a list of panes, and
 * the pane itself. Only the owner and moderators get past the door, and the
 * backend checks every action again, so the address alone opens nothing.
 */
export function AdminPage() {
  usePageTitle(strings.admin.title, { inBar: false });
  const { pane: asked } = useParams();
  const role = useAdminRole();
  const width = useWidthClass();
  const { account } = useSession();
  // The same counts as the avatar's badge: one question for both.
  const counts = useAdminQueues(
    role.status === "admin" && account?.kind === "signedIn" ? account.uid : null,
  );

  if (role.status === "unknown") {
    return (
      <section className="admin" aria-busy="true">
        <PaneLoading />
      </section>
    );
  }
  if (role.status === "none") {
    return (
      <section className="admin admin--closed">
        <p className="admin__closed">{strings.admin.notAvailable}</p>
      </section>
    );
  }

  // Searches became a block of Statistics: an old link opens it there.
  if (asked === "searches") return <Navigate to={`${ADMIN_PATH}/statistics`} replace />;
  // Feed top became Community's first tab (Designer's BRIEF v2, 17.12.2026).
  if (asked === "feed-top") return <Navigate to={`${ADMIN_PATH}/community`} replace />;
  const panes = panesFor(role.role);
  const wide = width === "expanded";
  const current: Pane | null =
    isPane(asked) && panes.includes(asked) ? asked : wide ? "approvals" : null;

  // On a narrow screen the list is a page of its own, and a pane opens over it.
  if (!wide && current === null) {
    return (
      <section className="admin">
        <PaneList panes={panes} current={null} counts={counts} />
      </section>
    );
  }
  return (
    <section className={wide ? "admin admin--wide" : "admin"}>
      {wide ? (
        <PaneList panes={panes} current={current} counts={counts} />
      ) : (
        <>
          {/* The page's one h1, as the list of panes has it on a wide screen; the link says it to the eye. */}
          <h1 className="visually-hidden">{strings.admin.title}</h1>
          <Link className="admin__back" to={ADMIN_PATH}>
            <Icon name="arrow_back" />
            <span>{strings.admin.title}</span>
          </Link>
        </>
      )}
      <div className="admin__pane">
        {current !== null && <PaneBody pane={current} adminRole={role.role} />}
      </div>
    </section>
  );
}

import { useCallback } from "react";
import type { AdminRole, AdminSections } from "../../api/admin";
import { useSession } from "../../app/session";
import { loadAdminSections } from "../../lib/api";
import { useResource } from "../../lib/useResource";
import { useModerator } from "../moderation/useModerator";

export type RoleState =
  { status: "unknown" } | { status: "none" } | { status: "admin"; role: AdminRole };

/**
 * Who the person here is to the admin page, as the backend says it: the
 * sections answer names the role. A backend from before roles says nothing,
 * and then the one who may read the reports is taken for the owner; every
 * write is still checked by the backend, so this only decides what is shown.
 * Until the answer comes the role is unknown, and when it fails the one who
 * may read the reports is shown only what a moderator may use.
 */
export function useAdminRole(load: () => Promise<AdminSections> = loadAdminSections): RoleState {
  const { account } = useSession();
  const uid = account?.kind === "signedIn" ? account.uid : null;
  const moderator = useModerator();
  // A guest is nobody here, and is not asked about.
  const loadFor = useCallback(
    (key: string) =>
      key === "" ? Promise.resolve<AdminSections>({ sections: [], role: null }) : load(),
    [load],
  );
  const { state } = useResource(uid ?? "", loadFor);

  if (account === null) return { status: "unknown" };
  if (uid === null) return { status: "none" };
  if (state.status === "ready" && state.value.role != null) {
    return { status: "admin", role: state.value.role };
  }
  if (state.status === "ready" && state.value.role === null) return { status: "none" };
  if (state.status === "loading" || moderator.status === "unknown") return { status: "unknown" };
  if (moderator.status === "no") return { status: "none" };
  return { status: "admin", role: state.status === "ready" ? "owner" : "moderator" };
}

/**
 * Which panes a role opens, as Claude Design's table has it, with Lists
 * (docs/design-spec-walk-3.md, E2) and House lists, which a moderator opens
 * too: the backend publishes as the house for the owner and moderators.
 */
export const PANES = [
  // New lists waiting before the feed come first (Danylo, 26.11.2026).
  "approvals",
  // Updates held for staff beside them (Danylo, 29.11.2026).
  "updates",
  "reports",
  // Community in place of Feed top: the top of the feed, pictures and list figures, for staff
  // (Designer's BRIEF v2, 17.12.2026; Featured and section pictures stay the owner's inside it).
  "community",
  "proposals",
  "sections",
  "topics",
  "lists",
  "house",
  "statistics",
  "moderators",
  // The owner's pushes to Android phones (Danylo, 11.12.2026).
  "notifications",
] as const;
export type Pane = (typeof PANES)[number];

// Statistics is the owner's alone (Marketing's proposal, section 3); the
// empty searches it took in went with it, out of moderators' reach.
const OWNER_ONLY: readonly Pane[] = ["statistics", "moderators", "notifications"];

export const panesFor = (role: AdminRole): Pane[] =>
  PANES.filter((pane) => role === "owner" || !OWNER_ONLY.includes(pane));

export const isPane = (value: string | undefined): value is Pane =>
  value !== undefined && (PANES as readonly string[]).includes(value);

import type { AccountAction, ApiClient } from "./client";

/**
 * The rules for public content (CONTRACT, Rules for public content, since
 * 03.12.2026): the version in force, the one the account accepted and when,
 * and whether public contributions need them yet (audit WB10, Play 2.1).
 */
export interface RulesState {
  version: string;
  acceptedVersion: string | null;
  acceptedAt: number | null;
  required: boolean;
}

/** The rules as an answer carries them, or null for what is not. */
export function rulesOf(value: unknown): RulesState | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const { version, acceptedVersion, acceptedAt, required } = value as Record<string, unknown>;
  if (typeof version !== "string" || version === "") return null;
  return {
    version,
    acceptedVersion: typeof acceptedVersion === "string" ? acceptedVersion : null,
    acceptedAt: typeof acceptedAt === "number" ? acceptedAt : null,
    required: required === true,
  };
}

/** Whether the account accepted the rules in force. */
export const rulesAccepted = (rules: RulesState): boolean =>
  rules.acceptedVersion === rules.version;

const as = (action: AccountAction | undefined) => (action === undefined ? {} : { action });

/** The account's rules (GET /boards/settings); null from a server that does not say them yet. */
export async function loadRules(
  client: ApiClient,
  action?: AccountAction,
): Promise<RulesState | null> {
  const answer = await client.request<{ rules?: unknown }>("GET", "/boards/settings", as(action));
  return rulesOf(answer.rules ?? null);
}

/**
 * The person accepted the `version` they were shown (PUT /boards/settings/rules).
 * 409 RULES_CHANGED when another is in force now: shown again, nothing kept.
 */
export async function acceptRules(
  client: ApiClient,
  version: string,
  action?: AccountAction,
): Promise<RulesState | null> {
  const answer = await client.request<unknown>("PUT", "/boards/settings/rules", {
    body: { version },
    ...as(action),
  });
  return rulesOf(answer);
}

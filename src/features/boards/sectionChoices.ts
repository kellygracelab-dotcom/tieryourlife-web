import { isCategory } from "../../api/types";
import { fill, strings } from "../../strings";
import { approvedOnly, knownSectionName, type Section } from "../sections/model";
import { myWaiting } from "../sections/proposal";

/** A section the picker offers a list. */
export interface SectionChoice {
  id: string;
  name: string;
  /** One of the person's own proposals, still waiting for a moderator. */
  waiting: boolean;
}

/**
 * The sections a list can be filed under, in the picker's order: the
 * approved ones in the order the site draws sections everywhere, Other last,
 * then the person's own proposals still waiting. A list published into one of
 * those waits in the section the proposal files under, and moves once it is
 * approved.
 */
export const sectionChoices = (
  sections: readonly Section[],
  uid: string | null,
): SectionChoice[] => [
  ...approvedOnly(sections).map(({ id, name }) => ({ id, name, waiting: false })),
  ...myWaiting(sections, uid).map(({ id, name }) => ({ id, name, waiting: true })),
];

/**
 * What the board says of its section: the section's name, or, for one of the
 * person's own still waiting, where the list goes once a moderator approves it.
 * A proposal of theirs no longer waiting (withdrawn, declined, merged) names
 * the section its lists stay in, from `homes`: Other would not be where the list is.
 * Null for a section not known here yet.
 */
export function filedUnder(
  category: string,
  sections: readonly Section[],
  uid: string | null,
  homes: Readonly<Record<string, string>> = {},
): string | null {
  const waiting = myWaiting(sections, uid).find((section) => section.id === category);
  if (waiting !== undefined) return fill(strings.sections.movesTo, { name: waiting.name });
  const known = isCategory(category) || sections.some((section) => section.id === category);
  const home = known ? undefined : homes[category];
  return knownSectionName(home ?? category, sections);
}

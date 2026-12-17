import type { ListSummary } from "../api/types";

/** The one mark a list's card carries (CONTRACT, The Community tab, 17.12.2026). */
export type ListChipKind = "featured" | "staffPick" | "new";

/**
 * Which mark a list wears, one at most: the owner's top (Featured) first, then
 * staff's pick, then New, people's newest lists first in Popular (Designer's
 * BRIEF v2, section 7). Null for a list with none.
 */
export function listChipOf(
  list: Pick<ListSummary, "featured" | "staffPick">,
  fresh: boolean,
): ListChipKind | null {
  if (list.featured === true) return "featured";
  if (list.staffPick === true) return "staffPick";
  return fresh ? "new" : null;
}

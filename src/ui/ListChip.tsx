import { strings } from "../strings";
import { Icon } from "./Icon";
import type { ListChipKind } from "./listChipOf";
import "./ListChip.css";

const CLASS: Record<ListChipKind, string> = {
  featured: "list-chip list-chip--featured",
  staffPick: "list-chip list-chip--pick",
  new: "list-chip list-chip--new",
};

/**
 * The mark itself, the same pill on a card's picture and under a list's
 * title: Featured with its star in the secondary container, Staff pick in
 * green, New in the primary container.
 */
export function ListChip({ kind, className }: { kind: ListChipKind; className?: string }) {
  return (
    <span className={className === undefined ? CLASS[kind] : `${CLASS[kind]} ${className}`}>
      {kind === "featured" && <Icon name="star" />}
      {kind === "featured"
        ? strings.feedTop.featured
        : kind === "staffPick"
          ? strings.card.staffPick
          : strings.card.fresh}
    </span>
  );
}

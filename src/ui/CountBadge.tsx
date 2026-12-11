import { badgeText } from "./badgeText";
import "./CountBadge.css";

/**
 * Material's large badge: a count in the error colour at the corner of what
 * it belongs to (Designer, 11.12: the avatar's "needs a look"). Nothing at
 * all at 0, not a dot or a zero. Hidden from a screen reader: what it carries
 * belongs in its owner's name ("Your account, 3 waiting").
 */
export function CountBadge({ count, className }: { count: number; className?: string }) {
  const text = badgeText(count);
  if (text === null) return null;
  return (
    <span
      className={className === undefined ? "count-badge" : `count-badge ${className}`}
      aria-hidden="true"
    >
      {text}
    </span>
  );
}

import { useId, type MouseEvent } from "react";
import { Icon } from "../../ui/Icon";
import type { IconName } from "../../ui/icons";

/**
 * How Upload images and Paste a list of names offer themselves: a plain
 * button where the page has always had one; in the phone's sheet with its
 * field empty a whole row, an icon in a circle, the name, what it does under
 * it and a chevron; while the field is in use there, the icon alone, its name
 * for a screen reader and as a tooltip (Codex review 22.12, 6).
 */
export type WayLook = "button" | "row" | "icon";

export function WayButton({
  look,
  icon,
  title,
  sub,
  onClick,
  disabled = false,
}: {
  look: Exclude<WayLook, "button">;
  icon: IconName;
  title: string;
  sub: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
}) {
  // The row's name is its title; what it does is said after it.
  const id = useId();
  if (look === "icon") {
    return (
      <button
        type="button"
        className="cards__way cards__way--icon"
        aria-label={title}
        title={title}
        onClick={onClick}
        disabled={disabled}
      >
        <Icon name={icon} />
      </button>
    );
  }
  return (
    <button
      type="button"
      className="cards__way"
      aria-label={title}
      aria-describedby={`${id}-sub`}
      onClick={onClick}
      disabled={disabled}
    >
      <span className="cards__way-icon" aria-hidden="true">
        <Icon name={icon} />
      </span>
      <span className="cards__way-text" aria-hidden="true">
        <span className="cards__way-title">{title}</span>
        <span className="cards__way-sub" id={`${id}-sub`}>
          {sub}
        </span>
      </span>
      <Icon name="chevron_right" className="cards__way-go" />
    </button>
  );
}

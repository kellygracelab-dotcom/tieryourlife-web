import type { ReactNode } from "react";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import "./Chip.css";

interface ChipProps {
  selected?: boolean;
  onClick?: () => void;
  icon?: IconName;
  className?: string;
  /** The words whole, where the chip may cut them. */
  title?: string;
  children: ReactNode;
}

export function Chip({ selected = false, onClick, icon, className, title, children }: ChipProps) {
  return (
    <button
      type="button"
      className={["chip", selected && "chip--selected", className].filter(Boolean).join(" ")}
      aria-pressed={selected}
      title={title}
      onClick={onClick}
    >
      {icon !== undefined && <Icon name={icon} className="chip__icon" />}
      <span>{children}</span>
    </button>
  );
}

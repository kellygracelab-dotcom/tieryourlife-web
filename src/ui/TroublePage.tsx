import type { ReactNode } from "react";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import "./Button.css";
import "./TroublePage.css";

/**
 * A page that has nothing to show but why, and the ways on: in the middle,
 * under an icon, as one's own lists are while there are none (the Designer,
 * 27.12.2026).
 */
export function TroublePage({
  icon,
  title,
  children,
  ways,
}: {
  icon: IconName;
  title: ReactNode;
  /** The words under the title, each line a paragraph. */
  children?: ReactNode;
  /** One button or two: the first filled, the second outlined. */
  ways: ReactNode;
}) {
  return (
    <section className="not-found">
      <Icon name={icon} className="not-found__icon" />
      <h1 className="not-found__title">{title}</h1>
      {children}
      <div className="not-found__ways">{ways}</div>
    </section>
  );
}

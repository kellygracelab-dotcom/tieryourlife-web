import type { MouseEvent, ReactNode } from "react";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import "./Button.css";

/** M3's buttons: the outlined one for a second choice beside a filled one, danger for what removes. */
type Variant = "filled" | "tonal" | "text" | "outlined" | "danger";

interface CommonProps {
  variant?: Variant;
  icon?: IconName;
  children: ReactNode;
  className?: string;
}

interface LinkProps extends CommonProps {
  href: string;
  external?: boolean;
}

interface ClickProps extends CommonProps {
  /** The press, its button the event's currentTarget (Safari does not focus it). */
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  /** A tooltip, for a button that may show its icon alone. */
  title?: string;
  /** The whole name, when the words on the button say less of it or are not shown. */
  "aria-label"?: string;
  /** The element that says more about the press, such as a status line. */
  "aria-describedby"?: string;
  /** Pressable still, so its reason is heard, but it does nothing. */
  "aria-disabled"?: boolean;
  type?: "button" | "submit";
}

export type ButtonProps = LinkProps | ClickProps;

const classesOf = (variant: Variant, className?: string) =>
  ["btn", `btn--${variant}`, className].filter(Boolean).join(" ");

export function Button(props: ButtonProps) {
  const { variant = "text", icon, children, className } = props;
  const content = (
    <>
      {icon !== undefined && <Icon name={icon} className="btn__icon" />}
      <span>{children}</span>
    </>
  );

  if ("href" in props) {
    const external = props.external ?? /^https?:/.test(props.href);
    return (
      <a
        className={classesOf(variant, className)}
        href={props.href}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener" : undefined}
      >
        {content}
      </a>
    );
  }

  return (
    <button
      className={classesOf(variant, className)}
      type={props.type ?? "button"}
      onClick={props.onClick}
      disabled={props.disabled}
      title={props.title}
      aria-label={props["aria-label"]}
      aria-describedby={props["aria-describedby"]}
      aria-disabled={props["aria-disabled"]}
    >
      {content}
    </button>
  );
}

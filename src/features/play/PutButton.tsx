import { useId } from "react";
import "./placed.css";

/**
 * "Put on my list", in Paused and by a saved game. With nothing to put yet it
 * stays in its place and is read out with the reason, and does nothing.
 */
export function PutButton({
  className,
  held,
  onPut,
  children,
}: {
  className: string;
  /** Why there is nothing to put; null when there is. */
  held: string | null;
  onPut: () => void;
  children: string;
}) {
  const id = useId();
  return (
    <>
      <button
        type="button"
        className={`btn play-put ${className}`}
        aria-disabled={held !== null || undefined}
        aria-describedby={held === null ? undefined : id}
        onClick={() => {
          if (held === null) onPut();
        }}
      >
        <span>{children}</span>
      </button>
      {held !== null && (
        <span className="visually-hidden" id={id}>
          {held}
        </span>
      )}
    </>
  );
}

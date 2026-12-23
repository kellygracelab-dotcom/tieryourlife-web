import { useRef, type KeyboardEvent } from "react";
import { strings } from "../strings";

export type Whose = "theirs" | "yours";

interface VersionTabsProps {
  /** "Author’s ranking", or the name of the reader whose placing was chosen in Rankings. */
  theirs: string;
  /** "Yours", or "Yours · Unsaved" while one's version differs from the copy in one's lists. */
  yours: string;
  showing: Whose;
  onShow: (whose: Whose) => void;
}

const ORDER: readonly Whose[] = ["theirs", "yours"];

/**
 * Whose arrangement is on the board of somebody else's list, once there is a
 * version of one's own: two tabs, as in the app (Coordinator 22.12, Codex 4;
 * Designer: the same thing looks the same on both). Theirs is read-only; one's
 * own version waits, unsaved changes and all, while theirs is looked at. The
 * line under the open tab is as wide as its label, as under Your lists and
 * Community. Arrow keys, Home and End move between them and open the one
 * reached, which costs nothing here.
 */
export function VersionTabs({ theirs, yours, showing, onShow }: VersionTabsProps) {
  const tabs = useRef<Record<Whose, HTMLButtonElement | null>>({ theirs: null, yours: null });
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    const at = ORDER.indexOf(showing);
    const next =
      event.key === forward
        ? ORDER[(at + 1) % ORDER.length]
        : event.key === back
          ? ORDER[(at - 1 + ORDER.length) % ORDER.length]
          : event.key === "Home"
            ? ORDER[0]
            : event.key === "End"
              ? ORDER[ORDER.length - 1]
              : undefined;
    if (next === undefined) return;
    event.preventDefault();
    tabs.current[next]?.focus();
    if (next !== showing) onShow(next);
  };
  return (
    <div className="version-tabs">
      <div
        className="version-tabs__list"
        role="tablist"
        tabIndex={-1}
        aria-label={strings.list.views}
        onKeyDown={onKeyDown}
      >
        {ORDER.map((whose) => (
          <button
            key={whose}
            ref={(button) => {
              tabs.current[whose] = button;
            }}
            type="button"
            role="tab"
            className="version-tabs__tab"
            aria-selected={showing === whose}
            tabIndex={showing === whose ? 0 : -1}
            onClick={() => {
              if (showing !== whose) onShow(whose);
            }}
          >
            <bdi className="version-tabs__label">{whose === "theirs" ? theirs : yours}</bdi>
          </button>
        ))}
      </div>
    </div>
  );
}

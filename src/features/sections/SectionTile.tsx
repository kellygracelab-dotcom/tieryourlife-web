import { useRef, type RefObject } from "react";
import { Link } from "react-router";
import { PictureTurn, useTurn } from "../../ui/pictureTurn";
import { plural, strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { ALL_SECTIONS_PATH, sectionPath, sectionStyle, type Section } from "./model";
import { SectionBackdrop } from "./SectionBackdrop";

interface SectionTileProps {
  section: Section;
  /** The phone's full-width row: one line, no count of new lists. */
  row?: boolean;
  /** A tile that opens something in place, the proposer's waiting one, instead of a page. */
  onOpen?: () => void;
}

/**
 * A section as the app draws it: its tint, a hatch or somebody's picture,
 * the scrim, and its icon and name at the bottom. A waiting one, which only
 * its proposer sees, says so.
 */
export function SectionTile({ section, row = false, onOpen }: SectionTileProps) {
  // A tile beside the screen, in a phone's row, takes its picture after those on it (pictureTurn.ts).
  const tile = useRef<HTMLElement>(null);
  // A few, in a row that scrolls sideways: all of them once the screen's have come.
  const turn = useTurn(tile, { all: true });
  const style = sectionStyle(section, 480, turn === "now");
  const waiting = section.status === "pending";
  const className = [
    "section-tile",
    row ? "section-tile--row" : "",
    section.picture === null ? "" : "section-tile--pictured",
    waiting ? "section-tile--waiting" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const inside = (
    <>
      <SectionBackdrop section={section} />
      {waiting && (
        <span className="section-tile__pill">
          <Icon name="schedule" />
          {strings.sections.waiting}
        </span>
      )}
      <span className="section-tile__label">
        <Icon name={section.icon} className="section-tile__icon" />
        <span className="section-tile__name">{section.name}</span>
      </span>
    </>
  );
  return (
    <PictureTurn value={turn}>
      {onOpen === undefined ? (
        <Link
          ref={tile as RefObject<HTMLAnchorElement>}
          className={className}
          to={sectionPath(section.id)}
          style={style}
        >
          {inside}
        </Link>
      ) : (
        <button
          ref={tile as RefObject<HTMLButtonElement>}
          type="button"
          className={`${className} section-tile--button`}
          style={style}
          onClick={onOpen}
        >
          {inside}
        </button>
      )}
    </PictureTurn>
  );
}

/** The way to every section, when the front page has no room for all of them. */
export function AllSectionsTile({ count, row = false }: { count: number; row?: boolean }) {
  return (
    <Link
      className={
        row ? "section-tile section-tile--all section-tile--row" : "section-tile section-tile--all"
      }
      to={ALL_SECTIONS_PATH}
    >
      <span className="section-tile__label">
        <Icon name="grid_view" className="section-tile__icon" />
        <span className="section-tile__name">{strings.sections.all}</span>
        {row && (
          <span className="section-tile__count">{plural(strings.sections.count, count)}</span>
        )}
        {row && <Icon name="chevron_right" className="section-tile__chevron" />}
      </span>
      {!row && <span className="section-tile__count">{plural(strings.sections.count, count)}</span>}
    </Link>
  );
}

import { useWidthClass, type WidthClass } from "../../lib/useWidthClass";
import { strings } from "../../strings";
import type { CSSProperties } from "react";
import { Link } from "react-router";
import { homePaint } from "../../lib/homePaint";
import { approvedOnly, evenRows, homeSlots, sectionPath, type Section } from "./model";
import { AllSectionsTile, SectionTile } from "./SectionTile";
import "./sections.css";

interface SectionGridProps {
  /** In the order to draw them; see orderSections. */
  sections: readonly Section[];
  /** Only for tests: the width is read from the window otherwise. */
  width?: WidthClass;
  /** False until the backend's sections are known: their places are drawn, empty. */
  known?: boolean;
}

/**
 * How many sections the site has, for a browser that has not read them yet;
 * one that has opens with the ones it read. The nine's places took fewer rows
 * than the eleven that came, and Popular jumped down (27.12.2026).
 */
const FIRST_COUNT = 11;

/** The front page's sections: as many as there is room for, then the way to all of them. */
export function SectionGrid({ sections, width, known = true }: SectionGridProps) {
  const measured = useWidthClass();
  // Somebody's own waiting section shows on /s and in Following, not here.
  const shown = approvedOnly(sections);
  const compact = (width ?? measured) === "compact";
  const painted = known ? null : homePaint();
  if (painted !== null) {
    // The page came with their names in the order they will have: they stay in
    // their places, and only the pictures are still to come.
    return (
      <nav
        className="sections-grid"
        style={evenRows(painted.sections.length)}
        aria-label={strings.home.categories}
      >
        {painted.sections.map(({ id, name, tint }) => (
          <Link
            key={id}
            className="section-tile section-tile--pictured"
            to={sectionPath(id)}
            style={{ "--tint-light": tint.light, "--tint-dark": tint.dark } as CSSProperties}
          >
            <span className="section-tile__label">
              <span className="ms section-tile__icon" />
              <span className="section-tile__name">{name}</span>
            </span>
          </Link>
        ))}
      </nav>
    );
  }
  if (!known) {
    // Their places, nothing in them: drawn as art and then replaced by
    // the backend's pictures in its own order, the tiles flashed and jumped.
    return (
      <nav
        className="sections-grid"
        style={evenRows(FIRST_COUNT)}
        aria-label={strings.home.categories}
        aria-busy="true"
      >
        {Array.from({ length: FIRST_COUNT }, (_, at) => (
          <span
            key={at}
            className={`section-tile section-tile--blank${
              compact && at === FIRST_COUNT - 1 ? " section-tile--row" : ""
            }`}
          />
        ))}
      </nav>
    );
  }
  const slots = homeSlots(shown, width ?? measured);
  // How many a row keeps the rows even at each width's most (HomePage.css; Danylo's walk, 25.11).
  const columns = evenRows(slots.tiles.length + (slots.allTile ? 1 : 0));
  return (
    <nav className="sections-grid" style={columns} aria-label={strings.home.categories}>
      {slots.tiles.map((section) => (
        <SectionTile key={section.id} section={section} />
      ))}
      {slots.allTile && <AllSectionsTile count={shown.length} />}
      {slots.row === "all" && <AllSectionsTile count={shown.length} row />}
      {slots.row !== null && slots.row !== "all" && <SectionTile section={slots.row} row />}
    </nav>
  );
}

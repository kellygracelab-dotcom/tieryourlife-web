import { useState } from "react";
import type { ListSummary } from "../../api/types";
import { strings } from "../../strings";
import { FocusedPicture } from "../../ui/FocusedPicture";
import { ListCard } from "../../ui/ListCard";
import { servedPicture, type Section } from "../sections/model";

const words = () => strings.admin.community;

type Screen = "phone" | "computer";

/** What each screen shows of the first screen: its section tiles, and its cards in rows. */
const SHOWN: Record<Screen, { sections: number; lists: number }> = {
  phone: { sections: 3, lists: 6 },
  computer: { sections: 6, lists: 8 },
};

/** A section's tile as Community draws it: its picture where its focus says, its name on it. */
export function SectionTile({ section }: { section: Section }) {
  return (
    <span className="community-tile" style={{ backgroundColor: section.tint.dark }}>
      {section.picture !== null && (
        <FocusedPicture
          className="community-tile__picture"
          src={servedPicture(section.picture, 480)}
          focus={section.pictureFocus}
          loading="lazy"
        />
      )}
      <span className="community-tile__name">{section.name}</span>
    </span>
  );
}

/**
 * «As people see it» (BRIEF v2, section 2): Community's first screen drawn
 * from the same lists the blocks show, with the feed's own cards, on a phone
 * or a computer. Only a picture of it: nothing in it can be pressed.
 */
export function FeedPreview({
  lists,
  fresh,
  sections,
}: {
  lists: readonly ListSummary[];
  /** The lists drawn with New. */
  fresh: ReadonlySet<string>;
  sections: readonly Section[];
}) {
  const [screen, setScreen] = useState<Screen>("phone");
  const shown = SHOWN[screen];
  return (
    <div className="community-preview">
      <div className="community-preview__head">
        <h3 className="community-block__title">{words().preview}</h3>
        <div className="community-seg" role="group" aria-label={words().preview}>
          {(["phone", "computer"] as const).map((one) => (
            <button
              key={one}
              type="button"
              className="community-seg__option"
              aria-pressed={screen === one}
              onClick={() => setScreen(one)}
            >
              {one === "phone" ? words().previewPhone : words().previewComputer}
            </button>
          ))}
        </div>
      </div>
      <div
        className={`community-preview__screen community-preview__screen--${screen}`}
        inert
        aria-hidden="true"
        data-testid="feed-preview"
      >
        <p className="community-preview__tabs">{words().previewTabs}</p>
        <div className="community-preview__sections">
          {sections.slice(0, shown.sections).map((section) => (
            <SectionTile key={section.id} section={section} />
          ))}
        </div>
        <p className="community-preview__popular">{words().previewPopular}</p>
        <ul className="community-preview__cards">
          {lists.slice(0, shown.lists).map((list) => (
            <li key={list.id} className="community-preview__card">
              <ListCard list={list} fresh={fresh.has(list.id)} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

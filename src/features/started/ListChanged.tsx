import { useId } from "react";
import { Link } from "react-router";
import { fill, strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import type { OutdatedDraft } from "../tierboard/draft";
import "./started.css";

/**
 * Over a list whose author changed it since this device placed cards in it
 * (Codex review 22.12, 1; the Designer's ruling): the earlier placement
 * cannot be put on the list as it is now, so the page says so before the
 * board instead of quietly showing another arrangement. Back to my lists
 * returns to Continue; View updated list, the main action, closes this and
 * goes to the board. Neither touches the draft.
 */
export function ListChanged({
  draft,
  cards,
  house,
  viewingAuthors,
  onView,
}: {
  draft: OutdatedDraft;
  /** How many cards the list has now. */
  cards: number;
  /** A house list has no author to name. */
  house: boolean;
  /** The author's ranking is what the board shows. */
  viewingAuthors: boolean;
  onView: () => void;
}) {
  const id = useId();
  // The count only when it is what changed: the same count, a different list, says so plainly.
  const recounted = draft.total !== cards;
  const body = recounted
    ? house
      ? strings.started.changedCountHouse
      : strings.started.changedCount
    : house
      ? strings.started.changedSameHouse
      : strings.started.changedSame;
  return (
    <section className="list-changed" aria-labelledby={`${id}-title`}>
      <h2 className="list-changed__title" id={`${id}-title`}>
        <Icon name="info" />
        <span>{strings.started.changedTitle}</span>
      </h2>
      <p className="list-changed__text">
        {fill(body, { n: draft.placed, total: draft.total, now: cards })}
      </p>
      {viewingAuthors && !house && (
        <p className="list-changed__text">{strings.started.changedViewing}</p>
      )}
      <div className="list-changed__actions">
        <Link className="btn btn--text" to="/b">
          <span>{strings.started.backToLists}</span>
        </Link>
        <button type="button" className="btn btn--filled list-changed__view" onClick={onView}>
          <span>{strings.started.viewUpdated}</span>
        </button>
      </div>
    </section>
  );
}

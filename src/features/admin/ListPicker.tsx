import { useEffect, useId, useState } from "react";
import { loadFeed, loadList } from "../../lib/api";
import { fill, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { MediaImage } from "../../ui/MediaImage";
import { listIdOfLink } from "./pushLinks";

/** A list a push may open: one in the feed, as the backend checks again. */
export interface PickedList {
  id: string;
  title: string;
  coverImageUrl: string | null;
}

export interface ListPickerDeps {
  /** Lists in the feed whose title has these words. */
  find: (q: string) => Promise<PickedList[]>;
  /** The list a pasted link names. */
  byId: (id: string) => Promise<PickedList>;
}

const pickedOf = (list: {
  id: string;
  title: string;
  coverImageUrl?: string | null;
  previewImages?: readonly string[];
}): PickedList => ({
  id: list.id,
  title: list.title,
  coverImageUrl: list.coverImageUrl ?? list.previewImages?.[0] ?? null,
});

export const listPickerDeps: ListPickerDeps = {
  find: (q) =>
    loadFeed({ q, sort: "popular" }).then((page) => page.lists.slice(0, 6).map(pickedOf)),
  byId: (id) => loadList(id).then((list) => pickedOf({ ...list, id })),
};

/** How long the field waits after the last key before it asks. */
export const FIND_LIST_AFTER_MS = 300;

type Found =
  | { words: string; status: "ready"; lists: PickedList[] }
  | { words: string; status: "failed" | "noLink" };

/**
 * "Find a list": its name, or a pasted link. The one chosen stands as a card
 * with Change; only lists everybody can see are found, and the backend refuses
 * any other when the push goes.
 */
export function ListPicker({
  value,
  onChange,
  deps = listPickerDeps,
  label = strings.push.list,
}: {
  value: PickedList | null;
  onChange: (list: PickedList | null) => void;
  deps?: ListPickerDeps;
  label?: string;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const hintId = useId();
  const words = query.trim();
  const linked = listIdOfLink(words);

  useEffect(() => {
    if (value !== null) return;
    if (linked === null && words.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      if (linked !== null) {
        deps.byId(linked).then(
          (list) => current && onChange(list),
          () => current && setFound({ words, status: "noLink" }),
        );
      } else {
        deps.find(words).then(
          (lists) => current && setFound({ words, status: "ready", lists }),
          () => current && setFound({ words, status: "failed" }),
        );
      }
    }, FIND_LIST_AFTER_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [words, linked, value, deps, onChange]);

  if (value !== null) {
    return (
      <div className="field">
        <span className="field__label">{label}</span>
        <div className="push-pick">
          <span className="push-pick__cover" aria-hidden="true">
            {value.coverImageUrl !== null && <MediaImage src={value.coverImageUrl} alt="" />}
          </span>
          <span className="push-pick__name">{value.title}</span>
          <Button
            onClick={() => {
              setQuery("");
              setFound(null);
              onChange(null);
            }}
          >
            {strings.push.change}
          </Button>
        </div>
      </div>
    );
  }

  const answer = found !== null && found.words === words ? found : null;
  return (
    <div className="push-field">
      <label className="field">
        <span className="field__label">{label}</span>
        <input
          type="search"
          placeholder={strings.push.findList}
          aria-describedby={hintId}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <span id={hintId} className="field__label">
        {strings.push.findListHint}
      </span>
      {answer?.status === "failed" && (
        <p className="admin__bar" role="alert">
          {strings.push.findFailed}
        </p>
      )}
      {answer?.status === "noLink" && (
        <p className="admin-pane__note" role="status">
          {strings.push.noListAtLink}
        </p>
      )}
      {answer?.status === "ready" && answer.lists.length === 0 && (
        <p className="admin-pane__note" role="status">
          {fill(strings.push.noListFound, { q: words })}
        </p>
      )}
      {answer?.status === "ready" && answer.lists.length > 0 && (
        <ul className="push-found" aria-label={strings.push.findList}>
          {answer.lists.map((list) => (
            <li key={list.id}>
              <button
                type="button"
                className="push-pick push-pick--choice"
                onClick={() => onChange(list)}
              >
                <span className="push-pick__cover" aria-hidden="true">
                  {list.coverImageUrl !== null && (
                    <MediaImage src={list.coverImageUrl} alt="" loading="lazy" />
                  )}
                </span>
                <span className="push-pick__name">{list.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

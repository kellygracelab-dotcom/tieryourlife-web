import { useEffect, useState } from "react";
import { fullRows, useGridColumns } from "../features/feed/fullRows";
import { useListEnd } from "../lib/listEnd";
import { strings } from "../strings";
import { ListCard } from "../ui/ListCard";
import "../features/feed/feed.css";
import "./ListPageEnd.css";

/** Two rows on a computer, whose rows are of four and more; three or two short ones elsewhere. */
const MOST = { wide: 8, narrow: 6 } as const;

/** Whether an element is a screen below the window or nearer, or has been; at once where nothing can tell. */
function useNear() {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (near || place === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { rootMargin: "0px 0px 100% 0px" },
    );
    observer.observe(place);
    return () => observer.disconnect();
  }, [near, place]);
  return [setPlace, near] as const;
}

/**
 * Under a house list's board: a few words about it, and lists like it
 * (Designer, 27.12.2026). Whole rows only, and no row when there is not one
 * whole. The grid stays in the page all the while, unseen when it is empty:
 * its columns are what says how many lists make a row.
 */
export function ListPageEnd({ id }: { id: string }) {
  const [place, near] = useNear();
  const end = useListEnd(id, near);
  const [grid, columns] = useGridColumns();
  if (end === null) return <div ref={place} className="list-end list-end--none" />;
  const { text, lists } = end;
  const row = columns ?? 2;
  const most = row >= 4 ? MOST.wide : MOST.narrow;
  const count = Math.min(most, lists.length);
  const shown = count < row ? [] : lists.slice(0, fullRows(count, row, true));
  return (
    <div
      className={text === null && shown.length === 0 ? "list-end list-end--none" : "list-end"}
      data-testid="list-end"
    >
      {text !== null && <p className="list-end__about">{text}</p>}
      <section
        className={
          shown.length === 0 ? "list-end__similar list-end__similar--none" : "list-end__similar"
        }
        aria-labelledby={shown.length === 0 ? undefined : "similar-lists"}
      >
        {shown.length > 0 && (
          <h2 id="similar-lists" className="list-end__heading">
            {strings.list.similar}
          </h2>
        )}
        <ul className="feed" ref={grid}>
          {shown.map((list) => (
            <li key={list.id}>
              <ListCard list={list} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

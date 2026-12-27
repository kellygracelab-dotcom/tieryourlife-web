import { Link } from "react-router";
import type { PaintedLink } from "../../lib/homePaint";

/** The lists the page came with, as it drew them, until the live ones come (src/lib/homePaint.ts). */
export function PaintedFeed({ lists, label }: { lists: readonly PaintedLink[]; label: string }) {
  return (
    <ul className="feed" aria-label={label}>
      {lists.map((list) => (
        <li key={list.id}>
          <article className="list-card list-card--authorless">
            <Link className="list-card__main" to={`/l/${encodeURIComponent(list.id)}`}>
              <span className="art" />
              <span className="list-card__text">
                <bdi className="list-card__title">{list.name}</bdi>
              </span>
            </Link>
            <span className="list-card__body" />
          </article>
        </li>
      ))}
    </ul>
  );
}

import { Link } from "react-router";
import { START_LISTS } from "../lib/startLists";
import { currentLocale, strings } from "../strings";
import "../ui/Chip.css";

/** The dozen lists the home page has in its own HTML (config/search-pages.ts), the same ones in the same place. */
export function HomePageLists() {
  const locale = currentLocale();
  return (
    <section className="home__start" aria-labelledby="start-lists">
      <h2 id="start-lists">{strings.home.startLists}</h2>
      <ul className="home__start-lists">
        {START_LISTS.map(({ id, titles }) => (
          <li key={id}>
            <Link className="chip" to={`/l/${id}`}>
              <bdi>{titles[locale] ?? titles.en}</bdi>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

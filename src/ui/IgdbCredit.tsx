import { IGDB_CREDIT } from "../../functions/src/igdbCredit";
import "./IgdbCredit.css";

/** The line IGDB's agreement asks for wherever its games are seen, in its own words in every language. */
export function IgdbCredit() {
  return (
    <p className="igdb-credit">
      <a href={IGDB_CREDIT.url} target="_blank" rel="noopener" lang="en" dir="ltr">
        {IGDB_CREDIT.before}
        <span>{IGDB_CREDIT.name}</span>
      </a>
    </p>
  );
}

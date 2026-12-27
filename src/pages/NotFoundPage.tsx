import { Link } from "react-router";
import { strings } from "../strings";
import { usePageTitle } from "../app/pageTitle";
import { TroublePage } from "../ui/TroublePage";

export function NotFoundPage() {
  usePageTitle(strings.notFound.title, { inBar: false });
  return (
    <TroublePage
      icon="search_off"
      title={strings.notFound.title}
      ways={
        <>
          <Link className="btn btn--filled" to="/">
            {strings.notFound.home}
          </Link>
          <Link className="btn btn--outlined" to="/search">
            {strings.nav.search}
          </Link>
        </>
      }
    />
  );
}

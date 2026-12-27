import { Link } from "react-router";
import { strings } from "../strings";
import { Icon } from "../ui/Icon";
import "../ui/Button.css";
import "./NotFoundPage.css";
import { usePageTitle } from "../app/pageTitle";

export function NotFoundPage() {
  usePageTitle(strings.notFound.title, { inBar: false });
  return (
    <section className="not-found">
      <Icon name="search_off" className="not-found__icon" />
      <h1 className="not-found__title">{strings.notFound.title}</h1>
      <div className="not-found__ways">
        <Link className="btn btn--filled" to="/">
          {strings.notFound.home}
        </Link>
        <Link className="btn btn--outlined" to="/search">
          {strings.nav.search}
        </Link>
      </div>
    </section>
  );
}

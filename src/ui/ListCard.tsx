import { MediaImage } from "./MediaImage";
import { useRef, type ReactNode } from "react";
import { Link } from "react-router";
import type { ListSummary } from "../api/types";
import { isEditorialAuthor } from "../lib/editorial";
import { titleIn } from "../lib/translated";
import { currentLocale, plural, strings } from "../strings";
import { openedFromState } from "../lib/openedFrom";
import { Icon } from "./Icon";
import { ListArt } from "./ListArt";
import { ListChip } from "./ListChip";
import { listChipOf, type ListChipKind } from "./listChipOf";
import { initialOf } from "../lib/initial";
import { PictureTurn, useTurn } from "./pictureTurn";
import "./ListCard.css";

interface ListCardProps {
  list: ListSummary;
  /** Why the list is in a Following feed: "In Anime", or the topic followed. */
  reason?: string | null;
  /** The one signed in, when the list is theirs, named or not. */
  yours?: Yours | null;
  /** One of people's newest lists, first in Popular: "New" on its picture, unless Featured or Staff pick outranks it. */
  fresh?: boolean;
  /** Left out on the author's own page, where every card would name the page it is on. */
  showAuthor?: boolean;
  /** What a reader can do about the list from its card, at the end of its footer. */
  menu?: ReactNode;
  /** One of the first cards the page opens on: its picture comes first. */
  first?: boolean;
  /** The very first, the page's largest picture as it opens: asked for before any other (audit WB28). */
  lead?: boolean;
}

/** Where each mark stands on a card's picture (ListCard.css). */
const CHIP_PLACE: Record<ListChipKind, string> = {
  featured: "list-card__featured",
  staffPick: "list-card__pick",
  new: "list-card__new",
};

/** One's own face, the one this device knows, which a new face reaches first. */
export interface Yours {
  uid: string;
  name: string | null;
  photoUrl: string | null;
}

function Face({ name, photoUrl }: { name: string | null; photoUrl: string | null }) {
  if (photoUrl !== null)
    return <MediaImage className="list-card__face" src={photoUrl} alt="" loading="lazy" />;
  if (name === null || name.trim() === "")
    return (
      <span className="list-card__face list-card__face--initial" aria-hidden="true">
        <Icon name="person" />
      </span>
    );
  return (
    <span className="list-card__face list-card__face--initial" aria-hidden="true">
      {initialOf(name)}
    </span>
  );
}

/**
 * The feed's card, as the app draws it: the art, the title in a block two
 * lines tall, and a footer row with the author's face and name at the start
 * and how many cards at the end. Every card keeps its rows at the same heights,
 * so a row of cards reads as one line (Claude Design, 03.11.2026).
 *
 * Whose it is shows at a glance (Danylo, 02.11.2026): one's own lists wear
 * one's own face and say so, anonymous or not; somebody else's anonymous list
 * names nobody and shows no empty face; a named one names its author.
 */
export function ListCard({
  list,
  reason = null,
  yours = null,
  fresh = false,
  showAuthor = true,
  menu = null,
  first = false,
  lead = false,
}: ListCardProps) {
  // How many people ranked it is not said: a small count makes the place look
  // empty, a big one is noise (Danylo, 01.11.2026). The cards are the list's own.
  const meta = [plural(strings.card.items, list.itemCount)];
  // The backend's stand-in for a missing name is no name to show (api givenAuthorName).
  const given = list.authorNameMissing === true ? "" : (list.authorName ?? "");
  // No author line to show: an anonymous or editorial list, or a page that is its author's own.
  const authorless =
    !showAuthor ||
    (yours === null && (list.anonymous === true || isEditorialAuthor(list.authorUid)));
  // A card below the screen asks for its pictures after those on it (pictureTurn.ts).
  const card = useRef<HTMLElement>(null);
  const turn = useTurn(card);
  const chip = listChipOf(list, fresh);
  // Opened from Featured or New, the list's page tells the server so on its first read (CONTRACT, ?from=).
  const opened = list.featured === true ? "featured" : fresh ? "new" : null;
  return (
    <PictureTurn value={turn}>
      <article ref={card} className={authorless ? "list-card list-card--authorless" : "list-card"}>
        <Link
          className="list-card__main"
          to={`/l/${encodeURIComponent(list.id)}`}
          state={opened === null ? undefined : openedFromState(opened)}
        >
          <ListArt
            cover={list.coverImageUrl}
            focus={list.coverFocus}
            previews={list.previewImages}
            previewFocus={list.previewFocus}
            collage={list.collageUrl ?? null}
            tierColors={list.tierColors}
            decorative
            first={first}
            lead={lead}
          />
          {/* One mark at most, Featured over Staff pick over New (Designer's BRIEF v2, 17.12.2026). */}
          {chip !== null && (
            <>
              <ListChip kind={chip} className={CHIP_PLACE[chip]} />
              {/* A space, so the link is heard as "Featured" and then its title. */}{" "}
            </>
          )}
          {/* No card's words in what a search engine says of the page: people's lists and
              names stand here, and their pages are not for search (audit WB30). */}
          <span className="list-card__text" data-nosnippet="">
            {reason !== null && <span className="list-card__reason">{reason}</span>}
            <bdi className="list-card__title">{titleIn(list, currentLocale())}</bdi>
          </span>
        </Link>
        <span className="list-card__body" data-nosnippet="">
          {!showAuthor ? null : yours !== null ? (
            list.anonymous === true ? (
              // Said with a closed eye, not in words: the row stays one short line.
              <span className="list-card__author list-card__author--own">
                <Face name={yours.name} photoUrl={yours.photoUrl} />
                <span className="list-card__name" aria-hidden="true">
                  {strings.card.yours}
                </span>
                <Icon name="visibility_off" className="list-card__hidden" />
                <span className="visually-hidden">{strings.card.yoursAnonymous}</span>
              </span>
            ) : (
              <Link
                className="list-card__author list-card__author--own"
                to={`/u/${encodeURIComponent(yours.uid)}`}
                state={{ author: { name: given, photoUrl: list.authorPhotoUrl } }}
              >
                <Face name={yours.name} photoUrl={yours.photoUrl} />
                <span className="list-card__name">{strings.card.yours}</span>
              </Link>
            )
          ) : (
            // Somebody else's anonymous list, or an editorial one, stands without
            // an author, the way a template does: no name, no empty face.
            list.anonymous !== true &&
            !isEditorialAuthor(list.authorUid) && (
              <Link
                className="list-card__author"
                to={`/u/${encodeURIComponent(list.authorUid)}`}
                state={{ author: { name: given, photoUrl: list.authorPhotoUrl } }}
              >
                {list.authorPhotoUrl !== null ? (
                  <MediaImage
                    className="list-card__face"
                    src={list.authorPhotoUrl}
                    alt=""
                    loading="lazy"
                  />
                ) : (
                  <span className="list-card__face list-card__face--initial" aria-hidden="true">
                    {initialOf(given)}
                  </span>
                )}
                {/* A name never given is said in the reader's language, not the backend's "Anonymous" (audit BU12). */}
                <bdi className="list-card__name">{given.trim() || strings.profile.someone}</bdi>
              </Link>
            )
          )}
          <span className="list-card__count">{meta.join(" · ")}</span>
          {menu}
        </span>
      </article>
    </PictureTurn>
  );
}

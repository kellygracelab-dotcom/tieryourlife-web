import { useCallback, useState, useSyncExternalStore } from "react";
import { Link, useNavigate } from "react-router";
import { fill, formatCount, strings } from "../../strings";
import { fillNodes } from "../../strings/fillNodes";
import { localStorageStore, type KeyValueStore } from "../../lib/storage";
import { sizedFor } from "../../lib/pictureSize";
import { useMedia } from "../../lib/useMedia";
import { Icon } from "../../ui/Icon";
import { MediaImage } from "../../ui/MediaImage";
import type { SnackbarNotice } from "../../ui/Snackbar";
import { MoreButton } from "../boards/BoardTile";
import { ListMenu } from "../boards/ListMenu";
import { useMenuTriggers } from "../boards/listMenuTriggers";
import type { ScreenPoint } from "../tierboard/CardMenu";
import { boards as site } from "../boards/owners";
import type { BoardsRepository } from "../boards/repository";
import { useBoards } from "../boards/useBoards";
import { sectionsStore, useSectionNames, type SectionsStore } from "../sections/useSections";
import { useSwipeAway } from "./swipeAway";
import {
  discardStarted,
  startedChanged,
  startedVersion,
  subscribeStarted,
  allPlaced,
  CONTINUE_MINE,
  RESUME_GAME,
  SAVE_MINE,
  startedLists,
  type Started,
} from "./started";
import "./started.css";

/** Narrower than this one begun list has no room for its section: a letter of it was left (Designer, 27.12.2026). */
const NARROW = "(max-width: 719px)";

/** How far one begun list is: "Anime · 4 of 25 placed", the section left out when unknown; or not saved. */
function progressText(one: Started, section: string | null): string {
  if (allPlaced(one)) return strings.list.yoursTabUnsaved;
  const counts = { n: one.placed, total: one.total };
  return section === null
    ? fill(strings.started.placed, counts)
    : fill(strings.started.placedIn, { ...counts, section });
}

/**
 * "Continue" at the top of Your lists (audit B1, artboard 14): somebody
 * else's lists begun on this device and not saved to one's own, a card each
 * with its first pictures, its section and how far it is placed, a bar of
 * that, Continue and, when a game is saved, Resume game. The work was safe,
 * and nothing on the site led back to it. A version with every card placed
 * and not saved says so, with Open (27.12.2026). Nothing begun, nothing shown.
 */
export function ContinueBlock({
  store = localStorageStore,
  repository = site,
  sections = sectionsStore,
  onNotice,
}: {
  store?: KeyValueStore;
  repository?: BoardsRepository;
  sections?: SectionsStore;
  /** Discard my arrangement says so, with Undo, where the page says things. */
  onNotice?: (notice: SnackbarNotice) => void;
}) {
  const boards = useBoards(repository);
  const navigate = useNavigate();
  // Drawn again when a begun list is discarded or put back, here or on another device.
  useSyncExternalStore(subscribeStarted, startedVersion, startedVersion);
  // Read afresh on every drawing: a discard or its Undo changes the store and draws again by `changed`.
  const started = startedLists(
    store,
    new Set(
      boards.flatMap((board) =>
        board.takenFrom !== null && board.deletedAt === null ? [board.takenFrom] : [],
      ),
    ),
  );

  const sectionOf = useSectionNames(
    started.map((one) => one.category),
    sections,
  );

  // A begun list's menu (artboard 39): as a list's in Your lists, shorter.
  const [menu, setMenu] = useState<{ listId: string; at: ScreenPoint } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const noSection = useMedia(NARROW) && started.length === 1;
  const triggers = useMenuTriggers((target, at) => {
    const listId = target.closest<HTMLElement>("[data-started]")?.dataset.started;
    if (listId === undefined) return false;
    setMenu({ listId, at });
    return true;
  });
  if (started.length === 0) return null;
  const chosen = menu === null ? undefined : started.find((one) => one.listId === menu.listId);
  const pathOf = (one: Started) => `/l/${encodeURIComponent(one.listId)}`;
  const discard = (one: Started) => {
    const undo = discardStarted(store, one.listId);
    startedChanged(true);
    onNotice?.({
      text: strings.listMenu.discarded,
      action: {
        text: strings.boards.undo,
        onClick: () => {
          undo();
          startedChanged(true);
        },
      },
    });
  };
  return (
    // One begun list is a row of its own on a wide window, not a cell of four (Codex review 22.12, 3).
    <section
      className={started.length === 1 ? "started started--one" : "started"}
      aria-labelledby="started-title"
    >
      <h2 id="started-title" className="started__title">
        {strings.started.heading}
      </h2>
      <ul
        className="started__list"
        onContextMenu={triggers.onContextMenu}
        onKeyDown={triggers.onKeyDown}
        onClick={triggers.onClick}
        onClickCapture={triggers.onClickCapture}
        onPointerDown={triggers.onPointerDown}
        onPointerMove={triggers.onPointerMove}
        onPointerUp={triggers.onPointerUp}
        onPointerCancel={triggers.onPointerCancel}
      >
        {started.map((one) => (
          <StartedCard
            key={one.listId}
            one={one}
            section={one.category === null || noSection ? null : sectionOf(one.category)}
            onDiscard={() => discard(one)}
          />
        ))}
      </ul>
      {menu !== null && chosen !== undefined && (
        <ListMenu
          label={fill(strings.listMenu.label, { name: chosen.title })}
          title={chosen.title}
          meta={progressText(chosen, null)}
          entries={[
            {
              key: "open",
              icon: "chevron_right",
              text: strings.listMenu.open,
              onSelect: () => void navigate(pathOf(chosen), { state: CONTINUE_MINE }),
            },
            // A version placed for an older list goes into no game and onto no list of one's own.
            ...(chosen.game && !chosen.changed
              ? [
                  {
                    key: "resume",
                    icon: "play_arrow" as const,
                    text: strings.started.resume,
                    onSelect: () => void navigate(pathOf(chosen), { state: RESUME_GAME }),
                  },
                ]
              : []),
            ...(chosen.changed
              ? []
              : [
                  {
                    key: "save",
                    icon: "save" as const,
                    text: strings.list.saveMyList,
                    onSelect: () => void navigate(pathOf(chosen), { state: SAVE_MINE }),
                  },
                ]),
            {
              key: "discard",
              icon: "delete",
              text: strings.listMenu.discard,
              danger: true,
              line: true,
              onSelect: () => discard(chosen),
            },
          ]}
          at={menu.at}
          onClose={closeMenu}
        />
      )}
    </section>
  );
}

/**
 * One begun list: its pictures, name and how far it is, a bar of that,
 * Continue and Resume game. On a touch screen it swipes aside either way to
 * discard the arrangement (artboard 45), a red bin showing where it was.
 */
function StartedCard({
  one,
  section,
  onDiscard,
}: {
  one: Started;
  section: string | null;
  onDiscard: () => void;
}) {
  const { offset, phase, handlers } = useSwipeAway(onDiscard);
  const path = `/l/${encodeURIComponent(one.listId)}`;
  const done = allPlaced(one);
  const share = one.total === 0 ? 0 : Math.round((one.placed / one.total) * 100);
  return (
    <li className={`started__card started__card--${phase}`} data-started={one.listId} {...handlers}>
      {offset !== 0 && (
        <span
          className={`started__under started__under--${offset > 0 ? "left" : "right"}`}
          aria-hidden="true"
        >
          <Icon name="delete" />
          <span>{strings.started.discard}</span>
        </span>
      )}
      <div
        className="started__face"
        style={offset === 0 ? undefined : { transform: `translateX(${offset}px)` }}
      >
        <div className="started__top">
          {one.pictures.length === 0 ? (
            <span className="started__thumb started__thumb--none" aria-hidden="true">
              <Icon name="leaderboard" />
            </span>
          ) : (
            <span className="started__thumbs" aria-hidden="true">
              {one.pictures.map((url) => (
                <MediaImage
                  key={url}
                  className="started__thumb"
                  {...sizedFor(url, { width: 44, height: 64 })}
                  alt=""
                />
              ))}
            </span>
          )}
          <span className="started__text">
            <bdi className="started__name" title={one.title}>
              {one.title}
            </bdi>
            <span className="started__meta" title={progressText(one, section)}>
              {section === null || done
                ? progressText(one, section)
                : // Short of room the section gives way, never how far the list is.
                  fillNodes(strings.started.placedIn, {
                    section: <span className="started__section">{section}</span>,
                    n: formatCount(one.placed),
                    total: formatCount(one.total),
                  })}
            </span>
          </span>
          <MoreButton name={one.title} className="started__more" />
        </div>
        {!done && (
          <span className="started__bar" aria-hidden="true">
            <span className="started__fill" style={{ inlineSize: `${share}%` }} />
          </span>
        )}
        <span className="started__actions">
          {/* Its list changed since it was placed: Continue would promise what cannot be (Codex review 22.12, 1). */}
          <Link
            className={
              one.changed
                ? "btn btn--filled started__go started__go--review"
                : "btn btn--filled started__go"
            }
            to={path}
            state={CONTINUE_MINE}
            aria-label={
              done
                ? `${strings.listMenu.open}: ${one.title}`
                : fill(one.changed ? strings.started.reviewOf : strings.started.continueOf, {
                    title: one.title,
                  })
            }
          >
            <span>
              {done
                ? strings.listMenu.open
                : one.changed
                  ? strings.started.review
                  : strings.started.continue}
            </span>
          </Link>
          {one.game && !one.changed && (
            <Link className="btn btn--outlined started__go" to={path} state={RESUME_GAME}>
              <span>{strings.started.resume}</span>
            </Link>
          )}
        </span>
      </div>
    </li>
  );
}

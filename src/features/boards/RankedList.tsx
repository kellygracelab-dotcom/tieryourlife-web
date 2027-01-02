import { letterKept } from "../../lib/translator";
import { MediaImage } from "../../ui/MediaImage";
import { useBrokenPicture } from "../../ui/useBrokenPicture";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { EditorCredit } from "../../api/pictureAttribution";
import { sizedFor } from "../../lib/pictureSize";
import { fill, plural, strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { AboutPicture, hasAbout, openPage, pageOf } from "../tierboard/AboutPicture";
import { saidCard, type NotesSeen, type OpenCard } from "../tierboard/cardNotes";
import { CardPage } from "../tierboard/CardPage";
import { MoveSheet } from "../tierboard/MoveSheet";
import { askLarge } from "../tierboard/pictureAhead";
import { PictureView } from "../tierboard/PictureView";
import { RenameCard } from "../tierboard/RenameCard";
import { itemsIn, liveItems, poolTier, rankedTiers, type Board, type BoardItem } from "./model";
import "./boards.css";
import { shownLight, smallWordsOn } from "../../lib/tierColour";
import { cardLabel, hasPicture } from "../../lib/cardText";

interface RankedListProps {
  board: Board;
  /** A card to the end of a tier, by the tier's uid; null is back to the pool. */
  onMove: (itemUid: string, tierUid: string | null) => void;
  /** A card off the list. */
  onRemove: (itemUid: string) => void;
  /** Another name for a card (night pass W22). */
  onRename?: ((itemUid: string, title: string) => void) | undefined;
  /** A house board's: the editor's own credit for a card's picture, or null to take it off. */
  onCredit?: ((itemUid: string, credit: EditorCredit | null) => void) | undefined;
  /** The owner's own words on a card, and its page with them; not on a house list. False when not kept. */
  onNote?: ((itemUid: string, text: string) => boolean) | undefined;
  /** Who else sees those words, on a list that is published. */
  seen?: NotesSeen | undefined;
}

const hasWords = (item: BoardItem): boolean => item.note != null;

const sameCards = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((uid, index) => uid === b[index]);

function Poster({ item }: { item: BoardItem }) {
  const [broken, onBroken] = useBrokenPicture(item.imageUrl);
  return item.imageUrl !== null && !broken ? (
    <MediaImage
      className="ranked__poster"
      {...sizedFor(item.imageUrl, 32)}
      alt=""
      loading="lazy"
      onError={onBroken}
    />
  ) : (
    <span className="ranked__poster ranked__poster--blank" aria-hidden="true" />
  );
}

/**
 * The board as one column, best to worst, no tiers: the rank, a small
 * poster, the title (the one place a title wraps rather than truncating) and
 * the tier's letter in its colour. The phone's "Ranked list" display mode,
 * and as there a row opens the move sheet: every tier, back to the pool, off
 * the list. Under it the pool, folded to its count until opened; a card just
 * added opens it and shows there.
 */
export function RankedList({
  board,
  onMove,
  onRemove,
  onRename,
  onCredit,
  onNote,
  seen: seenBy,
}: RankedListProps) {
  // The card whose About the picture is open, by its uid: it shows the card as it is now.
  const [creditedUid, setCredited] = useState<string | null>(null);
  const credited =
    creditedUid === null
      ? null
      : (liveItems(board).find((item) => item.uid === creditedUid) ?? null);
  const poolId = useId();
  const tiers = rankedTiers(board);
  const pool = poolTier(board);
  const rows = tiers.flatMap((tier) => itemsIn(board, tier.uid).map((item) => ({ tier, item })));
  const unranked = pool === null ? [] : itemsIn(board, pool.uid);
  const [open, setOpen] = useState(false);
  // The card whose sheet is open, by its uid.
  const [moving, setMoving] = useState<string | null>(null);
  // The card whose Rename is open, by its uid.
  const [renamingUid, setRenaming] = useState<string | null>(null);
  const renaming =
    renamingUid === null
      ? null
      : (liveItems(board).find((item) => item.uid === renamingUid) ?? null);
  // The card the keyboard follows after a move, and the one just added, to show.
  const follow = useRef<{ uid: string; from: Board } | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  // Cards new to the board come into the pool: it opens on them.
  const cards = liveItems(board).map((item) => item.uid);
  const [seen, setSeen] = useState(cards);
  if (!sameCards(seen, cards)) {
    const before = new Set(seen);
    const fresh = unranked.filter((item) => !before.has(item.uid));
    setSeen(cards);
    const last = fresh[fresh.length - 1];
    if (last !== undefined) {
      setOpen(true);
      setAdded(last.uid);
    }
  }
  useEffect(() => {
    if (added === null) return;
    buttons.current.get(added)?.scrollIntoView?.({ block: "nearest" });
  }, [added]);

  // A moved card keeps the keyboard where it lands, in the list or the pool,
  // once the board has it there.
  useEffect(() => {
    const moved = follow.current;
    if (moved === null || moved.from === board) return;
    follow.current = null;
    buttons.current.get(moved.uid)?.focus();
  });

  const keepButton = (uid: string) => (button: HTMLButtonElement | null) => {
    if (button === null) buttons.current.delete(uid);
    else buttons.current.set(uid, button);
  };
  const row = (item: BoardItem, label: string, children: ReactNode) => (
    <li key={item.uid}>
      <button
        ref={keepButton(item.uid)}
        type="button"
        className="ranked__row"
        aria-label={label}
        aria-haspopup="dialog"
        onClick={() => setMoving(item.uid)}
        // A right click opens the same sheet, not the browser's menu (artboard 37);
        // a double click is a click that already did.
        onContextMenu={(event) => {
          event.preventDefault();
          setMoving(item.uid);
        }}
      >
        {children}
      </button>
    </li>
  );

  // The card whose own page is open, by its uid (02.01.2027); gone off the list, its page goes too.
  const [pageUid, setPage] = useState<string | null>(null);
  const pageMore = useRef<HTMLButtonElement>(null);
  const pages =
    pageUid === null
      ? []
      : [...rows, ...unranked.map((item) => ({ tier: null, item }))].map(
          ({ tier, item }, index): OpenCard => ({
            uid: item.uid,
            item: index,
            title: item.title,
            url: item.imageUrl,
            tier,
            text: item.note?.text ?? "",
          }),
        );
  const pageAt = pages.findIndex((card) => card.uid === pageUid);
  if (pageUid !== null && pageAt === -1) setPage(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const noSmall = () => null;

  const chosen = liveItems(board).find((item) => item.uid === moving);
  const current = chosen === undefined ? -1 : tiers.findIndex((t) => t.uid === chosen.tierUid);
  const move = (uid: string, tierUid: string | null) => {
    setMoving(null);
    follow.current = { uid, from: board };
    if (tierUid === null) setOpen(true);
    onMove(uid, tierUid);
  };

  return (
    <>
      {rows.length === 0 ? (
        <p className="ranked__empty">{strings.boards.rankedEmpty}</p>
      ) : (
        <ol className="ranked" aria-label={strings.boards.modeRanked}>
          {rows.map(({ tier, item }, index) =>
            row(
              item,
              fill(strings.boards.rankedRow, {
                n: index + 1,
                name: saidCard(item.title, hasWords(item)),
                tier: tier.label,
              }),
              <>
                <span className="ranked__number">{index + 1}</span>
                <Poster item={item} />
                <span className="ranked__title">{item.title}</span>
                <span
                  className="ranked__badge band"
                  style={
                    {
                      "--band-light": shownLight(tier.colorLight),
                      "--band-dark": tier.colorDark,
                      // The badge's words are small: they read at 4.5 to 1, the band's colour kept.
                      ...smallWordsOn(tier.colorLight, tier.colorDark),
                    } as CSSProperties
                  }
                  {...letterKept(tier.label)}
                >
                  {tier.label}
                </span>
              </>,
            ),
          )}
        </ol>
      )}
      {unranked.length > 0 && (
        <section className="ranked-pool" aria-labelledby={`${poolId}-head`}>
          <button
            id={`${poolId}-head`}
            type="button"
            className="ranked-pool__head"
            aria-expanded={open}
            aria-controls={`${poolId}-cards`}
            onClick={() => setOpen((was) => !was)}
          >
            <Icon
              name="expand_more"
              className={
                open ? "ranked-pool__chevron ranked-pool__chevron--open" : "ranked-pool__chevron"
              }
            />
            <span>{plural(strings.boards.pool, unranked.length)}</span>
          </button>
          <ul id={`${poolId}-cards`} className="ranked ranked-pool__cards" hidden={!open}>
            {unranked.map((item) =>
              row(
                item,
                saidCard(item.title, hasWords(item)),
                <>
                  <Poster item={item} />
                  <span className="ranked__title">{item.title}</span>
                </>,
              ),
            )}
          </ul>
        </section>
      )}
      {onNote !== undefined && pageAt !== -1 && (
        <CardPage
          cards={pages}
          at={pageAt}
          listName={board.title.trim() === "" ? strings.boards.untitled : board.title}
          onGo={setPage}
          write={onNote}
          seen={seenBy}
          small={noSmall}
          onView={setViewing}
          onAhead={(index) => askLarge(pages[index]?.url, null)}
          onMore={(index) => setMoving(pages[index]?.uid ?? null)}
          more={pageMore}
          onClose={() => setPage(null)}
        />
      )}
      {viewing !== null && (
        <PictureView
          cards={pages.flatMap(({ item, title, url, tier }) => {
            const card = liveItems(board).find((one) => one.uid === pages[item]?.uid);
            const facts = {
              attribution: card?.attribution ?? null,
              credit: card?.credit ?? null,
            };
            return url === null ? [] : [{ item, title, url, tier, facts }];
          })}
          start={viewing}
          tileOf={noSmall}
          over
          onClose={() => setViewing(null)}
        />
      )}
      {credited !== null && (
        <AboutPicture
          name={cardLabel(credited.title)}
          attribution={credited.attribution}
          credit={credited.credit}
          editing={
            onCredit === undefined
              ? undefined
              : {
                  save: (given) => onCredit(credited.uid, given),
                  remove:
                    credited.attribution?.manual === true
                      ? () => onCredit(credited.uid, null)
                      : undefined,
                }
          }
          onClose={() => setCredited(null)}
        />
      )}
      {chosen !== undefined && (
        <MoveSheet
          name={cardLabel(chosen.title)}
          onOpen={
            onNote === undefined || pageUid !== null
              ? undefined
              : () => {
                  setMoving(null);
                  setPage(chosen.uid);
                }
          }
          onAbout={
            chosen.imageUrl !== null && (hasAbout(chosen) || onCredit !== undefined)
              ? () => {
                  setMoving(null);
                  setCredited(chosen.uid);
                }
              : undefined
          }
          onOpenPage={(() => {
            const page = chosen.imageUrl === null ? null : pageOf(chosen);
            return page === null
              ? undefined
              : () => {
                  setMoving(null);
                  openPage(page);
                };
          })()}
          tiers={tiers}
          current={current === -1 ? null : current}
          onPlace={(index) => move(chosen.uid, tiers[index]?.uid ?? null)}
          onUnplace={() => move(chosen.uid, null)}
          onRename={
            onRename === undefined
              ? undefined
              : () => {
                  setMoving(null);
                  setRenaming(chosen.uid);
                }
          }
          onRemove={() => {
            setMoving(null);
            onRemove(chosen.uid);
          }}
          onClose={() => setMoving(null)}
        />
      )}
      {renaming !== null && onRename !== undefined && (
        <RenameCard
          name={renaming.title}
          pictured={hasPicture(renaming)}
          onRename={(title) => onRename(renaming.uid, title)}
          onClose={() => setRenaming(null)}
        />
      )}
    </>
  );
}

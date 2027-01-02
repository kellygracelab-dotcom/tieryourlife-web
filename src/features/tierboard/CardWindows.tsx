import { useContext, type RefObject } from "react";
import type { PublishedItem, PublishedTier } from "../../api/types";
import { cardLabel } from "../../lib/cardText";
import { strings } from "../../strings";
import { CoverAdjust } from "../../ui/CoverAdjust";
import { CARD_PREVIEWS } from "../../ui/focusPreviews";
import { AboutPicture, hasAbout, openPage, pageOf, type Anchor } from "./AboutPicture";
import { CardCredit, CardFocusing } from "./cardCredit";
import { CardMenu, type ScreenPoint } from "./CardMenu";
import { CardViewing } from "./cardViewing";
import type { BoardAction } from "./model";
import { MoveSheet } from "./MoveSheet";
import { pictureOnTile } from "./pictureFit";
import { RenameCard } from "./RenameCard";

/** What of a card is open over the board: the phone's sheet, a menu at a point, or what either leads to. */
export type CardWindow =
  | { kind: "sheet" }
  | { kind: "menu"; at: ScreenPoint }
  | { kind: "rename" }
  | { kind: "about"; anchor: Anchor }
  | { kind: "adjust" };

interface CardWindowsProps {
  card: PublishedItem;
  item: number;
  tiers: PublishedTier[];
  /** Where the card is: a tier, or null in the pool. */
  current: number | null;
  /** Its picture can be shown: it has one, and it came. */
  pictured: boolean;
  open: CardWindow;
  onOpen: (next: CardWindow | null) => void;
  /** What the focus goes back to, and where About the picture opens. */
  opener: RefObject<HTMLElement | null>;
  /** The card's tile, whose small picture stands in while the large one comes. */
  tile: () => Element | null;
  /** The card's own page, on a list of one's own; not from the page itself. */
  onPage?: (() => void) | undefined;
  dispatch: (action: BoardAction) => void;
  onRemove?: ((item: number) => void) | undefined;
  onRename?: ((item: number, title: string) => void) | undefined;
}

/** A card's windows, one at a time, whatever they were asked for from: its tile, the tray's line or its page. */
export function CardWindows({
  card,
  item,
  tiers,
  current,
  pictured,
  open,
  onOpen,
  opener,
  tile,
  onPage,
  dispatch,
  onRemove,
  onRename,
}: CardWindowsProps) {
  // On a house board every picture can be given the editor's own credit.
  const credit = useContext(CardCredit);
  const focusing = useContext(CardFocusing);
  const view = useContext(CardViewing);
  const close = () => onOpen(null);
  const closing = (then: () => void) => () => {
    close();
    then();
  };
  const leave = () => {
    close();
    opener.current?.focus({ preventScroll: true });
  };
  const page = card.imageUrl === null ? null : pageOf(card);
  const knows = card.imageUrl !== null && (hasAbout(card) || credit !== null);
  const ways = {
    name: cardLabel(card.title),
    onAbout: knows
      ? () =>
          onOpen({
            kind: "about",
            anchor: opener.current?.getBoundingClientRect() ?? { x: 0, y: 0 },
          })
      : undefined,
    onOpenPage: page === null ? undefined : closing(() => openPage(page)),
    onAdjust: focusing !== null && pictured ? () => onOpen({ kind: "adjust" }) : undefined,
    tiers,
    current,
    onPlace: (tier: number) => closing(() => dispatch({ type: "place", item, tier }))(),
    onUnplace: closing(() => dispatch({ type: "unplace", item })),
    onRename: onRename === undefined ? undefined : () => onOpen({ kind: "rename" }),
    onRemove: onRemove === undefined ? undefined : closing(() => onRemove(item)),
    onClose: close,
  };
  const toPage = onPage === undefined ? undefined : closing(onPage);

  switch (open.kind) {
    case "sheet":
      return (
        <MoveSheet
          {...ways}
          picture={
            pictured && view !== null && card.imageUrl !== null
              ? {
                  url: card.imageUrl,
                  small: () => pictureOnTile(tile()),
                  onView: () => view(item, true),
                }
              : null
          }
          onOpen={toPage}
        />
      );
    case "menu":
      return (
        <CardMenu
          {...ways}
          at={open.at}
          opener={opener}
          onOpen={toPage}
          onView={
            toPage === undefined && pictured && view !== null
              ? closing(() => {
                  // Picked, as the click that opened the menu had it: the keys place it after the view.
                  dispatch({ type: "select", item });
                  view(item);
                })
              : undefined
          }
        />
      );
    case "rename":
      return onRename === undefined ? null : (
        <RenameCard
          name={card.title}
          pictured={card.imageUrl !== null}
          onRename={(title) => onRename(item, title)}
          onClose={leave}
        />
      );
    case "about":
      return (
        <AboutPicture
          name={ways.name}
          attribution={card.attribution}
          credit={card.credit}
          anchor={open.anchor}
          editing={
            credit === null
              ? undefined
              : {
                  save: (given) => credit(item, given),
                  remove: card.attribution?.manual === true ? () => credit(item, null) : undefined,
                }
          }
          onClose={leave}
        />
      );
    case "adjust":
      return focusing === null || card.imageUrl === null ? null : (
        <CoverAdjust
          src={card.imageUrl}
          focus={card.pictureFocus ?? null}
          previews={CARD_PREVIEWS}
          title={strings.cover.adjustPicture}
          onCancel={leave}
          onDone={(placed) => {
            focusing(item, placed);
            leave();
          }}
        />
      );
  }
}

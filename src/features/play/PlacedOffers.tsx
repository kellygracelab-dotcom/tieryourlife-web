import { useId } from "react";
import { currentLocale, fill, plural, strings } from "../../strings";
import type { PlacedOffer } from "./engine";
import { minutesOf } from "./game";
import type { PlacedKind } from "./placedSound";
import "./placed.css";

/** "25 cards are placed. 8 new ones wait in Cards left.", under the window's title. */
export const placedLine = ({ placed, fresh }: PlacedOffer): string =>
  [
    plural(strings.play.boardPlaced, placed),
    ...(fresh === 0 ? [] : [plural(strings.play.newWaiting, fresh)]),
  ].join(" ");

/**
 * What a board already placed is offered before a new game (design brief of
 * 22.12, picture 9): its new cards put in their places, and its tiers' edges
 * checked. The first of the two is the window's main action. The new cards
 * are offered only while some wait; the numbers of duels are ceilings.
 */
export function PlacedOffers({
  offer,
  onStart,
}: {
  offer: PlacedOffer;
  onStart: (kind: PlacedKind) => void;
}) {
  const id = useId();
  const { fresh, placeDuels, edgeDuels } = offer;
  const games: { kind: PlacedKind; name: string; line: string; duels: number }[] = [
    ...(fresh === 0
      ? []
      : [
          {
            kind: "place" as const,
            name: plural(strings.play.placeNew, fresh),
            line: plural(strings.play.placeNewLine, placeDuels),
            duels: placeDuels,
          },
        ]),
    {
      kind: "edges",
      name: strings.play.checkEdges,
      line: plural(strings.play.checkEdgesLine, edgeDuels),
      duels: edgeDuels,
    },
  ];
  return (
    <div className="placed-offers">
      {games.map(({ kind, name, line, duels }, at) => {
        const time = plural(strings.play.minutes, minutesOf(duels));
        const start = fill(strings.play.startMinutes, { time });
        const main = at === 0;
        return (
          <div key={kind} className={main ? "placed-offer placed-offer--main" : "placed-offer"}>
            <span className="placed-offer__text">
              <span className="placed-offer__name">{name}</span>
              <span className="placed-offer__line" id={`${id}-${kind}`}>
                {line}
              </span>
            </span>
            <button
              type="button"
              className={
                main
                  ? "btn btn--filled play-main placed-offer__start"
                  : "btn play-outlined placed-offer__start"
              }
              // Two buttons that say little but a time: each by its game, whatever it shows.
              aria-label={`${name}, ${strings.play.start.toLocaleLowerCase(currentLocale())}, ${time}`}
              aria-describedby={`${id}-${kind}`}
              onClick={() => onStart(kind)}
            >
              {main ? (
                <span>{start}</span>
              ) : (
                <>
                  <span className="placed-offer__time">{time}</span>
                  <span className="placed-offer__full">{start}</span>
                </>
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
}

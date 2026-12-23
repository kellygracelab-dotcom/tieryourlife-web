import { fill, formatCount, strings } from "../../strings";
import type { PlayBoard } from "./board";
import { gameProgress, type Game } from "./game";
import { topLabel } from "./quickGame";
import "./sort.css";

/** Quick sort's icon on its tile: rows of cards, each shorter, as the app draws it. */
export function QuickIcon() {
  return (
    <svg
      className="play-tile__icon quick-icon"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M4 6h16M4 12h12M4 18h7" />
    </svg>
  );
}

/**
 * A saved Quick sort's two stages on its card (design brief of 22.12): cards
 * into tiers, with how many of them, then the duels inside the first tier.
 * The one it stopped in stands out, and is said to be the current one.
 */
export function QuickStages({ game, board }: { game: Game; board: PlayBoard }) {
  if (game.spec.kind !== "quick") return null;
  const { phase } = gameProgress(game);
  const { count } = game.spec;
  const sorted = game.sorted?.length ?? 0;
  const stages = [
    {
      name: `1 · ${strings.play.stageSort} · ${formatCount(sorted)}/${formatCount(count)}`,
      on: phase === "sort",
    },
    {
      name: `2 · ${fill(strings.play.stageDuels, { tier: topLabel(game, board) })}`,
      on: phase === "duels",
    },
  ];
  return (
    <ol className="quick-stages">
      {stages.map(({ name, on }) => (
        <li
          key={name}
          className={on ? "quick-stage quick-stage--on" : "quick-stage"}
          aria-current={on ? "step" : undefined}
        >
          {name}
        </li>
      ))}
    </ol>
  );
}

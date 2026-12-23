import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { freshChunk } from "../../lib/freshChunk";
import { gameFinished, gameStarted } from "../../lib/usageEvents";
import { TIP_CARDS } from "../../ui/tipMemory";
import type { KeyValueStore } from "../../lib/storage";
import { fill, strings } from "../../strings";
import type { SnackbarNotice } from "../../ui/Snackbar";
import { boardOf, type PlayBoard, type PlayCard, type PlayTier } from "./board";
import {
  areaName,
  chosenIds,
  placedOf,
  EVERYTHING,
  keptTier,
  lostTier,
  MIN_CARDS,
  playable,
  type Chosen,
} from "./chosen";
import type { Game, PlayKind, TileKind } from "./game";
import type { PlayButtonProps } from "./PlayButton";
import { GameReady, type Ready, type ReadyRankings } from "./GameReady";
import { OnEnd } from "./OnEnd";
import { SheetArrival } from "./sheet";
import { isPlacedKind, type PlacedKind } from "./placedSound";
import { offersQuick, type QuickOffer } from "./quickGame";
import { answersGiven, lastGame, localGames, rememberGame, type SavedGames } from "./savedGames";

type Screens = typeof import("./screens");

let screens: Screens | null = null;
let loading: Promise<Screens> | null = null;

/**
 * Play's screens, fetched the first time Play opens and kept for the tab. A
 * chunk a deploy took away reloads the tab once, as a page's does; one that
 * still will not come lets the next press try again.
 */
export function loadPlayScreens(): Promise<Screens> {
  loading ??= freshChunk(() => import("./screens"))().then(
    (loaded) => (screens = loaded),
    (failure: unknown) => {
      loading = null;
      throw failure;
    },
  );
  return loading;
}

/**
 * What the picker says the cards are from: the pool, the ranked tiers or a
 * tier by its letter and caption, as on the app; the board’s name for the
 * whole board or a choice of rows.
 */
export function areaTitle(board: PlayBoard, chosen: Chosen, title: string): string {
  const area = areaName(board, chosen);
  switch (area.kind) {
    case "board":
      return title;
    case "pool":
      return strings.play.poolArea;
    case "ranked":
      return strings.play.rankedArea;
    case "tier": {
      const caption = area.tier.caption?.trim() ?? "";
      // The letter alone without a caption, as the app has it: "34 cards from S".
      return caption === "" ? area.tier.label : `${area.tier.label} · ${caption}`;
    }
  }
}

/** What a page learns of a game it applies: for its history line and its own receipt. */
export interface Played {
  kind: PlayKind;
  /** Cards the game was over. */
  cards: number;
  /** Duels answered, skips not counted. */
  duels: number;
  /** When it began, which tells one game of a board from another. */
  startedAt: number;
  /**
   * Put on the list part way, and the game goes on sorting into tiers it
   * names (Quick sort): those it brought stay with it, not with this step.
   */
  keepsTiers?: true;
}

/**
 * "Place into S–D" for a board whose cards all stand in its one tier (design
 * brief of 22.12): the tiers it lacks come onto the board as a game that sorts
 * into them starts, and go again with one nobody answered. Which game that is
 * the page keeps, over a reload too.
 */
export interface StandardTiers {
  /** The board's ranked tiers with S to D among them: those it lacks are empty, with ids of no board. */
  tiers: readonly PlayTier[];
  /** The one of them a game sorts its cards out of, not into: the board's own. */
  left: string | null;
  /** The choice is there to make: everything still stands in the one tier. */
  offered: boolean;
  /** When the game that sorts into them began; null while there is none. */
  game: number | null;
  /** The missing tiers onto the board, for the game begun then: the ones it sorts into, by id from the top. */
  add: (startedAt: number) => readonly string[];
  /** Off it again, those still empty and as they were made. */
  takeBack: () => void;
}

export interface PlayOptions {
  /** The board's name, for the picker's "34 cards from …". */
  title: string;
  /** Somebody else's list: the picker says the result goes into one's own version. */
  theirs?: boolean;
  /**
   * False while the board shown is not one's own yet: the two games over a
   * placed board are for the person's own placing, not for somebody else's.
   */
  offersPlaced?: boolean;
  /** For a board of one tier, and one a game has given the standard ones. */
  standardTiers?: StandardTiers | null;
  /**
   * The game is over, or put on the list part way, and its result goes on the
   * board at once, as on the app: every ranked tier's card ids after it, the board's tiers in
   * order; a card in no row is in the pool. The played cards take their new
   * places and the unplayed ones stay where they were. The board's own Undo
   * takes the result back as one step. The end window says what was done.
   */
  onApply: (rows: string[][], played: Played) => void;
  /** Where Play's notices go: the page's snackbar. */
  notify: (notice: SnackbarNotice) => void;
  /** Takes one of them down again, where it is still the one on the screen. */
  withdraw?: (notice: SnackbarNotice) => void;
  /** The end window's Share as image: the board's picture as it now stands. */
  share?: () => void;
  /** The end window's Show in Rankings: somebody else's list only. */
  rankings?: ReadyRankings | null;
  /** Where games are kept; this device's by default. The account-backed one goes here later. */
  games?: SavedGames;
  visitOnly?: boolean;
  /**
   * Asked as Play opens: one's own board is read from the account again when
   * this tab has not for a while, so a game begun here does not go over one
   * the phone kept meanwhile unseen (Coordinator, 29.11).
   */
  beforePlay?: () => void;
  now?: () => number;
  random?: () => number;
}

export interface Play {
  /** For `<PlayButton {...play.button} />`, wherever the page's bar puts it. */
  button: PlayButtonProps;
  /** The picker, the choice of cards and the duel layer: render it once, anywhere in the page. */
  view: ReactNode;
  /** Play is on screen: the picker, the choice of cards, the duel layer or the end window. */
  playing: boolean;
  open: () => void;
  /** Straight into the saved game, as Continue in the picker; nothing without one. */
  resumeSaved: () => void;
  /** Continue later: keeps the game and closes, a sheet too. For the browser's back while playing. */
  quit: () => void;
}

/** A kept game with the answers it has, whatever ids its cards and tiers have here. */
const answersOf = (kept: Game | null): string =>
  JSON.stringify({ ...kept, ids: null, chosen: null, into: null });

/** The same cards, in whatever order. */
const sameIds = (a: readonly string[], b: readonly string[]): boolean => {
  const has = new Set(a);
  return a.length === b.length && b.every((id) => has.has(id));
};

/** The rows put the board's cards where they stand already. */
const sameRows = (rows: readonly (readonly string[])[], board: PlayBoard): boolean =>
  board.tiers.every(
    (tier, at) =>
      tier.cardIds.length === rows[at]?.length &&
      tier.cardIds.every((id, place) => rows[at]?.[place] === id),
  );

/** With fewer cards than this in a tier there is nothing for duels to put in order there. */
const TIER_TOO_CARDS = 3;

type Screen = "none" | "picker" | "cards" | "layer" | "ready";

/**
 * Play mode for one board, everything a page needs in one call.
 *
 * ```tsx
 * const play = usePlay(board.uid, cards, tiers, localStorageStore, {
 *   title: board.title,
 *   notify: setNotice,
 *   onApply: (rows) => {
 *     const before = latest();
 *     keep(arrangeItems(before, rows, now()));
 *     return () => keep(before);
 *   },
 * });
 * …
 * <PlayButton {...play.button} />
 * {play.view}
 * ```
 *
 * `cards` are the board's cards (any order; the pool is every card no tier
 * holds) and `tiers` its ranked tiers with their card ids left to right; keep
 * both memoised. One's own board keys games by its uid; a list by something
 * that cannot meet a board's uid, such as `list:{id}`, with `theirs` set and
 * an `onApply` that fills Mine and switches to it.
 */
export function usePlay(
  boardKey: string,
  cards: readonly PlayCard[],
  tiers: readonly PlayTier[],
  store: KeyValueStore,
  options: PlayOptions,
): Play {
  const {
    title,
    theirs = false,
    offersPlaced = true,
    standardTiers = null,
    onApply,
    notify,
    withdraw,
    beforePlay,
    share,
    rankings,
    now = Date.now,
    random = Math.random,
  } = options;
  const games = useMemo(() => options.games ?? localGames(store, now), [options.games, store, now]);
  const board = useMemo(() => boardOf(cards, tiers), [cards, tiers]);
  // The board as "Place into S–D" makes it, whole and without its own tier.
  const standardRows = standardTiers?.tiers ?? null;
  const left = standardTiers?.left ?? null;
  const [whole, letters] = useMemo(
    () =>
      standardRows === null
        ? [board, board]
        : [
            boardOf(cards, standardRows),
            boardOf(
              cards,
              standardRows.filter((tier) => tier.id !== left),
            ),
          ],
    [board, cards, standardRows, left],
  );
  /** "Place into S–D" as the person set it; null leaves it as the saved game has it. */
  const [placing, setPlacing] = useState<boolean | null>(null);
  /** Whether the game sorts into S–D out of the board's one tier. */
  const sortsOut = (played: Game): boolean =>
    played.chosen.kind === "all" &&
    // Quick sort names the tiers it sorts into, S–D too.
    (played.into === undefined || played.spec.kind === "quick") &&
    standardTiers?.game === played.startedAt;
  /** The tiers a game's result goes into: all the board has, or S–D alone. */
  const boardFor = (played: Game): PlayBoard => (sortsOut(played) ? letters : board);
  /** S–D on the board for a game that sorts into them, named as they are there now. */
  const withLetters = (played: Game, startedAt = played.startedAt): Game => {
    const into = standardTiers?.add(startedAt);
    return played.spec.kind === "quick" && into !== undefined && into.length > 0
      ? { ...played, into }
      : played;
  };

  // Where Play is, and where it came from: a sheet that opens from nothing or
  // from the layer comes in; one page of it after another does not.
  const [at, setAt] = useState<{ screen: Screen; from: Screen }>({ screen: "none", from: "none" });
  const screen = at.screen;
  const setScreen = (next: Screen | ((current: Screen) => Screen)) =>
    setAt((current) => {
      const to = typeof next === "function" ? next(current.screen) : next;
      return to === current.screen ? current : { screen: to, from: current.screen };
    });
  const arriving = at.from === "none" || at.from === "layer";
  // The game on the layer; the saved one is what the store holds for this board.
  const [game, setGame] = useState<Game | null>(null);
  const [chosen, setChosen] = useState<Chosen>(EVERYTHING);
  // Chosen in Choose cards since the last game: then the saved game's own cards give way.
  const [byHand, setByHand] = useState(false);
  // "Paused" over the duel.
  const [paused, setPaused] = useState(false);
  // What the last game put on the board, and over which tiers, for the end window while it is open.
  const [ready, setReady] = useState<{
    ready: Ready;
    board: PlayBoard;
    /** Quick sort's next tier, which can be played too. */
    next?: string;
  } | null>(null);
  const [kind, setKind] = useState<TileKind>(() => lastGame(store));
  // Chosen by a tap since the window opened: a big board starts on Quick sort each time otherwise, as on the app.
  const [tapped, setTapped] = useState(false);
  const readSaved = () => {
    const kept = games.load(boardKey);
    return { key: boardKey, game: kept, at: kept === null ? null : games.savedAt(boardKey) };
  };
  const [saved, setSaved] = useState(readSaved);
  if (saved.key !== boardKey) setSaved(readSaved());
  const savedGame = saved.key === boardKey ? saved.game : null;

  // A game kept elsewhere is seen here too: another tab's, or one the
  // account's copy of the board brought down, so it is read again whenever
  // the board changes.
  useEffect(() => {
    const reread = () => {
      const kept = readSaved();
      setSaved((current) =>
        current.key === boardKey &&
        current.at === kept.at &&
        JSON.stringify(current.game) === JSON.stringify(kept.game)
          ? current
          : kept,
      );
    };
    reread();
    window.addEventListener("storage", reread);
    return () => window.removeEventListener("storage", reread);
    // readSaved reads nothing else of the render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [games, boardKey, board]);

  // "Game saved · Discard" while it holds: until that game goes on, is put on
  // the list or let go, or another begins. After that its Discard does nothing.
  const savedNotice = useRef<SnackbarNotice | null>(null);
  const endSavedNotice = useCallback(() => {
    const notice = savedNotice.current;
    if (notice === null) return;
    savedNotice.current = null;
    withdraw?.(notice);
  }, [withdraw]);
  const forget = useCallback(() => {
    endSavedNotice();
    games.discard(boardKey);
    setSaved({ key: boardKey, game: null, at: null });
  }, [games, boardKey, endSavedNotice]);
  const keep = useCallback(
    (next: Game) => {
      // A game with nothing answered is not worth keeping, as on the app.
      if (answersGiven(next) === 0) {
        forget();
        return;
      }
      games.save(boardKey, next);
      setSaved({ key: boardKey, game: next, at: games.savedAt(boardKey) });
    },
    [games, boardKey, forget],
  );

  // Tiers that came for a game go when it is not kept: nobody answered it, it
  // was let go, or the page was closed on it. While Play is open they stay.
  const orphaned =
    screen === "none" &&
    standardTiers !== null &&
    standardTiers.game !== null &&
    savedGame?.startedAt !== standardTiers.game;
  useEffect(() => {
    if (orphaned) standardTiers?.takeBack();
    // Once for each time it comes to that, not for every new object of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orphaned]);

  // The screens, once they are here: at once for a tab that opened Play before.
  const [arrived, setArrived] = useState<Screens | null>(screens);
  const shown = arrived ?? screens;
  useEffect(() => {
    if (screen === "none" || shown !== null) return;
    let live = true;
    loadPlayScreens().then(
      (loaded) => {
        if (live) setArrived(loaded);
      },
      () => {
        if (!live) return;
        // Nothing was played yet: Play closes, and says why.
        setGame(null);
        setAt((current) => ({ screen: "none", from: current.screen }));
        notify({ text: strings.play.couldNotOpen });
      },
    );
    return () => {
      live = false;
    };
  }, [screen, shown, notify]);

  const close = () => {
    setGame(null);
    setPaused(false);
    setScreen("none");
  };

  const show = (next: Game) => {
    endSavedNotice();
    keep(next);
    setGame(next);
    setPaused(false);
    setScreen("layer");
  };

  const open = () => {
    if (board.order.length < MIN_CARDS) return;
    beforePlay?.();
    pickAgain();
  };

  /** The window, as it opens: nothing tapped in it yet. */
  const pickAgain = () => {
    setPlacing(null);
    setTapped(false);
    setScreen("picker");
  };

  /**
   * A new game over the chosen cards, or over `members`, the ones a game
   * before it had; `out` sorts them into S–D out of the board's one tier.
   * Quick sort goes into every tier of the board, or `into`, the ones a game
   * before it had. The game saved before it goes, with a way back for a few
   * seconds.
   */
  const begin = (
    rules: Screens,
    gameKind: TileKind,
    from: Chosen,
    {
      members,
      out = false,
      into: given,
    }: { members?: readonly string[]; out?: boolean; into?: readonly string[] } = {},
  ) => {
    // Never a new game in an area a tier of which is gone (WIRE-SPEC rule 6, QA W-GS2).
    if (lostTier(board, from, given)) return;
    const ids = members ?? chosenIds(board, from);
    if (!playable(ids.length)) return;
    // Read again: a game kept since in another tab goes with a way back too.
    const before = games.load(boardKey);
    const beforeOut = before !== null && sortsOut(before);
    rememberGame(store, gameKind);
    setPlacing(null);
    setByHand(false);
    // Smart sorts into the board's tiers, or orders the one tier it keeps.
    const into = out ? letters : board;
    const levels = keptTier(board, from) === null ? into.tiers.length : ids.length;
    const startedAt = now();
    const added = out ? standardTiers?.add(startedAt) : undefined;
    if (!out) standardTiers?.takeBack();
    const seed = rules.seedOf(random);
    show(
      gameKind === "quick"
        ? rules.newQuickGame(
            ids,
            from,
            added ?? given ?? board.tiers.map((tier) => tier.id),
            seed,
            startedAt,
          )
        : rules.newGame(gameKind, ids, from, seed, startedAt, levels),
    );
    gameStarted(gameKind);
    if (before === null) return;
    notify({
      text: strings.play.savedDiscarded,
      action: {
        text: strings.play.undo,
        onClick: () => {
          keep(beforeOut ? withLetters(before) : before);
          if (!beforeOut) standardTiers?.takeBack();
          setGame(null);
          setTapped(false);
          // Still playing the new game: back to the picker, where the old one waits.
          setScreen((current) => (current === "layer" ? "picker" : current));
        },
      },
    });
  };

  /**
   * Place the new cards or Check the tier edges, over the board as it stands.
   * Offered with no game saved: one another tab kept since is shown instead of
   * being put aside. Neither is the game the window opens on next time.
   */
  const beginPlaced = (rules: Screens, gameKind: PlacedKind) => {
    const next = rules.newPlacedGame(gameKind, board, rules.seedOf(random), now());
    if (next === null || games.load(boardKey) !== null) {
      setSaved(readSaved());
      return;
    }
    setPlacing(null);
    setByHand(false);
    standardTiers?.takeBack();
    show(next);
    gameStarted(gameKind);
  };

  const resume = (rules: Screens) => {
    if (savedGame === null) return;
    const resumed = rules.reconcile(savedGame, board);
    if (resumed.kind !== "ready") return;
    const { kind: resumedKind } = resumed.game.spec;
    if (!isPlacedKind(resumedKind)) setKind(resumedKind);
    // Undo took its tiers away with its result: they come back with it.
    show(sortsOut(resumed.game) ? withLetters(resumed.game) : resumed.game);
  };

  // Resume game from elsewhere (audit B1): straight into the saved game once the screens are here.
  const [resuming, setResuming] = useState(false);
  const resumeSaved = () => {
    if (savedGame === null || board.order.length < MIN_CARDS) return;
    setResuming(true);
    setScreen("picker");
  };
  useEffect(() => {
    if (!resuming || shown === null) return;
    setResuming(false);
    resume(shown);
    // resume reads this render's game and board; it runs once, when the screens arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resuming, shown]);

  const quit = () => {
    if (screen === "ready") {
      close();
      return;
    }
    // Nothing answered: nothing was kept, and nothing is said. (A game is on
    // screen only once the screens are here.)
    if (game !== null && answersGiven(game) > 0 && shown !== null) {
      keep(game);
      if (options.visitOnly) {
        close();
        return;
      }
      const { overall } = shown.gameProgress(game);
      const stopped = answersOf(games.load(boardKey));
      const notice: SnackbarNotice = {
        text: fill(strings.play.gameSaved, { asked: overall.asked, total: overall.total }),
        action: {
          text: strings.play.discard,
          onClick: () => {
            if (savedNotice.current !== notice) return;
            savedNotice.current = null;
            // Played on since in another tab or on the phone: that game is not the one this says.
            if (answersOf(games.load(boardKey)) === stopped) forget();
          },
        },
      };
      savedNotice.current = notice;
      notify(notice);
    }
    close();
  };

  // ✕ and Escape: "Paused", with the tiers so far. Nothing answered but skips,
  // there are none, and it closes as Back does. Past the last duel the result
  // is on its way.
  const pause = (rules: Screens, playing: Game) => {
    if (rules.isOver(playing)) return;
    if (!rules.hasResult(playing)) quit();
    else setPaused(true);
  };

  /**
   * A result onto the board, given tier by tier as boardFor has them: with S–D
   * alone filled, the board's own tier keeps only what the game has not met.
   */
  const place = (
    rules: Screens,
    played: Game,
    ids: readonly string[],
    rows: readonly string[][],
    kept = false,
  ) => {
    const out = sortsOut(played);
    if (out) standardTiers?.add(played.startedAt);
    const onto = out ? whole : board;
    const given = [...rows];
    const placed = out
      ? whole.tiers.map((tier) => (tier.id === left ? [] : (given.shift() ?? [])))
      : given;
    const said: Played = {
      kind: played.spec.kind,
      cards: ids.length,
      duels: rules.answered(played),
      startedAt: played.startedAt,
      ...(kept && played.spec.kind === "quick" ? { keepsTiers: true as const } : {}),
    };
    const after = rules.applied(onto, placed, { ids: [...ids], chosen: played.chosen });
    // Every card held its tier: nothing on the board to change, or to undo.
    if (!isPlacedKind(said.kind) || !sameRows(after, onto)) onApply(after, said);
    return said;
  };

  const change = (next: Game) => {
    keep(next);
    setGame(next);
  };

  const apply = (rules: Screens, finished: Game, result: string[][]) => {
    // A tier the game was drawn from, or goes into, left the board since: nothing is put anywhere (WIRE-SPEC rule 6).
    if (lostTier(board, finished.chosen, finished.into)) {
      close();
      notify({ text: strings.play.changed });
      return;
    }
    // Quick sort's skipped cards stay where they stand, and a game over a placed
    // board gives its tiers whole; every other game places all of its own.
    const { kind: over } = finished.spec;
    const moved = over === "quick" || isPlacedKind(over) ? result.flat() : finished.ids;
    const played = place(rules, finished, moved, result);
    // Played to its result, which is on the board now: once, as OnEnd runs it once.
    gameFinished(played.kind);
    forget();
    // The cards are elsewhere now: the next game starts from the whole board,
    // not from members and rows the result has just moved (QA W-GS1).
    setChosen(EVERYTHING);
    setByHand(false);
    setPlacing(null);
    setGame(null);
    // The result in a window over the board, where a corner's notice used to
    // say it for four seconds (artboard 35).
    const next = finished.spec.kind === "quick" ? finished.into?.[1] : undefined;
    setReady({
      board: boardFor(finished),
      ...(next === undefined ? {} : { next }),
      ready: {
        kind: played.kind,
        cards: rules.movedCount(finished, board) ?? result.flat().length,
        duels: played.duels,
        of: null,
        rows: result,
        dashed: rules.dashedIds(finished),
        winner: rules.winnerOf(finished),
      },
    });
    setScreen("ready");
  };

  /**
   * Put on my list: the tiers so far onto the board, one step its Undo takes
   * back, and the game kept where it stopped. Only the cards it has met move;
   * the others stay in their tier or in Cards left.
   */
  const put = (rules: Screens, stopped: Game) => {
    endSavedNotice();
    if (rules.isOver(stopped)) {
      end(rules, stopped);
      return;
    }
    if (rules.reconcile(stopped, board).kind !== "ready") {
      close();
      notify({ text: strings.play.changed });
      return;
    }
    const ground = boardFor(stopped);
    const { ids, rows } = rules.soFar(stopped, ground);
    const played = place(rules, stopped, ids, rows, true);
    setChosen(EVERYTHING);
    setByHand(false);
    setPlacing(null);
    setGame(null);
    setPaused(false);
    const unsure = rules.dashedIds(stopped);
    setReady({
      board: ground,
      ready: {
        kind: played.kind,
        cards: rules.movedCount(stopped, board) ?? rows.flat().length,
        duels: played.duels,
        of: rules.gameProgress(stopped).overall.total,
        rows,
        dashed: new Set(ids.filter((id) => unsure.has(id))),
        winner: null,
      },
    });
    setScreen("ready");
  };

  // Over: the result is on the board, with nothing to confirm. A game whose
  // every duel was skipped has nothing to put anywhere, and says so.
  const end = (rules: Screens, finished: Game) => {
    if (!rules.hasResult(finished)) {
      forget();
      close();
      notify({ text: strings.play.nothingToApply });
      return;
    }
    apply(rules, finished, rules.resultOf(finished, boardFor(finished)));
  };

  // A choice one of whose tiers left the board is no choice: the picker
  // starts from the whole board again, never "0 cards" with Start off.
  const current = lostTier(board, chosen) ? EVERYTHING : chosen;
  const savedLost = savedGame !== null && lostTier(board, savedGame.chosen, savedGame.into);
  // Everything in one tier: ordered inside it, as ever, or sorted into S–D once that is asked for.
  const [firstLetter] = letters.tiers;
  const offered = standardTiers?.offered === true && current.kind === "all";
  const own = offered ? board.tiers.find((tier) => tier.cardIds.length > 0) : undefined;

  /** What Start plays with a kind of game chosen, and so what the window counts and warns of. */
  const startOf = (one: TileKind) => {
    // The saved game's kind is chosen, and it can go on: Start is that game over.
    const again =
      savedGame !== null &&
      !savedLost &&
      one === savedGame.spec.kind &&
      savedGame.ids.every((id) => board.cards.has(id))
        ? savedGame
        : null;
    const sorting = placing ?? (again !== null && !byHand && sortsOut(again));
    const starting: Chosen =
      own !== undefined && !sorting
        ? { kind: "rows", tiers: [own.id], pool: false, keepTier: true }
        : current;
    // Over its own cards, a card added since not among them, into the same tiers:
    // others chosen by hand, or S–D switched, make it a new game.
    const restart =
      again !== null &&
      (!offered || sorting === sortsOut(again)) &&
      (!byHand ||
        (keptTier(board, starting) === keptTier(board, again.chosen) &&
          sameIds(again.ids, chosenIds(board, starting))))
        ? again
        : null;
    const source = restart?.chosen ?? starting;
    const ids = restart?.ids ?? chosenIds(board, starting);
    const kept = keptTier(board, source);
    // Quick sort's tiers: every one of the board, S–D alone, or those of the game started over.
    const named =
      restart !== null && !sortsOut(restart) && restart.into !== undefined
        ? restart.into.flatMap((id) => board.tiers.find((tier) => tier.id === id) ?? [])
        : (offered && sorting ? letters : board).tiers;
    const quick: QuickOffer | null =
      kept === null && offersQuick(ids.length, named.length)
        ? { tiers: named.length, first: named[0]?.label ?? "" }
        : null;
    return { sorting, starting, restart, source, ids, kept, quick };
  };
  // On a big board Quick sort is among the games, in the knockout's place, and
  // chosen until another is tapped (design brief of 22.12, as on the app).
  const { quick } = startOf("quick");
  const fallback = kind === "quick" ? "smart" : kind;
  const picked = quick === null ? fallback : !tapped || kind === "bracket" ? "quick" : kind;
  const { sorting, starting, restart, source, ids, kept } = startOf(picked);
  // Every card of a board's one tier is the whole board.
  const named =
    restart !== null && !(offered && ids.length === board.order.length) ? source : current;
  const area = areaName(board, named).kind;
  // The next tier after a Quick sort, once its cards are on the board: the same duels inside it.
  const nextTier = board.tiers.find(
    (tier) => tier.id === ready?.next && tier.cardIds.length >= TIER_TOO_CARDS,
  );
  // Until the screens are here, nothing: the button keeps the focus.
  const view =
    shown === null ? null : (
      <SheetArrival.Provider value={arriving}>
        {screen === "picker" && !resuming && (
          <shown.GamePicker
            from={area === "board" || area === "pool" ? null : areaTitle(board, named, title)}
            fromPool={area === "pool"}
            count={ids.length}
            placed={placedOf(board, ids)}
            keptIn={kept === null ? null : (board.tiers[kept]?.label ?? null)}
            placeInto={
              offered
                ? {
                    from: firstLetter?.label ?? "",
                    to: letters.tiers.at(-1)?.label ?? "",
                    on: sorting,
                    onChange: setPlacing,
                  }
                : null
            }
            quick={quick}
            placedOffer={savedGame === null && offersPlaced ? shown.offerOf(board) : null}
            onStartPlaced={(one) => beginPlaced(shown, one)}
            kind={picked}
            onKind={(next) => {
              setKind(next);
              setTapped(true);
            }}
            saved={
              savedGame === null
                ? null
                : {
                    resume: shown.reconcile(savedGame, board),
                    board: boardFor(savedGame),
                    savedAt: saved.at,
                    // A tier of its area is gone: the same cards cannot start again, only be let go, as on the app.
                    // Nor can a game over a board as it was placed: the window offers it anew.
                    canStartAgain: !savedLost && !isPlacedKind(savedGame.spec.kind),
                  }
            }
            startsOver={restart !== null}
            theirs={theirs}
            now={now()}
            fromCards={at.from === "cards"}
            onChooseCards={() => setScreen("cards")}
            onResume={() => resume(shown)}
            onPutSaved={() => savedGame !== null && put(shown, savedGame)}
            onStartAgain={() =>
              savedGame !== null &&
              !isPlacedKind(savedGame.spec.kind) &&
              begin(shown, savedGame.spec.kind, savedGame.chosen, {
                out: sortsOut(savedGame),
                into: savedGame.into,
              })
            }
            onDiscard={forget}
            onStart={() =>
              restart !== null
                ? begin(shown, picked, source, {
                    members: restart.ids,
                    out: sortsOut(restart),
                    into: restart.into,
                  })
                : begin(shown, picked, starting, { out: offered && sorting })
            }
            onCancel={close}
          />
        )}
        {screen === "cards" && (
          <shown.ChooseCards
            board={board}
            chosen={named}
            onDone={(next) => {
              setChosen(next);
              setByHand(true);
              setScreen("picker");
            }}
            // Reached from the picker, the arrow goes back to it; Cancel closes the sheet, as on the app.
            onBack={() => setScreen("picker")}
            onCancel={close}
          />
        )}
        {screen === "ready" && ready !== null && (
          <GameReady
            ready={ready.ready}
            board={ready.board}
            onShare={share}
            rankings={rankings}
            onClose={close}
            tierToo={
              nextTier === undefined || shown === null
                ? null
                : {
                    label: nextTier.label,
                    play: () =>
                      begin(shown, "smart", {
                        kind: "rows",
                        tiers: [nextTier.id],
                        pool: false,
                        keepTier: true,
                      }),
                  }
            }
            onAgain={pickAgain}
          />
        )}
        {screen === "layer" && game !== null && shown.cardToSort(game) !== null && (
          <shown.SortLayer
            game={game}
            board={board}
            onChange={change}
            onPause={() => pause(shown, game)}
            onQuit={quit}
            paused={paused}
          />
        )}
        {screen === "layer" && game !== null && shown.cardToSort(game) === null && (
          <shown.DuelLayer
            game={game}
            board={board}
            onChange={change}
            onPause={() => pause(shown, game)}
            onQuit={quit}
            paused={paused}
          >
            <OnEnd run={() => end(shown, game)} />
          </shown.DuelLayer>
        )}
        {screen === "layer" && game !== null && paused && (
          <SheetArrival.Provider value={true}>
            <shown.Paused
              game={game}
              board={boardFor(game)}
              onPut={() => put(shown, game)}
              onKeepPlaying={() => setPaused(false)}
              onLater={quit}
            />
          </SheetArrival.Provider>
        )}
      </SheetArrival.Provider>
    );

  const disabled = board.order.length < MIN_CARDS || board.tiers.length === 0;
  return {
    button: {
      onClick: open,
      disabled,
      // The game stays kept, but the dot is only on a Play that can open it, as on the app.
      saved: savedGame !== null && !disabled,
      // The newcomer's second tip: once a card is placed by hand, on a board
      // worth a game (artboard 47, 8 cards and more).
      tip:
        !disabled && board.pool.length < board.order.length && board.order.length >= TIP_CARDS
          ? board.order.length
          : null,
      tipRanked: board.pool.length === 0,
    },
    view,
    playing: screen !== "none",
    open,
    resumeSaved,
    quit,
  };
}

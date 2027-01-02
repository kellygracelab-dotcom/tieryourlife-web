import { useEffect, useMemo, useRef, useState } from "react";
import { captureAccountAction } from "../../lib/accountAction";
import type { NotesSeen } from "../tierboard/cardNotes";
import { liveItems, type Board } from "./model";
import {
  questionFor,
  questionFrom,
  seenBy,
  thoughtCounts,
  thoughtsBehind,
  type Question,
  type ThoughtCounts,
} from "./thoughts";
import {
  answerThoughts,
  changeThoughts,
  readThoughts,
  sayChanged,
  settleTrouble,
  SWITCH,
  thoughtsKey,
  thoughtsOf,
  useKeptThoughts,
  type Changed,
  type ThoughtsDeps,
  type ThoughtsTrouble,
} from "./thoughtsKept";

/** The list a board is out as, when its words can be shown there: one's own, never somebody else's ranking. */
const listOf = (board: Board | null): string | null =>
  board === null || board.rankingOf !== null ? null : board.publishedId;

/** The switch of a list that is out, as its Publish window shows it. */
export interface ThoughtsSwitchState {
  on: boolean;
  counts: ThoughtCounts;
  busy: boolean;
  trouble: ThoughtsTrouble | null;
  /** Sends nothing out: what turns on goes with the next Update, what turns off is gone at once. */
  turn: (on: boolean) => void;
  settle: () => void;
}

/** The question on the screen before anything is sent. */
export interface ThoughtsAsked {
  question: Question;
  /** The answer is on its way to the server. */
  busy: boolean;
  /** It did not get there: nothing changed, nothing was sent. */
  failed: boolean;
  show: () => void;
  keep: () => void;
  close: () => void;
}

export interface Thoughts {
  /** What others see differs from the cards: Update has something to send, whatever the board itself says. */
  behind: boolean;
  /** Undefined for a list that is not out, whose words nobody else can see. */
  seen: NotesSeen | undefined;
  /** Null until the server says how it stands, and where no card has words. */
  toggle: ThoughtsSwitchState | null;
  /** Whether an Update waits to hear what there is to ask about. */
  preparing: boolean;
  asked: ThoughtsAsked | null;
  /** Sends the Update, asking first when there are words nobody was asked about. */
  first: (send: () => void) => void;
}

/**
 * Who sees the words on the cards of a board of one's own, and the question
 * every Update puts first (DESIGN «Показать мои мысли», 1 to 3). Words go out
 * only after an answer: closed, the question sends nothing.
 */
export function useThoughts({
  board,
  latest,
  me,
  deps,
  send,
  onChanged,
}: {
  board: Board | null;
  latest: () => Board | null;
  me: string | null;
  deps: ThoughtsDeps | undefined;
  /** The Update that follows Show to others on a card's page. */
  send: () => void;
  /** Another device chose meanwhile: the question before an Update closed with nothing sent. */
  onChanged: () => void;
}): Thoughts {
  const listId = deps === undefined || me === null ? null : listOf(board);
  const key = listId === null || me === null ? null : thoughtsKey(me, listId);
  const kept = useKeptThoughts(key);
  const own = kept.own;
  const revision = board?.publishedRevision ?? null;
  const reviewing = board?.updateUnderReview === true;
  // The page's own functions are new each render; the list is read for what it is.
  const now = useRef({ latest, send, onChanged });
  useEffect(() => {
    now.current = { latest, send, onChanged };
  });
  useEffect(() => {
    if (key === null || listId === null || me === null || deps === undefined) return;
    const action = captureAccountAction(me);
    if (action === null) return;
    const read = () => void readThoughts(key, listId, deps, action);
    read();
    // Back from another tab or the phone, where it may have been chosen otherwise.
    const back = () => {
      if (document.visibilityState === "visible" && action.isCurrent()) read();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [key, listId, me, deps, revision, reviewing]);

  const [question, setQuestion] = useState<{
    key: string;
    ask: Question;
    send: () => void;
  } | null>(null);
  const [state, setState] = useState<"idle" | "preparing" | "sending" | "failed">("idle");
  // A question of another list, or another account's, is nobody's here.
  const asking = question !== null && question.key === key ? question : null;
  const shown = useRef(key);
  useEffect(() => {
    shown.current = key;
    return () => {
      shown.current = null;
    };
  }, [key]);

  const change = (
    what: string,
    body: Parameters<typeof changeThoughts>[3],
  ): Promise<Changed> | null => {
    if (key === null || listId === null || me === null || deps === undefined) return null;
    const action = captureAccountAction(me);
    return action === null ? null : changeThoughts(key, listId, what, body, deps, action);
  };

  const held = board?.heldForReview === true;
  const seen = useMemo<NotesSeen | undefined>(() => {
    if (key === null) return undefined;
    return {
      by: (uid, words) => {
        if (own === undefined) return null;
        const by = seenBy(uid, words, own, held);
        // Kept to themselves before an Update that did not go through: the next one shows it to nobody.
        return by === "afterUpdate" && kept.answered.keep.includes(uid) ? "private" : by;
      },
      shown: own?.show === true,
      state: (uid) => (kept.doing.has(uid) ? "busy" : (kept.trouble.get(uid) ?? null)),
      hide: (uid) => void change(uid, () => ({ hide: [uid] })),
      unhide: (uid) => void change(uid, (version) => ({ unhide: [uid], version })),
      showOthers:
        own === undefined || own.show === true
          ? null
          : (uid) => {
              const current = now.current.latest();
              const known = thoughtsOf(key).own;
              if (current === null || known === undefined) return;
              const ask = questionFrom(current, known, uid);
              if (ask === null) return;
              setState("idle");
              setQuestion({ key, ask, send: () => now.current.send() });
            },
      settle: (uid) => settleTrouble(key, uid),
    };
    // What changes the choice reads the newest itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, kept, own, held]);

  const first = (go: () => void) => {
    if (state === "preparing" || state === "sending") return;
    if (key === null || listId === null || me === null || deps === undefined) {
      go();
      return;
    }
    const ask = () => {
      const current = now.current.latest();
      const { own: known, answered } = thoughtsOf(key);
      // Not known what others see: the Update goes without a word about the thoughts.
      const put = current === null ? null : questionFor(current, known ?? null, answered);
      if (put === null) go();
      else {
        setState("idle");
        setQuestion({ key, ask: put, send: go });
      }
    };
    if (thoughtsOf(key).own !== undefined) {
      ask();
      return;
    }
    const action = captureAccountAction(me);
    if (action === null) return;
    setState("preparing");
    void readThoughts(key, listId, deps, action).then(() => {
      if (shown.current !== key) return;
      setState("idle");
      if (action.isCurrent()) ask();
    });
  };

  const close = () => {
    if (state === "sending") return;
    if (key !== null) settleTrouble(key, SWITCH);
    setState("idle");
    setQuestion(null);
  };
  const answer = (show: boolean) => {
    if (asking === null || key === null || state === "sending") return;
    const { ask, send: go } = asking;
    const { answered } = thoughtsOf(key);
    const settled = () => {
      if (show) answerThoughts(key, { show: new Map([...answered.show, ...ask.words]), keep: [] });
      else if (ask.kind === "more")
        answerThoughts(key, { ...answered, keep: [...ask.words.keys()] });
      setState("idle");
      setQuestion(null);
      go();
    };
    if (ask.kind === "more") {
      settled();
      return;
    }
    const own = thoughtsOf(key).own;
    const back =
      ask.kind === "card" && own?.hidden.includes(ask.card) === true ? [ask.card] : undefined;
    const sent = change(
      SWITCH,
      show
        ? (version) => ({ show: true, version, ...(back === undefined ? {} : { unhide: back }) })
        : () => ({ show: false }),
    );
    if (sent === null) return;
    setState("sending");
    void sent.then((how) => {
      if (shown.current !== key) return;
      if (how === "done") {
        settled();
        return;
      }
      settleTrouble(key, SWITCH);
      if (how === "failed") {
        setState("failed");
        return;
      }
      setState("idle");
      setQuestion(null);
      if (ask.kind === "card") sayChanged(key, ask.card);
      else now.current.onChanged();
    });
  };

  const counts =
    board === null ? null : thoughtCounts(board, own ?? null, held, kept.answered.keep);
  return {
    behind: board !== null && key !== null && thoughtsBehind(board, own ?? null),
    seen,
    toggle:
      key === null || own === undefined || counts === null || counts.all + counts.seen === 0
        ? null
        : {
            on: own.show === true,
            counts,
            busy: kept.doing.has(SWITCH),
            trouble: kept.trouble.get(SWITCH) ?? null,
            turn: (on) =>
              void change(
                SWITCH,
                on ? (version) => ({ show: true, version }) : () => ({ show: false }),
              ),
            settle: () => settleTrouble(key, SWITCH),
          },
    preparing: state === "preparing",
    asked:
      asking === null
        ? null
        : {
            question: asking.ask,
            busy: state === "sending",
            failed: state === "failed",
            show: () => answer(true),
            keep: () => answer(false),
            close,
          },
    first,
  };
}

/** The cards a question names, in the order the board keeps them. */
export const askedCards = (board: Board, question: Question) =>
  liveItems(board).filter((item) => question.words.has(item.uid));

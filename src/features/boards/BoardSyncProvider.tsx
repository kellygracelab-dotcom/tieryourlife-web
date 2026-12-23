import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { KeptBoardEntry } from "../../api/boards";
import type { AccountAction } from "../../api/client";
import { errorOf } from "../../api/errors";
import { useSession } from "../../app/session";
import { captureAccountAction } from "../../lib/accountAction";
import { forgetBoard, keepBoard, loadBoardIndex, loadKeptBoard, loadMyLists } from "../../lib/api";
import { ownPictureRef } from "../../lib/privatePictureRef";
import { type KeyValueStore, localStorageStore } from "../../lib/storage";
import { fill, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { useModal } from "../../ui/useModal";
import {
  AccountChanged,
  BoardSyncContext,
  NOBODY,
  publishedEntryOf,
  type BoardSyncControls,
  type SyncRefusal,
  type SyncStatus,
  staleSince,
} from "./boardSync";
import { tidyCopies } from "./listCopies";
import { deviceNameOf } from "./deviceName";
import { owners as siteOwners, type BoardOwners, type GuestBoardsQuestion } from "./owners";
import { markedTitle, type Board } from "./model";
import type { BoardsRepository } from "./repository";
import type { BoardsApi } from "./sync";
import { backUpKey, keepBackUp, readBackUp, syncRecords, type SyncRecords } from "./syncRecords";
import { nextUid } from "./useBoards";
import { oneTabAtATime } from "./oneTab";
import "./boards.css";

/** How long after the last change the boards go up: a drag is many changes, one write. */
export const SYNC_AFTER_MS = 2500;

/**
 * A change to nothing but a game in progress waits longer, and the wait is
 * not put off by the next answer: a game of 250 duels goes up about once a
 * minute, not once an answer, each time with the whole board.
 */
export const PLAY_SYNC_AFTER_MS = 60_000;

/** Each board as it would be without its game, to tell a change to the game alone. */
const withoutPlay = (boards: readonly Board[]): Map<string, string> =>
  new Map(boards.map((board) => [board.uid, JSON.stringify({ ...board, play: null })]));

const sameBoards = (one: Map<string, string>, other: Map<string, string>): boolean =>
  one.size === other.size && [...one].every(([uid, text]) => other.get(uid) === text);

/**
 * The account's side for one run, every call as the account the run started
 * for: its token, a retry's refreshed one included, is that sign-in's, and a
 * call once somebody else is signed in is not sent. A write that outlived a
 * change of account went out with the next account's token before, and that
 * account kept the board (audit WB02/W03, 03.12).
 */
export const siteApiFor = (action: AccountAction): BoardsApi => ({
  index: (after) => loadBoardIndex(after, action),
  board: (uid) => loadKeptBoard(uid, action),
  keep: (uid, request) => keepBoard(uid, request, action),
  forget: (uid, removal) => forgetBoard(uid, removal, action),
  published: () =>
    loadMyLists(action).then(
      ({ lists }) => lists.map(publishedEntryOf),
      () => null,
    ),
});

/** Where one of the person's own pictures can be seen from: the file in their folder. */
const resolveOwnPicture = (uid: string) => (pictureId: string) =>
  Promise.resolve(ownPictureRef(uid, pictureId));

interface BoardSyncProviderProps {
  children: ReactNode;
  repository?: BoardsRepository;
  store?: KeyValueStore;
  owners?: BoardOwners;
  /** The account's side: as it is, or made for each run from the sign-in it started under. */
  api?: BoardsApi | ((action: AccountAction) => BoardsApi);
  /** The sign-in a run belongs to; none when the account here is no longer `uid`. */
  captureAction?: (uid: string) => AccountAction | null;
  resolvePicture?: (uid: string) => (pictureId: string) => Promise<string | null>;
  deviceName?: string | null;
  now?: () => number;
  syncAfterMs?: number;
  playSyncAfterMs?: number;
}

/**
 * The engine itself, fetched with the first run: only a signed-in account
 * syncs, and a visitor following a link never needs it.
 */
const engine = () => import("./sync");

/**
 * Switching the back-up off. Off has to mean the copy is gone, or the switch
 * is a lie: the run in flight ends first, every page of the account's copies
 * goes, and only then is the switch off, in the store and on screen alike.
 * Bound to the mount it started in: should the account change under it,
 * nothing more is asked of the account (its calls go out as whoever is
 * signed in now), the switch stays on, and the caller hears `AccountChanged`.
 *
 * Nor may off lose a board. One more whole run first brings down what the
 * account has and this browser has not, the first download cut short by the
 * switch included; a copy goes only once its board is on this browser's disk
 * as the account has it. Short of that, nothing goes and the switch stays on
 * (audit WB05, W05, 03.12).
 */
async function stopBackingUp({
  store,
  uid,
  records,
  repository,
  api,
  stillMine,
  inFlight,
  bringHome,
  onRunEnded,
  onOff,
}: {
  store: KeyValueStore;
  uid: string;
  records: SyncRecords | null;
  repository: BoardsRepository;
  api: BoardsApi;
  stillMine: () => boolean;
  inFlight: Promise<void> | null;
  /** One whole run with the account, as this mount's; false when it was cut short. */
  bringHome: (stillMine: () => boolean) => Promise<boolean>;
  /** The run in flight ended without reporting, as a cancelled run does. */
  onRunEnded: () => void;
  onOff: () => void;
}): Promise<void> {
  if (inFlight !== null) {
    await inFlight.catch(() => undefined);
    if (stillMine()) onRunEnded();
  }
  if (!stillMine()) throw new AccountChanged();
  if (records !== null) {
    const { forgetAccountCopies, SyncCancelled } = await engine();
    const changedUnder = (reason: unknown) =>
      reason instanceof SyncCancelled || errorOf(reason).kind === "notSignedIn"
        ? new AccountChanged()
        : reason;
    // One tab at a time, as runs go: another tab's run never writes between the check and the deletion.
    await oneTabAtATime(async () => {
      if (
        !(await bringHome(stillMine).catch((reason: unknown) =>
          Promise.reject(changedUnder(reason)),
        ))
      ) {
        throw new AccountChanged();
      }
      // On the disk, at the revision the account has: a board held for this visit only would go with the tab.
      const keptHere = (entry: KeptBoardEntry) =>
        repository.kept(entry.uid) && records.onDisk(entry.uid)?.revision === entry.revision;
      // A deletion stopped because the account changed under it, as the caller is told it.
      await forgetAccountCopies(api, records, stillMine, keptHere).catch((reason: unknown) => {
        throw changedUnder(reason);
      });
    });
  }
  keepBackUp(store, uid, false);
  onOff();
}

/** Every live board on the account, by title: what boards moving in have to be told apart from. */
async function accountTitles(api: BoardsApi): Promise<Set<string>> {
  const { liveEntriesOf } = await engine();
  const live = await liveEntriesOf(api);
  return new Set(live.map((entry) => entry.title));
}

/**
 * Keeps this browser's boards and the account's the same, the way the phone
 * does: a run on sign-in and on arrival, a run a moment after any change, a
 * run when the connection comes back. Only the account's own boards take
 * part: those made without an account stay out unless the person moves them
 * in, which a guest turned account does unasked and anybody else is asked.
 */
export function BoardSyncProvider({ children, ...props }: BoardSyncProviderProps) {
  const { account } = useSession();
  const uid = account?.kind === "signedIn" ? account.uid : null;
  const [controls, setControls] = useState<{ uid: string | null; value: BoardSyncControls } | null>(
    null,
  );
  // The first auth result completes this visit. A subsequent account change resets page-local edits.
  const [firstReader, setFirstReader] = useState<string | null | undefined>(
    account === null ? undefined : uid,
  );
  if (firstReader === undefined && account !== null) setFirstReader(uid);
  const pageKey = account === null || uid === firstReader ? "initial" : JSON.stringify([uid]);
  return (
    <BoardSyncContext.Provider value={controls?.uid === uid ? controls.value : NOBODY}>
      <ForAccount key={`sync:${uid ?? ""}`} uid={uid} publish={setControls} {...props} />
      <Fragment key={pageKey}>{children}</Fragment>
    </BoardSyncContext.Provider>
  );
}

function ForAccount({
  uid,
  publish,
  owners = siteOwners,
  // Bound to this account, not to whoever is here: a late write of a run
  // that outlived a sign-out still lands with the account it belongs to.
  repository = uid === null ? owners.boards : owners.of(uid),
  store = localStorageStore,
  api = siteApiFor,
  captureAction = captureAccountAction,
  resolvePicture = resolveOwnPicture,
  deviceName = typeof navigator === "undefined" ? null : deviceNameOf(navigator.userAgent),
  now = Date.now,
  syncAfterMs = SYNC_AFTER_MS,
  playSyncAfterMs = PLAY_SYNC_AFTER_MS,
}: Omit<BoardSyncProviderProps, "children"> & {
  uid: string | null;
  publish: (controls: { uid: string | null; value: BoardSyncControls }) => void;
}) {
  const [backUp, setBackUpState] = useState(() => uid === null || readBackUp(store, uid));
  // The account's side for what starts now, bound to the sign-in that is this
  // mount's account; none once another is here.
  const accountApi = useCallback((): BoardsApi | null => {
    if (typeof api !== "function") return api;
    const action = uid === null ? null : captureAction(uid);
    return action === null ? null : api(action);
  }, [api, captureAction, uid]);
  // The switch as it is now, not as the render a run was made in saw it: a
  // timer set before switching off calls that render's run, and it fired
  // between the end of switching off and the next render. The copy just
  // deleted went up again as a new board (e2e account, 1 in 30, 25.11.2026).
  const backUpNow = useRef(backUp);
  const [status, setStatus] = useState<SyncStatus>("idle");
  const [settled, setSettled] = useState(false);
  const records = useMemo<SyncRecords | null>(
    () => (uid === null ? null : syncRecords(store, uid)),
    [store, uid],
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(
    () => records?.lastSyncedAt() ?? null,
  );
  const [refusals, setRefusals] = useState<readonly SyncRefusal[]>([]);
  const question = useSyncExternalStore(owners.subscribeQuestion, owners.question, owners.question);
  // One run at a time; a change during a run asks for one more after it.
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const runAgain = useRef<() => Promise<void>>(() => Promise.resolve());
  // The lifecycle boundary. A run belongs to one mount of this account and one
  // epoch; the mount ends when the account changes (the key above), the epoch
  // moves on when the back-up is switched off. A run past either writes
  // nothing more and reports nothing: the engine asks before every write.
  const mounted = useRef(true);
  const epoch = useRef(0);
  const stopping = useRef(false);
  /** Whether what started now is still this mount's and this epoch's, asked again after every wait. */
  const bound = useCallback(() => {
    const started = epoch.current;
    return () => mounted.current && epoch.current === started;
  }, []);
  useEffect(() => {
    const life = mounted;
    const era = epoch;
    life.current = true;
    return () => {
      life.current = false;
      era.current++;
    };
  }, []);

  /** One whole run of the engine for this account, as the given side of it. */
  const syncWith = useCallback(
    async (sides: BoardsApi, stillWanted: () => boolean) => {
      if (uid === null || records === null) throw new AccountChanged();
      const { syncBoards } = await engine();
      return syncBoards({
        repository,
        api: sides,
        records,
        deviceName,
        now,
        nextUid,
        resolvePicture: resolvePicture(uid),
        stillWanted,
      });
    },
    [uid, records, repository, deviceName, now, resolvePicture],
  );

  const run = useCallback((): Promise<void> => {
    if (uid === null || records === null || !backUp || !backUpNow.current || stopping.current) {
      return Promise.resolve();
    }
    if (!readBackUp(store, uid)) {
      // Another tab switched it off: so it is here too. The screen hears it
      // from the browser's storage event.
      backUpNow.current = false;
      return Promise.resolve();
    }
    if (running.current !== null) {
      again.current = true;
      return running.current;
    }
    const sides = accountApi();
    if (sides === null) return Promise.resolve();
    const started = epoch.current;
    // Switched off in another tab of this browser: that tab's word stands,
    // and a run here would bring the copies it deleted back (audit WB05, W07).
    const stillWanted = () =>
      mounted.current && epoch.current === started && readBackUp(store, uid);
    const promise = oneTabAtATime(() => {
      // Once this tab has its turn: a run waiting for another tab's is not yet syncing.
      if (stillWanted()) setStatus("syncing");
      return syncWith(sides, stillWanted);
    })
      .then(
        (report) => {
          if (!stillWanted()) return;
          setStatus(report.refused > 0 ? "stuck" : "idle");
          setSettled(true);
          // A run that saw every board says which the account still refuses; one stopped midway does not know.
          if (!report.cancelled) setRefusals(report.refusals);
        },
        () => {
          if (!stillWanted()) return;
          setStatus("stuck");
          setSettled(true);
        },
      )
      .finally(() => {
        running.current = null;
        if (!stillWanted()) {
          // This run belonged to a mount or an epoch that is over. A run asked
          // for meanwhile by the one that took over is that one's, and still
          // owed: StrictMode's second mount asks while the first's run is
          // ending, and a new device then never fetched the account's boards.
          const owed = again.current && mounted.current && !stopping.current;
          again.current = false;
          if (owed) void runAgain.current();
          return;
        }
        setLastSyncedAt(records.lastSyncedAt());
        if (again.current) {
          again.current = false;
          void runAgain.current();
        }
      });
    running.current = promise;
    return promise;
  }, [uid, records, backUp, store, accountApi, syncWith]);
  useEffect(() => {
    runAgain.current = run;
  }, [run]);

  // A list saved twice, before Save reused the board it had, left two boards
  // of it (QA, 14.11.2026): the extra ones go to the trash, where they can be
  // brought back. Only once the account's boards are all here, so the one
  // kept is chosen among all of them; again after each run, for a copy
  // another device made meanwhile.
  useEffect(() => {
    if (uid !== null && backUp && lastSyncedAt === null) return;
    tidyCopies(repository, store, uid, now());
  }, [uid, backUp, lastSyncedAt, repository, store, now]);

  // The switch moved in another tab of this browser: the same here, at once.
  useEffect(() => {
    if (uid === null) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== backUpKey(uid)) return;
      const on = readBackUp(store, uid);
      backUpNow.current = on;
      setBackUpState(on);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [uid, store]);

  // On sign-in, or with a page that opens signed in.
  useEffect(() => {
    if (uid === null || !backUp) return;
    void run();
  }, [uid, backUp, run]);

  // A moment after the last change, and when the connection comes back.
  useEffect(() => {
    if (uid === null || !backUp) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let seen = withoutPlay(repository.all());
    const soon = () => {
      const boards = withoutPlay(repository.all());
      const playOnly = sameBoards(seen, boards);
      seen = boards;
      // A run already on its way takes the game with it.
      if (playOnly && timer !== null) return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(
        () => {
          timer = null;
          void run();
        },
        playOnly ? playSyncAfterMs : syncAfterMs,
      );
    };
    const stop = repository.subscribe(soon);
    const onLine = () => void run();
    // A tab come back to after a while reads the account again: one left open
    // for hours began a game over the phone's (Danylo's board, 29.11).
    const onShown = () => {
      if (
        document.visibilityState === "visible" &&
        staleSince(records?.lastSyncedAt() ?? null, now())
      )
        void run();
    };
    window.addEventListener("online", onLine);
    document.addEventListener("visibilitychange", onShown);
    return () => {
      stop();
      window.removeEventListener("online", onLine);
      document.removeEventListener("visibilitychange", onShown);
      if (timer !== null) clearTimeout(timer);
    };
  }, [uid, backUp, repository, run, syncAfterMs, playSyncAfterMs, records, now]);

  const moveIn = useCallback(async () => {
    if (question === null) return;
    // Both sets survive in use; only the two have to be tellable apart first.
    const sides = accountApi();
    const theirs =
      sides === null
        ? new Set<string>()
        : await accountTitles(sides).catch(() => new Set<string>());
    owners.moveIn(question.owner, (title) =>
      theirs.has(title) ? markedTitle(title, strings.sync.fromThisDevice) : null,
    );
  }, [question, accountApi, owners]);

  const turnOn = useCallback(() => {
    if (uid !== null) keepBackUp(store, uid, true);
    backUpNow.current = true;
    setBackUpState(true);
    return Promise.resolve();
  }, [store, uid]);

  const turnOff = useCallback(() => {
    if (uid === null) return Promise.resolve();
    // Deleting the account's copies is that account's: not asked as anybody else.
    const sides = accountApi();
    if (sides === null) return Promise.reject(new AccountChanged());
    // Nothing more goes up from here, and a run in flight stops at its next check.
    stopping.current = true;
    epoch.current++;
    return stopBackingUp({
      store,
      uid,
      records,
      repository,
      api: sides,
      stillMine: bound(),
      inFlight: running.current,
      bringHome: (stillMine) =>
        syncWith(sides, stillMine).then((report) => !report.cancelled && stillMine()),
      onRunEnded: () => setStatus("idle"),
      onOff: () => {
        // Off before `stopping` lets go, so no run of an older render starts in between.
        backUpNow.current = false;
        setLastSyncedAt(null);
        setRefusals([]);
        setBackUpState(false);
      },
    }).finally(() => {
      stopping.current = false;
    });
  }, [store, uid, records, repository, accountApi, bound, syncWith]);

  const setBackUp = useCallback((on: boolean) => (on ? turnOn() : turnOff()), [turnOn, turnOff]);

  const value = useMemo<BoardSyncControls>(
    () => ({
      signedIn: uid !== null,
      backUp,
      setBackUp,
      status,
      settled,
      lastSyncedAt,
      refusals,
      syncNow: run,
    }),
    [uid, backUp, setBackUp, status, settled, lastSyncedAt, refusals, run],
  );

  // Only the sync engine remounts during auth restoration. Its controls reach the
  // existing route before paint, and can never be used for a different account.
  useLayoutEffect(() => {
    publish({ uid, value: uid === null ? { ...NOBODY, backUp, setBackUp } : value });
  }, [publish, uid, value, backUp, setBackUp]);
  return (
    question !== null &&
    question.owner === uid && (
      <GuestBoardsDialog question={question} moveIn={moveIn} keepHere={owners.keepHere} />
    )
  );
}

/**
 * The phone's question after signing into an account used before: the
 * boards made without an account move into it, or stay in this browser,
 * shown whenever nobody is signed in. Nothing is deleted either way.
 */
function GuestBoardsDialog({
  question,
  moveIn,
  keepHere,
}: {
  question: GuestBoardsQuestion;
  moveIn: () => Promise<void>;
  keepHere: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  // Escape and closing are the same answer as Keep: nothing moves, nothing is lost.
  useModal(dialog, () => !busy && keepHere(), ".merge__move");
  const onMove = () => {
    setBusy(true);
    void moveIn().finally(() => setBusy(false));
  };
  return (
    <div className="scrim">
      <div
        ref={dialog}
        className="dialog merge"
        role="dialog"
        aria-modal="true"
        aria-labelledby="merge-title"
        aria-describedby="merge-body"
      >
        <h2 id="merge-title" className="dialog__title">
          {strings.sync.mergeTitle}
        </h2>
        <p id="merge-body" className="dialog__body">
          {fill(strings.sync.mergeBody, { local: plural(strings.boards.count, question.boards) })}
        </p>
        <p className="merge__footnote">{strings.sync.mergeFootnote}</p>
        <div className="dialog__actions">
          <Button onClick={keepHere} disabled={busy}>
            {strings.sync.mergeKeepHere}
          </Button>
          <Button className="merge__move" variant="filled" onClick={onMove} disabled={busy}>
            {strings.sync.mergeMoveIn}
          </Button>
        </div>
      </div>
    </div>
  );
}

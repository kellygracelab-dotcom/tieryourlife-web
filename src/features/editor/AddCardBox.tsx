import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import type { LinkQuota } from "../../api/linkQuota";
import {
  scopeFor,
  type FoundPicture,
  type LinkAsk,
  type PictureNotice,
  type PictureScope,
} from "../../api/pictures";
import { useSession } from "../../app/session";
import { findPictures, keepPicture, linkPicture, loadLinkQuota } from "../../lib/api";
import {
  isLink,
  keepLinkedPicture,
  linkRefusalOf,
  pageLinkOf,
  type LinkedPicture,
} from "../../lib/linkPictures";
import {
  askUploads as askUploadRoom,
  keepWebPicture,
  PictureRefused,
  type UploadedPicture,
} from "../../lib/pictures";
import { beginWork } from "../../lib/work";
import { fill, plural, strings } from "../../strings";
import { fillNodes } from "../../strings/fillNodes";
import { carryPickedPicture, rememberTile } from "../../lib/pickedPictures";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { ClearButton } from "../../ui/ClearButton";
import { Icon } from "../../ui/Icon";
import { tipSeen } from "../../ui/tipMemory";
import { pressToType } from "../../ui/fieldPress";
import { DraftCard, type Draft, type DraftPicture, type DraftSource } from "./DraftCard";
import {
  forgetDraftForSignIn,
  keepDraftForSignIn,
  takeDraftForSignIn,
  type DraftToResume,
} from "./draftAfterSignIn";
import { enterFind } from "./enterFind";
import { useEnteredNames } from "./useEnteredNames";
import { nameOfFile, type Incoming } from "../../lib/incoming";
import { busyText, refusedText, waitingText } from "./linkText";
import { LIMITS, type EditorAction, type EditorItem } from "./model";
import { LOOKUP_DEBOUNCE_MS, usePictures, type FindPictures } from "./usePictures";
import { moreLimitText, searchLimitText } from "../../lib/searchLimit";
import { PasteBox, PasteNote, type PasteOutcome } from "./PasteBox";
import type { FindPictureBatch } from "./pasteBatch";
import { captionOf, scopeName, scopesFrom } from "./pictureNames";
import { WebPictureSignIn } from "../tierboard/WebPictureSignIn";
import { useUploadSignIn } from "../tierboard/useUploadSignIn";
import { CardInColumnContext, UnderBoardContext } from "../tierboard/underBoard";
import { FoundNotice, FoundSources } from "./FoundSources";
import { PictureTile } from "./PictureTile";
import { WayButton } from "./WayButton";
import { ownPicture, pictureFromLink, picturePicked } from "../../lib/usageEvents";

/** Pictures going up at once: enough to keep the line busy, few enough not to starve each other. */
const UPLOADS_AT_ONCE = 4;

export type Upload = (file: File) => Promise<UploadedPicture>;
/** A picture found on the web, made the person's own. */
export type Keep = (url: string) => Promise<UploadedPicture>;
/** A picture by its address, with the page it is from: kept, or refused with why (LinkRefused). */
export type LinkKeep = (ask: LinkAsk) => Promise<LinkedPicture>;

/** `work` on every item, at most `limit` running at once; each item comes back with its promise. */
function limited<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>) {
  let free = limit;
  const waiting: (() => void)[] = [];
  const slot = () =>
    free > 0 ? (free--, Promise.resolve()) : new Promise<void>((go) => waiting.push(go));
  const release = () => {
    const next = waiting.shift();
    if (next === undefined) free++;
    else next();
  };
  const run = async (item: T) => {
    await slot();
    try {
      return await work(item);
    } finally {
      release();
    }
  };
  return items.map((item) => ({ item, result: run(item) }));
}

interface AddCardBoxProps {
  inSheet?: boolean;
  /** Whose names wait for their answers here (useEnteredNames): they outlive the box while the board's page is open. */
  board?: string;
  items: readonly EditorItem[];
  /** What the list is about: it says whose picture a pasted name takes. */
  category?: string | null;
  dispatch: (action: EditorAction) => void;
  find?: FindPictures;
  /** A pasted list's names in batches (stage 2); without it, name by name. */
  findMany?: FindPictureBatch;
  upload: Upload;
  /** Whether a selection of own pictures fits today, asked once before any goes up. */
  askUploads?: (count: number) => Promise<number>;
  keep?: Keep;
  /** How a picture from a link is kept. */
  link?: LinkKeep;
  /** A paste or a drop the page took: a link or one picture opens the draft, several go up. */
  incoming?: Incoming | null;
  /** The page may forget the paste or drop: it has been taken. */
  onIncomingTaken?: () => void;
  /** The board speaks for the house: every picture from a pasted link needs its page. */
  house?: boolean;
  /** What is left of today's pictures from links, for the house's count. */
  loadQuota?: () => Promise<LinkQuota | null>;
  /**
   * A picture from the web went on its card at once, from the preview the
   * answers showed; its own copy is ready now, to take that preview's place
   * on the card with this key (Danylo, 24.11: some came late, unseen).
   */
  onPictureKept?: (key: string, shown: string, kept: UploadedPicture) => void;
}

export function pictureFailureText(name: string, failure: unknown): string {
  const reason = failure instanceof PictureRefused ? failure.reason : "upload";
  switch (reason) {
    case "signIn":
      return strings.new.pictureSignIn;
    case "notAnImage":
      return fill(strings.new.pictureNotImage, { name });
    case "tooBig":
      return fill(strings.new.pictureTooBig, { name });
    case "dailyLimit":
      return strings.new.pictureDailyLimit;
    case "uploadLimit":
      return strings.new.pictureUploadLimit;
    default:
      return fill(strings.new.pictureFailed, { name });
  }
}

/**
 * A selection of own pictures cut to what is left today, once its uploads
 * have settled: the number that went in of the number chosen, never only that
 * the day is full (audit BU16). With none in, a picture that fit but failed
 * says why; a single picture keeps the plain line.
 */
function limitOutcomeText(added: number, chosen: number, failure: string | null): string {
  if (chosen <= 1) return failure ?? strings.new.pictureUploadLimit;
  if (added > 0) return fill(plural(strings.new.uploadedSome, chosen), { added });
  if (failure === null) return plural(strings.new.uploadedNoneLimit, chosen);
  return fill(plural(strings.new.uploadedNone, chosen), { reason: failure });
}

/** A refused picture from a link as the draft says it, and what the draft offers beside. */
export function draftFailureOf(failure: unknown): DraftPicture & { status: "failed" } {
  const refused = linkRefusalOf(failure);
  return {
    status: "failed",
    text: refusedText(refused),
    ...(refused.reason === "limit" ? { limit: true } : {}),
    ...(refused.reason === "failed" ? { retry: true } : {}),
    // A busy site is a wait: Try again turns on when it said, at once when it did not.
    ...(refused.reason === "busy" ? { busyUntil: refused.retryAt ?? Date.now() } : {}),
  };
}

/** Refusals of a web picture's own copy that its smaller copy may not meet. */
const RETRY_SMALLER: readonly string[] = ["tooBig", "notAnImage", "upload"];

/** What Enter takes: a find by its id, or with none the name alone. */
interface Marked {
  /** The words, the place and the reach it was marked in: other answers are marked anew. */
  for: string;
  id: string | null;
  /** Moved to with an arrow key, rather than where the answers put it. */
  byHand: boolean;
}

/** Whether a paste has anything to say once it is done. */
const worthSaying = (outcome: PasteOutcome): boolean =>
  outcome.missing.length > 0 || outcome.pageless.length > 0;

const noticeText = (notice: PictureNotice): string =>
  notice === "webOff" ? strings.new.webOff : strings.new.webDailyLimit;

/** Show more, wherever it stands. */
const MORE_BUTTON = ":is(.cards__next, .cards__more) button";

const defaultLink: LinkKeep = (ask) => keepLinkedPicture(ask, linkPicture);

/** An upload as a picture the draft can show: our copy, no attribution. */
const uploaded = ({ pictureId, previewUrl }: UploadedPicture): LinkedPicture => ({
  imageUrl: previewUrl,
  pictureId,
  attribution: null,
  credit: null,
  quota: null,
});

/**
 * The way cards come in: pictures from the device, pictures the catalogues
 * and the web find for a name, a picture's own link, the name alone, or many
 * names at once. The owner's own board shares it with the pool.
 */
export function AddCardBox({
  board,
  items,
  category = null,
  inSheet = false,
  dispatch: given,
  find = findPictures,
  findMany,
  upload,
  askUploads = askUploadRoom,
  keep = (url) => keepWebPicture(url, keepPicture),
  link = defaultLink,
  incoming = null,
  onIncomingTaken,
  house = false,
  loadQuota = loadLinkQuota,
  onPictureKept,
}: AddCardBoxProps) {
  const { account, signIn } = useSession();
  const underBoard = useContext(UnderBoardContext);
  const signedIn = account?.kind === "signedIn";
  // A card added here, whichever way: the newcomer's Add tip has nothing left to say.
  const dispatch = useCallback(
    (action: EditorAction) => {
      if (action.type === "addItem") tipSeen("add");
      given(action);
    },
    [given],
  );
  const [typed, setTyped] = useState("");
  const [uploading, setUploading] = useState(0);
  // The whole choice, its pictures' shrinking and turns too, is work a reload would lose.
  const sending = uploading > 0;
  useEffect(() => (sending ? beginWork() : undefined), [sending]);
  // The last upload's pictures that came without a name, waiting for one.
  const [note, setNote] = useState<string | null>(null);
  const [webTrigger, setWebTrigger] = useState<HTMLButtonElement | null>(null);
  if (signedIn && webTrigger !== null) setWebTrigger(null);
  const [pasted, setPasted] = useState<PasteOutcome | null>(null);
  const own = scopeFor(category);
  const [scope, setScope] = useState<PictureScope>(own);
  // The board moved to another section: the search starts there.
  const [ownBefore, setOwnBefore] = useState(own);
  if (own !== ownBefore) {
    setOwnBefore(own);
    setScope(own);
  }
  // "Search everywhere" holds for the words it was pressed for, and no others.
  const [everywhere, setEverywhere] = useState<string | null>(null);
  // The answers show while the box is in use; a press elsewhere puts them away,
  // the words and the cards picked staying, and the field brings them back.
  // Escape is a change of mind: it empties the field as well (Danylo, 25.11).
  const [open, setOpen] = useState(true);
  // A card opened from the keyboard is no press elsewhere, and stands where the answers are.
  const cardInColumn = useContext(CardInColumnContext);
  const [cardBefore, setCardBefore] = useState(cardInColumn);
  if (cardInColumn !== cardBefore) {
    setCardBefore(cardInColumn);
    if (cardInColumn !== null) setOpen(false);
  }
  const picker = useRef<HTMLInputElement>(null);
  const uploadArea = useRef<HTMLDivElement>(null);
  // A guest learns that their own pictures need an account before the picker opens (audit WU08).
  const {
    choose: choosePictures,
    prompt: uploadSignIn,
    asking: askingToSignIn,
  } = useUploadSignIn(() => picker.current?.click());
  const field = useRef<HTMLInputElement>(null);
  const searchBox = useRef<HTMLDivElement>(null);
  const boxId = useId();
  const tileId = (id: string) => `${boxId}-${id}`;

  // One address in the field is a picture's link, not words to search for:
  // the catalogues are not asked, and a draft card stands in the answers' place.
  const linkTyped = isLink(typed) ? typed.trim() : null;
  const [draft, setDraft] = useState<Draft | null>(null);
  // The draft's Name takes the cursor when the link came by a paste or a drop,
  // not while it is being typed.
  const [nameFirst, setNameFirst] = useState(false);
  const draftFor = (source: DraftSource, was: Draft | null): Draft => ({
    source,
    name: was?.name ?? "",
    page: was?.source.kind === "link" ? was.page : "",
    picture: source.kind === "file" || signedIn ? { status: "checking" } : { status: "waiting" },
    attempt: 0,
  });
  if (linkTyped !== null && (draft?.source.kind !== "link" || draft.source.url !== linkTyped)) {
    setDraft(draftFor({ kind: "link", url: linkTyped }, draft));
  } else if (linkTyped === null && draft?.source.kind === "link") {
    setDraft(null);
  }
  // A guest who signed in: their draft's picture is kept now.
  if (signedIn && draft?.picture.status === "waiting") {
    setDraft({ ...draft, picture: { status: "checking" } });
  }

  const name = typed.trim();
  // The results picked from the words in the field, until it is emptied: each
  // reads Added on its picture, and a card the list had before reads In the list (audit D04).
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  if (name === "" && picked.size > 0) setPicked(new Set());
  // Finds whose picture would not load: their tiles are gone, so Enter passes them by.
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
  if (name === "" && broken.size > 0) setBroken(new Set());
  const words = linkTyped === null ? typed : "";
  const web = scope === "all" && everywhere === name;
  const { state: found, more, retry } = usePictures(words, scope, web, find);
  const showing = open && (draft !== null || name.length > 0);
  // What Enter adds (UX review 23.12, 4): a find of these very words, never of
  // the words before them, whose answers stay on screen until the next come.
  const onList = new Set(items.map((item) => item.key));
  const answered = found.status === "ready" && found.query === name;
  const free = answered
    ? found.items.filter((item) => !onList.has(item.id) && !broken.has(item.id))
    : [];
  const markFor = JSON.stringify([name, scope, web]);
  const [marked, setMarked] = useState<Marked | null>(null);
  const stillMarked =
    marked?.for === markFor &&
    (marked.id === null ? marked.byHand : free.some((item) => item.id === marked.id));
  let mark = stillMarked ? marked : null;
  if (mark === null) {
    // Marked once, and kept as slower catalogues add theirs below: what Enter
    // takes does not change under the finger.
    const best = enterFind(free, name, category);
    if (best !== null) {
      mark = { for: markFor, id: best.id, byHand: false };
      setMarked(mark);
    }
  }
  const markedId = mark?.id ?? null;
  const markedFind = free.find((item) => item.id === markedId);
  const markedLine = markedFind === undefined ? "" : captionOf(markedFind);
  const furtherOnly = answered && found.filling;
  // No answer to these words yet, and nothing marked: Enter waits for it.
  const looking =
    mark === null &&
    (found.status === "searching" ||
      furtherOnly ||
      ((found.status === "ready" || found.status === "failed") && found.query !== name));
  const markedTile = markedFind === undefined ? null : tileId(markedFind.id);
  const markedByHand = mark?.byHand === true;
  useEffect(() => {
    if (markedTile === null) return;
    const tile = document.getElementById(markedTile);
    const row = tile?.parentElement;
    // Moved to by a key it comes into view; by itself only along the dock's
    // one row, so the page does not jump while somebody types.
    if (markedByHand || (row && row.scrollWidth > row.clientWidth))
      tile?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [markedTile, markedByHand]);

  // A prompt over the answers is not a press elsewhere: they stay for its dismissal.
  const prompting = webTrigger !== null || askingToSignIn;
  useEffect(() => {
    if (!showing || prompting) return;
    const away = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !searchBox.current?.contains(event.target))
        setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [showing, prompting]);

  // The draft's picture is kept once it is asked for: a link a moment after
  // it stops changing, a file of one's own at once. The latest ways are used,
  // whatever the page hands in from one render to the next.
  const ways = useRef({ link, upload });
  useEffect(() => {
    ways.current = { link, upload };
  });
  const draftSource = draft?.source;
  const draftAttempt = draft?.attempt ?? 0;
  const checking = draft?.picture.status === "checking";
  useEffect(() => {
    if (draftSource === undefined || !checking) return;
    let current = true;
    const settle = (picture: DraftPicture) => {
      if (!current) return;
      setDraft((now) =>
        now !== null && now.source === draftSource && now.attempt === draftAttempt
          ? { ...now, picture }
          : now,
      );
    };
    const timer = setTimeout(
      () => {
        const work =
          draftSource.kind === "link"
            ? ways.current.link({ url: draftSource.url })
            : ways.current.upload(draftSource.file).then(uploaded);
        work.then(
          (picture) => settle({ status: "ready", picture }),
          (failure: unknown) =>
            settle(
              draftSource.kind === "link"
                ? draftFailureOf(failure)
                : {
                    status: "failed",
                    text: pictureFailureText(draftSource.file.name, failure),
                    ...(failure instanceof PictureRefused && failure.reason === "upload"
                      ? { retry: true }
                      : {}),
                  },
            ),
        );
      },
      draftSource.kind === "link" ? LOOKUP_DEBOUNCE_MS : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [draftSource, draftAttempt, checking]);

  // Back from a sign-in that left the page: the guest's draft comes back as it was.
  const resume = useRef((kept: DraftToResume) => {
    const url = kept.url.trim();
    setTyped(url);
    setOpen(true);
    setNameFirst(true);
    setDraft({
      source: { kind: "link", url },
      name: kept.name,
      page: kept.page,
      picture: { status: "checking" },
      attempt: 0,
    });
  });
  useEffect(() => {
    if (!signedIn) return;
    const kept = takeDraftForSignIn(window.location.pathname);
    if (kept !== null && isLink(kept.url)) resume.current(kept);
  }, [signedIn]);

  // A catalogue's find goes on a card at its address.
  const addCatalogueFind = (picture: FoundPicture, at: number) => {
    dispatch({
      type: "addItem",
      title: picture.title,
      imageUrl: picture.imageUrl,
      key: picture.id,
      ...(picture.credit === null ? {} : { credit: picture.credit }),
      // Kept on the card, and sent back when it publishes (CONTRACT, PictureHit).
      ...(picture.attribution === null ? {} : { attribution: picture.attribution }),
    });
    picturePicked(picture.source, at);
  };
  const { waiting: entered, enter } = useEnteredNames(board ?? boxId, {
    find,
    category,
    has: onList,
    addFind: addCatalogueFind,
    addName: (title) => dispatch({ type: "addItem", title, imageUrl: null }),
  });
  // A full board says so, and nothing goes up or is copied for a card it would
  // drop. Names on their way have their place on it already.
  const room = LIMITS.items - items.length - entered.length;
  const full = () => {
    if (room > 0) return false;
    setNote(strings.new.tooManyCards);
    return true;
  };

  // One card per file, in the order chosen; a file that fails names itself
  // and the rest still go in. The first goes up alone, since it may ask a
  // guest to sign in; the rest then go up together, and each card comes in as
  // soon as it and the ones before it are up. A single picture takes the name
  // typed for it, as the phone's dialog lets one photo be named; several from
  // the picker go in unnamed, to be named from a card's menu if at all
  // (Danylo, 25.11), and several dropped are named from their files.
  const addFiles = async (files: readonly File[], namedFromFiles: boolean) => {
    if (files.length === 0 || full()) return;
    const chosen = files.slice(0, room);
    const beforeExisting = chosen.length > 1 ? new Set(items.map((item) => item.key)) : undefined;
    if (chosen.length === 0) return;
    setNote(files.length > room ? strings.new.tooManyCards : null);
    // Asked once for the whole selection: past the day's limit the backend
    // would remove each upload after it lands, so only the first that fit go.
    // A guest's first upload asks them to sign in, as before.
    let fit = chosen.length;
    if (signedIn) {
      try {
        fit = await askUploads(chosen.length);
      } catch (failure) {
        setNote(
          failure instanceof PictureRefused && failure.reason === "uploadLimit"
            ? limitOutcomeText(0, files.length, null)
            : pictureFailureText(chosen[0]?.name ?? "", failure),
        );
        return;
      }
    }
    const [first, ...rest] = chosen.slice(0, fit);
    if (first === undefined) return;
    setUploading(rest.length + 1);
    const typedName = rest.length === 0 && linkTyped === null ? name : "";
    const nameFor = (file: File) => (namedFromFiles ? nameOfFile(file) : typedName);
    // What a selection cut to today's limit says at the end: how many went in, and why not more.
    let added = 0;
    let lastFailure: string | null = null;
    /** Whether to go on: a guest who would not sign in has said no to all of them. */
    const take = async (file: File, picture: Promise<UploadedPicture>) => {
      try {
        const { previewUrl, pictureId } = await picture;
        const title = nameFor(file);
        dispatch({
          type: "addItem",
          title,
          imageUrl: previewUrl,
          pictureId,
          ...(beforeExisting && { beforeExisting }),
        });
        ownPicture();
        added += 1;
        if (typedName !== "" && !namedFromFiles) setTyped("");
        return true;
      } catch (failure) {
        lastFailure = pictureFailureText(file.name, failure);
        setNote(lastFailure);
        return !(failure instanceof PictureRefused && failure.reason === "signIn");
      } finally {
        setUploading((n) => n - 1);
      }
    };
    if (await take(first, upload(first))) {
      const pending = limited(rest, UPLOADS_AT_ONCE, upload);
      // Those left behind by a stop below still settle; nobody needs to hear how.
      for (const { result } of pending) result.catch(() => undefined);
      for (const { item, result } of pending) {
        if (!(await take(item, result))) break;
      }
    }
    if (fit < chosen.length) setNote(limitOutcomeText(added, files.length, lastFailure));
    setUploading(0);
  };
  const onFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    void addFiles(files, false);
  };

  // A paste or a drop the page took: a link or one picture opens the draft,
  // several pictures go up as Upload images sends them, named from their files.
  const takeIncoming = useRef<(what: Incoming) => void>(() => undefined);
  useEffect(() => {
    takeIncoming.current = (what) => {
      setNote(null);
      if (what.kind === "link") {
        setTyped(what.url);
        setOpen(true);
        setNameFirst(true);
        return;
      }
      const [file, ...others] = what.files;
      if (file === undefined) return;
      if (others.length > 0) {
        void addFiles(what.files, true);
        return;
      }
      if (full()) return;
      setDraft({
        source: { kind: "file", file },
        name: linkTyped === null ? name : "",
        page: "",
        picture: { status: "checking" },
        attempt: 0,
      });
      setTyped("");
      setOpen(true);
      setNameFirst(true);
    };
  });
  useEffect(() => {
    if (incoming === null) return;
    onIncomingTaken?.();
    takeIncoming.current(incoming);
  }, [incoming, onIncomingTaken]);

  const closeDraft = () => {
    setDraft(null);
    setTyped("");
    setNameFirst(false);
    field.current?.focus();
  };
  // The card goes first in the pool, and the page says so with an Undo.
  const addDraft = () => {
    if (draft === null || draft.picture.status !== "ready" || full()) return;
    // The picture is enough: a name left empty is none (cardText).
    const title = draft.name.trim();
    const { picture } = draft.picture;
    const page = draft.source.kind === "link" ? pageLinkOf(draft.page) : null;
    const attribution =
      page === null || picture.attribution?.link !== undefined
        ? picture.attribution
        : { ...(picture.attribution ?? { source: "web" }), link: page };
    dispatch({
      type: "addItem",
      title,
      imageUrl: picture.imageUrl,
      ...(picture.pictureId === null ? {} : { pictureId: picture.pictureId }),
      ...(picture.credit === null ? {} : { credit: picture.credit }),
      ...(attribution === null ? {} : { attribution }),
      drafted: true,
    });
    if (draft.source.kind === "file") ownPicture();
    else pictureFromLink();
    closeDraft();
  };
  const addWithout = () => {
    if (draft === null || full()) return;
    const title = draft.name.trim();
    if (title === "") return;
    dispatch({ type: "addItem", title, imageUrl: null, drafted: true });
    closeDraft();
  };
  // A guest's draft waits through the sign-in; one that leaves the page is
  // kept for the way back.
  const signInForDraft = () => {
    if (draft?.source.kind !== "link") return;
    keepDraftForSignIn({
      path: window.location.pathname,
      url: draft.source.url,
      name: draft.name,
      page: draft.page,
    });
    void signIn().then((outcome) => {
      if (outcome.kind !== "redirecting") forgetDraftForSignIn();
    });
  };

  const nextName = () => {
    setTyped("");
    setNote(null);
    field.current?.focus();
  };
  const addName = () => {
    if (name.length === 0 || full()) return;
    dispatch({ type: "addItem", title: name, imageUrl: null });
    nextName();
  };
  // A catalogue's picture stays at its address, as the phone keeps it; one
  // from the web is copied into the person's own pictures. The search stays
  // open, its tile ticked, so several can be chosen in a row.
  // `at` is its place in the answers, from 0. Tells whether a card went in.
  const addFound = (picture: FoundPicture, at: number, trigger: HTMLButtonElement): boolean => {
    if (full()) return false;
    if (picture.source !== "web") {
      addCatalogueFind(picture, at);
      setPicked((now) => new Set(now).add(picture.id));
      return true;
    }
    // A copy from the web lives in the person's own pictures: a guest has none,
    // so nothing goes to the backend and the answers say so (QA 19.11, D5).
    if (!signedIn) {
      // Safari does not focus buttons on a tap. Return to this exact result on dismissal.
      trigger.focus({ preventScroll: true });
      setWebTrigger(trigger);
      return false;
    }
    setNote(null);
    // On the card at once, as the answers showed it, the browser holding it
    // already; the copy is made meanwhile and takes its place when it is
    // ready (Danylo, 24.11: some came at once, some late and unseen).
    const shown = picture.thumbUrl ?? picture.imageUrl;
    dispatch({
      type: "addItem",
      title: picture.title,
      imageUrl: shown,
      key: picture.id,
      // The page it stands on goes out with the publication (CONTRACT, Picture attribution).
      ...(picture.attribution === null ? {} : { attribution: picture.attribution }),
    });
    setPicked((now) => new Set(now).add(picture.id));
    picturePicked(picture.source, at);
    // A picture too big to copy, or no picture where it lives, has the
    // smaller copy the answers showed (Danylo, 24.11: one shown in the
    // answers was refused as too big).
    const smaller =
      picture.thumbUrl !== null && picture.thumbUrl !== picture.imageUrl ? picture.thumbUrl : null;
    keep(picture.imageUrl)
      .catch((failure: unknown) => {
        const reason = failure instanceof PictureRefused ? failure.reason : "upload";
        if (smaller === null || !RETRY_SMALLER.includes(reason)) throw failure;
        return keep(smaller);
      })
      .then(
        (kept) => {
          carryPickedPicture(shown, kept.previewUrl);
          onPictureKept?.(picture.id, shown, kept);
        },
        () => setNote(fill(strings.new.pictureNotKept, { name: picture.title })),
      );
    return true;
  };
  // Enter in the field: the find marked, or the name where the box says so.
  // Before the answer to these words has come, the name leaves the field for
  // the next one and its card goes in when the answer does (useEnteredNames).
  const onEnter = () => {
    if (name === "") return;
    // Put away, the answers do not show what would be added: they come back first.
    if (!open) {
      setOpen(true);
      return;
    }
    const tile = markedTile === null ? null : document.getElementById(markedTile);
    if (markedFind !== undefined && found.status === "ready") {
      if (!(tile instanceof HTMLButtonElement)) return;
      if (signedIn || markedFind.source !== "web") rememberTile(markedFind, tile);
      if (addFound(markedFind, found.items.indexOf(markedFind), tile)) nextName();
      return;
    }
    if (!looking) {
      addName();
      return;
    }
    if (full()) return;
    enter(name, scope, web);
    nextName();
  };
  // Down and Up go through the finds that can be added and the name's own row,
  // round and round; Left and Right stay the words' own.
  // Show more goes to the end of the row, or gives its place to when more may
  // come: pressed from the keyboard, it hands the focus to the first new card,
  // and with none to the last one (Designer, 02.01.2027).
  const moreByKey = useRef<{ query: string; count: number } | null>(null);
  useEffect(() => {
    const asked = moreByKey.current;
    if (asked === null || (found.status === "ready" && found.more)) return;
    moreByKey.current = null;
    if (found.status !== "ready" || found.query !== asked.query) return;
    const box = searchBox.current;
    // Somebody who went on meanwhile is left where they are.
    const at = document.activeElement;
    if (box === null || (at !== null && at !== document.body && !at.matches(MORE_BUTTON))) return;
    const first = found.items[asked.count];
    const fresh = first === undefined ? null : document.getElementById(`${boxId}-${first.id}`);
    const offered = box.querySelector<HTMLElement>(`${MORE_BUTTON}:enabled`);
    const last = [...box.querySelectorAll<HTMLElement>(".cards__pick")].at(-1);
    (fresh ?? (first === undefined ? offered : null) ?? last)?.focus();
  }, [found, boxId]);
  const onArrow = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0 || name === "" || draft !== null) return;
    if (!open) return;
    event.preventDefault();
    const rows = [...free.map((item) => item.id), null];
    const at = mark === null ? (step === 1 ? -1 : 0) : rows.indexOf(mark.id);
    const id = rows[(at + step + rows.length) % rows.length] ?? null;
    setMarked({ for: markFor, id, byHand: true });
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (draft === null) {
      onEnter();
      return;
    }
    // Enter in the field with a link in it goes on to the draft's name.
    setOpen(true);
    searchBox.current?.querySelector<HTMLInputElement>(".draft__input--name")?.focus();
  };
  const lookEverywhere = () => {
    setScope("all");
    setEverywhere(name);
  };

  const onMore = (event: MouseEvent<HTMLButtonElement>) => {
    // A press of a key, which has no clicks to count.
    if (event.detail === 0 && found.status === "ready")
      moreByKey.current = { query: found.query, count: found.items.length };
    more();
  };
  const answers = found.status === "ready" && found.items.length > 0;
  // Over the answers only what they first came with: a line that comes later
  // would move them. Under the board their panel grows upward, and nothing
  // over them does; there nothing may come or go below them instead.
  const over = found.status !== "ready" ? null : underBoard ? found : found.first;
  const overNotices = over?.notices ?? [];
  const overSearchedAs = over?.searchedAs;
  const lateNotices =
    found.status === "ready" ? found.notices.filter((one) => !overNotices.includes(one)) : [];
  const lateSearchedAs =
    found.status === "ready" && found.searchedAs?.text !== overSearchedAs?.text
      ? found.searchedAs
      : undefined;
  // How the search stands, for the one line over a row of answers under the board.
  const standing =
    found.status !== "ready" ? null : found.unfinished !== undefined ? (
      <>
        <span className="cards__standing" role="status">
          {found.unfinished.limit === undefined
            ? strings.new.searchUnfinished
            : searchLimitText(found.unfinished.limit.retryAt)}
        </span>
        {found.unfinished.limit === undefined && (
          <button type="button" className="cards__again" onClick={retry}>
            {strings.new.tryAgain}
          </button>
        )}
      </>
    ) : found.filling && !looking ? (
      <span className="cards__standing" role="status">
        {strings.new.lookingFurther}
      </span>
    ) : null;
  // In the phone's sheet the other ways in are two whole rows under an empty
  // field, and give its answers the room once it is in use: an icon each
  // beside it then (Codex review 22.12, 6).
  const wayLook = typed !== "" || draft !== null ? "icon" : "row";
  const uploadText = uploading > 0 ? plural(strings.new.uploading, uploading) : strings.new.upload;
  const choose = () => choosePictures(uploadArea.current?.querySelector("button") ?? null);
  const noteLine = note !== null && (
    <p className="cards__note cards__note--warn" role="alert">
      {note}
    </p>
  );
  const uploadAction = (
    <div ref={uploadArea} className="cards__upload" title={strings.new.upload}>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label={strings.new.upload}
        onChange={onFiles}
      />
      {inSheet ? (
        <WayButton
          look={wayLook}
          icon="upload"
          title={uploadText}
          sub={strings.new.uploadSub}
          onClick={choose}
          disabled={uploading > 0}
        />
      ) : (
        <Button variant="tonal" icon="upload" onClick={choose} disabled={uploading > 0}>
          {uploadText}
        </Button>
      )}
      {!inSheet && noteLine}
    </div>
  );
  const pasteAction = (
    <PasteBox
      look={inSheet ? wayLook : "button"}
      items={items}
      room={room}
      category={category}
      dispatch={dispatch}
      find={find}
      findMany={findMany}
      link={signedIn ? link : undefined}
      house={house}
      loadQuota={loadQuota}
      onNote={setNote}
      onDone={(outcome) => {
        const more = worthSaying(outcome);
        setPasted(more ? outcome : null);
        return more;
      }}
    />
  );
  // What Enter does, said before it is pressed, and the name alone as a row of
  // its own. Over the answers in the phone's sheet, where they scroll under
  // the keyboard; elsewhere at their foot, which stays in sight.
  const enterRow = (
    <div className="cards__enter">
      <p
        className="cards__note cards__enter-line"
        // One line, whatever name is in it: a second would move the answers.
        title={markedFind?.title ?? (looking ? undefined : name)}
        role="status"
        // Moved by hand, the field's active row is read out already.
        aria-live={markedByHand ? "off" : "polite"}
      >
        {markedFind !== undefined
          ? fillNodes(strings.new.enterAdds, {
              what: (
                // Each part its own way: a Latin name and "لعبة · 2020" in one line.
                <>
                  <bdi>{markedFind.title}</bdi>
                  {markedLine !== "" && " · "}
                  <bdi>{markedLine}</bdi>
                </>
              ),
            })
          : looking
            ? furtherOnly
              ? strings.new.lookingFurther
              : strings.new.searching
            : fillNodes(strings.new.enterAddsText, { name: <bdi>{name}</bdi> })}
      </p>
      <button
        type="button"
        id={`${boxId}-name`}
        className="cards__result cards__result--name"
        aria-current={markedFind === undefined && !looking ? true : undefined}
        onClick={addName}
      >
        <Icon name="add" />
        <span className="cards__result-text">
          <span>{fillNodes(strings.new.addAsName, { name: <bdi>{name}</bdi> })}</span>
        </span>
      </button>
    </div>
  );
  // Names entered before their answers came, on their way to their cards.
  const enteredLine = entered.length > 0 && (
    <p className="cards__entered" role="status" data-tip-hold="">
      {entered.map((one) => (
        <bdi key={one.id} className="cards__pill">
          {one.name}
        </bdi>
      ))}
      <span>{strings.new.searching}</span>
    </p>
  );
  return (
    <>
      {!inSheet && uploadAction}

      <div
        ref={searchBox}
        className="cards__add"
        onKeyDown={(event) => {
          // From the field or a tile: the answers and the words go, the cursor
          // back to the empty field. An empty field lets Escape on (a sheet closes).
          if (event.target instanceof Element && event.target.closest(".cards__alternatives"))
            return;
          if (event.key === "Escape" && (showing || typed !== "" || draft !== null)) {
            event.preventDefault();
            event.stopPropagation();
            setTyped("");
            setDraft(null);
            setEverywhere(null);
            setOpen(false);
            field.current?.focus();
          }
        }}
      >
        <label className={inSheet ? "visually-hidden" : "editor__label"} htmlFor="card-input">
          {strings.new.addLabel}
        </label>
        <div className={inSheet ? `cards__entry cards__entry--${wayLook}` : "cards__entry"}>
          {/* A first empty list's field: the newcomer's third tip points here (ui/Tips). */}
          <form
            onSubmit={onSubmit}
            className="editor__field"
            onMouseDown={pressToType}
            // As a press on the words themselves does.
            onClick={(event) => {
              if (event.target === event.currentTarget) setOpen(true);
            }}
            // Its strip would lie over what Enter does, and in the phone's
            // sheet over the answers: it is for the field nobody is typing in.
            data-tip={items.length === 0 && !inSheet && !showing ? "add" : undefined}
          >
            <Icon name={linkTyped === null ? "search" : "link"} />
            <input
              ref={field}
              id="card-input"
              type="text"
              value={typed}
              // The pool's field cut the longer words short in every language (27.12.2026): a
              // screen reader still hears them, and the sheet says the link under the field.
              placeholder={strings.new.firstField}
              aria-description={inSheet ? undefined : strings.new.addPlaceholder}
              autoComplete="off"
              // A link is longer than any name.
              maxLength={linkTyped === null && !typed.includes("://") ? 80 : 2000}
              aria-expanded={showing}
              aria-autocomplete="list"
              aria-controls={showing && draft === null ? `${boxId}-found` : undefined}
              aria-activedescendant={
                showing && draft === null && markedByHand
                  ? (markedTile ?? `${boxId}-name`)
                  : undefined
              }
              onClick={() => setOpen(true)}
              onChange={(event) => {
                const value = event.target.value;
                // Words typed over a picture of one's own leave it.
                if (draft?.source.kind === "file") setDraft(null);
                const how = (event.nativeEvent as InputEvent).inputType;
                setNameFirst(how === "insertFromPaste" || how === "insertFromDrop");
                setTyped(value);
                setOpen(true);
              }}
              onKeyDown={(event) => {
                // An Enter that ends a composition chose a word, not a card;
                // Safari ends it first and tells by the key's code alone.
                if (event.nativeEvent.isComposing || event.keyCode === 229) {
                  if (event.key === "Enter") event.preventDefault();
                  return;
                }
                onArrow(event);
                if (event.key === "ArrowDown") setOpen(true);
              }}
            />
            {(typed !== "" || draft !== null) && (
              <ClearButton
                onClear={() => {
                  setTyped("");
                  setDraft(null);
                  field.current?.focus();
                }}
              />
            )}
          </form>
          {/* A picture's link goes in the same field: said under it while it waits for words (audit D12). */}
          {draft === null && (!inSheet || wayLook === "row") && (
            <p className="cards__note cards__link-hint">
              <Icon name="link" />
              <span>{strings.new.linkHint}</span>
            </p>
          )}
          {inSheet && (
            <div className="cards__alternatives">
              {uploadAction}
              {pasteAction}
            </div>
          )}
        </div>
        {inSheet && noteLine}
        {enteredLine}
        {showing && draft !== null && (
          <div className="cards__found cards__found--draft" data-tip-hold="">
            <DraftCard
              key={
                draft.source.kind === "link"
                  ? draft.source.url
                  : `file:${draft.source.file.name}:${draft.source.file.size}:${draft.source.file.lastModified}`
              }
              draft={draft}
              guest={!signedIn}
              focusName={nameFirst}
              onName={(value) => setDraft({ ...draft, name: value })}
              onPage={(value) => setDraft({ ...draft, page: value })}
              onAdd={addDraft}
              onAddWithout={addWithout}
              onSignIn={signInForDraft}
              onUpload={() => picker.current?.click()}
              onRetry={() =>
                setDraft({ ...draft, picture: { status: "checking" }, attempt: draft.attempt + 1 })
              }
            />
          </div>
        )}
        {showing && draft === null && (
          <div
            id={`${boxId}-found`}
            className="cards__found"
            role="group"
            aria-label={strings.new.suggestions}
            // A newcomer's tip waits: its strip would lie over what Enter does (ui/Tips).
            data-tip-hold=""
          >
            {inSheet && enterRow}
            <div className="cards__scopes" role="group" aria-label={strings.new.whereToLook}>
              {scopesFrom(own).map((one) => (
                <Chip
                  key={one}
                  selected={scope === one}
                  onClick={() => {
                    setScope(one);
                    setEverywhere(null);
                  }}
                >
                  {scopeName(one)}
                </Chip>
              ))}
            </div>
            {/* A busy catalogue is waited for, quietly: the same words go again by themselves. */}
            {found.status === "waiting" && (
              <p className="cards__note" role="status">
                {waitingText(found.until)}
              </p>
            )}
            {found.status === "failed" && (
              <div className="cards__empty">
                {found.limit === undefined ? (
                  <>
                    {found.busy === undefined ? (
                      <p className="cards__note">{strings.new.catalogueDown}</p>
                    ) : (
                      <p className="cards__note" role="status">
                        {busyText(found.busy.retryAt)}
                      </p>
                    )}
                    <Button variant="outlined" onClick={retry}>
                      {strings.new.tryAgain}
                    </Button>
                  </>
                ) : (
                  <p className="cards__note" role="status">
                    {searchLimitText(found.limit.retryAt)}
                  </p>
                )}
              </div>
            )}
            {overNotices.map((notice) => (
              <FoundNotice key={notice} text={noticeText(notice)} />
            ))}
            {found.status === "ready" &&
              found.items.length === 0 &&
              !found.filling &&
              found.unfinished === undefined && (
                <div className="cards__empty">
                  <p className="cards__note">
                    {scope === "all"
                      ? strings.new.nothingFound
                      : fill(strings.new.nothingIn, { scope: scopeName(scope) })}
                  </p>
                </div>
              )}
            {found.status === "ready" &&
              !web &&
              (scope === "food" ||
                (found.items.length === 0 && !found.filling && found.unfinished === undefined)) && (
                <Button variant="outlined" onClick={lookEverywhere}>
                  {strings.new.lookEverywhere}
                </Button>
              )}
            {found.status === "ready" && found.items.length > 0 && (
              <>
                {overSearchedAs !== undefined && (
                  <FoundNotice
                    text={fill(strings.new.searchedAs, { text: overSearchedAs.text })}
                    status
                  />
                )}
                <FoundSources items={found.items} oneLine={underBoard}>
                  {underBoard && standing}
                </FoundSources>
                <div className="cards__picks">
                  {found.items.map((picture, at) => (
                    <PictureTile
                      key={picture.id}
                      id={tileId(picture.id)}
                      marked={picture.id === markedId}
                      onBroken={() => setBroken((now) => new Set(now).add(picture.id))}
                      found={picture}
                      added={
                        onList.has(picture.id) ? (picked.has(picture.id) ? "now" : "before") : null
                      }
                      busy={false}
                      opensDialog={!signedIn && picture.source === "web"}
                      onPick={(trigger) => void addFound(picture, at, trigger)}
                    />
                  ))}
                  {underBoard && found.next !== null && (
                    <div className="cards__next">
                      {found.moreLimit !== undefined && (
                        <p role="status">{moreLimitText(found.moreLimit.retryAt)}</p>
                      )}
                      <button
                        type="button"
                        className={found.moreLimit === undefined ? undefined : "visually-hidden"}
                        onClick={onMore}
                        disabled={found.more || found.moreLimit !== undefined}
                      >
                        {strings.feed.more}
                      </button>
                    </div>
                  )}
                </div>
                {lateNotices.map((notice) => (
                  <FoundNotice key={notice} text={noticeText(notice)} status />
                ))}
                {lateSearchedAs !== undefined && (
                  <FoundNotice
                    text={fill(strings.new.searchedAs, { text: lateSearchedAs.text })}
                    status
                  />
                )}
                {!underBoard && found.next !== null && (
                  <div className="cards__more">
                    {/* A next page refused, the searches used up: the time it comes, then More again (audit BU11). */}
                    {found.moreLimit !== undefined && (
                      <p className="cards__note" role="status">
                        {moreLimitText(found.moreLimit.retryAt)}
                      </p>
                    )}
                    <Button onClick={onMore} disabled={found.more || found.moreLimit !== undefined}>
                      {strings.feed.more}
                    </Button>
                  </div>
                )}
              </>
            )}
            {found.status === "ready" && found.filling && !looking && !(underBoard && answers) && (
              <p className="cards__note" role="status">
                {strings.new.lookingFurther}
              </p>
            )}
            {/* The whole search failed after the quick answer: no "nothing found" (audit BU06). */}
            {found.status === "ready" &&
              found.unfinished !== undefined &&
              !(underBoard && answers) && (
                <div className="cards__empty">
                  {found.unfinished.limit === undefined ? (
                    <>
                      <p className="cards__note" role="status">
                        {strings.new.searchUnfinished}
                      </p>
                      <Button variant="outlined" onClick={retry}>
                        {strings.new.tryAgain}
                      </Button>
                    </>
                  ) : (
                    <p className="cards__note" role="status">
                      {searchLimitText(found.unfinished.limit.retryAt)}
                    </p>
                  )}
                </div>
              )}
            {!inSheet && enterRow}
          </div>
        )}
      </div>

      {webTrigger !== null && (
        <WebPictureSignIn
          trigger={webTrigger}
          onClose={() => setWebTrigger(null)}
          onSignIn={() => {
            setWebTrigger(null);
            void signIn();
          }}
        />
      )}
      {uploadSignIn}
      {!inSheet && pasteAction}
      {pasted !== null && (
        <PasteNote
          outcome={pasted}
          onSignIn={
            !signedIn && pasted.missing.some((one) => one.reason === "signIn")
              ? () => void signIn()
              : null
          }
          onClose={() => setPasted(null)}
        />
      )}
    </>
  );
}

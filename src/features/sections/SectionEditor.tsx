import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Link, useBlocker, useNavigate, type Blocker } from "react-router";
import type { SectionChanges, SectionDraft } from "../../api/admin";
import { errorOf } from "../../api/errors";
import { useSession } from "../../app/session";
import type { SectionProposal, SectionStats } from "../../api/sections";
import { sameFocus, type CoverFocus } from "../../lib/coverFocus";
import { CENTRED } from "../../lib/framing";
import { directionOf, LOCALE_NAMES, LOCALES } from "../../lib/locale";
import { dataUrlOf, wholeOf } from "../../lib/pictures";
import type { KeyValueStore } from "../../lib/storage";
import { useWidthClass } from "../../lib/useWidthClass";
import { formatLocale, fill, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { CoverAdjust } from "../../ui/CoverAdjust";
import { SECTION_PREVIEWS } from "../../ui/focusPreviews";
import { Icon } from "../../ui/Icon";
import { useModal } from "../../ui/useModal";
import { editorDeps, type EditorDeps } from "./editorDeps";
import { IconGrid } from "./IconGrid";
import {
  OTHER,
  sectionOf,
  sectionPath,
  servedPicture,
  type Section,
  type SectionIcon,
} from "./model";
import { PictureField, placedFocusOf, tooSmallText, type PictureValue } from "./PictureField";
import {
  changesOf,
  fileUnderChoices,
  forgetProposal,
  graphemeCount,
  isSectionName,
  keepProposal,
  NAME_CHECK_MS,
  PENDING_MAX,
  PROPOSALS_PER_DAY,
  readKeptProposal,
  SECTION_NAME_MAX,
  SEND_WITHIN_MS,
  tidySectionName,
  translationsOf,
  troubleOf,
  wordsOf,
  type SectionWords,
  type Trouble,
} from "./proposal";
import "./proposal.css";

interface Common {
  onDone: (section: SectionStats) => void;
  onClose: () => void;
  deps?: EditorDeps;
}

/** The three uses of one form: somebody's proposal, the owner's new section, the owner's edit. */
export type SectionEditorProps = Common &
  (
    | {
        mode: "propose";
        send: (proposal: SectionProposal) => Promise<SectionStats>;
        /** Every section the person sees, for "File my lists under". */
        sections: readonly Section[];
        fileUnder?: string;
        /** The name to start with: a topic the Publish window turns into a section. */
        name?: string;
        /** How many of the person's proposals already wait. */
        waiting?: number;
        onTooMany: () => void;
      }
    | { mode: "create"; send: (draft: SectionDraft) => Promise<SectionStats> }
    | {
        mode: "edit";
        section: SectionStats;
        send: (changes: SectionChanges) => Promise<SectionStats>;
      }
  );

/** What the backend or the live check said of a name, and of which one. */
type Verdict = { name: string } & (
  { kind: "free" } | { kind: "taken"; id: string | null } | { kind: "bad" }
);

/**
 * A name the send was refused for, under the field it is about: the main
 * name, or the translations, these languages or, named by none, all of them.
 */
type Refused = { field: "name" } | { field: "names"; locales: readonly string[] };

/** A send that has not finished within the time given: the failure bar's, with Try again. */
class TooSlow extends Error {}

interface Start extends SectionWords {
  fileUnder: string;
  picture: PictureValue | null;
  /** Where the kept picture is looked at; an edit's only. */
  focus?: CoverFocus | null;
}

/** Where the form starts: the section as it is, a proposal kept from a failed try, or nothing. */
function startOf(props: SectionEditorProps, keep: KeyValueStore, owner: string | null): Start {
  if (props.mode === "edit") {
    const look = sectionOf(props.section);
    return {
      ...wordsOf(props.section, look),
      fileUnder: OTHER,
      picture: look.picture === null ? null : { kind: "kept", url: look.picture },
      focus: look.pictureFocus,
    };
  }
  const fileUnder = props.mode === "propose" ? (props.fileUnder ?? OTHER) : OTHER;
  const kept = props.mode === "propose" ? readKeptProposal(keep, owner) : null;
  const given = props.mode === "propose" ? props.name : undefined;
  if (kept === null)
    return { name: given ?? "", names: {}, icon: "category", fileUnder, picture: null };
  return {
    name: given ?? kept.name,
    names: {},
    icon: kept.icon,
    fileUnder: kept.fileUnder,
    picture:
      kept.picture === null
        ? null
        : {
            kind: "framed",
            url: kept.picture,
            name: "",
            size: null,
            framing: kept.framing,
            remote: false,
          },
  };
}

/** What the bar above the actions says: what to change, or when a ban ends. */
function barText(trouble: Trouble, mode: SectionEditorProps["mode"]): string {
  switch (trouble.kind) {
    case "banned":
      return trouble.until === null
        ? strings.propose.banned
        : fill(strings.propose.bannedUntil, {
            date: new Intl.DateTimeFormat(formatLocale(), { dateStyle: "long" }).format(
              trouble.until,
            ),
          });
    case "tooManyToday":
      return fill(strings.propose.tooManyToday, { max: PROPOSALS_PER_DAY });
    case "badFileUnder":
      return strings.propose.badFileUnder;
    case "badIcon":
      return strings.propose.badIcon;
    case "badFocus":
      return strings.propose.badFocus;
    default:
      return mode === "propose" ? strings.propose.failed : strings.admin.saveFailed;
  }
}

/**
 * Leaving the page while a proposal is open, by Back or by a link in it such
 * as Open it under a taken name, waits for the same question as closing it.
 * Only a proposal has it: an admin's pane guards its own page, and a router
 * keeps one guard at a time. A reload, or a Back that leaves the site's
 * first page in the tab, is the browser's to ask about, so it is asked to.
 */
function LeaveGuard({ when, onBlocked }: { when: boolean; onBlocked: (blocker: Blocker) => void }) {
  const blocker = useBlocker(when);
  useEffect(() => {
    if (blocker.state === "blocked") onBlocked(blocker);
  }, [blocker, onBlocked]);
  useEffect(() => {
    if (!when) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [when]);
  return null;
}

/**
 * Propose a section (docs/design-spec-admin.md, 2), and the owner's New
 * section and Edit made of the same parts (3.4, 3.5). A dialog from 600 px,
 * the whole screen below; the edit is a side sheet. The name is asked about
 * as it is typed; a refusal is said where it belongs; a try that fails keeps
 * everything, in this tab even across a reload. Closing with something typed
 * or chosen asks first, in the row of actions.
 */
export function SectionEditor(props: SectionEditorProps) {
  const { mode, onDone, onClose, deps = editorDeps } = props;
  const id = useId();
  const box = useRef<HTMLFormElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const compact = useWidthClass() === "compact";
  const { account } = useSession();
  // A proposal kept from a failed try is the account's that made it.
  const owner = account?.kind === "signedIn" ? account.uid : null;
  const [start] = useState(() => startOf(props, deps.keep, owner));
  const [name, setName] = useState(start.name);
  const [names, setNames] = useState(start.names);
  const [icon, setIcon] = useState<SectionIcon>(start.icon);
  const [fileUnder, setFileUnder] = useState(start.fileUnder);
  const [picture, setPicture] = useState<PictureValue | null>(start.picture);
  // A new picture starts in the middle, as the backend has it.
  const [focus, setFocus] = useState<CoverFocus | null>(start.focus ?? null);
  const [adjusting, setAdjusting] = useState(false);
  const [pictureTrouble, setPictureTrouble] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  // A refusal holds only for what was sent: any field changed, the form may be sent again.
  const [refusal, setRefusal] = useState<{ refused: Refused; sent: readonly unknown[] } | null>(
    null,
  );
  const [sending, setSending] = useState(false);
  // Which send is the one waited for: one given up on that answers late is no longer heard, unless it saved.
  const attempt = useRef(0);
  // The bar above the actions: a failure worth another try, or a refusal that is not.
  const [bar, setBar] = useState<Extract<
    Trouble,
    { kind: "failed" | "banned" | "tooManyToday" | "badFileUnder" | "badIcon" | "badFocus" }
  > | null>(null);
  const [asking, setAsking] = useState(false);
  // A way out of the page held back until the question is answered.
  const [leaving, setLeaving] = useState<Blocker | null>(null);
  // An admin's form has no guard of its own (its pane keeps the page's), so
  // Open it on a name already taken asks first and goes on Discard.
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const navigate = useNavigate();
  // Where the focus was when the question came, to go back to after Keep editing.
  const askedFrom = useRef<HTMLElement | null>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  // A failed send hands the focus to what can be done about it.
  const refocus = useRef(false);

  const tidy = tidySectionName(name);
  // An edit's own name, and its own id in a clash, are no clash.
  const ownId = mode === "edit" ? props.section.id : null;
  const ownName = mode === "edit" ? tidySectionName(start.name) : null;
  const words: SectionWords = { name, names, icon };
  const changes = mode === "edit" ? changesOf(start, words) : {};
  const newPicture = picture?.kind === "framed";
  const refocused =
    mode === "edit" && picture?.kind === "kept" && !sameFocus(focus, start.focus ?? null);
  const pictureReady = picture === null || picture.kind === "kept" || picture.size !== null;
  const typed: readonly unknown[] = [name, names, icon, fileUnder, picture, focus];
  const refused =
    refusal !== null && refusal.sent.every((value, n) => Object.is(value, typed[n]))
      ? refusal.refused
      : null;
  const nameTrouble: Verdict | null =
    refused?.field === "name"
      ? { name: tidy, kind: "bad" }
      : verdict !== null && verdict.name === tidy && verdict.kind !== "free"
        ? verdict
        : null;
  // A translation the backend's rule refuses is said at once and not sent.
  const badLocales = LOCALES.filter((locale) => {
    const text = tidySectionName(names[locale] ?? "");
    return text !== "" && !isSectionName(text);
  });
  // A name already refused, or one the backend's rule refuses, is not sent:
  // it would only upload the picture to be refused again.
  const ready =
    (isSectionName(tidy) || (tidy !== "" && tidy === ownName)) &&
    nameTrouble === null &&
    refused === null &&
    badLocales.length === 0 &&
    pictureReady &&
    (mode === "propose"
      ? newPicture
      : mode === "edit"
        ? Object.keys(changes).length > 0 || newPicture || refocused
        : true);
  const edited =
    mode === "edit"
      ? Object.keys(changes).length > 0 || newPicture || refocused
      : picture !== null || tidy !== "" || Object.keys(translationsOf(names)).length > 0;

  // Once typing stops, whether the name is free; a section's own name is not
  // asked about, and one the backend's rule refuses is said without asking.
  useEffect(() => {
    const asked = tidySectionName(name);
    if (asked === "" || asked === ownName) return;
    let current = true;
    const timer = setTimeout(() => {
      if (!isSectionName(asked)) {
        setVerdict({ name: asked, kind: "bad" });
        return;
      }
      deps.check(asked).then(
        (answer) => {
          if (!current) return;
          if (answer.free || (ownId !== null && answer.id === ownId)) {
            setVerdict({ name: asked, kind: "free" });
          } else if (answer.code === "BAD_NAME") {
            setVerdict({ name: asked, kind: "bad" });
          } else {
            setVerdict({ name: asked, kind: "taken", id: answer.id ?? null });
          }
        },
        // A check that did not come is no answer: the send will say.
        () => undefined,
      );
    }, NAME_CHECK_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [name, deps, ownId, ownName]);

  const ask = () => {
    askedFrom.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAsking(true);
  };
  const stopAsking = () => {
    setAsking(false);
    leaving?.reset?.();
    setLeaving(null);
    setLeaveTo(null);
  };
  const close = () => {
    if (sending) return;
    if (asking) stopAsking();
    else if (edited) ask();
    else onClose();
  };
  useModal(box, close);

  const onLeave = useCallback((blocker: Blocker) => {
    askedFrom.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setLeaving(blocker);
    setAsking(true);
  }, []);

  // The question takes the focus, so it is heard; Keep editing gives it back.
  const wasAsking = useRef(false);
  useEffect(() => {
    if (asking) keepEditing.current?.focus();
    else if (wasAsking.current) {
      const back = askedFrom.current;
      if (back !== null && back.isConnected && box.current?.contains(back)) back.focus();
      else box.current?.querySelector<HTMLElement>(".section-editor__actions button")?.focus();
    }
    wasAsking.current = asking;
  }, [asking]);

  useEffect(() => {
    if (!refocus.current || sending) return;
    refocus.current = false;
    const form = box.current;
    if (form === null || (document.activeElement !== form && form.contains(document.activeElement)))
      return;
    form
      .querySelector<HTMLElement>(
        ".section-editor__failed button, [aria-invalid='true'], .section-editor__send",
      )
      ?.focus();
  }, [sending]);

  const discard = () => {
    if (mode === "propose") forgetProposal(deps.keep);
    if (leaving !== null) {
      leaving.proceed?.();
      return;
    }
    onClose();
    if (leaveTo !== null) void navigate(leaveTo);
  };

  /** A proposal that did not go waits in the tab: its words now, its picture once it is text. */
  const keep = (bytes: Blob | null) => {
    if (mode !== "propose") return;
    const framing = picture?.kind === "framed" ? picture.framing : CENTRED;
    const kept = { owner, name: tidy, icon, fileUnder, framing };
    keepProposal(deps.keep, { ...kept, picture: null });
    if (bytes === null) return;
    dataUrlOf(bytes).then(
      (url) => keepProposal(deps.keep, { ...kept, picture: url }),
      () => undefined,
    );
  };

  const refusePicture = (trouble: Trouble) => {
    // The backend measured what went up; the person knows the picture they chose.
    const size = picture?.kind === "framed" ? picture.size : null;
    setPicture(null);
    setPictureTrouble(
      trouble.kind === "tooSmall"
        ? tooSmallText(size ?? { width: 0, height: 0 })
        : strings.propose.notImage,
    );
  };

  /**
   * The field a BAD_NAME is about, as the backend names it in `detail`
   * (Proxy #151). Without one, from an older backend: the main name when it
   * alone was sent or breaks the rule, else the translations.
   */
  const refusalOf = (field: string | undefined): Refused => {
    if (field === "name") return { field: "name" };
    if (field?.startsWith("names.") === true) return { field: "names", locales: [field.slice(6)] };
    if (field === "names") return { field: "names", locales: [] };
    const sent: Record<string, string> =
      mode === "create" ? translationsOf(names) : mode === "edit" ? (changes.names ?? {}) : {};
    const translated = Object.values(sent).some((text) => text !== "");
    const nameSent = mode !== "edit" || changes.name !== undefined;
    if (!translated || (nameSent && !isSectionName(tidy))) return { field: "name" };
    return { field: "names", locales: [] };
  };

  const fail = (trouble: Trouble, bytes: Blob | null) => {
    switch (trouble.kind) {
      case "nameTaken":
        setVerdict({ name: tidy, kind: "taken", id: trouble.id });
        return;
      case "badName":
        setRefusal({ refused: refusalOf(trouble.field), sent: typed });
        return;
      case "tooSmall":
      case "notImage":
        refusePicture(trouble);
        return;
      case "tooMany":
        keep(bytes);
        if (props.mode === "propose") props.onTooMany();
        return;
      case "banned":
      case "tooManyToday":
      case "badFileUnder":
      case "badIcon":
      case "badFocus":
        setBar(trouble);
        return;
      case "failed":
        keep(bytes);
        setBar(trouble);
    }
  };

  /** placed: where a new picture is looked at, as it was placed in the frame (Proxy #268). */
  const sendNow = (pictureId: string | null, placed: CoverFocus | null): Promise<SectionStats> => {
    switch (props.mode) {
      case "propose":
        return props.send({
          name: tidy,
          icon,
          pictureId: pictureId ?? "",
          fileUnder,
          ...(placed !== null ? { pictureFocus: placed } : {}),
        });
      case "create": {
        const translated = translationsOf(names);
        return props.send({
          name: tidy,
          icon,
          ...(Object.keys(translated).length > 0 ? { names: translated } : {}),
          ...(pictureId === null ? {} : { pictureId }),
          ...(pictureId !== null && placed !== null ? { pictureFocus: placed } : {}),
        });
      }
      case "edit":
        return props.send({
          ...changes,
          ...(pictureId === null ? {} : { pictureId }),
          ...(pictureId !== null && placed !== null ? { pictureFocus: placed } : {}),
          ...(refocused && pictureId === null ? { pictureFocus: focus } : {}),
        });
    }
  };

  const submit = async () => {
    if (!ready || sending) return;
    // The button pressed is about to be disabled, and the fields inert: the
    // focus waits on the dialog itself rather than fall to the page.
    if (box.current?.contains(document.activeElement)) box.current.focus();
    setSending(true);
    setBar(null);
    setAsking(false);
    const mine = ++attempt.current;
    const heard = () => attempt.current === mine;
    // A send that hangs, a token or an upload that never answers among them,
    // is given up on and said, with Try again (Content's report of
    // 15.11.2026: the first try hung without a word). One that saves after
    // all still closes the form: the section is there.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooSlow = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new TooSlow()), deps.sendWithin ?? SEND_WITHIN_MS);
    });
    let bytes: Blob | null = null;
    try {
      await Promise.race([work(), tooSlow]);
    } catch (reason: unknown) {
      if (!heard()) return;
      attempt.current++;
      setSending(false);
      fail(reason instanceof TooSlow ? { kind: "failed" } : troubleOf(errorOf(reason)), bytes);
      refocus.current = true;
    } finally {
      clearTimeout(timer);
    }

    async function work(): Promise<void> {
      let pictureId: string | null = null;
      let placed: CoverFocus | null = null;
      if (picture?.kind === "framed" && picture.size !== null) {
        try {
          const drawn = image.current;
          if (drawn === null) throw new Error("no picture");
          // Any shape goes (Proxy #268, a proposal's too since #269): the whole
          // picture, looked at where it was placed.
          placed = placedFocusOf(picture.framing, picture.size);
          bytes = await deps.crop(drawn, wholeOf(picture.size));
        } catch {
          // A picture the page may not draw cannot be anybody's tile.
          if (!heard()) return;
          setSending(false);
          refusePicture({ kind: "notImage" });
          refocus.current = true;
          return;
        }
        if (mode === "propose" && deps.room !== undefined) {
          // Asked before the upload, so a refusal costs none. A failed ask
          // is no answer: the backend still refuses on the send. A ban is
          // one, though: the send would only be refused after the upload.
          const refusal = await deps.room().then(
            (room) => room.refusal,
            (reason: unknown) => {
              if (errorOf(reason).kind === "banned") throw reason;
              return null;
            },
          );
          if (!heard()) return;
          if (refusal !== null) {
            setSending(false);
            fail(
              refusal === "TOO_MANY_PENDING" ? { kind: "tooMany" } : { kind: "tooManyToday" },
              bytes,
            );
            refocus.current = true;
            return;
          }
        }
        pictureId = (await deps.upload(bytes)).pictureId;
      }
      if (!heard()) return;
      const saved = await sendNow(pictureId, placed);
      if (mode === "propose") forgetProposal(deps.keep);
      attempt.current++;
      onDone(saved);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit();
  };

  const title =
    mode === "propose"
      ? strings.propose.title
      : mode === "create"
        ? strings.admin.newSection
        : strings.admin.editSection;
  const action =
    mode === "propose"
      ? strings.propose.propose
      : mode === "create"
        ? strings.admin.create
        : strings.admin.save;
  const layout = mode === "edit" ? "side" : "dialog";
  const intro = mode === "propose" ? strings.propose.intro : null;
  const builtIn = mode === "edit" && sectionOf(props.section).builtIn;

  const sendButton = (
    <Button
      variant={compact ? "text" : "filled"}
      type="submit"
      disabled={!ready || sending}
      className="section-editor__send"
    >
      {sending && <span className="spinner" aria-hidden="true" />}
      {action}
    </Button>
  );

  const pictureField = (
    <PictureField
      value={picture}
      onChange={setPicture}
      trouble={pictureTrouble}
      onTrouble={setPictureTrouble}
      name={tidy}
      icon={icon}
      image={image}
      editing={mode === "edit"}
      focus={focus}
    />
  );

  const nameField = (
    <div className="section-editor__field">
      <div className={nameTrouble === null ? "outlined" : "outlined outlined--error"}>
        <label className="outlined__label" htmlFor={`${id}-name`}>
          {strings.propose.name}
        </label>
        <input
          id={`${id}-name`}
          className="outlined__input"
          type="text"
          value={name}
          maxLength={SECTION_NAME_MAX}
          placeholder={strings.propose.namePlaceholder}
          autoComplete="off"
          aria-invalid={nameTrouble !== null}
          aria-describedby={nameTrouble === null ? undefined : `${id}-name-trouble`}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => setName(tidySectionName(name))}
        />
      </div>
      <div className="section-editor__under">
        {nameTrouble !== null && (
          <p id={`${id}-name-trouble`} className="section-editor__error" role="alert">
            {nameTrouble.kind === "bad"
              ? strings.propose.badName
              : fill(strings.propose.nameTaken, { name: nameTrouble.name })}
            {nameTrouble.kind === "taken" && nameTrouble.id !== null && (
              <>
                {" "}
                <Link
                  to={sectionPath(nameTrouble.id)}
                  onClick={(event) => {
                    if (mode === "propose" || !edited) return;
                    event.preventDefault();
                    setLeaveTo(sectionPath(nameTrouble.id ?? ""));
                    ask();
                  }}
                >
                  {strings.propose.openIt}
                </Link>
              </>
            )}
          </p>
        )}
        <span
          className={
            graphemeCount(name) >= SECTION_NAME_MAX
              ? "section-editor__counter section-editor__counter--full"
              : "section-editor__counter"
          }
          aria-hidden="true"
        >
          {fill(strings.settings.nameCounter, { n: graphemeCount(name), max: SECTION_NAME_MAX })}
        </span>
      </div>
    </div>
  );

  const iconField = (
    <div className="section-editor__field">
      <p id={`${id}-icon`} className="section-editor__label">
        {strings.propose.icon}
      </p>
      <IconGrid value={icon} onChange={setIcon} labelledBy={`${id}-icon`} />
    </div>
  );

  // Each refusal under the translation it is about; one the backend named no language for, under them all.
  const refusedLocales = refused?.field === "names" ? refused.locales : [];
  const translationsField = (
    <fieldset className="section-editor__field translations">
      <legend className="section-editor__label">{strings.admin.translations}</legend>
      <p className="section-editor__help">{strings.admin.translationsHelp}</p>
      {refused?.field === "names" && refusedLocales.length === 0 && (
        <p className="section-editor__error" role="alert">
          {strings.admin.translationsRefused}
        </p>
      )}
      <div className="translations__grid">
        {LOCALES.map((locale) => {
          const bad = badLocales.includes(locale) || refusedLocales.includes(locale);
          return (
            <div key={locale} className="translations__cell">
              <label className="translations__field">
                <span className="translations__language">{LOCALE_NAMES[locale]}</span>
                <input
                  lang={locale}
                  dir={directionOf(locale)}
                  maxLength={SECTION_NAME_MAX}
                  value={names[locale] ?? ""}
                  placeholder={tidy}
                  aria-invalid={bad}
                  aria-describedby={bad ? `${id}-names-${locale}` : undefined}
                  onChange={(event) => setNames({ ...names, [locale]: event.target.value })}
                />
              </label>
              {bad && (
                <p id={`${id}-names-${locale}`} className="section-editor__error" role="alert">
                  {fill(strings.admin.badTranslation, { max: SECTION_NAME_MAX })}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );

  let fields: ReactNode;
  if (props.mode === "propose") {
    const choices = fileUnderChoices(props.sections);
    const filed = choices.some((one) => one.id === fileUnder) ? fileUnder : OTHER;
    const waiting = props.waiting ?? 0;
    fields = (
      <>
        {pictureField}
        {nameField}
        {iconField}
        <div className="section-editor__field">
          <label className="outlined outlined--select">
            <span className="outlined__label">{strings.propose.fileUnder}</span>
            <select
              className="outlined__input"
              value={filed}
              aria-describedby={`${id}-file-help`}
              onChange={(event) => setFileUnder(event.target.value)}
            >
              {choices.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
            <Icon name="expand_more" className="outlined__chevron" />
          </label>
          <p id={`${id}-file-help`} className="section-editor__help">
            {strings.propose.fileUnderHelp}
          </p>
        </div>
        {waiting > 0 && (
          <p className="section-editor__waiting">
            {fill(strings.propose.waitingCount, { n: waiting, max: PENDING_MAX })}
          </p>
        )}
      </>
    );
  } else if (props.mode === "create") {
    fields = (
      <>
        {pictureField}
        {nameField}
        {iconField}
        {translationsField}
      </>
    );
  } else {
    fields = (
      <>
        {nameField}
        {translationsField}
        {iconField}
        <div className="section-editor__field">
          <p className="section-editor__label">{strings.admin.picture}</p>
          {pictureField}
          {mode === "edit" && picture?.kind === "kept" && (
            <Button icon="zoom_in" onClick={() => setAdjusting(true)}>
              {strings.cover.adjustPosition}
            </Button>
          )}
          {adjusting && picture?.kind === "kept" && (
            <CoverAdjust
              src={servedPicture(picture.url, 1600)}
              focus={focus}
              previews={SECTION_PREVIEWS}
              onCancel={() => setAdjusting(false)}
              onDone={(placed) => {
                setFocus(placed);
                setAdjusting(false);
              }}
            />
          )}
          {builtIn && <p className="section-editor__help">{strings.admin.builtInArt}</p>}
        </div>
      </>
    );
  }

  const failure =
    bar === null ? null : (
      <div className="section-editor__failed" role="alert">
        <p>{barText(bar, mode)}</p>
        {bar.kind === "failed" && (
          <Button onClick={() => void submit()}>{strings.sections.tryAgain}</Button>
        )}
      </div>
    );

  const askRow = (
    // Keyed apart from the row it replaces: React would otherwise hand
    // Keep editing's button over to the send button mid-click, and the
    // browser would send the form the person just said was not done.
    <div
      key="ask"
      className="section-editor__actions section-editor__ask"
      role="group"
      aria-labelledby={`${id}-ask`}
    >
      <p id={`${id}-ask`} className="section-editor__ask-text">
        {mode === "propose" ? strings.propose.discardAsk : strings.admin.discardChanges}
      </p>
      <button ref={keepEditing} type="button" className="btn btn--text" onClick={stopAsking}>
        <span>{strings.propose.keepEditing}</span>
      </button>
      <Button variant="danger" onClick={discard}>
        {strings.propose.discard}
      </Button>
    </div>
  );

  return createPortal(
    <div className={`scrim section-editor__scrim section-editor__scrim--${layout}`} onClick={close}>
      <form
        ref={box}
        className={`section-editor section-editor--${compact ? "full" : layout}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-busy={sending}
        tabIndex={-1}
        noValidate
        onClick={(event) => event.stopPropagation()}
        onSubmit={onSubmit}
      >
        {/* Divs, not header and footer: in a dialog those would be a second banner and contentinfo. */}
        {compact ? (
          <div className="section-editor__bar">
            <button
              type="button"
              className="section-editor__close"
              aria-label={strings.propose.close}
              disabled={sending}
              onClick={close}
            >
              <Icon name="close" />
            </button>
            <h2 id={`${id}-title`} className="section-editor__bar-title">
              {title}
            </h2>
            {sendButton}
          </div>
        ) : (
          <div className="section-editor__head">
            <h2 id={`${id}-title`} className="dialog__title">
              {title}
            </h2>
            {intro !== null && <p className="section-editor__intro">{intro}</p>}
          </div>
        )}
        <div className="section-editor__body" inert={sending}>
          {compact && intro !== null && <p className="section-editor__intro">{intro}</p>}
          {fields}
        </div>
        {(!compact || asking || failure !== null) && (
          <div className="section-editor__foot">
            {failure}
            {asking ? (
              askRow
            ) : compact ? null : (
              <div key="actions" className="section-editor__actions">
                <Button onClick={close} disabled={sending}>
                  {strings.admin.cancel}
                </Button>
                {sendButton}
              </div>
            )}
          </div>
        )}
        <p className="visually-hidden" aria-live="polite">
          {sending ? strings.propose.sending : ""}
        </p>
        {mode === "propose" && <LeaveGuard when={edited && !sending} onBlocked={onLeave} />}
      </form>
    </div>,
    document.body,
  );
}

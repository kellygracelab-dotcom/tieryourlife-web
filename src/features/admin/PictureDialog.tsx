import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import type { FoundPicture } from "../../api/pictures";
import { CENTRE, defaultFocusOf, frameOf, sameFocus, type CoverFocus } from "../../lib/coverFocus";
import { tooSmallText } from "../sections/PictureField";
import type { PixelRect, Size } from "../../lib/framing";
import { tooSmallForSection, wholeOf } from "../../lib/pictures";
import { useWidthClass } from "../../lib/useWidthClass";
import { fill, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { FocusedPicture } from "../../ui/FocusedPicture";
import { Icon } from "../../ui/Icon";
import { MediaImage } from "../../ui/MediaImage";
import { useModal } from "../../ui/useModal";
import { servedPicture } from "../sections/model";

const words = () => strings.admin.community;

/** Every place a section's or a topic's picture shows, cut from the one picture by its focus. */
export interface Place {
  label: () => string;
  /** Width over height. */
  aspect: number;
  /** How wide the preview is drawn, px. */
  width: number;
}

/** A section: its Community tile on a phone and a computer, its page's header wide and on a phone. */
export const SECTION_PLACES: readonly Place[] = [
  { label: () => words().tilePhone, aspect: 16 / 10, width: 150 },
  { label: () => words().tileComputer, aspect: 16 / 10, width: 110 },
  { label: () => words().headerWide, aspect: 5, width: 352 },
  { label: () => words().headerPhone, aspect: 2.4, width: 150 },
];

/** A topic: its tile, and its page's header wide and on a phone. */
export const TOPIC_PLACES: readonly Place[] = [
  { label: () => words().topicTile, aspect: 3, width: 150 },
  { label: () => words().headerWide, aspect: 5, width: 352 },
  { label: () => words().headerPhone, aspect: 2.4, width: 150 },
];

/** What Save sends: a new picture's bytes and credit, and where it is looked at. */
export interface PictureSave {
  bytes: Blob | null;
  /** The page a found picture came from, for its credit. */
  link: string | null;
  focus: CoverFocus | null;
}

export interface PictureDialogDeps {
  /** A picture drawn as it goes up: whole, any shape, at most 1600 on its long side (lib/pictures). */
  crop: (picture: HTMLImageElement, crop: PixelRect) => Promise<Blob>;
  find: (q: string) => Promise<FoundPicture[]>;
}

type Shown =
  | { kind: "kept"; url: string }
  | { kind: "new"; url: string; bytes: Blob; link: string | null }
  | { kind: "none" };

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/**
 * A picture's bytes made ready: the whole of it, any shape since Proxy #268,
 * refused under 960 × 600. Each place is cut from it by the focus.
 */
async function readied(
  src: string,
  crop: PictureDialogDeps["crop"],
  remote: boolean,
): Promise<{ bytes: Blob; url: string } | { refused: string }> {
  const image = new Image();
  if (remote) image.crossOrigin = "anonymous";
  image.src = src;
  try {
    await image.decode();
  } catch {
    return { refused: words().pictureNotImage };
  }
  return readiedFrom(image, crop);
}

/** A loaded picture's bytes: the whole of it, or why it is refused (under 960 × 600). */
export async function readiedFrom(
  image: HTMLImageElement,
  crop: PictureDialogDeps["crop"],
): Promise<{ bytes: Blob; url: string } | { refused: string }> {
  const size = { width: image.naturalWidth, height: image.naturalHeight };
  if (tooSmallForSection(size)) {
    // Told as the proposal form tells it (Coordinator 18.12).
    return { refused: tooSmallText(size) };
  }
  try {
    const bytes = await crop(image, wholeOf(size));
    return { bytes, url: URL.createObjectURL(bytes) };
  } catch {
    return { refused: words().pictureNotImage };
  }
}

/**
 * The picture window (BRIEF v2, section 3; after-2b): the picture with the
 * solid frame of the place chosen on the right (at first a section's
 * Community tile on a phone), the other places dashed, and the one point that
 * stays in view in all of them, dragged or moved by the arrows; Upload, Find a picture and Use the old one under it;
 * every place it shows beside it. One picture and its focus are kept, and
 * every place is cut from them.
 */
export function PictureDialog({
  name,
  url,
  focus: startFocus,
  places,
  deps,
  onSave,
  onClose,
}: {
  name: string;
  url: string | null;
  focus: CoverFocus | null;
  places: readonly Place[];
  deps: PictureDialogDeps;
  onSave: (save: PictureSave) => Promise<void>;
  onClose: () => void;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const compact = useWidthClass() === "compact";
  const start: Shown = url === null ? { kind: "none" } : { kind: "kept", url };
  const [shown, setShown] = useState<Shown>(start);
  const [focus, setFocus] = useState<CoverFocus | null>(startFocus);
  const [size, setSize] = useState<Size | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The place whose frame is drawn solid: the first, a section's Community tile on a phone.
  const [chosen, setChosen] = useState(0);
  const [finding, setFinding] = useState<{
    q: string;
    found: FoundPicture[] | null;
    busy: boolean;
  } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  const frame = useRef<HTMLDivElement>(null);

  useModal(box, () => {
    if (!saving) onClose();
  });

  // A new picture's address is the page's own: given back when it is not shown any more.
  useEffect(() => {
    if (shown.kind !== "new") return;
    const made = shown.url;
    return () => URL.revokeObjectURL(made);
  }, [shown]);

  const changed = shown.kind === "new" || !sameFocus(focus, startFocus);
  // A kept picture without a focus is drawn as its shape has it, so the point stands where
  // the frame and the previews are; a new one starts in the middle and keeps it (Android #564).
  const point = focus ?? (size === null ? CENTRE : defaultFocusOf(size));
  // Every place's part of the picture: the chosen one framed, the others dashed (Designer 17.12).
  const cuts = size === null ? [] : places.map((place) => frameOf(size, place.aspect, point));

  const take = async (src: string, remote: boolean, link: string | null) => {
    setTrouble(null);
    const made = await readied(src, deps.crop, remote);
    if ("refused" in made) {
      setTrouble(made.refused);
      return;
    }
    setSize(null);
    setShown({ kind: "new", url: made.url, bytes: made.bytes, link });
    setFocus(CENTRE);
    setFinding(null);
  };

  const onFile = () => {
    const chosen = file.current?.files?.[0];
    if (chosen === undefined) return;
    const local = URL.createObjectURL(chosen);
    void take(local, false, null).finally(() => URL.revokeObjectURL(local));
    if (file.current !== null) file.current.value = "";
  };

  const moveTo = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    setFocus({
      x: clamp((event.clientX - rect.left) / rect.width),
      y: clamp((event.clientY - rect.top) / rect.height),
      zoom: point.zoom,
    });
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.1 : 0.02;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[event.key];
    if (move === undefined) return;
    event.preventDefault();
    setFocus({ x: clamp(point.x + move[0]), y: clamp(point.y + move[1]), zoom: point.zoom });
  };

  const save = () => {
    if (!changed || saving) return;
    setSaving(true);
    setTrouble(null);
    onSave({
      bytes: shown.kind === "new" ? shown.bytes : null,
      link: shown.kind === "new" ? shown.link : null,
      focus,
    }).then(
      () => setSaving(false),
      () => {
        setSaving(false);
        setTrouble(words().pictureFailed);
      },
    );
  };

  const search = () => {
    if (finding === null || finding.q.trim().length < 2) return;
    const q = finding.q;
    setFinding({ q, found: finding.found, busy: true });
    deps.find(q).then(
      (found) => setFinding({ q, found, busy: false }),
      () => {
        setFinding({ q, found: [], busy: false });
        setTrouble(words().searchFailed);
      },
    );
  };

  const src =
    shown.kind === "none"
      ? null
      : shown.kind === "kept"
        ? servedPicture(shown.url, 1600)
        : shown.url;

  return createPortal(
    <div
      className="scrim section-editor__scrim section-editor__scrim--dialog"
      onClick={() => !saving && onClose()}
    >
      <div
        ref={box}
        className={`section-editor section-editor--${compact ? "full" : "dialog"} community-picture${compact ? " community-picture--full" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-busy={saving}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="community-picture__head">
          <h2 id={`${id}-title`} className="dialog__title">
            {fill(words().pictureOf, { name })}
          </h2>
          <button
            type="button"
            className="section-editor__close"
            aria-label={strings.propose.close}
            disabled={saving}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        <p className="community-picture__help">{words().pictureHelp}</p>
        <div className="community-picture__body">
          <div className="community-picture__source">
            {src === null ? (
              <div className="community-picture__empty">{words().noPicture}</div>
            ) : (
              <div
                ref={frame}
                className="community-picture__frame"
                role="slider"
                tabIndex={0}
                aria-label={words().focusPoint}
                aria-valuetext={`${Math.round(point.x * 100)}%, ${Math.round(point.y * 100)}%`}
                onKeyDown={onKey}
                onPointerDown={(event) => {
                  dragging.current = true;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  moveTo(event);
                }}
                onPointerMove={(event) => dragging.current && moveTo(event)}
                onPointerUp={() => {
                  dragging.current = false;
                }}
                onPointerCancel={() => {
                  dragging.current = false;
                }}
              >
                <MediaImage
                  className="community-picture__image"
                  src={src}
                  alt=""
                  draggable={false}
                  onLoad={(event) =>
                    setSize({
                      width: event.currentTarget.naturalWidth,
                      height: event.currentTarget.naturalHeight,
                    })
                  }
                />
                {size !== null &&
                  cuts
                    .map((cut, at) => ({ cut, at }))
                    // The chosen frame last, so it is drawn over the dashed ones.
                    .sort((a, b) => Number(a.at === chosen) - Number(b.at === chosen))
                    .map(({ cut, at }) => (
                      <span
                        key={places[at]?.label()}
                        className={`community-picture__cut${at === chosen ? "" : " community-picture__cut--other"}`}
                        data-place={places[at]?.label()}
                        style={{
                          left: `${(cut.left / size.width) * 100}%`,
                          top: `${(cut.top / size.height) * 100}%`,
                          width: `${(cut.width / size.width) * 100}%`,
                          height: `${(cut.height / size.height) * 100}%`,
                        }}
                      />
                    ))}
                <span
                  className="community-picture__point"
                  style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
                />
              </div>
            )}
            <div className="community-picture__buttons">
              <input
                ref={file}
                type="file"
                accept="image/*"
                className="visually-hidden"
                tabIndex={-1}
                aria-hidden="true"
                onChange={onFile}
              />
              <Button
                variant="tonal"
                icon="upload"
                onClick={() => file.current?.click()}
                disabled={saving}
              >
                {words().upload}
              </Button>
              <Button
                variant="outlined"
                icon="search"
                onClick={() =>
                  setFinding(finding === null ? { q: name, found: null, busy: false } : null)
                }
                disabled={saving}
                aria-expanded={finding !== null}
              >
                {words().findPicture}
              </Button>
              {changed && (
                <Button
                  variant="text"
                  onClick={() => {
                    setShown(start);
                    setFocus(startFocus);
                    setSize(null);
                    setTrouble(null);
                  }}
                  disabled={saving}
                >
                  {words().useOld}
                </Button>
              )}
            </div>
            {finding !== null && (
              <div className="community-picture__find">
                <form
                  className="community-find"
                  role="search"
                  onSubmit={(event) => {
                    event.preventDefault();
                    search();
                  }}
                >
                  <label className="field community-find__field">
                    <span className="field__label">{words().findPictureHint}</span>
                    <input
                      type="search"
                      value={finding.q}
                      onChange={(event) => setFinding({ ...finding, q: event.target.value })}
                    />
                  </label>
                  <Button type="submit" variant="tonal" icon="search" disabled={finding.busy}>
                    {words().find}
                  </Button>
                </form>
                {finding.found !== null && (
                  <ul className="community-find__found community-picture__found">
                    {finding.found.map((one) => (
                      <li key={one.imageUrl}>
                        <button
                          type="button"
                          className="community-picture__hit"
                          aria-label={one.title}
                          onClick={() =>
                            void take(one.imageUrl, true, one.attribution?.link ?? null)
                          }
                        >
                          <MediaImage src={one.thumbUrl ?? one.imageUrl} alt="" loading="lazy" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {trouble !== null && (
              <p className="section-editor__error" role="alert">
                {trouble}
              </p>
            )}
          </div>
          <div className="community-picture__places">
            {places.map((place, at) => (
              <button
                key={place.label()}
                type="button"
                className={`community-picture__place${at === chosen ? " community-picture__place--chosen" : ""}`}
                aria-pressed={at === chosen}
                onClick={() => setChosen(at)}
              >
                <span className="community-picture__caption">{place.label()}</span>
                <span
                  className="community-tile community-picture__preview"
                  style={{ width: `${place.width}px`, aspectRatio: String(place.aspect) }}
                >
                  {src !== null && (
                    <FocusedPicture className="community-tile__picture" src={src} focus={focus} />
                  )}
                  <span className="community-tile__name">{name}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="section-editor__actions community-picture__actions">
          <Button onClick={onClose} disabled={saving}>
            {words().cancel}
          </Button>
          <Button variant="filled" onClick={save} disabled={!changed || saving}>
            {saving && <span className="spinner" aria-hidden="true" />}
            {words().save}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

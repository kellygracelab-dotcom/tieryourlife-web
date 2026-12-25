/** Where a picture stands on its stage: moved from the middle, in CSS pixels, and how many times larger. */
export interface Placing {
  scale: number;
  x: number;
  y: number;
}

export interface Point {
  x: number;
  y: number;
}

export const AT_REST: Placing = { scale: 1, x: 0, y: 0 };
/** As close as two fingers go. */
export const MOST_ZOOM = 5;
/** As close as a double tap goes. */
export const TAP_ZOOM = 2.5;
/** How far a finger goes before it is a swipe, and which way it goes is settled. */
const SLOP = 8;
/** How far a swipe has to go to turn to the next picture, or down to close. */
export const SWIPE = 56;
/** A short quick flick counts too: this many pixels a millisecond, past SLOP twice. */
const FLICK = 0.5;
/** Two taps this near in time and place are a double tap. */
const DOUBLE_MS = 300;
const DOUBLE_NEAR = 32;

const clamp = (value: number, most: number) => Math.min(most, Math.max(-most, value));

/** A placing kept on its stage: the picture's edge never comes inside the stage's while it is larger. */
export function kept(
  placing: Placing,
  picture: { width: number; height: number },
  stage: { width: number; height: number },
): Placing {
  const scale = Math.min(MOST_ZOOM, Math.max(1, placing.scale));
  const over = (size: number, room: number) => Math.max(0, (size * scale - room) / 2);
  return {
    scale,
    x: clamp(placing.x, over(picture.width, stage.width)),
    y: clamp(placing.y, over(picture.height, stage.height)),
  };
}

/** The same picture `scale` times as large, the spot under `at` (from the stage's middle) staying there. */
export function zoomedAt(now: Placing, scale: number, at: Point): Placing {
  const by = scale / now.scale;
  return { scale, x: at.x - (at.x - now.x) * by, y: at.y - (at.y - now.y) * by };
}

/** What a finger lifted off a picture at rest meant by its way across it. */
export function swipeOf(by: Point, ms: number): "left" | "right" | "down" | null {
  const across = Math.abs(by.x) > Math.abs(by.y);
  const far = across ? Math.abs(by.x) : by.y;
  const flicked = far > SLOP * 2 && far / Math.max(1, ms) > FLICK;
  if (far < SWIPE && !flicked) return null;
  if (across) return by.x < 0 ? "left" : "right";
  return "down";
}

interface Gestures {
  /** The room the picture is in; it takes the fingers. */
  stage: HTMLElement;
  /** The picture itself, moved and made larger; read each time, since it may come later. */
  picture: () => HTMLElement | null;
  onSwipe: (way: "left" | "right" | "down") => void;
}

/**
 * The hands' way with a picture seen whole: a swipe to either side or down
 * at rest, two fingers or a double tap to come closer, a finger to look round
 * once closer; a mouse's double click and a trackpad's pinch the same. The
 * picture is moved by its style alone, so nothing is drawn again meanwhile.
 * Returns the way to let go.
 */
export function followHands({ stage, picture, onSwipe }: Gestures): () => void {
  let now = AT_REST;
  const fingers = new Map<number, Point>();
  let from: { at: Point; time: number; placing: Placing; spread: number } | null = null;
  let pinched = false;
  let lastTap: { at: Point; time: number } | null = null;

  const middle = () => {
    const box = stage.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  };
  const draw = (placing: Placing, settling: boolean) => {
    now = placing;
    const element = picture();
    if (element === null) return;
    element.classList.toggle("whole__frame--settling", settling);
    element.style.transform =
      placing.scale === 1 && placing.x === 0 && placing.y === 0
        ? ""
        : `translate(${placing.x}px, ${placing.y}px) scale(${placing.scale})`;
  };
  const keep = (placing: Placing) => {
    const element = picture();
    const room = { width: stage.clientWidth, height: stage.clientHeight };
    // The element's own size, before it was made larger.
    const size = { width: element?.offsetWidth ?? 0, height: element?.offsetHeight ?? 0 };
    return kept(placing, size, room);
  };
  /** Where the fingers are together, and how far apart, from the stage's middle. */
  const hold = () => {
    const [a, b] = [...fingers.values()];
    const zero = middle();
    if (a === undefined) return null;
    if (b === undefined) return { at: { x: a.x - zero.x, y: a.y - zero.y }, spread: 0 };
    return {
      at: { x: (a.x + b.x) / 2 - zero.x, y: (a.y + b.y) / 2 - zero.y },
      spread: Math.hypot(a.x - b.x, a.y - b.y),
    };
  };
  const begin = (time: number) => {
    const held = hold();
    from = held === null ? null : { ...held, time, placing: now };
  };
  const zoomTo = (at: Point) =>
    draw(now.scale > 1 ? AT_REST : keep(zoomedAt(now, TAP_ZOOM, at)), true);

  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    if (fingers.size === 0) pinched = false;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.size > 1) pinched = true;
    stage.setPointerCapture?.(event.pointerId);
    begin(event.timeStamp);
  };
  const move = (event: PointerEvent) => {
    if (!fingers.has(event.pointerId) || from === null) return;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const held = hold();
    if (held === null) return;
    if (from.spread > 0 && held.spread > 0) {
      const scale = Math.min(
        MOST_ZOOM,
        Math.max(1, (from.placing.scale * held.spread) / from.spread),
      );
      const closer = zoomedAt(from.placing, scale, from.at);
      const x = closer.x + held.at.x - from.at.x;
      const y = closer.y + held.at.y - from.at.y;
      return draw(keep({ scale, x, y }), false);
    }
    const by = { x: held.at.x - from.at.x, y: held.at.y - from.at.y };
    if (now.scale > 1) {
      return draw(
        keep({ ...from.placing, x: from.placing.x + by.x, y: from.placing.y + by.y }),
        false,
      );
    }
    // A mouse does not swipe: its arrows are on the screen.
    if (event.pointerType === "mouse" || pinched || Math.hypot(by.x, by.y) < SLOP) return;
    draw(
      Math.abs(by.x) > Math.abs(by.y)
        ? { scale: 1, x: by.x, y: 0 }
        : { scale: 1, x: 0, y: Math.max(0, by.y) },
      false,
    );
  };
  const up = (event: PointerEvent) => {
    if (!fingers.delete(event.pointerId)) return;
    // One finger of two lifted: the other goes on from where it is.
    if (fingers.size > 0) return begin(event.timeStamp);
    const start = from;
    from = null;
    if (start === null || event.type === "pointercancel") {
      if (now.scale === 1) draw(AT_REST, true);
      return;
    }
    const zero = middle();
    const at = { x: event.clientX - zero.x, y: event.clientY - zero.y };
    const by = { x: at.x - start.at.x, y: at.y - start.at.y };
    if (!pinched && Math.hypot(by.x, by.y) < SLOP) {
      const again =
        lastTap !== null &&
        event.timeStamp - lastTap.time < DOUBLE_MS &&
        Math.hypot(at.x - lastTap.at.x, at.y - lastTap.at.y) < DOUBLE_NEAR;
      lastTap = again ? null : { at, time: event.timeStamp };
      if (again) zoomTo(at);
      return;
    }
    lastTap = null;
    if (now.scale > 1) return;
    const way =
      pinched || event.pointerType === "mouse" ? null : swipeOf(by, event.timeStamp - start.time);
    draw(AT_REST, true);
    if (way !== null) onSwipe(way);
  };
  // The page behind stays where it is; a trackpad's pinch comes as a wheel with Ctrl.
  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    if (!event.ctrlKey) return;
    const zero = middle();
    const scale = Math.min(MOST_ZOOM, Math.max(1, now.scale * Math.exp(-event.deltaY / 100)));
    const at = { x: event.clientX - zero.x, y: event.clientY - zero.y };
    draw(scale === 1 ? AT_REST : keep(zoomedAt(now, scale, at)), false);
  };

  stage.addEventListener("pointerdown", down);
  stage.addEventListener("pointermove", move);
  stage.addEventListener("pointerup", up);
  stage.addEventListener("pointercancel", up);
  stage.addEventListener("wheel", wheel, { passive: false });
  return () => {
    stage.removeEventListener("pointerdown", down);
    stage.removeEventListener("pointermove", move);
    stage.removeEventListener("pointerup", up);
    stage.removeEventListener("pointercancel", up);
    stage.removeEventListener("wheel", wheel);
  };
}

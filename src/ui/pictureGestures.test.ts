import { describe, expect, it } from "vitest";
import { AT_REST, kept, MOST_ZOOM, swipeOf, zoomedAt } from "./pictureGestures";

const stage = { width: 400, height: 600 };
const picture = { width: 400, height: 300 };

describe("the hands on a whole picture", () => {
  it("tell a swipe by its longer way, far or quick enough", () => {
    expect(swipeOf({ x: -80, y: 10 }, 400)).toBe("left");
    expect(swipeOf({ x: 80, y: 10 }, 400)).toBe("right");
    expect(swipeOf({ x: 10, y: 80 }, 400)).toBe("down");
    expect(swipeOf({ x: 0, y: -80 }, 400)).toBeNull();
    expect(swipeOf({ x: -30, y: 0 }, 400)).toBeNull();
    // A flick: short, but quick.
    expect(swipeOf({ x: -30, y: 0 }, 40)).toBe("left");
  });

  it("keep the spot under the fingers where it is while it grows", () => {
    const at = { x: 50, y: -20 };
    const now = zoomedAt(AT_REST, 2, at);
    // The same spot of the picture, drawn at the new size, is under the same point.
    expect(now.x + 50 * 2).toBe(50);
    expect(now.y - 20 * 2).toBe(-20);
  });

  it("keep it on its stage: no closer than the most, no edge inside", () => {
    expect(kept({ scale: 1, x: 90, y: 90 }, picture, stage)).toEqual({ scale: 1, x: 0, y: 0 });
    expect(kept({ scale: 2, x: 900, y: 90 }, picture, stage)).toEqual({ scale: 2, x: 200, y: 0 });
    expect(kept({ scale: 99, x: 0, y: 0 }, picture, stage).scale).toBe(MOST_ZOOM);
  });
});

import { useCallback, useEffect, useReducer, useRef } from "react";
import { PICTURE_WIDTH, pictureHeight, type PictureKind } from "./picturePlan";
import { drawOn, type Picture, type Shared } from "./share";

/** One kind of the picture as it is seen: under way, or done. */
interface Drawing {
  canvas: HTMLCanvasElement;
  height: number;
  /** From 0 to 1, in steps the eye can follow. */
  progress: number;
  status: "drawing" | "done" | "failed";
}

type Drawings = Partial<Record<PictureKind, Drawing>>;

const STEPS = 25;

/** What changed in one kind's drawing; a change of an older one, drawn again since, is nobody's. */
function seen(all: Drawings, [kind, now]: [PictureKind, Drawing]): Drawings {
  const had = all[kind];
  if (had !== undefined && had.canvas !== now.canvas && had.status !== "failed") return all;
  return had !== undefined &&
    had.canvas === now.canvas &&
    had.progress === now.progress &&
    had.height === now.height &&
    had.status === now.status
    ? all
    : { ...all, [kind]: now };
}

/**
 * The ranking's picture drawn as the window opens, each kind once: the one
 * drawn or under way is what a press gets, never a second. What is being
 * drawn is on the screen meanwhile, its covers coming one by one.
 */
export function useDrawing(ranking: Shared, kind: PictureKind) {
  const [drawings, see] = useReducer(seen, {});
  /** The pictures themselves, asked for once; one that failed is gone from here. */
  const asked = useRef(new Map<PictureKind, { canvas: HTMLCanvasElement; of: Promise<Picture> }>());
  const gone = useRef<AbortController | null>(null);

  const draw = useCallback(
    (which: PictureKind): Promise<Picture> => {
      const had = asked.current.get(which);
      if (had !== undefined) return had.of;
      gone.current ??= new AbortController();
      const { signal } = gone.current;
      const canvas = document.createElement("canvas");
      canvas.width = PICTURE_WIDTH;
      canvas.height = pictureHeight(
        which,
        ranking.rows.map((row) => row.length),
      );
      let now: Drawing = { canvas, height: canvas.height, progress: 0, status: "drawing" };
      const change = (part: Partial<Drawing>) => {
        now = { ...now, ...part };
        if (!signal.aborted) see([which, now]);
      };
      change({});
      const of = drawOn(
        canvas,
        ranking,
        which,
        ({ come, all, height }) =>
          change({ height, progress: all === 0 ? 1 : Math.floor((come / all) * STEPS) / STEPS }),
        signal,
      );
      const one = { canvas, of };
      asked.current.set(which, one);
      of.then(
        () => change({ status: "done" }),
        () => {
          if (asked.current.get(which) === one) asked.current.delete(which);
          change({ status: "failed" });
        },
      );
      return of;
    },
    [ranking],
  );

  // A failure waits for the next press: a picture that cannot be made would be tried for ever.
  useEffect(() => void draw(kind).catch(() => undefined), [draw, kind]);
  useEffect(() => {
    const all = asked.current;
    return () => {
      gone.current?.abort();
      gone.current = null;
      // Two canvases of nine megabytes are let go at once, not when the browser next cleans up.
      for (const { canvas } of all.values()) canvas.width = 0;
      all.clear();
    };
  }, []);

  return {
    /** The one on the screen; undefined before the first is begun. */
    now: drawings[kind],
    /** The picture in the kind shown, drawn again if it failed. */
    picture: useCallback(() => draw(kind), [draw, kind]),
  };
}

/** The room kept between the line being written and the field's foot. */
const UNDER = 12;

/** Says on a paragraph where it begins in the words, for `caretIn`. */
export const offsetAt = (from: number) => ({ "data-from": from });

/** Where in the words a press fell: the letter under it, or null where no paragraph is. */
export function caretIn({ clientX: x, clientY: y }: { clientX: number; clientY: number }) {
  const page = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  let node: Node | undefined;
  let offset = 0;
  if (typeof page.caretPositionFromPoint === "function") {
    const spot = page.caretPositionFromPoint(x, y);
    [node, offset] = [spot?.offsetNode, spot?.offset ?? 0];
  } else if (typeof page.caretRangeFromPoint === "function") {
    const range = page.caretRangeFromPoint(x, y);
    [node, offset] = [range?.startContainer, range?.startOffset ?? 0];
  }
  if (node?.nodeType !== Node.TEXT_NODE) return null;
  const from = node.parentElement?.closest<HTMLElement>("[data-from]")?.dataset.from;
  return from === undefined ? null : Number(from) + offset;
}

const COPIED = [
  "font",
  "letterSpacing",
  "wordSpacing",
  "textIndent",
  "direction",
  "paddingTop",
  "paddingInline",
] as const;

/**
 * Keeps the line being written inside the field with room under it. A browser
 * brings it into sight as one types, but not when the keyboard takes half of
 * the field, and it lays the line on the very edge. The line is measured on a
 * copy of the field's words, which no browser tells otherwise.
 */
export function followCaret(field: HTMLTextAreaElement): void {
  if (field.clientHeight === 0 || field.selectionStart !== field.selectionEnd) return;
  const style = getComputedStyle(field);
  const copy = document.createElement("div");
  for (const name of COPIED) copy.style[name] = style[name];
  Object.assign(copy.style, {
    position: "fixed",
    top: "0",
    left: "0",
    boxSizing: "border-box",
    width: `${field.clientWidth}px`,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    visibility: "hidden",
  });
  copy.append(field.value.slice(0, field.selectionEnd));
  const mark = document.createElement("span");
  mark.textContent = "\u200b";
  copy.append(mark);
  document.body.append(copy);
  const top = mark.offsetTop;
  const bottom = top + mark.offsetHeight + UNDER;
  copy.remove();
  if (bottom > field.scrollTop + field.clientHeight) {
    field.scrollTop = bottom - field.clientHeight;
  } else if (top < field.scrollTop) field.scrollTop = top;
}

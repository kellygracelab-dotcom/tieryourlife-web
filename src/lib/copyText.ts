/**
 * The older way, which the browsers inside other apps (Threads, Instagram)
 * often still allow where they refuse the clipboard itself: a field with the
 * text, selected, and the copy command. False when that is refused too.
 */
function copyByCommand(text: string): boolean {
  if (typeof document.execCommand !== "function") return false;
  const before = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  // Not seen and not scrolled to, but there: what is not drawn cannot be selected.
  field.style.cssText = "position:fixed;inset:0 auto auto 0;opacity:0;font-size:16px";
  document.body.append(field);
  try {
    field.focus({ preventScroll: true });
    field.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    if (before instanceof HTMLElement) before.focus({ preventScroll: true });
  }
}

/**
 * A text still on its way, promised to the clipboard in the press itself:
 * Safari refuses a write that begins after the press is over.
 */
async function copyPromised(coming: Promise<string>): Promise<boolean> {
  if (typeof ClipboardItem !== "function" || typeof navigator.clipboard?.write !== "function")
    return false;
  try {
    const blob = coming.then((text) => new Blob([text], { type: "text/plain" }));
    // The text that does not come is the caller's to tell: some browsers leave this one unread.
    blob.catch(() => undefined);
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
    return true;
  } catch {
    return false;
  }
}

/** The text at once, within the press itself, or the older way. */
async function copyNow(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch (reason) {
    if (!copyByCommand(text)) throw reason;
  }
}

/**
 * [given] on the clipboard, one way or the other; rejected when the browser
 * allows neither, or when a text on its way does not come.
 */
export function copyText(given: string | Promise<string>): Promise<void> {
  if (typeof given === "string") return copyNow(given);
  return copyPromised(given).then((copied) => (copied ? undefined : given.then(copyNow)));
}

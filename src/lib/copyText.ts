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

/** [text] on the clipboard, one way or the other; rejected when the browser allows neither. */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch (reason) {
    if (!copyByCommand(text)) throw reason;
  }
}

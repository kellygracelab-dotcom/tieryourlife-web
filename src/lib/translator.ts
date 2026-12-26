/**
 * The page under a browser's translator (Danylo, 26.12.2026: Chrome's own,
 * turned on by hand, made a C of the tier S).
 *
 * What stays as it is wears `translate="no"`: the icons, whose names are text
 * to a translator, the site's name, and a tier's letter. The rest is the
 * reader's to translate: the site speaks eleven languages, and theirs may be
 * a twelfth.
 */
const LETTERS = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{N}]{1,2}[+-]?$/u;

/** A tier's letter ("S", "A+", "SS") is a mark and not a word; "Masterpiece" is a word. */
export const letterKept = (label: string): { translate?: "no" } =>
  LETTERS.test(label.trim()) ? { translate: "no" } : {};

/** Each text of the page's the translator took out, and the element it put in its place. */
type Swapped = WeakMap<Node, HTMLElement>;

const isStandIn = (node: Node | null | undefined): node is HTMLElement =>
  node instanceof HTMLElement && node.localName === "font";

/**
 * A translator takes a text out of the page and puts `<font>` with the
 * translation where it was. React goes on holding the text it made: a new
 * count was written into a text nobody sees, and taking the text away threw,
 * which took the whole page down. So the swaps are watched: what React does to
 * a text of its own is done to what stands for it.
 */
export function installTranslatorGuard(root: Document = document): () => void {
  const swapped: Swapped = new WeakMap();
  const page = root.defaultView!;
  const { removeChild, insertBefore } = page.Node.prototype;

  const texts = new page.MutationObserver((records) => {
    for (const { target } of records) {
      const standIn = swapped.get(target);
      // The new words as they are; the translator sees them and translates them in turn.
      if (standIn?.isConnected) standIn.textContent = target.nodeValue;
    }
  });

  const swaps = new page.MutationObserver((records) => {
    for (const { removedNodes, addedNodes, previousSibling, nextSibling } of records) {
      for (const node of removedNodes) {
        if (node.nodeType !== page.Node.TEXT_NODE || node.isConnected) continue;
        const standIn = [addedNodes[0], previousSibling, nextSibling].find(isStandIn);
        if (standIn === undefined) continue;
        swapped.set(node, standIn);
        texts.observe(node, { characterData: true });
      }
    }
  });
  swaps.observe(root.documentElement, { childList: true, subtree: true });

  page.Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode === this) return removeChild.call(this, child) as T;
    const standIn = swapped.get(child);
    if (standIn?.parentNode === this) removeChild.call(this, standIn);
    // Not here and nothing for it: it is gone already, which is what was asked.
    else if (child.nodeType !== page.Node.TEXT_NODE) return removeChild.call(this, child) as T;
    swapped.delete(child);
    return child;
  };
  page.Node.prototype.insertBefore = function <T extends Node>(
    this: Node,
    node: T,
    before: Node | null,
  ): T {
    const own = swapped.get(node);
    if (own !== undefined) {
      own.remove();
      swapped.delete(node);
    }
    if (before === null || before.parentNode === this || before.nodeType !== page.Node.TEXT_NODE)
      return insertBefore.call(this, node, before) as T;
    const standIn = swapped.get(before);
    return insertBefore.call(this, node, standIn?.parentNode === this ? standIn : null) as T;
  };

  return () => {
    swaps.disconnect();
    texts.disconnect();
    Object.assign(page.Node.prototype, { removeChild, insertBefore });
  };
}

/** One observer for every tile: each is told once, when it is first on the screen. */
const sighted = new Map<Element, () => void>();
let sighting: IntersectionObserver | null = null;
export function onceOnScreen(tile: Element, seen: () => void): () => void {
  sighting ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      sighted.get(entry.target)?.();
      sighted.delete(entry.target);
      sighting?.unobserve(entry.target);
    }
  });
  const observer = sighting;
  sighted.set(tile, seen);
  observer.observe(tile);
  return () => {
    if (sighted.get(tile) !== seen) return;
    sighted.delete(tile);
    observer.unobserve(tile);
  };
}

/** For tests: the shared observer made again with the next tile. */
export function resetSighting(): void {
  sighting?.disconnect();
  sighting = null;
  sighted.clear();
}

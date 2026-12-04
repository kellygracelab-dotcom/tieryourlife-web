/** The 56px inside each visible edge scrolls faster as the pointer approaches it. */
export const EDGE_ZONE = 56;
export const EDGE_SPEED = 14;
export const edgeSpeed = (depth: number): number =>
  EDGE_SPEED * Math.min(1, Math.max(0, depth)) ** 2;

/** The board is visible below its sticky headers and above a fixed pool. */
export function boardEdges(pool: HTMLElement | null) {
  const bar = document.querySelector<HTMLElement>(".top");
  const head = document.querySelector<HTMLElement>(".list-head");
  return () => ({
    top: Math.max(
      bar?.getBoundingClientRect().bottom ?? 0,
      head && getComputedStyle(head).position === "sticky"
        ? head.getBoundingClientRect().bottom
        : 0,
    ),
    bottom:
      pool && getComputedStyle(pool).position === "fixed"
        ? pool.getBoundingClientRect().top
        : window.innerHeight,
  });
}

export function scrollAt(y: number, top: number, bottom: number): number {
  if (y < bottom && y >= bottom - EDGE_ZONE) return edgeSpeed((y - bottom + EDGE_ZONE) / EDGE_ZONE);
  if (y <= top + EDGE_ZONE) return -edgeSpeed((top + EDGE_ZONE - y) / EDGE_ZONE);
  return 0;
}

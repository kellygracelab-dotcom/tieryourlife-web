/*
 * What a page loaded afresh would cut short: a request that writes, a picture
 * on its way up, a publication between its tries. Counted where each begins,
 * so that a tab changing to a newer release can wait for them (freshTab.ts).
 */
let running = 0;

export const working = (): boolean => running > 0;

/** Something has begun; the answer says it is over, once. */
export function beginWork(): () => void {
  running++;
  let over = false;
  return () => {
    if (over) return;
    over = true;
    running--;
  };
}

export async function whileWorking<T>(work: Promise<T>): Promise<T> {
  const done = beginWork();
  try {
    return await work;
  } finally {
    done();
  }
}

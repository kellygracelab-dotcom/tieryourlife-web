/*
 * One line on the instance's memory now and then. An instance that lived half
 * a day grew from 63 % to 75 % of its 512 MiB in steps (Backend, 24.12.2026):
 * where only rss grows it is the allocator or sharp, where the others do it is
 * our own code that keeps something.
 */

export const MEMORY_EVERY_MS = 10 * 60 * 1000;

let saidAt: number | null = null;

export function noteMemory(
  nowMs: number,
  write: (line: string) => void = console.log,
  usage: () => NodeJS.MemoryUsage = process.memoryUsage,
): void {
  if (saidAt !== null && nowMs - saidAt < MEMORY_EVERY_MS) return;
  saidAt = nowMs;
  const mib = (bytes: number) => Math.round(bytes / 1024 / 1024);
  const { rss, heapTotal, heapUsed, external, arrayBuffers } = usage();
  write(
    JSON.stringify({
      message: "Memory",
      upMin: Math.round(process.uptime() / 60),
      rssMiB: mib(rss),
      heapTotalMiB: mib(heapTotal),
      heapUsedMiB: mib(heapUsed),
      externalMiB: mib(external),
      arrayBuffersMiB: mib(arrayBuffers),
      // The allocator's limit as this process has it (functions/.env).
      arenaMax: process.env.MALLOC_ARENA_MAX ?? null,
    }),
  );
}

export function forgetMemoryForTests(): void {
  saidAt = null;
}

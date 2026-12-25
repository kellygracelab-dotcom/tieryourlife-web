import assert from "node:assert/strict";
import { it } from "node:test";
import { forgetMemoryForTests, MEMORY_EVERY_MS, noteMemory } from "../src/memory";

it("says the instance's memory at most once in ten minutes, in whole MiB", () => {
  forgetMemoryForTests();
  const lines: string[] = [];
  const mib = 1024 * 1024;
  const usage = () => ({
    rss: 300 * mib,
    heapTotal: 90 * mib,
    heapUsed: 80 * mib,
    external: 20 * mib,
    arrayBuffers: 10 * mib,
  });
  const say = (at: number) => noteMemory(at, (line) => lines.push(line), usage);
  say(1000);
  say(1000 + MEMORY_EVERY_MS - 1);
  assert.equal(lines.length, 1);
  say(1000 + MEMORY_EVERY_MS);
  assert.equal(lines.length, 2);
  const said = JSON.parse(lines[0]!) as Record<string, unknown>;
  assert.equal(said.message, "Memory");
  assert.equal(said.rssMiB, 300);
  assert.equal(said.heapUsedMiB, 80);
  assert.equal(said.externalMiB, 20);
  assert.equal(said.arenaMax, process.env.MALLOC_ARENA_MAX ?? null);
  forgetMemoryForTests();
});

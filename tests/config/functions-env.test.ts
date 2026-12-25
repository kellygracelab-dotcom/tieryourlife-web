import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

/*
 * functions/.env is deployed with the functions and open to read: the one
 * setting that keeps their memory level (25.12.2026), and never a key.
 */
test("the functions are given their allocator's limit and nothing else", () => {
  const lines = readFileSync("functions/.env", "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "" && !line.startsWith("#"));
  expect(lines).toEqual(["MALLOC_ARENA_MAX=2"]);
});

import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * Samsung's phones say "hover: hover" with a finger for their pointer
 * (25.12.2026): a rule for phones asks for "pointer: coarse" alone, and one
 * for a mouse for "hover: hover" with "pointer: fine".
 */
describe("the queries that tell a finger from a mouse", () => {
  const files = globSync("src/**/*.{css,ts,tsx}").filter((path) => !/\.test\.tsx?$/.test(path));
  const queries = files.flatMap((path) =>
    readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => /\(hover: (none|hover)\)/.test(line))
      .map((line) => ({ path, line: line.trim() })),
  );

  it("sees the queries it checks", () => {
    expect(queries.length).toBeGreaterThan(5);
  });

  it("never needs hover: none for a phone, nor takes hover: hover alone for a mouse", () => {
    const wrong = queries.filter(({ line }) =>
      line.includes("(hover: none)")
        ? !line.includes("(hover: none), (pointer: coarse)")
        : !line.includes("(hover: hover) and (pointer: fine)"),
    );
    expect(wrong).toEqual([]);
  });
});

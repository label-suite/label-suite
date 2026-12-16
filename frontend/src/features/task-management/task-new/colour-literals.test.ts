/**
 * F6 for the New Task feature: its components and their stores, rules and
 * hooks use semantic colour classes only. No colour literal and no
 * tokens.css variable name may appear in code (comments may still name
 * tokens).
 */
import { describe, expect, it } from "vitest";

const sources = import.meta.glob<string>(
  [
    "./**/*.tsx",
    "./**/*.ts",
    "!./**/*.test.tsx",
    "!./**/*.test.ts",
    "!./**/*.test-helper.tsx",
    "!./**/*.test-helper.ts",
  ],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);

const COLOUR_VALUE = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/i;
const TOKEN_NAME = /--color-[a-z0-9-]+/;

/** The source without block and line comments. */
function code(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("New Task components and colours (F6)", () => {
  it("reads at least the step-two components", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50);
  });

  it.each(Object.entries(sources))(
    "%s has no colour literal or tokens.css name",
    (_path, source) => {
      const text = code(source);
      expect(text).not.toMatch(COLOUR_VALUE);
      expect(text).not.toMatch(TOKEN_NAME);
    },
  );
});

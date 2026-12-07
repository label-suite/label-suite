import { describe, expect, it } from "vitest";

/** This file's own glob key; it names every alias, so it is left out of the scan. */
const SELF = "/src/styles/token-aliases.test.ts";

/**
 * Raw source of every TypeScript, TSX and CSS file under `frontend/src`,
 * keyed by its root-relative path (`/src/styles/theme.css`). Read as text so
 * the check sees class strings and `var()` references, not rendered output.
 */
const sources = import.meta.glob<string>("/src/**/*.{ts,tsx,css}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/**
 * Token names retired from `design/prototype/assets/tokens.css` (#969). Seven
 * aliases and `--fg-2`/`--fg-3` are gone; `--color-text-soft` is still
 * declared but deprecated, so the frontend must not use it either.
 */
export const RETIRED_ALIASES: ReadonlyArray<string> = [
  "--color-text-muted",
  "--color-text-soft",
  "--color-error-soft-bg",
  "--color-error-soft-border",
  "--color-success-soft-bg",
  "--color-success-soft-border",
  "--color-warning-soft-bg",
  "--color-warning-soft-border",
  "--fg-2",
  "--fg-3",
];

/** Escapes a token name for use inside a regular expression. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Matches `name` only as a whole token name: the next character must not be
 * a word character or a hyphen, so `--fg-2` does not match `--fg-20`.
 */
function aliasPattern(name: string): RegExp {
  return new RegExp(`${escapeRegExp(name)}(?![\\w-])`);
}

/** Whether `text` uses `name` as a whole token name. */
function uses(text: string, name: string): boolean {
  return aliasPattern(name).test(text);
}

/** Every `[file, alias]` pair where a scanned file uses a retired alias. */
export function findAliasUses(
  files: Readonly<Record<string, string>>,
  aliases: ReadonlyArray<string>,
): Array<[string, string]> {
  const hits: Array<[string, string]> = [];
  for (const [path, source] of Object.entries(files)) {
    if (path === SELF) continue;
    for (const alias of aliases) {
      if (uses(source, alias)) hits.push([path, alias]);
    }
  }
  return hits;
}

describe("frontend/src uses no retired token alias", () => {
  it("matches every retired name against itself, including --color-text-soft", () => {
    for (const alias of RETIRED_ALIASES) {
      expect(uses(`color: var(${alias});`, alias), alias).toBe(true);
    }
  });

  it("does not mistake a formal token name for an alias", () => {
    const text =
      "background: var(--color-primary-soft-bg); border-color: var(--color-error-bg); color: var(--color-ink-muted);";
    expect(findAliasUses({ "/src/widget.css": text }, RETIRED_ALIASES)).toEqual([]);
  });

  it("lists the file and the alias when a source uses one", () => {
    const files = {
      "/src/widget.css": ".ok { background: var(--color-success-soft-bg); }",
      "/src/clean.css": ".ok { background: var(--color-success-bg); }",
    };
    expect(findAliasUses(files, RETIRED_ALIASES)).toEqual([
      ["/src/widget.css", "--color-success-soft-bg"],
    ]);
  });

  it("scans the shadcn mapping layer and leaves this test file out", () => {
    const paths = Object.keys(sources);
    expect(paths).toContain("/src/styles/theme.css");
    expect(findAliasUses({ [SELF]: "var(--fg-2)" }, RETIRED_ALIASES)).toEqual([]);
  });

  it("finds no retired alias in any frontend source", () => {
    expect(findAliasUses(sources, RETIRED_ALIASES)).toEqual([]);
  });
});

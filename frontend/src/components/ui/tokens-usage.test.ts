import { describe, expect, it } from "vitest";

/**
 * Raw source of every component file in this folder, keyed by path. Read as
 * text so the check covers class strings, not only what renders in jsdom.
 */
const sources = import.meta.glob<string>("./*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** A tokens.css variable name; components must use semantic variables (Q9). */
const TOKEN_NAME = /--color-[a-z0-9-]+/;

/** A data-palette.css variable; data colours belong to feature components, not primitives. */
const DATA_TOKEN = /--data-[a-z0-9-]+/;

/** Colour literals (F6). */
const COLOUR_VALUE = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/i;

/** Tailwind's own palette (text-white, bg-slate-50, ring-red-500, ...), not our tokens. */
const PALETTE_CLASS =
  /\b(?:bg|text|border|ring|outline|fill|stroke|shadow|from|via|to|divide|placeholder|decoration|accent|caret)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/;

/**
 * The primitives of system-design.md §目錄結構, plus label and separator
 * (login-auth-guard 6.3), dialog (sidebar-nav D9), metric (dashboard-shell D7),
 * popover and toast (workspace-tabs D11), switch (profile-settings P-D8), and
 * content-tabs, data-table, list-toolbar, pagination and sheet (user-management D11),
 * chip and progress (task-new-basics D8), and accordion, color-dot, tooltip and
 * textarea (task-new-output-settings D7), breadcrumb (task-detail-overview D9),
 * and status-pill (annotator-list-view ui-design §元件樹).
 */
const PRIMITIVES = [
  "./accordion.tsx",
  "./alert.tsx",
  "./badge.tsx",
  "./breadcrumb.tsx",
  "./button.tsx",
  "./card.tsx",
  "./chip.tsx",
  "./color-dot.tsx",
  "./content-tabs.tsx",
  "./data-table.tsx",
  "./dialog.tsx",
  "./empty.tsx",
  "./input.tsx",
  "./label.tsx",
  "./list-toolbar.tsx",
  "./metric.tsx",
  "./pagination.tsx",
  "./popover.tsx",
  "./progress.tsx",
  "./separator.tsx",
  "./sheet.tsx",
  "./skeleton.tsx",
  "./status-pill.tsx",
  "./switch.tsx",
  "./textarea.tsx",
  "./toast.tsx",
  "./tooltip.tsx",
];

describe("components/ui uses only semantic variables", () => {
  const primitives = Object.keys(sources)
    .filter((path) => !path.endsWith(".test.tsx"))
    .sort();

  it("holds exactly the twenty-seven primitives", () => {
    expect(primitives).toEqual(PRIMITIVES);
  });

  it("recognises each forbidden form, so a clean result means something", () => {
    expect("text-(--color-primary)").toMatch(TOKEN_NAME);
    expect("bg-[#4F46E5]").toMatch(COLOUR_VALUE);
    expect("bg-[rgb(0,0,0)]").toMatch(COLOUR_VALUE);
    expect("bg-[var(--data-role-violet-bg)]").toMatch(DATA_TOKEN);
    expect("text-white").toMatch(PALETTE_CLASS);
    expect("hover:bg-slate-50").toMatch(PALETTE_CLASS);
    expect("text-success bg-error-bg border-border").not.toMatch(PALETTE_CLASS);
  });

  it.each(Object.entries(sources))("%s names no tokens.css variable", (_path, source) => {
    expect(source).not.toMatch(TOKEN_NAME);
  });

  it.each(Object.entries(sources))("%s names no data-palette.css variable", (_path, source) => {
    expect(source).not.toMatch(DATA_TOKEN);
  });

  it.each(Object.entries(sources))("%s writes no colour value", (_path, source) => {
    expect(source).not.toMatch(COLOUR_VALUE);
  });

  it.each(Object.entries(sources))("%s uses no Tailwind palette class", (_path, source) => {
    expect(source).not.toMatch(PALETTE_CLASS);
  });
});

/** A character of a utility name before its `[`, as in `text-` or `-translate-x-`. */
const UTILITY_CHAR = /[a-z0-9-]/i;

/** The `prop:` head of an arbitrary property such as `[font-size:13px]`. */
const ARBITRARY_PROPERTY = /^[a-z-]+:/i;

/**
 * A numeric px value anywhere inside a segment, in any letter case
 * (`13px`, `-.5px`, `13PX`, the `3px` of `calc(100%-3px)`). The lookbehind keeps
 * `x1.5px` from counting as a number; names, paths and strings are removed
 * first by {@link withoutNonValues}.
 */
const PX_VALUE = /(?<![\w.])[-+]?(?:\d+(?:\.\d*)?|\.\d+)px\b/i;

/**
 * Drops what can spell `px` without being a length: quoted strings
 * (`content-['13px']`), `url(...)` arguments and `--custom-property` names,
 * and turns Tailwind's `_` back into the space it stands for.
 */
function withoutNonValues(content: string): string {
  return content
    .replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "")
    .replace(/url\([^)]*\)/gi, "url()")
    .replace(/--[\w-]+/g, "")
    .replace(/_/g, " ");
}

/**
 * Where the utility of a `/[...]` modifier starts, given the index of its `/`:
 * `text-sm` in `text-sm/[13px]`, `text-(length:--text-meta)` in
 * `text-(length:--text-meta)/[13px]`. Walks back over the class token, keeping
 * brackets and parentheses whole, and stops at whitespace, a quote, or a
 * variant `:` or `!` outside them. Returns the `[` index (no utility) when
 * nothing precedes the `/`.
 */
function modifiedUtilityStart(source: string, slash: number): number {
  let depth = 0;
  let start = slash;
  while (start > 0) {
    const char = source.charAt(start - 1);
    if (char === ")" || char === "]") depth += 1;
    else if (char === "(" || char === "[") {
      if (depth === 0) break;
      depth -= 1;
    } else if (/[\s"'`]/.test(char)) break;
    else if (depth === 0 && (char === ":" || char === "!")) break;
    start -= 1;
  }
  return start === slash ? slash + 1 : start;
}

/**
 * Every Tailwind arbitrary segment in `source` with the utility it belongs to.
 * At each `[` the scan walks to the matching `]` by depth, so nested values such
 * as `grid-cols-[[sidebar]_13px_[main]_1fr]` stay whole. Variants and `!` sit
 * outside the result (`md:text-[13px]!` gives `text-[13px]`). A bracket that
 * holds whitespace or never closes is not a class segment; neither is one
 * without a utility name unless it is an arbitrary property. In both cases the
 * scan moves on one character, so brackets inside it are still seen. A
 * `/[...]` modifier (`text-sm/[13px]`, an arbitrary line-height) is reported
 * with the utility before its slash.
 */
function arbitrarySegments(source: string): Array<{ literal: string; content: string }> {
  const segments: Array<{ literal: string; content: string }> = [];
  let index = 0;
  while (index < source.length) {
    if (source[index] !== "[") {
      index += 1;
      continue;
    }
    let close = -1;
    let depth = 0;
    for (let cursor = index; cursor < source.length; cursor += 1) {
      const char = source.charAt(cursor);
      if (/\s/.test(char)) break;
      if (char === "[") depth += 1;
      if (char === "]") depth -= 1;
      if (depth === 0) {
        close = cursor;
        break;
      }
    }
    let start = index;
    if (source.charAt(index - 1) === "/") {
      start = modifiedUtilityStart(source, index - 1);
    } else {
      while (start > 0 && UTILITY_CHAR.test(source.charAt(start - 1))) start -= 1;
    }
    const content = close === -1 ? "" : source.slice(index + 1, close);
    if (close === -1 || (start === index && !ARBITRARY_PROPERTY.test(content))) {
      index += 1;
      continue;
    }
    segments.push({ literal: source.slice(start, close + 1), content });
    index = close + 1;
  }
  return segments;
}

/** One registered hardcoded pixel value that has no matching token. */
export interface PxException {
  /** Basename of the component file, e.g. `data-table.tsx`. */
  file: string;
  /** The exact utility as written in the source, e.g. `text-[11px]`. */
  literal: string;
  /** One sentence on why no token applies; must not be empty. */
  reason: string;
}

/** A hardcoded pixel value that no exception covers. */
export interface PxViolation {
  /** Basename of the component file. */
  file: string;
  /** The offending utility, e.g. `text-[13px]`. */
  literal: string;
}

/** Why `ring-[3px]` is registered for every primitive that draws the focus ring. */
const FOCUS_RING_REASON =
  "The 3px focus ring every control shares (design-gaps G-02, G-04); there is no ring width token.";

/** The registered hardcoded pixel values of components/ui (ui-design §B). */
export const PX_EXCEPTIONS: ReadonlyArray<PxException> = [
  {
    file: "data-table.tsx",
    literal: "text-[11px]",
    reason:
      "The prototype header is 11px (data-table.md) and the type scale starts at 12px, so --text-label would enlarge it.",
  },
  {
    file: "switch.tsx",
    literal: "h-[22px]",
    reason: "The 22px track height is a toggle-switch.md literal with no size token.",
  },
  {
    file: "switch.tsx",
    literal: "p-[3px]",
    reason: "The 3px track inset is a toggle-switch.md literal; the spacing scale starts at 4px.",
  },
  {
    file: "switch.tsx",
    literal: "translate-x-[18px]",
    reason:
      "The thumb travel follows from the 40px track, 3px inset and 16px thumb (40 - 16 - 3 - 3).",
  },
  {
    file: "button.tsx",
    literal: "ring-[3px]",
    reason: FOCUS_RING_REASON,
  },
  {
    file: "button.tsx",
    literal: "border-[1.5px]",
    reason:
      "The prototype's delete button of the marked list (#1162), and the step and type buttons of the relation preview (`primary-solid`, `primary-outline`, #1177), have a 1.5px border; there is no border width token.",
  },
  {
    file: "breadcrumb.tsx",
    literal: "ring-[3px]",
    reason: FOCUS_RING_REASON,
  },
  {
    file: "content-tabs.tsx",
    literal: "ring-[3px]",
    reason: FOCUS_RING_REASON,
  },
  {
    file: "empty.tsx",
    literal: "max-w-[520px]",
    reason:
      "The table-cell empty state is at most 520px wide (empty-state.md .empty-state-cell); there is no width token.",
  },
  {
    file: "empty.tsx",
    literal: "text-[20px]",
    reason:
      "The table-cell empty state's title is 20px (empty-state.md .empty-state-cell), between --text-h3 (18px) and --text-h2 (24px).",
  },
  {
    file: "content-tabs.tsx",
    literal: "shadow-[inset_0_-2px_0_var(--border)]",
    reason:
      "The 2px tab-strip underline is the content-tabs.md literal, matched by each tab's -2px offset; there is no border width token.",
  },
  {
    file: "data-table.tsx",
    literal: "ring-[3px]",
    reason: FOCUS_RING_REASON,
  },
  {
    file: "dialog.tsx",
    literal: "ring-[3px]",
    reason: FOCUS_RING_REASON,
  },
  {
    file: "input.tsx",
    literal: "ring-[3px]",
    reason: FOCUS_RING_REASON,
  },
  {
    file: "list-toolbar.tsx",
    literal: "ring-[3px]",
    reason: FOCUS_RING_REASON,
  },
  {
    file: "pagination.tsx",
    literal: "ring-[3px]",
    reason: FOCUS_RING_REASON,
  },
  {
    file: "sheet.tsx",
    literal: "ring-[3px]",
    reason: FOCUS_RING_REASON,
  },
  {
    file: "toast.tsx",
    literal: "ring-[3px]",
    reason: FOCUS_RING_REASON,
  },
  {
    file: "textarea.tsx",
    literal: "ring-[3px]",
    reason: FOCUS_RING_REASON,
  },
  {
    file: "tooltip.tsx",
    literal: "text-[11px]",
    reason:
      'The help button\'s "?" is 11px (tooltip.md, task-config.css .field-help-tooltip) and the type scale starts at 12px, which would crowd the 16px circle.',
  },
  {
    file: "toast.tsx",
    literal: "w-[min(384px,calc(100vw-32px))]",
    reason:
      "The container width is the toast.md literal min(384px, viewport - 32px); no size token equals 384px.",
  },
  {
    file: "tooltip.tsx",
    literal: "max-w-[min(280px,calc(100vw-32px))]",
    reason:
      "The nav-hint bubble is at most min(280px, viewport - 32px) wide (prototype .nav-disabled-bubble, tooltip.md 導覽項說明); no size token equals 280px.",
  },
];

/** Turns a glob key (`./name.tsx`) into the basename used by the exception list. */
function basename(path: string): string {
  return path.replace(/^\.\//, "");
}

/** The component sources the px rule covers: every file except tests, by basename. */
function componentFiles(sources: Readonly<Record<string, string>>): Map<string, string> {
  const files = new Map<string, string>();
  for (const [path, source] of Object.entries(sources)) {
    if (!path.endsWith(".test.tsx")) {
      files.set(basename(path), source);
    }
  }
  return files;
}

/** Every distinct utility in one source whose arbitrary segment holds a px value. */
function pxLiterals(source: string): Set<string> {
  const literals = new Set<string>();
  for (const { literal, content } of arbitrarySegments(source)) {
    if (PX_VALUE.test(withoutNonValues(content))) {
      literals.add(literal);
    }
  }
  return literals;
}

/** The hardcoded px utilities `text` contains, for the rule's self-tests. */
function pxLiteralsOf(text: string): string[] {
  return Array.from(pxLiterals(text));
}

/**
 * Lists the hardcoded pixel utilities in the component files that the
 * exception list does not register. Test files are never scanned.
 */
export function findPxViolations(
  sources: Readonly<Record<string, string>>,
  exceptions: ReadonlyArray<PxException>,
): PxViolation[] {
  const violations: PxViolation[] = [];
  for (const [file, source] of componentFiles(sources)) {
    for (const literal of pxLiterals(source)) {
      const registered = exceptions.some(
        (exception) => exception.file === file && exception.literal === literal,
      );
      if (!registered) {
        violations.push({ file, literal });
      }
    }
  }
  return violations;
}

/**
 * Lists the problems with the exception list itself: an entry whose file is
 * not a component file in scope, whose file no longer contains the literal
 * (stale), or whose reason is empty.
 */
export function validateExceptions(
  sources: Readonly<Record<string, string>>,
  exceptions: ReadonlyArray<PxException>,
): string[] {
  const files = componentFiles(sources);
  const problems: string[] = [];
  for (const exception of exceptions) {
    const label = `${exception.file} ${exception.literal}`;
    if (exception.reason.trim() === "") {
      problems.push(`${label}: the reason is empty`);
    }
    const source = files.get(exception.file);
    if (source === undefined) {
      problems.push(`${label}: the file is not a component file in scope`);
    } else if (!pxLiterals(source).has(exception.literal)) {
      problems.push(`${label}: stale exception, the file no longer contains the literal`);
    }
  }
  return problems;
}

/** Renders violations as the failure message a developer reads. */
function describeViolations(violations: ReadonlyArray<PxViolation>): string {
  return violations
    .map(
      ({ file, literal }) =>
        `${file} writes ${literal}: use a token, or register it in PX_EXCEPTIONS with a reason`,
    )
    .join("\n");
}

describe("components/ui writes no hardcoded px value", () => {
  it("recognises the hardcoded forms and leaves scale classes, other units and tokens alone", () => {
    for (const literal of ["text-[13px]", "h-[22px]", "p-[3px]", "ring-[3px]"]) {
      expect(pxLiteralsOf(literal)).toEqual([literal]);
    }
    for (const allowed of ["p-3.5", "text-(length:--text-meta)", "tracking-[0.05em]"]) {
      expect(pxLiteralsOf(allowed)).toEqual([]);
    }
  });

  it("recognises signed, decimal, important, variant, type-hinted and arbitrary-property px forms", () => {
    const cases: ReadonlyArray<[string, string]> = [
      ["-translate-x-[-18px]", "-translate-x-[-18px]"],
      ["mt-[1.5px]", "mt-[1.5px]"],
      ["text-[.5px]", "text-[.5px]"],
      ["text-[-.5px]", "text-[-.5px]"],
      ["text-[13px]!", "text-[13px]"],
      ["!text-[13px]", "text-[13px]"],
      ["md:text-[13px]", "text-[13px]"],
      ["text-[length:13px]", "text-[length:13px]"],
      ["[font-size:13px]", "[font-size:13px]"],
      ["md:[font-size:13px]", "[font-size:13px]"],
    ];
    for (const [source, literal] of cases) {
      expect(findPxViolations({ "./widget.tsx": `<p className="${source}" />` }, [])).toEqual([
        { file: "widget.tsx", literal },
      ]);
    }
    for (const allowed of [
      "text-[length:var(--text-meta)]",
      "[font-size:var(--text-meta)]",
      "w-[50%]",
    ]) {
      expect(pxLiteralsOf(allowed)).toEqual([]);
    }
  });

  it("scans a nested arbitrary value to its matching bracket", () => {
    const cases: ReadonlyArray<[string, string]> = [
      ["grid-cols-[[sidebar]_13px_[main]_1fr]", "grid-cols-[[sidebar]_13px_[main]_1fr]"],
      ["md:grid-cols-[[a]_1fr_[b]_minmax(0,24px)]", "grid-cols-[[a]_1fr_[b]_minmax(0,24px)]"],
      ["[grid-template-columns:[a]_13px]", "[grid-template-columns:[a]_13px]"],
    ];
    for (const [source, literal] of cases) {
      expect(pxLiteralsOf(`<p className="${source}" />`)).toEqual([literal]);
    }
    expect(pxLiteralsOf('cn(["text-[13px]"])')).toEqual(["text-[13px]"]);
  });

  it("catches an arbitrary line-height modifier and reports it with its utility", () => {
    const cases: ReadonlyArray<[string, string]> = [
      ["text-sm/[13px]", "text-sm/[13px]"],
      ["text-(length:--text-meta)/[13px]", "text-(length:--text-meta)/[13px]"],
      ["md:text-sm/[13px]!", "text-sm/[13px]"],
    ];
    for (const [source, literal] of cases) {
      expect(pxLiteralsOf(`<p className="${source}" />`)).toEqual([literal]);
    }
    for (const allowed of ["text-sm/[1.5]", "text-(length:--text-meta)/[1.5]", "bg-primary/50"]) {
      expect(pxLiteralsOf(`<p className="${allowed}" />`)).toEqual([]);
    }
  });

  it("does not count custom property names, url paths or quoted strings as px", () => {
    for (const allowed of [
      "w-[var(--space-2px)]",
      "bg-[url(/icons/icon-13px.svg)]",
      "content-['13px']",
      'content-["13px"]',
    ]) {
      expect(pxLiteralsOf(`<p className="${allowed}" />`)).toEqual([]);
    }
  });

  it("finds px inside calc and in uppercase units, but not token references or percentages", () => {
    const cases: ReadonlyArray<[string, string]> = [
      ["text-[calc(13px)]", "text-[calc(13px)]"],
      ["[font-size:calc(13px)]", "[font-size:calc(13px)]"],
      ["text-[length:calc(13px)]", "text-[length:calc(13px)]"],
      ["text-[length:13PX]", "text-[length:13PX]"],
      ["[font-size:13PX]", "[font-size:13PX]"],
      ["md:h-[calc(100%-3px)]", "h-[calc(100%-3px)]"],
    ];
    for (const [source, literal] of cases) {
      expect(findPxViolations({ "./widget.tsx": `<p className="${source}" />` }, [])).toEqual([
        { file: "widget.tsx", literal },
      ]);
    }
    for (const allowed of [
      "text-[length:var(--text-meta)]",
      "[font-size:var(--text-meta)]",
      "text-[var(--text-meta)]",
      "w-[50%]",
      "aria-[current=page]:bg-primary [&_svg]:size-3.5",
    ]) {
      expect(findPxViolations({ "./widget.tsx": `<p className="${allowed}" />` }, [])).toEqual([]);
    }
  });

  it("blocks a new hardcoded px font size that is not registered", () => {
    const violations = findPxViolations(
      { "./widget.tsx": '<p className="text-[13px] text-muted-foreground" />' },
      [],
    );

    expect(violations).toEqual([{ file: "widget.tsx", literal: "text-[13px]" }]);
    expect(describeViolations(violations)).toContain("widget.tsx writes text-[13px]");
    expect(describeViolations(violations)).toContain("register it in PX_EXCEPTIONS with a reason");
  });

  it("passes when every hardcoded px value is registered with a reason", () => {
    const sources = { "./widget.tsx": '<span className="h-[22px] focus-visible:ring-[3px]" />' };
    const exceptions = [
      { file: "widget.tsx", literal: "h-[22px]", reason: "Track height of the component spec." },
      { file: "widget.tsx", literal: "ring-[3px]", reason: "Shared focus ring width." },
    ];

    expect(findPxViolations(sources, exceptions)).toEqual([]);
    expect(validateExceptions(sources, exceptions)).toEqual([]);
  });

  it("fails a stale exception whose file no longer contains the literal", () => {
    const problems = validateExceptions({ "./widget.tsx": '<span className="h-6" />' }, [
      { file: "widget.tsx", literal: "h-[22px]", reason: "Track height of the component spec." },
    ]);

    expect(problems).toEqual([
      "widget.tsx h-[22px]: stale exception, the file no longer contains the literal",
    ]);
  });

  it("fails an exception whose reason is empty", () => {
    const problems = validateExceptions({ "./widget.tsx": '<span className="h-[22px]" />' }, [
      { file: "widget.tsx", literal: "h-[22px]", reason: "  " },
    ]);

    expect(problems).toEqual(["widget.tsx h-[22px]: the reason is empty"]);
  });

  it("fails an exception registered for a test file or a file that does not exist", () => {
    const sources = {
      "./widget.tsx": '<span className="h-6" />',
      "./widget.test.tsx": 'expect(el).toHaveClass("ring-[3px]")',
    };
    const problems = validateExceptions(sources, [
      { file: "widget.test.tsx", literal: "ring-[3px]", reason: "Asserted focus ring." },
      { file: "missing.tsx", literal: "ring-[3px]", reason: "Shared focus ring width." },
    ]);

    expect(problems).toEqual([
      "widget.test.tsx ring-[3px]: the file is not a component file in scope",
      "missing.tsx ring-[3px]: the file is not a component file in scope",
    ]);
  });

  it("ignores hardcoded px values inside test files", () => {
    const sources = {
      "./widget.tsx": '<button className="focus-visible:ring-[3px]" />',
      "./widget.test.tsx": 'expect(button).toHaveClass("focus-visible:ring-[3px]", "h-[22px]")',
    };
    const exceptions = [
      { file: "widget.tsx", literal: "ring-[3px]", reason: "Shared focus ring width." },
    ];

    expect(findPxViolations(sources, exceptions)).toEqual([]);
    expect(validateExceptions(sources, exceptions)).toEqual([]);
  });

  it("finds only registered exceptions in the real components, none of them stale", () => {
    expect(describeViolations(findPxViolations(sources, PX_EXCEPTIONS))).toBe("");
    expect(validateExceptions(sources, PX_EXCEPTIONS)).toEqual([]);
  });
});

/** The shadcn mapping layer, read as text (a glob keeps it out of the import graph). */
const themeSources = import.meta.glob<string>("../../styles/theme.css", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("the shadcn mapping layer", () => {
  it("neither declares nor references a data-palette.css variable", () => {
    const themes = Object.values(themeSources);

    expect(themes).toHaveLength(1);
    for (const theme of themes) {
      expect(theme.length).toBeGreaterThan(0);
      expect(theme).not.toMatch(DATA_TOKEN);
    }
  });
});

/**
 * The look of headings and dialogs is written in one place each
 * (prototype-headings-dialog design D4): a page picks `font-heading`,
 * `heading-card` or an option of the shared component, and never writes the
 * typeface itself. Sources are read as text, as in token-aliases.test.ts.
 */
import { describe, expect, it } from "vitest";

/** Raw source of every file under `frontend/src`, keyed by its root-relative path. */
const sources = import.meta.glob<string>("/src/**/*.{ts,tsx,css}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Test files name the things they forbid, so they are left out of every scan. */
const TEST_FILE = /\.test(?:-helper)?\.tsx?$/;

/** The mapping layer and the two brand marks, which are part of the logo and not headings. */
const MAY_NAME_THE_SERIF_TOKEN = [
  "/src/components/app-shell/brand-bar.tsx",
  "/src/features/auth/auth-layout.tsx",
  "/src/styles/theme.css",
];

/** Every non-test file that names the `--font-serif-display` token. */
function filesNamingTheSerifToken(files: Readonly<Record<string, string>>): string[] {
  return Object.entries(files)
    .filter(([path, source]) => !TEST_FILE.test(path) && source.includes("--font-serif-display"))
    .map(([path]) => path)
    .sort();
}

describe("the heading typeface is chosen in one place", () => {
  it("names a file that writes the token itself, and leaves tests out", () => {
    const files = {
      "/src/features/a/header.tsx": '<h1 className="font-(family-name:--font-serif-display)" />',
      "/src/features/a/header.test.tsx": '"--font-serif-display"',
      "/src/features/b/header.tsx": '<h1 className="font-heading" />',
    };
    expect(filesNamingTheSerifToken(files)).toEqual(["/src/features/a/header.tsx"]);
  });

  it("finds the token only in the mapping layer and the two brand marks", () => {
    expect(filesNamingTheSerifToken(sources)).toEqual(MAY_NAME_THE_SERIF_TOKEN);
  });
});

/**
 * Where dialogs are checked so far; components/ui/ is where the look is
 * written.
 */
const DIALOG_USERS = [
  "/src/components/app-shell/",
  "/src/features/admin/",
  "/src/features/task-management/task-list/",
  "/src/features/task-management/task-new/",
];
const DIALOG_SOURCE = "/src/components/ui/";

/** The shared parts, and what a caller must not write on each: the shared look, not its place or colour. */
const LOOK: Readonly<Record<string, RegExp>> = {
  // Width, padding, corners, shadow.
  DialogContent: /^(?:(?:min-|max-)?w-|size-|p[xytrblse]?-|rounded|shadow)/,
  // Padding.
  DialogHeader: /^p[xytrblse]?-/,
  // The line, padding, direction.
  DialogFooter: /^(?:border|p[xytrblse]?-|flex-(?:row|col))/,
  // Typeface, size, weight.
  DialogTitle:
    /^(?:font-|heading-card$|text-(?:xs|sm|base|lg|\d?xl)(?:\/|$)|text-[([](?:length:|\d))/,
};

/** The opening tag that starts at `start`: up to the first `>` outside braces and quotes. */
function openingTag(source: string, start: number): string {
  let depth = 0;
  let quote = "";
  for (let index = start; index < source.length; index += 1) {
    const char = source.charAt(index);
    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "{") depth += 1;
    else if (char === "}") depth -= 1;
    else if (char === ">" && depth === 0) return source.slice(start, index + 1);
  }
  return source.slice(start);
}

/** Every class name in the strings of a tag's own `className`. */
function ownClasses(tag: string): string[] {
  const at = tag.search(/\sclassName=/);
  if (at === -1) return [];
  const value = tag.slice(at + tag.slice(at).indexOf("=") + 1);
  const expression = value.startsWith("{") ? value.slice(0, closingBrace(value) + 1) : value;
  const strings = value.startsWith("{")
    ? Array.from(expression.matchAll(/(["'`])((?:(?!\1)[\s\S])*)\1/g), (match) => match[2] ?? "")
    : [/^(["'])([\s\S]*?)\1/.exec(value)?.[2] ?? ""];
  return strings.flatMap((text) => text.split(/\s+/)).filter((name) => name !== "");
}

/** Where the brace that opens `text` closes. */
function closingBrace(text: string): number {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text.charAt(index) === "{") depth += 1;
    else if (text.charAt(index) === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return text.length;
}

/** A class name without its variants (`sm:`, `hover:`) and its important mark. */
function bare(name: string): string {
  const variants = /^(?:[\w-]+(?:\[[^\]]*\]|\([^)]*\))?(?:\/[\w-]+)?:|\[[^\]]*\]:)+/;
  return name.replace(variants, "").replace(/^!|!$/g, "");
}

/** Every `file: <Part> class` where a file restyles a shared part of the dialog. */
function restyledDialogParts(files: Readonly<Record<string, string>>): string[] {
  const found: string[] = [];
  for (const [path, source] of Object.entries(files)) {
    if (TEST_FILE.test(path)) continue;
    for (const match of source.matchAll(/<(Dialog(?:Content|Header|Footer|Title))\b/g)) {
      const part = match[1] ?? "";
      const look = LOOK[part];
      if (look === undefined) continue;
      for (const name of ownClasses(openingTag(source, match.index))) {
        if (look.test(bare(name))) found.push(`${path}: <${part}> ${name}`);
      }
    }
  }
  return found;
}

describe("no caller restyles the shared dialog", () => {
  it("names the file and the class for a restyled panel, title block, actions row and title", () => {
    const files = {
      "/src/a.tsx": `<DialogContent
        role="alertdialog"
        onOpenAutoFocus={(event) => { if (a > b) event.preventDefault(); }}
        className="text-center sm:max-w-100"
      >
        <DialogHeader className="pr-0">
          <DialogTitle className={cn("text-error", wide && "font-semibold")}>x</DialogTitle>
        </DialogHeader>
        <DialogFooter className={"border-t border-border sm:flex-row pt-(--space-lg)"} />
      </DialogContent>`,
      "/src/b.tsx": `<DialogContent className="gap-0 p-(--space-lg) rounded-lg shadow-card">
        <DialogTitle className="text-(length:--text-h3) text-xl heading-card">x</DialogTitle>
      </DialogContent>`,
    };
    expect(restyledDialogParts(files)).toEqual([
      "/src/a.tsx: <DialogContent> sm:max-w-100",
      "/src/a.tsx: <DialogHeader> pr-0",
      "/src/a.tsx: <DialogTitle> font-semibold",
      "/src/a.tsx: <DialogFooter> border-t",
      "/src/a.tsx: <DialogFooter> border-border",
      "/src/a.tsx: <DialogFooter> sm:flex-row",
      "/src/a.tsx: <DialogFooter> pt-(--space-lg)",
      "/src/b.tsx: <DialogContent> p-(--space-lg)",
      "/src/b.tsx: <DialogContent> rounded-lg",
      "/src/b.tsx: <DialogContent> shadow-card",
      "/src/b.tsx: <DialogTitle> text-(length:--text-h3)",
      "/src/b.tsx: <DialogTitle> text-xl",
      "/src/b.tsx: <DialogTitle> heading-card",
    ]);
  });

  it("leaves the elements inside the dialog, the title block's margin and the title's colour alone", () => {
    const files = {
      "/src/a.tsx": `<DialogContent size="sm" className="flex max-h-[88vh] flex-col text-center">
        <DialogHeader className="mb-(--space-md)">
          <DialogTitle className="text-error">x</DialogTitle>
        </DialogHeader>
        <pre className="rounded-md border p-(--space-md) font-mono text-xl" />
        <DialogFooter divided>
          <button className="w-full px-4 font-bold" />
        </DialogFooter>
      </DialogContent>`,
      "/src/a.test.tsx": '<DialogContent className="max-w-100" />',
    };
    expect(restyledDialogParts(files)).toEqual([]);
  });

  it("finds none in the checked files", () => {
    const checked = Object.fromEntries(
      Object.entries(sources).filter(
        ([path]) =>
          !path.startsWith(DIALOG_SOURCE) &&
          DIALOG_USERS.some((directory) => path.startsWith(directory)),
      ),
    );
    expect(Object.values(checked).some((source) => source.includes("<DialogContent"))).toBe(true);
    expect(restyledDialogParts(checked)).toEqual([]);
  });
});

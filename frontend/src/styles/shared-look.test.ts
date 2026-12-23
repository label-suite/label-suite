/**
 * The look of headings and dialogs is written in one place each
 * (prototype-headings-dialog design D4): a page picks `font-heading`,
 * `heading-card` or an option of the shared component, and never writes the
 * typeface itself. Sources are read as text, as in token-aliases.test.ts.
 */
import ts from "typescript";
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
 * Where dialogs are checked: every source, except components/ui/, where the
 * look is written.
 */
const DIALOG_USERS = ["/src/"];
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

/** The classes of `a && "x"` (the right side only), and of `a || "x"` and `a ?? "x"` (both sides). */
function binaryClasses(node: ts.BinaryExpression): string[] | null {
  const kind = node.operatorToken.kind;
  // The condition of `condition && "classes"` is not a class.
  if (kind === ts.SyntaxKind.AmpersandAmpersandToken) return staticClasses(node.right);
  if (kind !== ts.SyntaxKind.BarBarToken && kind !== ts.SyntaxKind.QuestionQuestionToken) {
    return null;
  }
  const left = staticClasses(node.left);
  const right = staticClasses(node.right);
  return left === null || right === null ? null : [...left, ...right];
}

/**
 * The class names an expression writes, when it is only string literals,
 * `cn(...)` of such, or a choice between them; `null` when any part cannot be
 * read without running the code.
 */
function staticClasses(node: ts.Expression): string[] | null {
  if (ts.isStringLiteralLike(node)) return node.text.split(/\s+/).filter((name) => name !== "");
  if (ts.isParenthesizedExpression(node)) return staticClasses(node.expression);
  if (ts.isConditionalExpression(node)) {
    const whenTrue = staticClasses(node.whenTrue);
    const whenFalse = staticClasses(node.whenFalse);
    return whenTrue === null || whenFalse === null ? null : [...whenTrue, ...whenFalse];
  }
  if (ts.isBinaryExpression(node)) return binaryClasses(node);
  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "cn"
  ) {
    const all: string[] = [];
    for (const argument of node.arguments) {
      const classes = staticClasses(argument);
      if (classes === null) return null;
      all.push(...classes);
    }
    return all;
  }
  return null;
}

/** Whether `node` is a call of `closeEvents(...)`. */
function isCloseEventsCall(node: ts.Expression): boolean {
  return (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "closeEvents"
  );
}

/**
 * A spread is allowed only when it is `closeEvents(...)` itself, or an
 * identifier that the same file declares as a `const` initialised by such a
 * call. The helper returns only event handlers, so it cannot carry a
 * `className`; any other spread could, and is reported.
 */
function spreadsOnlyCloseEvents(node: ts.Expression, tree: ts.SourceFile): boolean {
  if (isCloseEventsCall(node)) return true;
  if (!ts.isIdentifier(node)) return false;
  let allowed = false;
  const visit = (child: ts.Node): void => {
    if (
      ts.isVariableDeclaration(child) &&
      ts.isIdentifier(child.name) &&
      child.name.text === node.text &&
      child.initializer !== undefined &&
      isCloseEventsCall(child.initializer) &&
      ts.isVariableDeclarationList(child.parent) &&
      (child.parent.flags & ts.NodeFlags.Const) !== 0
    ) {
      allowed = true;
    }
    ts.forEachChild(child, visit);
  };
  visit(tree);
  return allowed;
}

/** The own class names of one dialog part, or why they cannot be read. */
type OwnClasses = { classes: string[] } | { unreadable: string };

/** What a part's own attributes say about its look: its class names, or a reason to distrust them. */
function ownClasses(attributes: ts.JsxAttributes, tree: ts.SourceFile): OwnClasses {
  const classes: string[] = [];
  for (const attribute of attributes.properties) {
    if (ts.isJsxSpreadAttribute(attribute)) {
      if (spreadsOnlyCloseEvents(attribute.expression, tree)) continue;
      return { unreadable: "a spread of props" };
    }
    if (attribute.name.getText() !== "className") continue;
    const value = attribute.initializer;
    if (value === undefined) continue;
    const found = ts.isStringLiteral(value)
      ? staticClasses(value)
      : ts.isJsxExpression(value) && value.expression !== undefined
        ? staticClasses(value.expression)
        : null;
    if (found === null) return { unreadable: "a className that is not string literals" };
    classes.push(...found);
  }
  return { classes };
}

/** A class name without its variants (`sm:`, `hover:`) and its important mark. */
function bare(name: string): string {
  const variants = /^(?:[\w-]+(?:\[[^\]]*\]|\([^)]*\))?(?:\/[\w-]+)?:|\[[^\]]*\]:)+/;
  return name.replace(variants, "").replace(/^!|!$/g, "");
}

/**
 * Every `file: <Part> class` where a file restyles a shared part of the dialog,
 * and every `file: <Part> <reason>` where a part's look cannot be read from the
 * source (the check fails closed).
 */
function restyledDialogParts(files: Readonly<Record<string, string>>): string[] {
  const found: string[] = [];
  for (const [path, source] of Object.entries(files)) {
    if (TEST_FILE.test(path)) continue;
    // A tag name stands in the source literally, so a file naming no part has no element to read: skip the parse.
    if (!Object.keys(LOOK).some((part) => source.includes(part))) continue;
    const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node: ts.Node): void => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const part = node.tagName.getText();
        const look = LOOK[part];
        if (look !== undefined) {
          const own = ownClasses(node.attributes, tree);
          if ("unreadable" in own) found.push(`${path}: <${part}> ${own.unreadable}`);
          else {
            for (const name of own.classes) {
              if (look.test(bare(name))) found.push(`${path}: <${part}> ${name}`);
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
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

  it("reports what it cannot read: a className held in a variable or a style object, and a spread", () => {
    const files = {
      "/src/a.tsx": `<DialogContent className={panelClass}>x</DialogContent>`,
      "/src/b.tsx": `<DialogFooter className={styles.dialog} />`,
      "/src/c.tsx": `<DialogContent {...props}>x</DialogContent>`,
    };
    expect(restyledDialogParts(files)).toEqual([
      "/src/a.tsx: <DialogContent> a className that is not string literals",
      "/src/b.tsx: <DialogFooter> a className that is not string literals",
      "/src/c.tsx: <DialogContent> a spread of props",
    ]);
  });

  it("allows a spread of closeEvents(...), or of a const that holds its result, and no other", () => {
    const files = {
      "/src/a.tsx": `<DialogContent {...closeEvents({ onClose })}>x</DialogContent>`,
      "/src/b.tsx": `const events = closeEvents({ onClose });
        const f = () => <DialogContent {...events}>x</DialogContent>;`,
      "/src/c.tsx": `const events = useThing();
        const f = () => <DialogContent {...events}>x</DialogContent>;`,
    };
    expect(restyledDialogParts(files)).toEqual(["/src/c.tsx: <DialogContent> a spread of props"]);
  });

  it("reads cn() of literals and a condition between literals", () => {
    const files = {
      "/src/a.tsx": `<DialogHeader className={cn("mb-(--space-md)", isError && "text-error")} />`,
      "/src/b.tsx": `<DialogTitle className={isError ? "text-error" : "text-ink"} />`,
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

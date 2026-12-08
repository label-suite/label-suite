// Tests for the pure parts of scripts/compare-prototype-styles.mjs. The browser
// run is covered by compare-prototype-styles-browser.test.mjs, which needs a
// Playwright Chromium. Run: node --test scripts/tests/
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  createCleanup,
  diffDeclarations,
  diffElements,
  formatReport,
  linksTokens,
  parseArgs,
  PROPS,
  RESERVED_PORTS,
  summarizeDeclarations,
  THEMES,
  tokenPages,
} from "../compare-prototype-styles.mjs";

const capture = (vars = {}, elements = [], status = 200) => ({ status, vars, elements });
const el = (key, styles = { color: "rgb(0, 0, 0)" }, extra = {}) => ({
  key,
  styles,
  before: null,
  after: null,
  ...extra,
});
const where = { page: "pages/a.html", theme: "dark" };

test("parseArgs reads the base ref and defaults", () => {
  assert.deepEqual(parseArgs(["--base", "origin/main"]), {
    base: "origin/main",
    pages: null,
    limit: 50,
  });
});

test("parseArgs reads a page list and a limit", () => {
  assert.deepEqual(
    parseArgs(["--base", "abc", "--pages", "a.html, pages/b.html", "--limit", "0"]),
    {
      base: "abc",
      pages: ["a.html", "pages/b.html"],
      limit: 0,
    },
  );
});

test("parseArgs refuses a missing base, a flag without value, unknown flags and a bad limit", () => {
  assert.throws(() => parseArgs([]), /--base is required/);
  assert.throws(() => parseArgs(["--base"]), /--base needs a value/);
  assert.throws(() => parseArgs(["--base", "--pages", "a.html"]), /--base needs a value/);
  assert.throws(() => parseArgs(["--base", "x", "--head", "y"]), /unknown argument --head/);
  assert.throws(
    () => parseArgs(["--base", "x", "--limit", "-1"]),
    /--limit must be a whole number/,
  );
});

test("linksTokens finds a tokens.css stylesheet link in any attribute order", () => {
  assert.equal(linksTokens('<link rel="stylesheet" href="../../assets/tokens.css" />'), true);
  assert.equal(linksTokens("<LINK href='assets/tokens.css?v=2' rel=stylesheet>"), true);
  assert.equal(linksTokens('<link rel="stylesheet" href="assets/data-palette.css">'), false);
  assert.equal(linksTokens('<link rel="stylesheet" href="assets/my-tokens.css.bak">'), false);
  assert.equal(linksTokens("/* tokens.css */ <script src='x.js'></script>"), false);
});

test("tokenPages keeps every page of either tree that links tokens.css, sorted", () => {
  const link = '<link rel="stylesheet" href="assets/tokens.css">';
  const base = { "pages/b.html": link, "index.html": "<p>no tokens</p>", "pages/gone.html": link };
  const head = { "pages/b.html": link, "a.html": link, "pages/x.js": link };
  assert.deepEqual(tokenPages(base, head), ["a.html", "pages/b.html", "pages/gone.html"]);
});

test("diffElements reports nothing for identical captures, whatever the declarations", () => {
  const a = capture({ "--x": "#fff" }, [el("div.a")]);
  const b = capture({ "--x": "#000", "--y": "1px" }, [el("div.a")]);
  assert.deepEqual(diffElements(a, b, where), []);
});

test("diffDeclarations names changed, added and removed custom properties", () => {
  assert.deepEqual(
    diffDeclarations(
      { "--changed": "#111", "--gone": "1px" },
      { "--changed": "#222", "--new": "2px" },
    ),
    ["--changed: #111 -> #222", "--gone: removed (was 1px)", "--new: added (2px)"],
  );
});

test("diffElements names each element property that differs", () => {
  const diffs = diffElements(
    capture({}, [el("body", { color: "rgb(0, 0, 0)", "font-size": "14px" })]),
    capture({}, [el("body", { color: "rgb(1, 1, 1)", "font-size": "14px" })]),
    where,
  );
  assert.deepEqual(diffs, ["pages/a.html [dark] #0 body color: rgb(0, 0, 0) -> rgb(1, 1, 1)"]);
});

test("diffElements compares ::before and ::after, and notices one that appears", () => {
  const diffs = diffElements(
    capture({}, [el("span.toggle", {}, { before: { "background-color": "rgb(255, 255, 255)" } })]),
    capture({}, [
      el(
        "span.toggle",
        {},
        { before: { "background-color": "rgb(0, 0, 0)" }, after: { color: "red" } },
      ),
    ]),
    where,
  );
  assert.deepEqual(diffs, [
    "pages/a.html [dark] #0 span.toggle::before background-color: rgb(255, 255, 255) -> rgb(0, 0, 0)",
    "pages/a.html [dark] #0 span.toggle::after: added",
  ]);
});

test("diffElements reports a different element count and a different element at one index", () => {
  const diffs = diffElements(
    capture({}, [el("body"), el("div.card")]),
    capture({}, [el("body"), el("span"), el("p")]),
    where,
  );
  assert.deepEqual(diffs, [
    "pages/a.html [dark] element count: 2 -> 3",
    "pages/a.html [dark] element #1: div.card -> span",
  ]);
});

test("diffElements reports a page that only one tree serves", () => {
  const diffs = diffElements(capture({}, [], 404), capture({ "--x": "1" }, [el("body")]), where);
  assert.deepEqual(diffs, [
    "pages/a.html [dark] HTTP status: 404 -> 200",
    "pages/a.html [dark] element count: 0 -> 1",
  ]);
});

test("summarizeDeclarations lists each declaration difference once per theme with its page count", () => {
  const summary = summarizeDeclarations([
    { page: "a.html", theme: "light", declarations: ["--x: 1 -> 2", "--y: added (3)"] },
    { page: "b.html", theme: "light", declarations: ["--x: 1 -> 2"] },
    { page: "a.html", theme: "dark", declarations: ["--x: 4 -> 5"] },
  ]);
  assert.deepEqual(summary, [
    "[light] --x: 1 -> 2 (2 page(s))",
    "[light] --y: added (3) (1 page(s))",
    "[dark] --x: 4 -> 5 (1 page(s))",
  ]);
});

test("formatReport counts only element differences per page and lists declarations once", () => {
  const report = formatReport(
    [
      { page: "a.html", theme: "light", diffs: [], declarations: ["--x: 1 -> 2"] },
      { page: "a.html", theme: "dark", diffs: ["d1", "d2", "d3"], declarations: [] },
      { page: "b.html", theme: "light", diffs: [], declarations: ["--x: 1 -> 2"] },
    ],
    { base: "main (abc)", head: "working tree", limit: 2 },
  );
  assert.equal(
    report,
    [
      "compare-prototype-styles: base main (abc) vs working tree",
      "same a.html [light]: 0 difference(s)",
      "DIFF a.html [dark]: 3 difference(s)",
      "  d1",
      "  d2",
      "  ... 1 more (raise --limit, 0 shows all)",
      "same b.html [light]: 0 difference(s)",
      "Token declarations (custom properties on :root; not counted as page differences): 1",
      "  [light] --x: 1 -> 2 (2 page(s))",
      "TOTAL: 2 page(s) x 2 themes, 1 page(s) differ, 3 element difference(s), 1 token declaration difference(s)",
    ].join("\n"),
  );
});

test("formatReport prints every difference when the limit is 0", () => {
  const report = formatReport(
    [{ page: "a.html", theme: "dark", diffs: ["d1", "d2"], declarations: [] }],
    {
      base: "b",
      head: "h",
      limit: 0,
    },
  );
  assert.match(report, /  d1\n  d2\nToken declarations .*: 0\nTOTAL/);
});

test("both themes are compared and the reserved local ports are refused", () => {
  assert.deepEqual(THEMES, ["light", "dark"]);
  for (const port of [4331, 5173, 8000, 5432, 6379]) assert.equal(RESERVED_PORTS.has(port), true);
});

test("the property list covers each token family a prototype page uses", () => {
  for (const p of [
    "color",
    "background-color",
    "font-size",
    "padding-top",
    "row-gap",
    "border-top-left-radius",
    "box-shadow",
    "transition-duration",
    "animation-duration",
    "z-index",
    "min-width",
    "max-width",
    "min-height",
    "max-height",
    "width",
    "height",
    "top",
    "left",
  ]) {
    assert.ok(PROPS.includes(p), p);
  }
});

test("createCleanup runs every step once, newest first, even when one throws", async () => {
  const ran = [];
  const cleanup = createCleanup();
  cleanup.add(() => ran.push("remove worktree"));
  cleanup.add(() => {
    ran.push("close server");
    throw new Error("server already closed");
  });
  cleanup.add(async () => ran.push("close browser"));
  const [errors, again] = await Promise.all([cleanup(), cleanup()]);
  assert.deepEqual(ran, ["close browser", "close server", "remove worktree"]);
  assert.deepEqual(
    errors.map((e) => e.message),
    ["server already closed"],
  );
  assert.equal(again, errors);
  assert.throws(() => cleanup.add(() => {}), /already ran/);
});

// Every property a design/prototype/ declaration feeds a token into must be
// compared, or a token used only there changes a screen with 0 page diffs.
const PROTOTYPE = resolve(fileURLToPath(new URL("../../design/prototype", import.meta.url)));

// Shorthands and logical properties, mapped to every longhand they set per
// the CSS specs, not only the parts a token is expected to reach: a guessed
// subset is how transition-delay and accent-color went uncompared. Longhands a
// shorthand only resets to their initial value (border-image under border,
// font-variant-* other than caps under font) are left out, since no value in
// the declaration can reach them.
const SIDES = ["top", "right", "bottom", "left"];
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];
const BORDER_SIDE = (s) => [`border-${s}-width`, `border-${s}-style`, `border-${s}-color`];
const LONGHANDS = {
  background: [
    "background-color",
    "background-image",
    "background-position-x",
    "background-position-y",
    "background-size",
    "background-repeat",
    "background-attachment",
    "background-origin",
    "background-clip",
  ],
  border: SIDES.flatMap(BORDER_SIDE),
  ...Object.fromEntries(SIDES.map((s) => [`border-${s}`, BORDER_SIDE(s)])),
  "border-color": SIDES.map((s) => `border-${s}-color`),
  "border-width": SIDES.map((s) => `border-${s}-width`),
  "border-style": SIDES.map((s) => `border-${s}-style`),
  "border-radius": CORNERS.map((c) => `border-${c}-radius`),
  outline: ["outline-color", "outline-style", "outline-width"],
  inset: SIDES,
  margin: SIDES.map((s) => `margin-${s}`),
  "margin-block": ["margin-top", "margin-bottom"],
  "margin-inline": ["margin-left", "margin-right"],
  padding: SIDES.map((s) => `padding-${s}`),
  "padding-block": ["padding-top", "padding-bottom"],
  "padding-inline": ["padding-left", "padding-right"],
  gap: ["row-gap", "column-gap"],
  font: [
    "font-style",
    "font-variant-caps",
    "font-weight",
    "font-stretch",
    "font-size",
    "line-height",
    "font-family",
  ],
  transition: [
    "transition-property",
    "transition-duration",
    "transition-timing-function",
    "transition-delay",
    "transition-behavior",
  ],
  animation: [
    "animation-name",
    "animation-duration",
    "animation-timing-function",
    "animation-delay",
    "animation-iteration-count",
    "animation-direction",
    "animation-fill-mode",
    "animation-play-state",
  ],
  "text-decoration": [
    "text-decoration-line",
    "text-decoration-style",
    "text-decoration-color",
    "text-decoration-thickness",
  ],
};

// Custom properties that take a token are not element styles: their value is
// read wherever an element uses them, and that use is scanned like any other.
const CUSTOM_PROPERTY_ALLOW = {
  "--chip-color": "task-config.css passes a data colour to the chip rules that read it",
  "--regression-dimension-color":
    "task-config.css passes a data colour to the regression slider rules that read it",
};

// Declarations whose value holds var(--…), from .css files and from <style>
// blocks and style="" attributes of .html files: { property: first file }.
function tokenDeclarations(dir) {
  const found = {};
  const scan = (css, file) => {
    const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of text.matchAll(
      /(?:^|[;{\s])(-{0,2}[a-zA-Z][\w-]*)\s*:\s*([^;{}]*var\(--[^;{}]*)/g,
    )) {
      found[m[1].toLowerCase()] ??= file;
    }
  };
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (f.endsWith(".css")) scan(readFileSync(f, "utf8"), f);
      else if (f.endsWith(".html")) {
        const html = readFileSync(f, "utf8");
        for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) scan(m[1], f);
        for (const m of html.matchAll(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi))
          scan(`;${m[1] ?? m[2]}`, f);
      }
    }
  };
  walk(dir);
  return found;
}

test("the scan finds token declarations in .css files, <style> blocks and style attributes", () => {
  const found = tokenDeclarations(PROTOTYPE);
  assert.ok(Object.keys(found).length > 20);
  assert.ok(Object.values(found).some((f) => f.endsWith(".css")));
  assert.ok(Object.values(found).some((f) => f.endsWith(".html")));
});

test("every longhand of a mapped shorthand is compared, whether or not a token uses it today", () => {
  const missing = [...new Set(Object.values(LONGHANDS).flat())].filter((p) => !PROPS.includes(p));
  assert.deepEqual(missing, []);
});

test("every property a prototype declaration feeds a token into is compared", () => {
  const missing = [];
  for (const [prop, file] of Object.entries(tokenDeclarations(PROTOTYPE))) {
    if (prop.startsWith("--")) {
      if (!(prop in CUSTOM_PROPERTY_ALLOW))
        missing.push(`${prop} (custom property, ${file}): allowlist it with a reason`);
      continue;
    }
    for (const longhand of LONGHANDS[prop] ?? [prop]) {
      if (!PROPS.includes(longhand)) missing.push(`${longhand} (from ${prop}, ${file})`);
    }
  }
  assert.deepEqual(missing, []);
});

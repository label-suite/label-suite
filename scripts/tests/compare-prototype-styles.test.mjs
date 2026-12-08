// Tests for the pure parts of scripts/compare-prototype-styles.mjs. The browser
// run is covered by compare-prototype-styles-browser.test.mjs, which needs a
// Playwright Chromium. Run: node --test scripts/tests/
import assert from "node:assert/strict";
import { test } from "node:test";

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

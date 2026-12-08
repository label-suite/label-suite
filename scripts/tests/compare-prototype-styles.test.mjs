// Tests for the pure parts of scripts/compare-prototype-styles.mjs. The browser
// run itself is exercised by running the script. Run: node --test scripts/tests/
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  diffCaptures,
  formatReport,
  linksTokens,
  parseArgs,
  PROPS,
  RESERVED_PORTS,
  THEMES,
  tokenPages,
} from "../compare-prototype-styles.mjs";

const capture = (vars = {}, elements = [], status = 200) => ({ status, vars, elements });
const el = (key, styles = { color: "rgb(0, 0, 0)" }) => ({ key, styles });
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

test("diffCaptures reports nothing for identical captures", () => {
  const a = capture({ "--x": "#fff" }, [el("div.a")]);
  assert.deepEqual(diffCaptures(a, structuredClone(a), where), []);
});

test("diffCaptures names changed, added and removed custom properties", () => {
  const diffs = diffCaptures(
    capture({ "--changed": "#111", "--gone": "1px" }),
    capture({ "--changed": "#222", "--new": "2px" }),
    where,
  );
  assert.deepEqual(diffs, [
    "pages/a.html [dark] --changed: #111 -> #222",
    "pages/a.html [dark] --gone: removed (was 1px)",
    "pages/a.html [dark] --new: added (2px)",
  ]);
});

test("diffCaptures names each element property that differs", () => {
  const diffs = diffCaptures(
    capture({}, [el("body", { color: "rgb(0, 0, 0)", "font-size": "14px" })]),
    capture({}, [el("body", { color: "rgb(1, 1, 1)", "font-size": "14px" })]),
    where,
  );
  assert.deepEqual(diffs, ["pages/a.html [dark] #0 body color: rgb(0, 0, 0) -> rgb(1, 1, 1)"]);
});

test("diffCaptures reports a different element count and a different element at one index", () => {
  const diffs = diffCaptures(
    capture({}, [el("body"), el("div.card")]),
    capture({}, [el("body"), el("span"), el("p")]),
    where,
  );
  assert.deepEqual(diffs, [
    "pages/a.html [dark] element count: 2 -> 3",
    "pages/a.html [dark] element #1: div.card -> span",
  ]);
});

test("diffCaptures reports a page that only one tree serves", () => {
  const diffs = diffCaptures(capture({}, [], 404), capture({ "--x": "1" }, [el("body")]), where);
  assert.deepEqual(diffs, [
    "pages/a.html [dark] HTTP status: 404 -> 200",
    "pages/a.html [dark] --x: added (1)",
    "pages/a.html [dark] element count: 0 -> 1",
  ]);
});

test("formatReport lists every page and theme, caps the lines and totals", () => {
  const report = formatReport(
    [
      { page: "a.html", theme: "light", diffs: [] },
      { page: "a.html", theme: "dark", diffs: ["d1", "d2", "d3"] },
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
      "TOTAL: 1 page(s) x 2 themes, 3 difference(s)",
    ].join("\n"),
  );
});

test("formatReport prints every difference when the limit is 0", () => {
  const report = formatReport([{ page: "a.html", theme: "dark", diffs: ["d1", "d2"] }], {
    base: "b",
    head: "h",
    limit: 0,
  });
  assert.match(report, /  d1\n  d2\nTOTAL/);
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
    "border-top-left-radius",
    "box-shadow",
    "transition-duration",
    "z-index",
  ]) {
    assert.ok(PROPS.includes(p), p);
  }
});

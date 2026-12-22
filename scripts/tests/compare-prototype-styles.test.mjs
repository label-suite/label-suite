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
  // logical longhands, as the left-to-right, horizontal-writing pages lay them out
  "margin-block-start": ["margin-top"],
  "margin-block-end": ["margin-bottom"],
  "margin-inline-start": ["margin-left"],
  "margin-inline-end": ["margin-right"],
  "padding-block-start": ["padding-top"],
  "padding-block-end": ["padding-bottom"],
  "padding-inline-start": ["padding-left"],
  "padding-inline-end": ["padding-right"],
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

// The prototype's .css, .html and .js files as { path: text }.
function readTree(dir) {
  const files = {};
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(css|html|js)$/.test(f)) files[f] = readFileSync(f, "utf8");
    }
  };
  walk(dir);
  return files;
}

// The names design/system/tokens/ defines.
const TOKENS = new Set(
  Object.values(
    readTree(resolve(fileURLToPath(new URL("../../design/system/tokens", import.meta.url)))),
  ).flatMap((text) =>
    [...text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(?:^|[;{\s])(--[\w-]+)\s*:/g)].map(
      (m) => m[1],
    ),
  ),
);

// Properties a token is fed into, as { property: first file }. A var(--…) counts
// when it names a token, or a custom property that some prototype file gives a
// value holding one, over any number of steps. A variable the page computes
// itself (a measured height, an angle) is not a design token and does not count.
// A name completed at runtime, where it is set or read ('var(--data-round-' + n
// + ')'), is kept as its written part and "*", and stands for every name that
// starts with that part. JavaScript comments are left out. Sources:
//   CSS        declarations in .css files, <style> blocks, style="" attributes
//              and cssText strings
//   attributes any other HTML or SVG attribute whose value holds var(--…), its
//              name taken as the property (fill="var(--…)"); on…="" handlers
//              are read as scripts. Markup inside script strings is read too.
//   scripts    .js files, inline <script> blocks and handlers: el.style.<camel>
//              = …, el.style.setProperty('<prop>', …) and el.style.cssText = …
//              whose right-hand side holds var(--…)
// Not detectable: a property or value built at runtime (style[name] = …, a
// variable that holds the var(--…) string, Object.assign(el.style, …), a
// cssText piece held in a variable, a custom property a script sets from a
// function call), nor what an assignment to el.style.<camel> or cssText holds
// after its first line. design-handoff.mdx notes the same gap.
const VAR = /var\(\s*--/;
const STRING = /'(?:\\[\s\S]|[^'\\\n])*'|"(?:\\[\s\S]|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`/.source;
// A regular expression literal, told from a division by what stands before it.
const REGEX =
  /(?<=(?:^|[=(,:[!&|?{};]|\breturn)\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\//
    .source;
// JavaScript without its comments; strings and regular expressions stay.
const withoutComments = (js) =>
  js.replace(
    new RegExp(`(${STRING}|${REGEX})|//[^\\n]*|/\\*[\\s\\S]*?\\*/`, "g"),
    (m, kept) => kept ?? " ",
  );
// The arguments of the call whose opening bracket is just before `start`.
const argumentsAt = (js, start) => {
  let depth = 1;
  for (const m of js.slice(start).matchAll(new RegExp(`${STRING}|[()]`, "g"))) {
    if (m[0] === "(") depth++;
    else if (m[0] === ")" && --depth === 0) return js.slice(start, start + m.index);
  }
  return js.slice(start);
};

function tokenDeclarations(files) {
  const uses = [];
  const add = (prop, value, file) => {
    // Custom property names are case-sensitive; other property names are not.
    const name = prop.startsWith("--") ? prop.replace(/-$/, "-*") : prop.toLowerCase();
    const vars = [...value.matchAll(/var\(\s*(--[\w-]*)(\s*[,)])?/g)].map((m) =>
      m[2] && !m[1].endsWith("-") ? m[1] : `${m[1]}*`,
    );
    uses.push({ name, file, vars });
  };
  const css = (text, file) => {
    for (const m of text
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .matchAll(/(?:^|[;{\s])(-{0,2}[a-zA-Z][\w-]*)\s*:\s*([^;{}]*var\(\s*--[^;{}]*)/g)) {
      add(m[1], m[2], file);
    }
  };
  // The text of the string literals in a JavaScript expression, joined.
  const strings = (expr) =>
    [...expr.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]).join("");
  const kebab = (camel) => camel.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const markup = (text, file) => {
    for (const tag of text.matchAll(/<[a-zA-Z][\w:-]*\s[^<>]*>/g)) {
      for (const m of tag[0].matchAll(
        /\s([a-zA-Z_:][\w:.-]*)\s*=\s*(?:\\?"([^"\\]*)\\?"|'([^']*)')/g,
      )) {
        const name = m[1].toLowerCase();
        const value = m[2] ?? m[3];
        if (name === "style") css(`;${value}`, file);
        else if (name.startsWith("on")) script(value, file);
        else if (VAR.test(value)) add(name, value, file);
      }
    }
  };
  const script = (source, file) => {
    const text = withoutComments(source);
    for (const m of text.matchAll(/\.style\.(\w+)\s*\+?=\s*([^\n]*)/g)) {
      if (m[1] === "cssText") css(`;${strings(m[2])}`, file);
      else if (VAR.test(m[2])) add(kebab(m[1]), m[2], file);
    }
    for (const m of text.matchAll(
      /\.style\.setProperty\(\s*(?:['"`]([\w-]+)['"`]\s*,|['"`](--[\w-]*))/g,
    )) {
      const value = argumentsAt(text, m.index + m[0].indexOf("(") + 1);
      if (VAR.test(value)) add(m[1] ?? `${m[2]}*`, value, file);
    }
    markup(text, file);
  };
  for (const [f, text] of Object.entries(files)) {
    if (f.endsWith(".css")) css(text, f);
    else if (f.endsWith(".js")) script(text, f);
    else if (f.endsWith(".html")) {
      for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) css(m[1], f);
      for (const m of text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) script(m[1], f);
      markup(text.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, ""), f);
    }
  }
  const counted = new Set(TOKENS);
  const covers = (a, b) => a.endsWith("*") && b.startsWith(a.slice(0, -1));
  const counts = (name) =>
    counted.has(name) || [...counted].some((c) => covers(name, c) || covers(c, name));
  for (let size = 0; size !== counted.size;) {
    size = counted.size;
    for (const { name, vars } of uses) {
      if (name.startsWith("--") && vars.some(counts)) counted.add(name);
    }
  }
  const found = {};
  for (const { name, file, vars } of uses) if (vars.some(counts)) found[name] ??= file;
  return found;
}

// Properties a token reaches that PROPS does not compare, as messages.
function uncovered(found) {
  const missing = [];
  for (const [prop, file] of Object.entries(found)) {
    if (prop.startsWith("--")) {
      if (!(prop in CUSTOM_PROPERTY_ALLOW))
        missing.push(`${prop} (custom property, ${file}): allowlist it with a reason`);
      continue;
    }
    for (const longhand of LONGHANDS[prop] ?? [prop]) {
      if (!PROPS.includes(longhand)) missing.push(`${longhand} (from ${prop}, ${file})`);
    }
  }
  return missing;
}

test("the scan finds token declarations in .css files, <style> blocks and style attributes", () => {
  const found = tokenDeclarations(readTree(PROTOTYPE));
  assert.ok(Object.keys(found).length > 20);
  assert.ok(Object.values(found).some((f) => f.endsWith(".css")));
  assert.ok(Object.values(found).some((f) => f.endsWith(".html")));
});

test("a property a script sets to a token fails the guard when it is not compared", () => {
  const files = {
    "a.js": "el.style.scrollMarginTop = 'var(--space-md)';",
    "b.js": "el.style.setProperty('scroll-padding-top', 'calc(2 * var(--space-sm))');",
    "c.js": "box.style.cssText = 'display:block;' + 'mask-position: var(--space-md) 0';",
    "d.html":
      "<script>node.style.paddingInlineStart = 'calc(' + depth + ' * var(--space-md))';</script>",
  };
  const found = tokenDeclarations(files);
  assert.deepEqual(Object.keys(found).sort(), [
    "mask-position",
    "padding-inline-start",
    "scroll-margin-top",
    "scroll-padding-top",
  ]);
  assert.deepEqual(
    uncovered(found)
      .map((m) => m.split(" ")[0])
      .sort(),
    ["mask-position", "scroll-margin-top", "scroll-padding-top"],
  );
});

test("an SVG presentation attribute set to a token fails the guard when it is not compared", () => {
  const files = {
    "e.html": '<svg><rect fill="var(--color-primary)" paint-order="var(--space-md)"/></svg>',
    "f.js": "host.innerHTML = '<svg><circle stop-color=\"var(--color-primary)\"/></svg>';",
  };
  const found = tokenDeclarations(files);
  assert.deepEqual(Object.keys(found).sort(), ["fill", "paint-order", "stop-color"]);
  assert.deepEqual(
    uncovered(found)
      .map((m) => m.split(" ")[0])
      .sort(),
    ["paint-order", "stop-color"],
  );
});

test("a variable the page computes itself does not count", () => {
  const files = {
    "g.css": ":root { --handle: 52px; --twice: calc(2 * var(--handle)); }",
    "h.html": '<p style="flex: 0 0 var(--drawer, 50vh); transform: translateY(var(--twice))"></p>',
    "i.js": "root.style.setProperty('--drawer', drawer.offsetHeight + 'px');",
  };
  assert.deepEqual(tokenDeclarations(files), {});
});

test("a page variable whose value holds a token counts, however it is set", () => {
  const cases = {
    "a <style> rule": { "j.html": "<style>:root { --x: calc(2 * var(--space-md)); }</style>" },
    "several steps, the last one first": {
      "k.css": ".a { --x: var(--y); } .b { --y: var(--z); } .c { --z: var(--space-md); }",
    },
    setProperty: { "l.js": "el.style.setProperty('--x', 'var(--space-md)');" },
    "a style attribute": { "m.html": '<div style="--x: var(--space-md)"></div>' },
  };
  for (const [label, files] of Object.entries(cases)) {
    const found = tokenDeclarations({ "use.css": ".u { scroll-margin-top: var(--x); }", ...files });
    assert.equal(found["scroll-margin-top"], "use.css", label);
    assert.ok(
      uncovered(found).includes("scroll-margin-top (from scroll-margin-top, use.css)"),
      label,
    );
  }
});

test("a token in a fallback, or one whose name is completed at runtime, counts", () => {
  const found = tokenDeclarations({
    "n.css": ".n { mask-position: var(--own, var(--space-md)) 0; }",
    "o.js": "el.style.scrollMarginTop = 'var(--space-' + size + ')';",
    "p.js": "el.style.scrollPaddingTop = 'var(--own-' + size + ')';",
  });
  assert.deepEqual(Object.keys(found).sort(), ["mask-position", "scroll-margin-top"]);
});

test("a setProperty call with its arguments on several lines counts", () => {
  const found = tokenDeclarations({
    "q.js": "el.style.setProperty(\n  'scroll-margin-top',\n  'var(--space-md)',\n);",
    "r.js": "el.style.setProperty(\n  '--x',\n  on ? fn(1) : 'var(--space-md)',\n);",
    "s.css": ".s { mask-position: var(--x) 0; }",
  });
  assert.deepEqual(Object.keys(found).sort(), ["--x", "mask-position", "scroll-margin-top"]);
});

test("a page variable whose name is completed at runtime counts where it is read", () => {
  const set = {
    concatenated: `root.style.setProperty("--offset-" + mode, "var(--space-md)");`,
    template: "root.style.setProperty(`--offset-${mode}`, 'var(--space-md)');",
    "no dash": `root.style.setProperty("--offset" + n, "var(--space-md)");`,
  };
  for (const [label, code] of Object.entries(set)) {
    const found = tokenDeclarations({
      "t.js": `${code} el.style.scrollMarginTop = "var(--offset-" + mode + ")";`,
      "u.css": ".u { mask-position: var(--offset-wide) 0; flex: 0 0 var(--other); }",
    });
    assert.equal(found["scroll-margin-top"], "t.js", label);
    assert.equal(found["mask-position"], "u.css", label);
    assert.equal(found.flex, undefined, label);
  }
});

test("a space or a line break after var( does not hide a token", () => {
  const found = tokenDeclarations({
    "v.css": ".v { scroll-margin-top: var( --space-md); mask-position: var(\n  --space-md\n) 0; }",
    "w.js": "el.style.scrollPaddingTop = 'var( --space-md)';",
    "x.html": '<svg><rect paint-order="var( --space-md)"/></svg>',
  });
  assert.deepEqual(Object.keys(found).sort(), [
    "mask-position",
    "paint-order",
    "scroll-margin-top",
    "scroll-padding-top",
  ]);
});

test("commented-out JavaScript does not count, and // or /* in a string or regex is no comment", () => {
  const off = "root.style.setProperty('--offset', 'var(--space-md)');";
  const use = { "use.css": ".u { flex: 0 0 var(--offset); }" };
  assert.deepEqual(tokenDeclarations({ "y.js": `// ${off}\n/*\n${off}\n*/`, ...use }), {});
  for (const before of [
    "a = 'https://x.y';",
    'a = "/*";',
    "a = `//`;",
    "a = s.replace(/[/'\"]\\//g, 1);",
  ])
    assert.equal(tokenDeclarations({ "z.js": `${before} ${off}`, ...use }).flex, "use.css", before);
});

test("every longhand of a mapped shorthand is compared, whether or not a token uses it today", () => {
  const missing = [...new Set(Object.values(LONGHANDS).flat())].filter((p) => !PROPS.includes(p));
  assert.deepEqual(missing, []);
});

test("every property a prototype declaration feeds a token into is compared", () => {
  assert.deepEqual(uncovered(tokenDeclarations(readTree(PROTOTYPE))), []);
});

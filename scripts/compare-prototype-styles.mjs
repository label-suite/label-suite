#!/usr/bin/env node
// compare-prototype-styles.mjs — did a token change alter any prototype screen?
//
//   node scripts/compare-prototype-styles.mjs --base <ref> [--pages <a,b>] [--limit <n>]
//
// Checks out <ref> into a temporary detached worktree, serves design/prototype/
// of both that tree and this checkout on free local ports, and opens every
// prototype page that links tokens.css in Chromium, once in the light theme and
// once in the dark one. A change to design/system/tokens/ is meant to be judged
// by its output (design-handoff.mdx, MASTER.md §治理): the design handoff only
// notices files under design/prototype/, so it never names the screens a token
// change reaches.
//
// Two kinds of difference are reported:
//   page differences    a fixed list of computed properties of every element
//                       and of its ::before and ::after. Only these mark a
//                       page as affected.
//   token declarations  the value of every custom property the stylesheets
//                       declare, read on :root. Listed once in a summary, with
//                       the number of pages each was seen on, because a
//                       changed declaration no element uses changes no screen.
//
//   no difference of either kind        exit 0
//   any difference                      exit 1, the list is printed
//   bad arguments, unknown ref,         exit 2
//   Playwright missing, setup error
//   interrupted (SIGINT / SIGTERM)      exit 130 / 143, after cleanup
//
// The base worktree is only read: nothing is written into it, and it is removed
// with `git worktree remove` (never --force) when the run ends, also on failure
// or interruption. Ports come from the OS (port 0); the ones other local tools
// own are refused. Playwright and its Chromium come from the e2e workspace
// package: run `pnpm install` and, once,
// `pnpm --filter e2e exec playwright install chromium`.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmdirSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { createHandler } from "./serve-prototype.mjs";

const REPO = resolve(fileURLToPath(new URL("..", import.meta.url)));

export const THEMES = ["light", "dark"];

// Ports other local tools listen on (prototype, Vite, API, PostgreSQL, Redis).
export const RESERVED_PORTS = new Set([4331, 5173, 8000, 5432, 6379]);

// Computed properties compared on every element and pseudo-element: every
// longhand of each shorthand the prototype feeds a token into, per the CSS
// specs (the scan test in compare-prototype-styles.test.mjs keeps this whole),
// plus the size, inset and stacking properties tokens reach directly. The scan
// reads CSS, HTML and SVG attributes and scripts that set el.style; a property
// or value built at runtime (style[name] = …, a var(--…) string held in a
// variable) is beyond it, so such a use needs its property added here by hand.
export const PROPS = [
  "color",
  "accent-color",
  "caret-color",
  "opacity",
  // background
  "background-color",
  "background-image",
  "background-position-x",
  "background-position-y",
  "background-size",
  "background-repeat",
  "background-attachment",
  "background-origin",
  "background-clip",
  // border and outline
  ...["top", "right", "bottom", "left"].flatMap((s) => [
    `border-${s}-width`,
    `border-${s}-style`,
    `border-${s}-color`,
  ]),
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "outline-color",
  "outline-style",
  "outline-width",
  "outline-offset",
  "box-shadow",
  // text
  "text-decoration-line",
  "text-decoration-style",
  "text-decoration-color",
  "text-decoration-thickness",
  "fill",
  "stroke",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-stretch",
  "font-variant-caps",
  "line-height",
  "letter-spacing",
  // box, size and position
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "row-gap",
  "column-gap",
  "grid-template-columns",
  "width",
  "height",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
  "top",
  "right",
  "bottom",
  "left",
  "z-index",
  // motion
  "transition-property",
  "transition-duration",
  "transition-timing-function",
  "transition-delay",
  "transition-behavior",
  "animation-name",
  "animation-duration",
  "animation-timing-function",
  "animation-delay",
  "animation-iteration-count",
  "animation-direction",
  "animation-fill-mode",
  "animation-play-state",
];

// Read on elements through the typed computed value, not getComputedStyle:
// the resolved value of these is a used length from layout ("auto" margins,
// widths, insets, grid tracks), which moves by a subpixel with text layout from run to run.
export const TYPED_PROPS = new Set(
  PROPS.filter((p) =>
    /^(margin-|width$|height$|top$|right$|bottom$|left$|grid-template-columns$)/.test(p),
  ),
);

const USAGE =
  "usage: node scripts/compare-prototype-styles.mjs --base <ref> [--pages <a.html,b.html>] [--limit <n>]";

// Parses the command line. Throws with the usage line on anything unexpected.
export function parseArgs(argv) {
  const out = { base: null, pages: null, limit: 50 };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (!["--base", "--pages", "--limit"].includes(flag))
      throw new Error(`unknown argument ${flag}\n${USAGE}`);
    if (value === undefined || value.startsWith("--"))
      throw new Error(`${flag} needs a value\n${USAGE}`);
    i++;
    if (flag === "--base") out.base = value;
    else if (flag === "--pages")
      out.pages = value
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
    else {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0)
        throw new Error(`--limit must be a whole number, got ${value}\n${USAGE}`);
      out.limit = n;
    }
  }
  if (!out.base) throw new Error(`--base is required\n${USAGE}`);
  return out;
}

// True when an HTML document links a stylesheet named tokens.css.
export function linksTokens(html) {
  return /<link\b[^>]*\bhref\s*=\s*["'][^"']*\btokens\.css(?:[?#][^"']*)?["'][^>]*>/i.test(html);
}

// The pages to compare: every page of either tree that links tokens.css,
// sorted, as paths relative to design/prototype/. `files` maps such a path to
// the document text; a page only one tree has is kept, so its absence shows up
// as a difference instead of being skipped.
export function tokenPages(...trees) {
  const pages = new Set();
  for (const files of trees) {
    for (const [path, html] of Object.entries(files)) {
      if (path.endsWith(".html") && linksTokens(html)) pages.add(path);
    }
  }
  return [...pages].sort();
}

// Differences between two sets of custom property values ({ name: value }).
export function diffDeclarations(base, head) {
  const out = [];
  for (const name of [...new Set([...Object.keys(base), ...Object.keys(head)])].sort()) {
    const a = base[name];
    const b = head[name];
    if (a === b) continue;
    if (a === undefined) out.push(`${name}: added (${b})`);
    else if (b === undefined) out.push(`${name}: removed (was ${a})`);
    else out.push(`${name}: ${a} -> ${b}`);
  }
  return out;
}

function diffStyles(out, label, a, b) {
  for (const prop of Object.keys({ ...a, ...b })) {
    if (a[prop] !== b[prop]) out.push(`${label} ${prop}: ${a[prop]} -> ${b[prop]}`);
  }
}

// Page differences between two captures of one page in one theme. A capture is
// { status, vars, elements: [{ key, styles, before, after }] }, where before
// and after are the pseudo-element styles, or null when it is not generated.
// Custom properties (vars) are not looked at: see diffDeclarations.
export function diffElements(base, head, { page, theme }) {
  const at = `${page} [${theme}]`;
  const out = [];
  if (base.status !== head.status) out.push(`${at} HTTP status: ${base.status} -> ${head.status}`);
  if (base.elements.length !== head.elements.length) {
    out.push(`${at} element count: ${base.elements.length} -> ${head.elements.length}`);
  }
  const n = Math.min(base.elements.length, head.elements.length);
  for (let i = 0; i < n; i++) {
    const a = base.elements[i];
    const b = head.elements[i];
    if (a.key !== b.key) {
      out.push(`${at} element #${i}: ${a.key} -> ${b.key}`);
      continue;
    }
    diffStyles(out, `${at} #${i} ${a.key}`, a.styles, b.styles);
    for (const pseudo of ["before", "after"]) {
      const label = `${at} #${i} ${a.key}::${pseudo}`;
      if (!a[pseudo] && !b[pseudo]) continue;
      if (!a[pseudo]) out.push(`${label}: added`);
      else if (!b[pseudo]) out.push(`${label}: removed`);
      else diffStyles(out, label, a[pseudo], b[pseudo]);
    }
  }
  return out;
}

// Each declaration difference once per theme, in first-seen order, with the
// number of pages it was seen on.
export function summarizeDeclarations(results) {
  const seen = new Map();
  for (const { theme, declarations } of results) {
    for (const d of declarations) {
      const key = `[${theme}] ${d}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
  }
  return [...seen].map(([key, n]) => `${key} (${n} page(s))`);
}

// The report: per page and theme the number of page differences and at most
// `limit` of them (0 prints all), the token declaration summary, then a total.
export function formatReport(results, { base, head, limit }) {
  const lines = [`compare-prototype-styles: base ${base} vs ${head}`];
  let total = 0;
  for (const { page, theme, diffs } of results) {
    total += diffs.length;
    lines.push(
      `${diffs.length === 0 ? "same" : "DIFF"} ${page} [${theme}]: ${diffs.length} difference(s)`,
    );
    const shown = limit === 0 ? diffs : diffs.slice(0, limit);
    for (const d of shown) lines.push(`  ${d}`);
    if (shown.length < diffs.length)
      lines.push(`  ... ${diffs.length - shown.length} more (raise --limit, 0 shows all)`);
  }
  const declarations = summarizeDeclarations(results);
  lines.push(
    `Token declarations (custom properties on :root; not counted as page differences): ${declarations.length}`,
  );
  for (const d of declarations) lines.push(`  ${d}`);
  const pages = new Set(results.map((r) => r.page)).size;
  const differing = new Set(results.filter((r) => r.diffs.length > 0).map((r) => r.page)).size;
  lines.push(
    `TOTAL: ${pages} page(s) x ${THEMES.length} themes, ${differing} page(s) differ, ${total} element difference(s), ${declarations.length} token declaration difference(s)`,
  );
  return lines.join("\n");
}

// The pages of a tree's design/prototype/, as { relative path: text }.
function readPages(root) {
  const proto = join(root, "design/prototype");
  const files = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".html"))
        files[relative(proto, full).split(sep).join("/")] = readFileSync(full, "utf8");
    }
  };
  walk(proto);
  return files;
}

// Serves `handler` on a free loopback port from the OS. Resolves to { port, close }.
export function listen(handler) {
  return new Promise((resolvePromise, reject) => {
    const server = createServer(handler);
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      const close = () =>
        new Promise((r) => {
          server.closeAllConnections();
          server.close(() => r());
        });
      if (RESERVED_PORTS.has(port)) {
        close();
        reject(new Error(`the OS handed out reserved port ${port}; run again`));
        return;
      }
      resolvePromise({ port, close });
    });
  });
}

// Serves one tree's prototype the way scripts/serve-prototype.mjs does.
function serve(root) {
  return listen(
    createHandler(join(root, "design/prototype"), [
      { prefix: "/system/tokens/", dir: join(root, "design/system/tokens") },
    ]),
  );
}

function git(args) {
  return execFileSync("git", ["-C", REPO, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function loadChromium() {
  try {
    return createRequire(join(REPO, "e2e/package.json"))("@playwright/test").chromium;
  } catch {
    throw new Error("Playwright not found: run `pnpm install` (it comes with the e2e package)");
  }
}

// Switches the page to `theme` and lets its transitions run out: finishes every
// finite animation and transition, and parks infinite ones (spinners, shimmer)
// at their start, so two pages are read in the same frame of every animation.
export async function settleTheme(page, theme) {
  await page.evaluate(async (value) => {
    document.documentElement.setAttribute("data-theme", value);
    const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
    await frame();
    await frame();
    for (let round = 0; round < 10; round++) {
      const running = document.getAnimations();
      if (running.every((a) => a.playState === "finished" || a.playState === "paused")) break;
      for (const a of running) {
        const iterations = a.effect?.getComputedTiming().iterations;
        if (iterations === Infinity) {
          a.pause();
          a.currentTime = 0;
        } else {
          try {
            a.finish();
          } catch {
            a.pause();
            a.currentTime = 0;
          }
        }
      }
      await frame();
    }
  }, theme);
}

// Settles the theme, then reads in the page the custom properties and the
// computed styles of every element and its ::before and ::after.
async function snapshot(page, theme) {
  await settleTheme(page, theme);
  return page.evaluate(
    async ({ props, typedProps }) => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
      // Web fonts arrive at their own pace; load every face so both trees lay
      // out the same glyphs.
      await Promise.all([...document.fonts].map((f) => f.load().catch(() => {})));
      await document.fonts.ready;
      await frame();

      const names = new Set();
      const walk = (list) => {
        for (const rule of list) {
          if (rule instanceof CSSImportRule) {
            try {
              if (rule.styleSheet) walk(rule.styleSheet.cssRules);
            } catch {
              // a cross-origin import (web fonts) cannot be read and declares no token
            }
            continue;
          }
          if (rule.style) for (const p of rule.style) if (p.startsWith("--")) names.add(p);
          if (rule.cssRules) walk(rule.cssRules);
        }
      };
      for (const sheet of document.styleSheets) {
        try {
          walk(sheet.cssRules);
        } catch {
          // cross-origin sheet
        }
      }
      const root = getComputedStyle(document.documentElement);
      const vars = {};
      for (const n of [...names].sort()) vars[n] = root.getPropertyValue(n).trim();

      const typed = new Set(typedProps);
      const read = (el, pseudo) => {
        const cs = getComputedStyle(el, pseudo);
        if (pseudo && cs.getPropertyValue("content") === "none") return null;
        const map = pseudo ? null : el.computedStyleMap();
        const styles = {};
        for (const p of props)
          styles[p] = map && typed.has(p) ? String(map.get(p)) : cs.getPropertyValue(p);
        if (pseudo) styles.content = cs.getPropertyValue("content");
        return styles;
      };
      const elements = [...document.querySelectorAll("*")].map((el) => {
        const cls =
          typeof el.className === "string" && el.className.trim()
            ? `.${el.className.trim().split(/\s+/).join(".")}`
            : "";
        return {
          key: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls}`,
          styles: read(el, null),
          before: read(el, "::before"),
          after: read(el, "::after"),
        };
      });
      return { vars, elements };
    },
    { props: PROPS, typedProps: [...TYPED_PROPS] },
  );
}

async function capture(browser, port, path, theme) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: theme,
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    const response = await page.goto(`http://127.0.0.1:${port}/${path}`, {
      waitUntil: "networkidle",
    });
    const status = response ? response.status() : 0;
    if (status !== 200) return { status, vars: {}, elements: [] };
    return { status, ...(await snapshot(page, theme)) };
  } finally {
    await context.close();
  }
}

// Compares two checked-out trees. `track` receives each resource to release
// (browser, servers) as soon as it exists, so an interrupted run can close it.
export async function compareTrees(
  baseRoot,
  headRoot,
  { chromium, pages: only = null, track = () => {} },
) {
  const pages = tokenPages(readPages(baseRoot), readPages(headRoot)).filter(
    (p) => !only || only.includes(p),
  );
  if (only && pages.length !== only.length) {
    const missing = only.filter((p) => !pages.includes(p));
    throw new Error(`not a page that links tokens.css: ${missing.join(", ")}`);
  }
  const owned = [];
  const own = (close) => {
    owned.push(close);
    track(close);
  };
  try {
    const b = await serve(baseRoot);
    own(b.close);
    const h = await serve(headRoot);
    own(h.close);
    const browser = await chromium.launch();
    own(() => browser.close());
    const results = [];
    for (const page of pages) {
      for (const theme of THEMES) {
        const a = await capture(browser, b.port, page, theme);
        const c = await capture(browser, h.port, page, theme);
        results.push({
          page,
          theme,
          diffs: diffElements(a, c, { page, theme }),
          declarations: diffDeclarations(a.vars, c.vars),
        });
      }
    }
    return results;
  } finally {
    for (const close of owned.reverse()) {
      try {
        await close();
      } catch {
        // already closed, or closing failed; the next resource is still released
      }
    }
  }
}

// Releases everything a run holds, once, in order; each step is guarded on
// its own so a failing close never skips removing the worktree.
export function createCleanup(steps = []) {
  let done = null;
  const cleanup = () => {
    done ??= (async () => {
      const errors = [];
      for (const step of steps.splice(0).reverse()) {
        try {
          await step();
        } catch (error) {
          errors.push(error);
        }
      }
      return errors;
    })();
    return done;
  };
  cleanup.add = (step) => {
    if (done) throw new Error("cleanup already ran");
    steps.push(step);
  };
  return cleanup;
}

async function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  let sha;
  try {
    sha = git(["rev-parse", "--verify", "--quiet", `${args.base}^{commit}`]);
  } catch {
    console.error(`compare-prototype-styles: unknown ref ${args.base}`);
    return 2;
  }

  const cleanup = createCleanup();
  let interrupted = null;
  const onSignal = (signal, code) => () => {
    if (interrupted) return;
    interrupted = code;
    console.error(`compare-prototype-styles: ${signal}, cleaning up`);
    cleanup().then(() => {
      process.exitCode = code;
      // Anything still pending (a page load) has lost its browser and fails
      // fast; this only stops a run that would otherwise linger.
      setTimeout(() => process.exit(code), 5000).unref();
    });
  };
  const sigint = onSignal("SIGINT", 130);
  const sigterm = onSignal("SIGTERM", 143);
  process.on("SIGINT", sigint);
  process.on("SIGTERM", sigterm);

  try {
    const chromium = loadChromium();
    const parent = mkdtempSync(join(tmpdir(), "prototype-compare-"));
    cleanup.add(() => rmdirSync(parent));
    const tree = join(parent, "base");
    cleanup.add(() => {
      // only when `worktree add` got as far as creating it
      if (existsSync(tree)) git(["worktree", "remove", tree]);
    });
    git(["worktree", "add", "--detach", tree, sha]);
    if (interrupted) return interrupted;
    const results = await compareTrees(tree, REPO, {
      chromium,
      pages: args.pages,
      track: cleanup.add,
    });
    if (interrupted) return interrupted;
    console.log(
      formatReport(results, {
        base: `${args.base} (${sha.slice(0, 12)})`,
        head: "working tree",
        limit: args.limit,
      }),
    );
    return results.some((r) => r.diffs.length > 0 || r.declarations.length > 0) ? 1 : 0;
  } catch (error) {
    if (interrupted) return interrupted;
    console.error(`compare-prototype-styles: ${error.message}`);
    return 2;
  } finally {
    const errors = await cleanup();
    for (const error of errors)
      console.error(`compare-prototype-styles: cleanup: ${error.message}`);
    process.off("SIGINT", sigint);
    process.off("SIGTERM", sigterm);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}

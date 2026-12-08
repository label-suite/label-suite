#!/usr/bin/env node
// compare-prototype-styles.mjs — did a token change alter any prototype screen?
//
//   node scripts/compare-prototype-styles.mjs --base <ref> [--pages <a,b>] [--limit <n>]
//
// Checks out <ref> into a temporary detached worktree, serves design/prototype/
// of both that tree and this checkout on free local ports, and opens every
// prototype page that links tokens.css in Chromium, once in the light theme and
// once in the dark one. For each page and theme it compares the computed value
// of every custom property the page's stylesheets declare and a fixed list of
// computed properties of every element, and prints each difference. A change to
// design/system/tokens/ is meant to be judged by this list (design-handoff.mdx,
// MASTER.md §治理): the design handoff only notices files under
// design/prototype/, so it never names the screens a token change reaches.
//
//   no difference                     exit 0
//   at least one difference           exit 1, the list is printed
//   bad arguments, unknown ref,       exit 2
//   Playwright missing, setup error
//
// The base worktree is only read: nothing is written into it, and it is removed
// with `git worktree remove` (never --force) when the run ends, also on failure.
// Ports come from the OS (port 0); the ones other local tools own are refused.
// Playwright and its Chromium come from the e2e workspace package: run
// `pnpm install` and, once, `pnpm --filter e2e exec playwright install chromium`.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmdirSync } from "node:fs";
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

// Computed properties compared on every element. They cover what a token can
// reach: colour, type, spacing, radius, shadow, motion and stacking.
export const PROPS = [
  "color",
  "background-color",
  "background-image",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "outline-color",
  "box-shadow",
  "text-decoration-color",
  "fill",
  "stroke",
  "caret-color",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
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
  "z-index",
  "transition-duration",
  "transition-timing-function",
];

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

// Differences between two captures of one page in one theme. A capture is
// { status, vars: { name: value }, elements: [{ key, styles: { prop: value } }] }.
export function diffCaptures(base, head, { page, theme }) {
  const at = `${page} [${theme}]`;
  const out = [];
  if (base.status !== head.status) out.push(`${at} HTTP status: ${base.status} -> ${head.status}`);
  const names = [...new Set([...Object.keys(base.vars), ...Object.keys(head.vars)])].sort();
  for (const name of names) {
    const a = base.vars[name];
    const b = head.vars[name];
    if (a === b) continue;
    if (a === undefined) out.push(`${at} ${name}: added (${b})`);
    else if (b === undefined) out.push(`${at} ${name}: removed (was ${a})`);
    else out.push(`${at} ${name}: ${a} -> ${b}`);
  }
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
    for (const prop of Object.keys({ ...a.styles, ...b.styles })) {
      if (a.styles[prop] !== b.styles[prop]) {
        out.push(`${at} #${i} ${a.key} ${prop}: ${a.styles[prop]} -> ${b.styles[prop]}`);
      }
    }
  }
  return out;
}

// The report: per page and theme the number of differences and at most
// `limit` of them (0 prints all), then a total line.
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
  const pages = new Set(results.map((r) => r.page)).size;
  lines.push(`TOTAL: ${pages} page(s) x ${THEMES.length} themes, ${total} difference(s)`);
  return lines.join("\n");
}

// The token-linking pages of a tree, read from its design/prototype/.
function readTokenFiles(root) {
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

// Serves one tree's prototype the way scripts/serve-prototype.mjs does, on a
// free port from the OS. Resolves to { port, close }.
function serve(root) {
  const handler = createHandler(join(root, "design/prototype"), [
    { prefix: "/system/tokens/", dir: join(root, "design/system/tokens") },
  ]);
  return new Promise((resolvePromise, reject) => {
    const server = createServer(handler);
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      if (RESERVED_PORTS.has(port)) {
        server.close();
        reject(new Error(`the OS handed out reserved port ${port}; run again`));
        return;
      }
      resolvePromise({ port, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

function git(args) {
  return execFileSync("git", ["-C", REPO, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function loadChromium() {
  try {
    return createRequire(join(REPO, "e2e/package.json"))("@playwright/test").chromium;
  } catch {
    throw new Error("Playwright not found: run `pnpm install` (it comes with the e2e package)");
  }
}

// Runs in the page: settles the theme, then reads custom properties and the
// computed styles of every element.
async function snapshot(page, theme) {
  return page.evaluate(
    async ({ theme, props }) => {
      document.documentElement.setAttribute("data-theme", theme);
      const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
      await frame();
      await frame();
      // Let theme transitions run out: finish every finite animation and
      // transition, and park infinite ones (spinners, shimmer) at their start,
      // so both trees are read in the same frame of every animation.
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
      // Web fonts arrive at their own pace, and an auto margin next to text
      // set in one moves with them; load every face so both trees lay out the
      // same glyphs.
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
      const elements = [...document.querySelectorAll("*")].map((el) => {
        const cs = getComputedStyle(el);
        const typed = el.computedStyleMap();
        const styles = {};
        // getComputedStyle resolves an auto margin to the used length, which
        // shifts by a subpixel with text layout from run to run; the typed
        // computed value keeps "auto".
        for (const p of props)
          styles[p] = p.startsWith("margin-") ? String(typed.get(p)) : cs.getPropertyValue(p);
        const cls =
          typeof el.className === "string" && el.className.trim()
            ? `.${el.className.trim().split(/\s+/).join(".")}`
            : "";
        return { key: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls}`, styles };
      });
      return { vars, elements };
    },
    { theme, props: PROPS },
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

async function compare({ base, pages: only, limit }) {
  let sha;
  try {
    sha = git(["rev-parse", "--verify", "--quiet", `${base}^{commit}`]);
  } catch {
    throw new Error(`unknown ref ${base}`);
  }
  const chromium = loadChromium();
  const parent = mkdtempSync(join(tmpdir(), "prototype-compare-"));
  const tree = join(parent, "base");
  git(["worktree", "add", "--detach", tree, sha]);
  const servers = [];
  let browser;
  try {
    const pages = tokenPages(readTokenFiles(tree), readTokenFiles(REPO)).filter(
      (p) => !only || only.includes(p),
    );
    if (only && pages.length !== only.length) {
      const missing = only.filter((p) => !pages.includes(p));
      throw new Error(`not a page that links tokens.css: ${missing.join(", ")}`);
    }
    const [b, h] = [await serve(tree), await serve(REPO)];
    servers.push(b, h);
    browser = await chromium.launch();
    const results = [];
    for (const page of pages) {
      for (const theme of THEMES) {
        const a = await capture(browser, b.port, page, theme);
        const c = await capture(browser, h.port, page, theme);
        results.push({ page, theme, diffs: diffCaptures(a, c, { page, theme }) });
      }
    }
    return { results, sha };
  } finally {
    if (browser) await browser.close();
    for (const s of servers) await s.close();
    git(["worktree", "remove", tree]);
    rmdirSync(parent);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  try {
    const { results, sha } = await compare(args);
    console.log(
      formatReport(results, {
        base: `${args.base} (${sha.slice(0, 12)})`,
        head: "working tree",
        limit: args.limit,
      }),
    );
    process.exit(results.some((r) => r.diffs.length > 0) ? 1 : 0);
  } catch (error) {
    console.error(`compare-prototype-styles: ${error.message}`);
    process.exit(2);
  }
}

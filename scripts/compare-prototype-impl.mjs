#!/usr/bin/env node
// compare-prototype-impl.mjs — does the frontend look the way the prototype does?
//
//   node scripts/compare-prototype-impl.mjs <mapping.json> [--frontend <origin>] [--prototype-only]
//
// Opens each view of the mapping in Chromium on both sides, in the light theme
// and the dark one, and compares PROPERTIES on every mapped element. The set is
// fixed, so nobody has to remember which property went wrong last time. The
// mapping sits next to the change's ui-design.md:
//
//   { "views": [{
//       "name": "entity recognition preview",
//       "width": 1470,                                       optional viewport width
//       "prototype": { "url": "pages/x.html?id=T010",        below design/prototype/
//                      "steps": [{ "click": ".tab" }] },     optional
//       "frontend":  { "url": "/x", "steps": [...] },        below --frontend
//       "elements": [{
//         "name": "answer chip",
//         "prototype": ".chip >> nth=0", "frontend": "[data-testid=chip] >> nth=0",
//         "dataColors": ["border-color", "color"],           optional: comes with the task
//         "exceptions": [{ "id": "E-1", "properties": ["padding"] }]     optional
//   }] }] }
//
// Selectors are Playwright's and must match exactly one visible element. A step
// is { "click": selector } or { "dblclick": selector } (a double click selects a
// word); the pointer is moved away before measuring, so no hover style is read.
// dataColors takes colour properties only. An exception must be a row of one of
// the two exception tables of the ui-design.md beside the mapping. Neither
// fails the run and both are printed.
//
// With COMPARE_EMAIL and COMPARE_PASSWORD set, the frontend is opened signed in
// as that account; both origins must be on this machine, and the browser reaches
// nothing else. --prototype-only measures the prototype alone and prints the
// values ui-design.md records. The prototype is served from this checkout.
//
//   no unregistered difference                               exit 0
//   any unregistered difference                              exit 1, listed
//   bad arguments or mapping, a selector without exactly     exit 2
//   one visible match, tokens not loaded, setup error
//
// ::before, ::after and artifacts outside design/prototype/ are out of reach.

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  createCleanup,
  listen,
  loadChromium,
  settleTheme,
  THEMES,
} from "./compare-prototype-styles.mjs";
import {
  assertLocalUrl,
  guardContext,
  guardedLaunchOptions,
  startRefusingProxy,
} from "./sample-tasks/local-guard.mjs";
import { Session, signIn } from "./sample-tasks/seed.mjs";
import { createHandler } from "./serve-prototype.mjs";

const REPO = resolve(fileURLToPath(new URL("..", import.meta.url)));
const TIMEOUT_MS = 15_000;
const SIDES = ["top", "right", "bottom", "left"];
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];
const COLOR_PROPERTIES = ["border-color", "background-color", "color"];

export const PROPERTIES = [
  "border-radius",
  "font-family",
  "font-size",
  "font-weight",
  "border-width",
  "border-style",
  "border-color",
  "padding",
  "background-color",
  "color",
];

const RADII = CORNERS.map((c) => `border-${c}-radius`);
const PADDINGS = SIDES.map((s) => `padding-${s}`);
const WIDTHS = SIDES.map((s) => `border-${s}-width`);
const STYLES = SIDES.map((s) => `border-${s}-style`);
const COLORS = SIDES.map((s) => `border-${s}-color`);

const USAGE =
  "usage: node scripts/compare-prototype-impl.mjs <mapping.json> [--frontend <origin>] [--prototype-only]";

// Parses the command line. Throws with the usage line on anything unexpected.
export function parseArgs(argv) {
  const out = { mapping: null, frontend: "http://localhost:5173", prototypeOnly: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--prototype-only") out.prototypeOnly = true;
    else if (argv[i] === "--frontend" && argv[i + 1] !== undefined) out.frontend = argv[++i];
    else if (argv[i].startsWith("--") || out.mapping !== null) throw new Error(USAGE);
    else out.mapping = argv[i];
  }
  if (out.mapping === null) throw new Error(USAGE);
  out.frontend = assertLocalUrl(out.frontend, "--frontend").origin;
  return out;
}

// Throws unless `value` is an object with no other key than `known`.
function onlyKeys(value, known, at) {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error(`${at} must be an object`);
  for (const key of Object.keys(value))
    if (!known.includes(key)) throw new Error(`${at}: unknown key ${key}`);
}

function text(value, at) {
  if (typeof value !== "string" || value.trim() === "")
    throw new Error(`${at} must be a non-empty string`);
  return value;
}

function list(value, at, { atLeast = 0 } = {}) {
  if (!Array.isArray(value) || value.length < atLeast)
    throw new Error(`${at} must be a list${atLeast ? " with at least one entry" : ""}`);
  return value;
}

function properties(value, known, at) {
  for (const p of list(value, at, { atLeast: 1 }))
    if (!known.includes(p)) throw new Error(`${at}: ${p} is not one of ${known.join(", ")}`);
  return value;
}

function parseSide(side, at, urlPattern, urlHint) {
  onlyKeys(side, ["url", "steps"], at);
  if (!urlPattern.test(text(side.url, `${at}.url`))) throw new Error(`${at}.url ${urlHint}`);
  const steps = list(side.steps ?? [], `${at}.steps`).map((step, i) => {
    const where = `${at}.steps[${i}]`;
    onlyKeys(step, ["click", "dblclick"], `${where} (a step)`);
    const entries = Object.entries(step);
    if (entries.length !== 1) throw new Error(`${where}: a step is one click or one dblclick`);
    return { action: entries[0][0], selector: text(entries[0][1], where) };
  });
  return { url: side.url, steps };
}

// Checks the mapping and fills its defaults. Throws, naming the place, on
// anything it does not know, so that a typo never leaves something uncompared.
export function parseMapping(source) {
  let data;
  try {
    data = JSON.parse(source);
  } catch (error) {
    throw new Error(`the mapping is not JSON: ${error.message}`);
  }
  onlyKeys(data, ["views"], "the mapping");
  const views = list(data.views, "views", { atLeast: 1 }).map((view, v) => {
    const at = `views[${v}]`;
    onlyKeys(view, ["name", "width", "prototype", "frontend", "elements"], at);
    const width = view.width ?? 1470;
    if (!Number.isInteger(width) || width < 1)
      throw new Error(`${at}.width must be a whole number`);
    return {
      name: text(view.name, `${at}.name`),
      width,
      prototype: parseSide(
        view.prototype,
        `${at}.prototype`,
        /^(?!.*\.\.)[\w-][^:]*\.html([?#].*)?$/,
        "must be an .html page below design/prototype/",
      ),
      frontend: parseSide(
        view.frontend,
        `${at}.frontend`,
        /^\/(?![/\\])/,
        "must be a path that starts with one /",
      ),
      elements: list(view.elements, `${at}.elements`, { atLeast: 1 }).map((element, e) => {
        const where = `${at}.elements[${e}]`;
        onlyKeys(element, ["name", "prototype", "frontend", "dataColors", "exceptions"], where);
        return {
          name: text(element.name, `${where}.name`),
          prototype: text(element.prototype, `${where}.prototype`),
          frontend: text(element.frontend, `${where}.frontend`),
          dataColors:
            element.dataColors === undefined
              ? []
              : properties(element.dataColors, COLOR_PROPERTIES, `${where}.dataColors`),
          exceptions: list(element.exceptions ?? [], `${where}.exceptions`).map((entry, x) => {
            const which = `${where}.exceptions[${x}]`;
            onlyKeys(entry, ["id", "properties"], which);
            return {
              id: text(entry.id, `${which}.id`),
              properties: properties(entry.properties, PROPERTIES, `${which}.properties`),
            };
          }),
        };
      }),
    };
  });
  return { views };
}

// The IDs in the first column of ui-design.md's two exception tables.
export function registeredIds(markdown) {
  const ids = new Set();
  let inside = false;
  for (const line of markdown.split("\n")) {
    const heading = /^#+\s+(.*?)\s*$/.exec(line);
    if (heading) inside = ["已核可例外", "待維護者確認"].includes(heading[1]);
    const cell = inside && /^\|\s*`?([^|`]+?)`?\s*\|/.exec(line)?.[1];
    if (cell && cell !== "編號" && !/^:?-+:?$/.test(cell)) ids.add(cell);
  }
  return ids;
}

function checkExceptions(views, mappingPath) {
  const used = new Set(
    views.flatMap((v) => v.elements.flatMap((e) => e.exceptions.map((x) => x.id))),
  );
  if (used.size === 0) return;
  const path = join(dirname(mappingPath), "ui-design.md");
  const known = registeredIds(readFileSync(path, "utf8"));
  const missing = [...used].filter((id) => !known.has(id));
  if (missing.length > 0)
    throw new Error(`not in the exception tables of ${path}: ${missing.join(", ")}`);
}

const GENERIC = {
  monospace: "monospace",
  "ui-monospace": "monospace",
  serif: "serif",
  "ui-serif": "serif",
  "sans-serif": "sans-serif",
  "ui-sans-serif": "sans-serif",
  "system-ui": "sans-serif",
};

function families(value) {
  return value.split(",").map((f) => f.trim().replace(/^["']|["']$/g, ""));
}

// True when the frontend's font list shows the prototype's font: the same first
// family, or, when the prototype only names generic families, any list that
// ends in the same kind. The fallbacks behind the first family do not count.
function sameFont(prototype, frontend) {
  const [a, b] = [prototype, frontend].map((v) => families(v).map((f) => f.toLowerCase()));
  if (a[0] === b[0]) return true;
  return a.every((f) => f in GENERIC) && GENERIC[a.at(-1)] === GENERIC[b.at(-1)];
}

// A corner as the shape it draws: "full" once the radius reaches half of the
// shorter side (9999px, calc(infinity * 1px), 50% of a square), else its value.
function corner(value, [width, height]) {
  const n = parseFloat(value);
  const half = Math.min(width, height) / 2;
  const square = Math.abs(width - height) < 0.5;
  if (value.includes("%")) return square && n >= 50 ? "full" : value;
  return n > 0 && half > 0 && n >= half - 0.05 ? "full" : value;
}

// Lengths equal within a rounding error; anything else has to be the same text.
function sameLength(a, b) {
  if (a === b) return true;
  return a.endsWith("px") && b.endsWith("px") && Math.abs(parseFloat(a) - parseFloat(b)) < 0.05;
}

// Same paint: less than one 8-bit step apart, or both fully transparent.
function sameColor(a, b) {
  if (a[3] === 0 && b[3] === 0) return true;
  return a.every((n, i) => Math.abs(n - b[i]) <= 1 / 255);
}

// Four sides or corners in the shortest shorthand that says the same.
function shorthand([a, b, c, d]) {
  if (b !== d) return [a, b, c, d].join(" ");
  if (a !== c) return [a, b, c].join(" ");
  return a === b ? a : `${a} ${b}`;
}

function showColor([r, g, b, alpha]) {
  if (alpha === 0) return "transparent";
  const rgb = [r, g, b].map((n) => Math.round(n * 255)).join(" ");
  return alpha === 1 ? `rgb(${rgb})` : `rgb(${rgb} / ${Number(alpha.toFixed(3))})`;
}

const hasBorder = (raw, i) => parseFloat(raw.styles[WIDTHS[i]]) > 0;
const radii = (raw) => RADII.map((p) => corner(raw.styles[p], raw.box));

// The printable value of every property of one measured element.
export function describeStyles(raw) {
  const { styles, colors } = raw;
  const sides = (value) => shorthand(SIDES.map((_, i) => (hasBorder(raw, i) ? value(i) : "none")));
  return {
    "border-radius": shorthand(radii(raw)),
    "font-family": families(styles["font-family"])[0],
    "font-size": styles["font-size"],
    "font-weight": styles["font-weight"],
    "border-width": shorthand(WIDTHS.map((p) => styles[p])),
    "border-style": sides((i) => styles[STYLES[i]]),
    "border-color": sides((i) => showColor(colors[COLORS[i]])),
    padding: shorthand(PADDINGS.map((p) => styles[p])),
    "background-color": showColor(colors["background-color"]),
    color: showColor(colors.color),
  };
}

// The differing properties of two measured elements, prototype first. The style
// and colour of a side only one of them draws are left to border-width.
export function compareStyles(prototype, frontend) {
  const [a, b] = [prototype, frontend];
  const lengths = (names) => names.every((p) => sameLength(a.styles[p], b.styles[p]));
  const drawn = [0, 1, 2, 3].filter((i) => hasBorder(a, i) && hasBorder(b, i));
  const corners = [radii(a), radii(b)];
  const same = {
    "border-radius": corners[0].every((value, i) => sameLength(value, corners[1][i])),
    "font-family": sameFont(a.styles["font-family"], b.styles["font-family"]),
    "font-size": lengths(["font-size"]),
    "font-weight": a.styles["font-weight"] === b.styles["font-weight"],
    "border-width": lengths(WIDTHS),
    "border-style": drawn.every((i) => a.styles[STYLES[i]] === b.styles[STYLES[i]]),
    "border-color": drawn.every((i) => sameColor(a.colors[COLORS[i]], b.colors[COLORS[i]])),
    padding: lengths(PADDINGS),
    "background-color": sameColor(a.colors["background-color"], b.colors["background-color"]),
    color: sameColor(a.colors.color, b.colors.color),
  };
  const [from, to] = [describeStyles(a), describeStyles(b)];
  return PROPERTIES.filter((p) => !same[p]).map((property) => ({
    property,
    prototype: from[property],
    frontend: to[property],
  }));
}

// `entries` of { at, theme, line } as "at [themes] line", one per distinct
// line, with the lines of one `at` together.
function foldThemes(entries, separator = " ") {
  const places = new Map();
  for (const { at, theme, line } of entries) {
    if (!places.has(at)) places.set(at, new Map());
    const lines = places.get(at);
    lines.set(line, [...(lines.get(line) ?? []), theme]);
  }
  return [...places].flatMap(([at, lines]) =>
    [...lines].map(([line, themes]) => `${at} [${themes.join(", ")}]${separator}${line}`),
  );
}

const place = (r) => `${r.view} › ${r.element}`;
const shown = (d) => `${d.property}: ${d.prototype} -> ${d.frontend}`;

// Sorts one element's differences into what fails and what was registered.
function judge({ diffs, dataColors, exceptions }) {
  const excepted = new Set(exceptions.flatMap((x) => x.properties));
  return diffs.filter((d) => !dataColors.includes(d.property) && !excepted.has(d.property));
}

// The report, prototype value -> frontend value. Data colours and exceptions
// are listed with what was measured, so a reader sees what was not compared.
export function formatReport({ results, errors }) {
  const line = (r, property) => {
    const found = r.diffs.find((d) => d.property === property);
    return found ? shown(found) : `${property}: no difference`;
  };
  const entries = (pick) => foldThemes(results.flatMap(pick));
  const failing = entries((r) =>
    judge(r).map((d) => ({ at: `DIFF ${place(r)}`, theme: r.theme, line: shown(d) })),
  );
  const data = entries((r) =>
    r.dataColors.map((p) => ({ at: `DATA ${place(r)}`, theme: r.theme, line: line(r, p) })),
  );
  const exceptions = entries((r) =>
    r.exceptions.flatMap((x) =>
      x.properties.map((p) => ({
        at: `EXCEPTION ${x.id} ${place(r)}`,
        theme: r.theme,
        line: line(r, p),
      })),
    ),
  );
  const elements = new Set(results.map(place)).size;
  return [
    ...errors.map((e) => `ERROR ${e}`),
    ...failing,
    ...data,
    ...exceptions,
    "not compared: text content, DATA (colours that come with the task), EXCEPTION (rows of ui-design.md)",
    `TOTAL: ${elements} element(s), ${failing.length} difference(s), ${data.length} data colour(s), ${exceptions.length} exception(s), ${errors.length} error(s)`,
  ].join("\n");
}

// The prototype's values, one line per element; the dark line holds only what
// the dark theme changes.
export function formatValues(measured) {
  const light = new Map();
  const entries = measured.map(({ view, element, theme, values }) => {
    const at = place({ view, element });
    const base = light.get(at);
    if (theme === "light") light.set(at, values);
    const changed = PROPERTIES.filter((p) => !base || base[p] !== values[p]);
    const names = changed.length === 0 ? PROPERTIES : changed;
    return { at, theme, line: names.map((p) => `${p} ${values[p]}`).join("; ") };
  });
  return foldThemes(entries, ": ").join("\n");
}

export function exitCode({ results, errors }) {
  if (errors.length > 0 || results.length === 0) return 2;
  return results.some((r) => judge(r).length > 0) ? 1 : 0;
}

// Reads one element in the page: its box, the longhands and every colour as
// [r, g, b, alpha] in sRGB, whatever notation the browser computed it in.
function readElement(element, { names, colorNames }) {
  const computed = getComputedStyle(element);
  const probe = document.createElement("span");
  document.documentElement.append(probe);
  const convert = (value) => {
    probe.style.setProperty("transition", "none", "important");
    probe.style.setProperty("color", `color(from ${value} srgb r g b / alpha)`, "important");
    const out = getComputedStyle(probe).color;
    const parts = /^color\(srgb (\S+) (\S+) (\S+)(?: \/ (\S+))?\)$/.exec(out);
    if (!parts) throw new Error(`cannot read the colour ${value} (${out})`);
    return [parts[1], parts[2], parts[3], parts[4] ?? "1"].map((n) =>
      n === "none" ? 0 : Number(n),
    );
  };
  try {
    const { width, height } = element.getBoundingClientRect();
    return {
      box: [width, height],
      styles: Object.fromEntries(names.map((n) => [n, computed.getPropertyValue(n)])),
      colors: Object.fromEntries(colorNames.map((n) => [n, convert(computed.getPropertyValue(n))])),
    };
  } finally {
    probe.remove();
  }
}

const READ = {
  names: [...RADII, ...PADDINGS, ...WIDTHS, ...STYLES, "font-family", "font-size", "font-weight"],
  colorNames: [...COLORS, "background-color", "color"],
};

const firstLine = (error) => error.message.split("\n")[0];

// Why a selector has no single visible match, in one sentence.
async function whyNoMatch(page, selector, error) {
  const count = await page
    .locator(selector)
    .count()
    .catch(() => null);
  if (count === null) return firstLine(error);
  const what =
    count === 0
      ? "matches nothing"
      : count === 1
        ? "matches an element that is not visible"
        : `matches ${count} elements, add ">> nth=0" or a narrower selector`;
  return `${what} (page: ${new URL(page.url()).pathname})`;
}

// Measures one side of a view in one theme. Resolves to one raw measurement per
// element, or null where `errors` got the reason. Throws when the page itself
// cannot be used.
async function measureSide(context, { origin, prefix, view, side, theme, errors }) {
  const page = await context.newPage();
  const { url, steps } = view[side];
  const at = `${view.name} [${theme}] ${side}`;
  const fail = (what) => errors.push(`${at}: ${what}`);
  try {
    const response = await page.goto(`${origin}${prefix}${url}`, { waitUntil: "networkidle" });
    if (response?.status() !== 200) {
      fail(`${prefix}${url} answered HTTP ${response?.status() ?? 0}`);
      return null;
    }
    for (const { action, selector } of steps) {
      try {
        await page.locator(selector)[action]();
      } catch (error) {
        fail(`step ${action} "${selector}" ${await whyNoMatch(page, selector, error)}`);
        return null;
      }
    }
    await page.mouse.move(-1, -1);

    const found = [];
    for (const element of view.elements) {
      const selector = element[side];
      try {
        await page.locator(selector).waitFor({ state: "visible" });
        found.push(selector);
      } catch (error) {
        fail(`${element.name}: "${selector}" ${await whyNoMatch(page, selector, error)}`);
        found.push(null);
      }
    }
    // Late data can still restyle an element: read until two rounds agree.
    let last = null;
    for (let round = 0; ; round++) {
      await settleTheme(page, theme);
      const now = [];
      for (const selector of found)
        now.push(selector && (await page.locator(selector).evaluate(readElement, READ)));
      if (last !== null && JSON.stringify(now) === JSON.stringify(last)) break;
      if (round === 20) throw new Error("the styles never stopped changing");
      last = now;
      await page.waitForTimeout(200);
    }
    const state = await page.evaluate(() => ({
      theme: document.documentElement.getAttribute("data-theme"),
      token: getComputedStyle(document.documentElement).getPropertyValue("--color-surface").trim(),
    }));
    if (state.token === "") fail("the design tokens did not load (--color-surface is empty)");
    if (state.theme !== theme) fail(`the page went back to the ${state.theme} theme`);
    if (new URL(page.url()).origin !== origin) fail(`the page left ${origin}`);
    return last;
  } catch (error) {
    fail(firstLine(error));
    return null;
  } finally {
    await page.close();
  }
}

// Compares every view. `designRoot` is the web root of the prototype, a
// design/ directory; without a `frontend` origin only the prototype is measured.
// `track` receives each resource to release as soon as it exists.
export async function compareMapping(
  { views },
  {
    chromium,
    designRoot = join(REPO, "design"),
    frontend = null,
    credentials = null,
    timeoutMs = TIMEOUT_MS,
    track,
  },
) {
  const prototype = await listen(createHandler(designRoot));
  track(prototype.close);
  const refused = [];
  const proxy = await startRefusingProxy(refused);
  track(proxy.close);
  const browser = await chromium.launch({
    ...guardedLaunchOptions(proxy.url),
    // Borders snap to device pixels: at 1x a 1.5px border computes to 1px. The
    // context's deviceScaleFactor does not change that, only this switch does.
    args: ["--force-device-scale-factor=2"],
  });
  track(() => browser.close());
  const open = async (options) => {
    const context = await browser.newContext({
      locale: "zh-TW",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      ...options,
    });
    context.setDefaultTimeout(timeoutMs);
    await guardContext(context, refused);
    return context;
  };

  let storageState;
  if (frontend !== null && credentials !== null) {
    const context = await open({});
    const page = await context.newPage();
    await signIn(new Session(new URL(frontend), refused, timeoutMs), page, credentials);
    storageState = await context.storageState();
    await context.close();
  }

  const results = [];
  const measured = [];
  const errors = [];
  for (const view of views) {
    for (const theme of THEMES) {
      const viewport = { width: view.width, height: 900 };
      const measure = async (origin, prefix, side, options) => {
        const context = await open({ viewport, colorScheme: theme, ...options });
        try {
          return await measureSide(context, { origin, prefix, view, side, theme, errors });
        } finally {
          await context.close();
        }
      };
      const a = await measure(`http://127.0.0.1:${prototype.port}`, "/prototype/", "prototype");
      const b =
        frontend === null ? null : await measure(frontend, "", "frontend", { storageState });
      view.elements.forEach((element, i) => {
        const at = { view: view.name, element: element.name, theme };
        if (a?.[i]) measured.push({ ...at, values: describeStyles(a[i]) });
        if (a?.[i] && b?.[i]) {
          const { dataColors, exceptions } = element;
          results.push({ ...at, dataColors, exceptions, diffs: compareStyles(a[i], b[i]) });
        }
      });
    }
  }
  return { results, measured, errors };
}

export async function main(argv, env = process.env) {
  const cleanup = createCleanup();
  const interrupt = (code) => () => void cleanup().then(() => process.exit(code));
  const [sigint, sigterm] = [interrupt(130), interrupt(143)];
  process.on("SIGINT", sigint);
  process.on("SIGTERM", sigterm);
  try {
    const args = parseArgs(argv);
    const mapping = parseMapping(readFileSync(args.mapping, "utf8"));
    checkExceptions(mapping.views, args.mapping);
    const { COMPARE_EMAIL: email, COMPARE_PASSWORD: password } = env;
    if (Boolean(email) !== Boolean(password))
      throw new Error("set both COMPARE_EMAIL and COMPARE_PASSWORD, or neither");
    const outcome = await compareMapping(mapping, {
      chromium: loadChromium(),
      frontend: args.prototypeOnly ? null : args.frontend,
      credentials: email ? { email, password } : null,
      track: cleanup.add,
    });
    if (args.prototypeOnly) {
      for (const error of outcome.errors) console.log(`ERROR ${error}`);
      console.log(formatValues(outcome.measured));
      return outcome.errors.length > 0 ? 2 : 0;
    }
    console.log(`compare-prototype-impl: ${args.mapping}, design/prototype -> ${args.frontend}`);
    console.log(formatReport(outcome));
    return exitCode(outcome);
  } catch (error) {
    console.error(`compare-prototype-impl: ${error.message}`);
    return 2;
  } finally {
    for (const error of await cleanup())
      console.error(`compare-prototype-impl: cleanup: ${error.message}`);
    process.off("SIGINT", sigint);
    process.off("SIGTERM", sigterm);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}

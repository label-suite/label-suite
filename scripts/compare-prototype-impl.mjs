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
//       "frontend":  { "url": "/x", "steps": [...],          below --frontend
//                      "path": "/y" },                       where the steps end
//       "elements": [{
//         "name": "answer chip",
//         "prototype": ".chip >> nth=0", "frontend": "[data-testid=chip] >> nth=0",
//         "dataColors": ["border-color", "color"],           optional: comes with the task
//         "size": true,                                      optional: compares the drawn box
//         "exceptions": [{ "id": "E-1", "properties": {      optional: approved values
//           "border-radius": "8px",
//           "background-color": { "light": "rgb(254 242 242)", "dark": "rgb(42 20 20)" } } }]
//   }] }] }
//
// Selectors are Playwright's and must match exactly one visible element. A step
// is one of (a double click selects a word, "mark" drags over the first place of
// a text, "upload" takes files made in the mapping, "see" waits for an element):
//   { "click": selector }            { "dblclick": selector }
//   { "fill": [selector, text] }     { "press": [selector, key] }
//   { "select": [selector, label] }  { "mark": [selector, text] }
//   { "see": selector }
//   { "upload": [selector, { "name", "mimeType", "text" }, ...] }
// The pointer is moved away before measuring, so no hover style is read.
// Each side has to end on the path of its "url"; when the steps navigate, "path"
// names the page they end on, so that a sign-in page is never measured instead.
// dataColors takes colour properties only, and refuses one the frontend paints
// with a design token, even one a --data-* colour equals. An exception
// must be a row of one of the two exception tables of the ui-design.md beside
// the mapping, whose 區塊 column holds the element's "name" (several are joined
// with 、). It states the approved frontend value of each property the way this
// script prints it, once or per theme; any value that is neither that nor the
// prototype's is a difference. Neither fails the run and both are printed.
//
// With COMPARE_EMAIL and COMPARE_PASSWORD set, the frontend is opened signed in
// as that account; both origins must be on this machine, and the browser reaches
// nothing else: other requests are refused and listed. --prototype-only measures
// the prototype alone and prints the values ui-design.md records. The prototype
// is served from this checkout.
//
// A size follows the content nearly everywhere, so it is compared, as "size:
// 16px 16px" (width, height), only where "size" asks for it: on an icon, say.
//
// Font lists are compared whole, with one allowance: the prototype's list may be
// a shorter start of the frontend's when both end in the same generic kind. The
// lists of tokens.css are the canonical ones; the account pages of the prototype
// still write short ones by hand ("Inter, sans-serif"), and the rule is for them.
//
//   no unregistered difference                               exit 0
//   any unregistered difference                              exit 1, listed
//   bad arguments or mapping, a selector without exactly     exit 2
//   one visible match, a wrong page, tokens not loaded,
//   a design token declared as data, setup error
//
// ::before, ::after and artifacts outside design/prototype/ are out of reach.
//
// compare-prototype-pages.mjs compares whole pages (pictures, controls, words and
// the result of the steps). It opens both sides with openStage and openView below.

import { existsSync, readFileSync } from "node:fs";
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

// Compared besides PROPERTIES on an element with "size": true.
const SIZE = "size";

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

// The approved value of each property as { light, dark }, the way it is printed.
function parseException(entry, at, dataColors, size) {
  onlyKeys(entry, ["id", "properties"], at);
  if (!size && entry.properties?.[SIZE] !== undefined)
    throw new Error(`${at}.properties: only an element with "size: true" has a size to approve`);
  onlyKeys(entry.properties, [...PROPERTIES, SIZE], `${at}.properties`);
  const stated = Object.entries(entry.properties);
  if (stated.length === 0) throw new Error(`${at}.properties must approve at least one value`);
  const approved = stated.map(([property, value]) => {
    const where = `${at}.properties.${property}`;
    if (dataColors.includes(property))
      throw new Error(`${where}: ${property} is in dataColors too`);
    if (typeof value !== "object") value = { light: value, dark: value };
    onlyKeys(value, THEMES, where);
    return [
      property,
      Object.fromEntries(THEMES.map((t) => [t, text(value[t], `${where} (${t})`).trim()])),
    ];
  });
  return { id: text(entry.id, `${at}.id`), approved: Object.fromEntries(approved) };
}

// What a step takes: the number of texts after the selector, or "files".
const STEPS = {
  click: 0,
  dblclick: 0,
  see: 0,
  fill: 1,
  press: 1,
  select: 1,
  mark: 1,
  upload: "files",
};

// Checks one step and resolves it to { action, selector, args }.
function parseStep(step, where) {
  onlyKeys(step, Object.keys(STEPS), `${where} (a step)`);
  const entries = Object.entries(step);
  if (entries.length !== 1) throw new Error(`${where}: a step is one action`);
  const [action, value] = entries[0];
  const takes = STEPS[action];
  if (takes === 0) return { action, selector: text(value, where), args: [] };
  const [selector, ...args] = list(value, where, { atLeast: 2 });
  text(selector, where);
  if (takes === "files") {
    for (const file of args) {
      onlyKeys(file, ["name", "mimeType", "text"], `${where} (a file)`);
      text(file.name, `${where}.name`);
      text(file.mimeType, `${where}.mimeType`);
      if (typeof file.text !== "string") throw new Error(`${where}.text must be a string`);
    }
  } else if (args.length !== takes || typeof args[0] !== "string") {
    throw new Error(`${where}: ${action} takes a selector and one text`);
  }
  return { action, selector, args };
}

// Checks one side of a view and fills its defaults.
function parseSide(side, at, pattern, hint) {
  onlyKeys(side, ["url", "steps", "path"], at);
  const path = side.path ?? text(side.url, `${at}.url`).replace(/[?#].*$/, "");
  for (const [key, value] of Object.entries({ url: side.url, path }))
    if (!pattern.test(text(value, `${at}.${key}`))) throw new Error(`${at}.${key} ${hint}`);
  if (/[?#]/.test(path)) throw new Error(`${at}.path takes no query`);
  const steps = list(side.steps ?? [], `${at}.steps`).map((step, i) =>
    parseStep(step, `${at}.steps[${i}]`),
  );
  return { url: side.url, path, steps };
}

/** The prototype's side of a view: an .html page below design/prototype/. */
export function parsePrototypeSide(side, at) {
  return parseSide(
    side,
    at,
    /^(?!.*\.\.)[\w-][^:]*\.html([?#].*)?$/,
    "must be an .html page below design/prototype/",
  );
}

/** The frontend's side of a view: a path below --frontend. */
export function parseFrontendSide(side, at) {
  return parseSide(side, at, /^\/(?![/\\])/, "must be a path that starts with one /");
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
      prototype: parsePrototypeSide(view.prototype, `${at}.prototype`),
      frontend: parseFrontendSide(view.frontend, `${at}.frontend`),
      elements: list(view.elements, `${at}.elements`, { atLeast: 1 }).map((element, e) => {
        const where = `${at}.elements[${e}]`;
        const known = ["name", "prototype", "frontend", "dataColors", "size", "exceptions"];
        onlyKeys(element, known, where);
        const { size = false } = element;
        if (typeof size !== "boolean") throw new Error(`${where}.size must be true or false`);
        return {
          name: text(element.name, `${where}.name`),
          prototype: text(element.prototype, `${where}.prototype`),
          frontend: text(element.frontend, `${where}.frontend`),
          dataColors:
            element.dataColors === undefined
              ? []
              : properties(element.dataColors, COLOR_PROPERTIES, `${where}.dataColors`),
          size,
          exceptions: list(element.exceptions ?? [], `${where}.exceptions`).map((entry, x) =>
            parseException(entry, `${where}.exceptions[${x}]`, element.dataColors ?? [], size),
          ),
        };
      }),
    };
  });
  return { views };
}

// The rows of ui-design.md's two exception tables: ID -> the names in 區塊.
export function registeredElements(markdown) {
  const rows = new Map();
  let inside = false;
  for (const line of markdown.split("\n")) {
    const heading = /^#+\s+(.*?)\s*$/.exec(line);
    if (heading) inside = ["已核可例外", "待維護者確認"].includes(heading[1]);
    if (!inside || !line.startsWith("|")) continue;
    const [, id, block = ""] = line.split("|").map((cell) => cell.replaceAll("`", "").trim());
    if (id === "" || id === "編號" || /^:?-+:?$/.test(id)) continue;
    rows.set(id, [...(rows.get(id) ?? []), ...block.split("、").map((name) => name.trim())]);
  }
  return rows;
}

function checkExceptions(views, mappingPath) {
  const elements = views.flatMap((v) => v.elements).filter((e) => e.exceptions.length > 0);
  if (elements.length === 0) return;
  const path = join(dirname(mappingPath), "ui-design.md");
  const rows = registeredElements(readFileSync(path, "utf8"));
  for (const { name, exceptions } of elements) {
    for (const { id } of exceptions) {
      if (!rows.has(id)) throw new Error(`${id} is in no exception table of ${path}`);
      if (!rows.get(id).includes(name))
        throw new Error(`${id} in ${path}: the 區塊 column does not name "${name}"`);
    }
  }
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

// True when the lists are the same, or when the prototype's named families are
// the beginning of the frontend's and both lists end in the same generic kind.
// A prototype that names only generic families so takes any font of that kind.
function sameFont(prototype, frontend) {
  const [a, b] = [prototype, frontend].map((v) => families(v).map((f) => f.toLowerCase()));
  if (a.join() === b.join()) return true;
  const kind = GENERIC[a.at(-1)];
  if (kind === undefined || kind !== GENERIC[b.at(-1)]) return false;
  const [named, others] = [a, b].map((list) => list.filter((f) => !(f in GENERIC)));
  return named.every((f, i) => f === others[i]);
}

// The four corners as { value, used }: the written value, one radius or
// "horizontal vertical", and the two radii in px the browser draws after it
// scales all corners down to fit the box (CSS Backgrounds §4.5). A corner that
// draws the end of a pill (9999px, calc(infinity * 1px), 50% of a square) has
// the value "full", because its size follows the box and not the style.
function corners({ styles, box }) {
  const [width, height] = box;
  const px = (value, side) =>
    (parseFloat(value) / (value.endsWith("%") ? 100 : 1)) * (value.endsWith("%") ? side : 1);
  const written = RADII.map((p) => {
    const [h, v = h] = styles[p].split(" ");
    return { value: h === v ? h : `${h} ${v}`, used: [px(h, width), px(v, height)] };
  });
  const [tl, tr, br, bl] = written.map((c) => c.used);
  const fit = Math.min(
    1,
    ...[
      [width, tl[0] + tr[0]],
      [height, tr[1] + br[1]],
      [width, br[0] + bl[0]],
      [height, bl[1] + tl[1]],
    ].map(([side, sum]) => (sum > 0 ? side / sum : 1)),
  );
  const half = Math.min(width, height) / 2;
  return written.map(({ value, used }) => {
    const drawn = used.map((n) => n * fit);
    const full = half > 0 && drawn.every((n) => Math.abs(n - half) < 0.05);
    return { value: full ? "full" : value, written: value, used: drawn };
  });
}

// The same shape: written alike, or drawn alike on their own boxes.
function sameCorner(a, b) {
  if (a.written === b.written || a.value === b.value) return true;
  if (a.value === "full" || b.value === "full") return false;
  return a.used.every((n, i) => Math.abs(n - b.used[i]) < 0.05);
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

const boxSize = ({ box }) => box.map((n) => `${Number(n.toFixed(2))}px`);

// The printable value of every property of one measured element, and with `size`
// the box it is drawn in.
export function describeStyles(raw, { size = false } = {}) {
  const { styles, colors } = raw;
  const sides = (value) => shorthand(SIDES.map((_, i) => (hasBorder(raw, i) ? value(i) : "none")));
  return {
    "border-radius": shorthand(corners(raw).map((c) => c.value)),
    "font-family": families(styles["font-family"]).join(", "),
    "font-size": styles["font-size"],
    "font-weight": styles["font-weight"],
    "border-width": shorthand(WIDTHS.map((p) => styles[p])),
    "border-style": sides((i) => styles[STYLES[i]]),
    "border-color": sides((i) => showColor(colors[COLORS[i]])),
    padding: shorthand(PADDINGS.map((p) => styles[p])),
    "background-color": showColor(colors["background-color"]),
    color: showColor(colors.color),
    ...(size ? { [SIZE]: boxSize(raw).join(" ") } : {}),
  };
}

// The differing properties of two measured elements, prototype first. The style
// and colour of a side only one of them draws are left to border-width.
export function compareStyles(prototype, frontend, { size = false } = {}) {
  const [a, b] = [prototype, frontend];
  const lengths = (names) => names.every((p) => sameLength(a.styles[p], b.styles[p]));
  const drawn = [0, 1, 2, 3].filter((i) => hasBorder(a, i) && hasBorder(b, i));
  const [from, to] = [a, b].map((raw) => describeStyles(raw, { size }));
  const others = corners(b);
  const same = {
    "border-radius": corners(a).every((corner, i) => sameCorner(corner, others[i])),
    "font-family": sameFont(a.styles["font-family"], b.styles["font-family"]),
    "font-size": lengths(["font-size"]),
    "font-weight": a.styles["font-weight"] === b.styles["font-weight"],
    "border-width": lengths(WIDTHS),
    "border-style": drawn.every((i) => a.styles[STYLES[i]] === b.styles[STYLES[i]]),
    "border-color": drawn.every((i) => sameColor(a.colors[COLORS[i]], b.colors[COLORS[i]])),
    padding: lengths(PADDINGS),
    "background-color": sameColor(a.colors["background-color"], b.colors["background-color"]),
    color: sameColor(a.colors.color, b.colors.color),
    [SIZE]: boxSize(a).every((side, i) => sameLength(side, boxSize(b)[i])),
  };
  return [...PROPERTIES, ...(size ? [SIZE] : [])]
    .filter((p) => !same[p])
    .map((property) => ({
      property,
      prototype: from[property],
      frontend: to[property],
    }));
}

// The declared data colours of one element that are no data: painted in both
// themes with one design token. A --data-* colour of the same value does not help,
// because nothing tells the two apart.
// `sides` holds the frontend's { raw, tokens: { name: colour } } of each theme;
// a task's own colour can meet a token's value in one theme, never in both.
export function notData(dataColors, sides) {
  const isPainted = (name) =>
    !COLORS.includes(name) || sides.every(({ raw }) => hasBorder(raw, COLORS.indexOf(name)));
  const fixed = Object.keys(sides[0].tokens).filter((token) => !token.startsWith("--data-"));
  return dataColors.flatMap((property) => {
    // Each border side is judged alone: one side in a token colour is enough.
    const painted = (property === "border-color" ? COLORS : [property]).filter(isPainted);
    const names = fixed.filter((token) =>
      painted.some((name) =>
        sides.every(
          ({ raw, tokens }) => token in tokens && sameColor(raw.colors[name], tokens[token]),
        ),
      ),
    );
    if (names.length === 0) return [];
    return [
      `${property} is the design token ${names.join(", ")}; use a task whose colours are no design tokens, or register an exception with the approved value`,
    ];
  });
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

// The differences of one element that fail: no data colour, and no value an
// exception approves for this theme. `note` says what was approved instead.
function judge({ theme, diffs, dataColors, exceptions }) {
  return diffs.flatMap((d) => {
    const about = exceptions.filter((x) => d.property in x.approved);
    if (dataColors.includes(d.property)) return [];
    if (about.some((x) => x.approved[d.property][theme] === d.frontend)) return [];
    const approvals = about.map((x) => `${x.id} approves ${x.approved[d.property][theme]}`);
    return [{ ...d, note: approvals.length > 0 ? ` (${approvals.join(", ")})` : "" }];
  });
}

// One line with the origins the browser was kept from, if any.
function formatRefused(refused) {
  const origins = refused.map((url) => /^https?:\/\/[^/?#]+/.exec(url)?.[0] ?? url);
  if (origins.length === 0) return [];
  return [`refused, not on this machine: ${[...new Set(origins)].join(", ")}`];
}

// The report, prototype value -> frontend value. Data colours and exceptions
// are listed with what was measured, so a reader sees what was not compared.
export function formatReport({ results, errors, refused = [] }) {
  const line = (r, property) => {
    const found = r.diffs.find((d) => d.property === property);
    return found ? shown(found) : `${property}: no difference`;
  };
  const entries = (pick) => foldThemes(results.flatMap(pick));
  const failing = entries((r) =>
    judge(r).map((d) => ({ at: `DIFF ${place(r)}`, theme: r.theme, line: shown(d) + d.note })),
  );
  const data = entries((r) =>
    r.dataColors.map((p) => ({ at: `DATA ${place(r)}`, theme: r.theme, line: line(r, p) })),
  );
  const exceptions = entries((r) => {
    const failed = judge(r).map((d) => d.property);
    return r.exceptions.flatMap((x) =>
      Object.keys(x.approved)
        .filter((p) => !failed.includes(p))
        .map((p) => ({ at: `EXCEPTION ${x.id} ${place(r)}`, theme: r.theme, line: line(r, p) })),
    );
  });
  const elements = new Set(results.map(place)).size;
  return [
    ...errors.map((e) => `ERROR ${e}`),
    ...failing,
    ...data,
    ...exceptions,
    ...formatRefused(refused),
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
    const all = Object.keys(values);
    const changed = all.filter((p) => !base || base[p] !== values[p]);
    const names = changed.length === 0 ? all : changed;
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
      colors: Object.fromEntries(
        colorNames
          .map((n) => [n, computed.getPropertyValue(n).trim()])
          // A custom property can hold anything, or be missing from the page.
          .filter(([n, value]) => !n.startsWith("--") || CSS.supports("color", value))
          .map(([n, value]) => [n, convert(value)]),
      ),
    };
  } finally {
    probe.remove();
  }
}

const READ = {
  names: [...RADII, ...PADDINGS, ...WIDTHS, ...STYLES, "font-family", "font-size", "font-weight"],
  colorNames: [...COLORS, "background-color", "color"],
};

/** Reads the styles, the colours and the box of the one element of `locator`. */
export const measureElement = (locator) => locator.evaluate(readElement, READ);

const firstLine = (error) => error.message.split("\n")[0];

// Why waiting for a selector, or a step on it, failed, in one sentence.
async function whyNoMatch(page, selector, error) {
  const found = page.locator(selector);
  const count = await found.count().catch(() => null);
  let what;
  if (count === null) return firstLine(error);
  else if (count === 0) what = "matches nothing";
  else if (count > 1) what = `matches ${count} elements, add ">> nth=0" or a narrower selector`;
  else if (!(await found.isVisible())) what = "matches an element that is not visible";
  else if (await found.isDisabled()) what = "matches a disabled element";
  else what = `matches an element that did not respond: ${firstLine(error)}`;
  return `${what} (page: ${new URL(page.url()).pathname})`;
}

// Drags the pointer over the first place `wanted` stands in one text node of the
// element, the way a person marks a word.
async function markText(page, selector, wanted) {
  const box = await page.locator(selector).evaluate((element, text) => {
    element.scrollIntoView({ block: "center" });
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.data.indexOf(text);
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + text.length);
      const rects = [...range.getClientRects()];
      const [first, last] = [rects[0], rects.at(-1)];
      return {
        from: [first.left + 1, first.top + first.height / 2],
        to: [last.right - 1, last.top + last.height / 2],
      };
    }
    return null;
  }, wanted);
  if (box === null) throw new Error(`the text ${wanted} is not in it`);
  await page.mouse.move(...box.from);
  await page.mouse.down();
  await page.mouse.move(...box.to, { steps: 5 });
  await page.mouse.up();
}

// Does one step of a view.
async function doStep(page, { action, selector, args }) {
  const target = page.locator(selector);
  if (action === "see") await target.waitFor({ state: "visible" });
  else if (action === "select") await target.selectOption({ label: args[0] });
  else if (action === "mark") await markText(page, selector, args[0]);
  else if (action === "upload")
    await target.setInputFiles(
      args.map(({ name, mimeType, text }) => ({ name, mimeType, buffer: Buffer.from(text) })),
    );
  else await target[action](...args);
}

/**
 * Opens one side of a view and does its steps; `ready` is what loading waits for,
 * and `opened` runs between loading and the steps. Resolves to a function that says
 * whether the page is still where the view ends, or to null when it did not get
 * there; `fail` then has the reason.
 */
export async function openView(page, options) {
  const { origin, prefix, side, fail, ready = "networkidle", opened } = options;
  const { url, steps, path } = side;
  const target = new URL(`${origin}${prefix}${path}`);
  const arrived = (now) => now.origin === origin && now.pathname === target.pathname;
  const wrongPage = () => {
    const now = new URL(page.url());
    const where = now.origin === origin ? now.pathname : now.origin;
    fail(
      `ended on ${where} instead of ${target.pathname} (when the steps navigate, "path" names the page)`,
    );
  };
  // Not the context's own limit: that is how long to look for something on a page that is there.
  const response = await page.goto(`${origin}${prefix}${url}`, {
    waitUntil: ready,
    timeout: TIMEOUT_MS,
  });
  if (response?.status() !== 200) {
    fail(`${prefix}${url} answered HTTP ${response?.status() ?? 0}`);
    return null;
  }
  await opened?.();
  for (const step of steps) {
    try {
      await doStep(page, step);
    } catch (error) {
      const why = await whyNoMatch(page, step.selector, error);
      fail(`step ${step.action} "${step.selector}" ${why}`);
      return null;
    }
  }
  try {
    await page.waitForURL(arrived);
  } catch {
    wrongPage();
    return null;
  }
  await page.mouse.move(-1, -1);
  return () => {
    if (arrived(new URL(page.url()))) return true;
    wrongPage();
    return false;
  };
}

// Measures one side of a view in one theme. Resolves to the page's token colours
// and one raw measurement per element, null where `errors` got the reason; to
// null when the page itself could not be used.
async function measureSide(context, { origin, prefix, view, side, theme, errors, tokenNames }) {
  const page = await context.newPage();
  const at = `${view.name} [${theme}] ${side}`;
  const fail = (what) => errors.push(`${at}: ${what}`);
  try {
    const stillThere = await openView(page, { origin, prefix, side: view[side], fail });
    if (stillThere === null) return null;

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
        now.push(selector && (await measureElement(page.locator(selector))));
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
    const { colors: tokens } = await page
      .locator("html")
      .evaluate(readElement, { names: [], colorNames: tokenNames });
    if (!stillThere()) return null;
    return { elements: last, tokens };
  } catch (error) {
    fail(firstLine(error));
    return null;
  } finally {
    await page.close();
  }
}

/**
 * What both sides are opened in: the prototype served from `designRoot`, a
 * design/ directory, and a browser that reaches nothing outside this machine.
 * `open` makes a context, and `storageState` is the sign-in of `credentials` on
 * the `frontend` origin. `track` receives each resource to release as soon as it
 * exists; `refused` collects what the browser was kept from.
 */
export async function openStage({
  chromium,
  designRoot = join(REPO, "design"),
  frontend = null,
  credentials = null,
  timeoutMs = TIMEOUT_MS,
  launchArgs = [],
  track,
}) {
  const prototype = await listen(createHandler(designRoot));
  track(prototype.close);
  const refused = [];
  const proxy = await startRefusingProxy(refused);
  track(proxy.close);
  const browser = await chromium.launch({
    ...guardedLaunchOptions(proxy.url),
    // Borders snap to device pixels: at 1x a 1.5px border computes to 1px. The
    // context's deviceScaleFactor does not change that, only this switch does.
    args: ["--force-device-scale-factor=2", ...launchArgs],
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

  // Signs an account in on the frontend and resolves to its storage state.
  const signInAs = async (account) => {
    const context = await open({});
    const page = await context.newPage();
    try {
      // Its own empty list: a refused request, a web font say, stops a Session.
      await signIn(new Session(new URL(frontend), [], timeoutMs), page, account);
    } catch (error) {
      throw new Error(`sign-in failed: ${firstLine(error)}`);
    }
    const state = await context.storageState();
    await context.close();
    return state;
  };
  const storageState =
    frontend !== null && credentials !== null ? await signInAs(credentials) : undefined;
  const origin = `http://127.0.0.1:${prototype.port}`;
  return { open, signInAs, storageState, refused, prototype: origin };
}

// Compares every view; without a `frontend` origin only the prototype is
// measured. `options` reach openStage.
export async function compareMapping({ views }, options) {
  const { designRoot = join(REPO, "design"), frontend = null } = options;
  const { open, storageState, refused, prototype } = await openStage(options);
  const tokenNames = ["tokens.css", "data-palette.css"]
    .map((file) => join(designRoot, "system/tokens", file))
    .filter((path) => existsSync(path))
    .flatMap((path) => readFileSync(path, "utf8").match(/--[\w-]+(?=\s*:)/g) ?? []);
  const results = [];
  const measured = [];
  const errors = [];
  for (const view of views) {
    const frontends = [];
    for (const theme of THEMES) {
      const viewport = { width: view.width, height: 900 };
      const measure = async (origin, prefix, side, options) => {
        const context = await open({ viewport, colorScheme: theme, ...options });
        try {
          return await measureSide(context, {
            origin,
            prefix,
            view,
            side,
            theme,
            errors,
            tokenNames,
          });
        } finally {
          await context.close();
        }
      };
      const a = await measure(prototype, "/prototype/", "prototype");
      const b =
        frontend === null ? null : await measure(frontend, "", "frontend", { storageState });
      view.elements.forEach((element, i) => {
        const at = { view: view.name, element: element.name, theme };
        const [from, to] = [a?.elements[i], b?.elements[i]];
        if (from) measured.push({ ...at, values: describeStyles(from, element) });
        if (from && to) {
          const { dataColors, exceptions } = element;
          results.push({ ...at, dataColors, exceptions, diffs: compareStyles(from, to, element) });
        }
      });
      if (b) frontends.push(b);
    }
    if (frontends.length < THEMES.length) continue;
    view.elements.forEach((element, i) => {
      const sides = frontends.map((f) => ({ raw: f.elements[i], tokens: f.tokens }));
      if (sides.some((side) => !side.raw)) return;
      for (const why of notData(element.dataColors, sides))
        errors.push(`${view.name} › ${element.name}: dataColors: ${why}`);
    });
  }
  return { results, measured, errors, refused };
}

// The command. `options` reach compareMapping; the tests set them.
export async function main(argv, env = process.env, options = {}) {
  const { COMPARE_EMAIL: email, COMPARE_PASSWORD: password } = env;
  // Everything printed passes here: a page can put what was typed into it in its
  // address or in an error, and the output is pasted into acceptance reports.
  const redact = (line) =>
    [password, email]
      .filter(Boolean)
      .flatMap((secret) => [secret, encodeURIComponent(secret)])
      .reduce((out, secret) => out.replaceAll(secret, "[redacted]"), line);
  const say = (line) => console.log(redact(line));
  const complain = (line) => console.error(redact(`compare-prototype-impl: ${line}`));
  const cleanup = createCleanup();
  const interrupt = (code) => () => void cleanup().then(() => process.exit(code));
  const [sigint, sigterm] = [interrupt(130), interrupt(143)];
  process.on("SIGINT", sigint);
  process.on("SIGTERM", sigterm);
  try {
    const args = parseArgs(argv);
    const mapping = parseMapping(readFileSync(args.mapping, "utf8"));
    checkExceptions(mapping.views, args.mapping);
    if (Boolean(email) !== Boolean(password))
      throw new Error("set both COMPARE_EMAIL and COMPARE_PASSWORD, or neither");
    const outcome = await compareMapping(mapping, {
      chromium: loadChromium(),
      frontend: args.prototypeOnly ? null : args.frontend,
      credentials: email ? { email, password } : null,
      track: cleanup.add,
      ...options,
    });
    if (args.prototypeOnly) {
      for (const error of outcome.errors) say(`ERROR ${error}`);
      say([formatValues(outcome.measured), ...formatRefused(outcome.refused)].join("\n"));
      return outcome.errors.length > 0 ? 2 : 0;
    }
    say(`compare-prototype-impl: ${args.mapping}, design/prototype -> ${args.frontend}`);
    say(formatReport(outcome));
    return exitCode(outcome);
  } catch (error) {
    complain(error.message);
    return 2;
  } finally {
    for (const error of await cleanup()) complain(`cleanup: ${error.message}`);
    process.off("SIGINT", sigint);
    process.off("SIGTERM", sigterm);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}

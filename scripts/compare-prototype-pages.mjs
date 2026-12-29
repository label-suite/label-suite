#!/usr/bin/env node
// compare-prototype-pages.mjs — how do the finished pages differ from the prototype?
//
//   node scripts/compare-prototype-pages.mjs <batch> --out <dir> [--views <text,...>] [--list]
//
// <batch> names a file of scripts/prototype-pages/, e.g. task-management. It lists
// the states to compare; how to write one is in
// docs/development/workflow/prototype-comparison.mdx.
//
// For every state, both sides are opened at the same size, in the same theme and
// language, and the same thing is done on both. Then four things are compared:
//   control   every control a person can see: its kind, its name and its state
//   words     every line of text a person can see outside the controls
//   text      a control's text of several lines, line by line with its indentation
//   result    where the steps led: the address, the open dialog, the focus and
//             whether the page scrolls sideways
//   style     the computed styles of the elements a state names, with the rules
//             of compare-prototype-impl.mjs, which measures a change's style map
// and one picture is written with the prototype on the left and the product on
// the right. Order, distances and sizes are left to the pictures.
//
// The product is a backend and a dev server started for this run with a new
// database and made-up accounts (scripts/prototype-pages/stack.mjs); a server that
// is already running is never used. Both sides are opened the way
// compare-prototype-impl.mjs opens them, so the browser reaches nothing outside
// this machine.
//
// Each difference is sorted by the batch's lists:
//   KNOWN   a ruling accepts it; the entry links the ruling
//   OPEN    it was seen before and waits for the maintainer
//   NEW     nobody has looked at it yet
//
//   nothing NEW and no error                                 exit 0
//   something NEW                                            exit 1
//   bad arguments or batch, a step that does not work, setup exit 2
//
// This is no CI gate: it is run by hand when a page is finished.

import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs as parse } from "node:util";

import {
  compareStyles,
  measureElement,
  openStage,
  openView,
  parseFrontendSide,
  parsePrototypeSide,
} from "./compare-prototype-impl.mjs";
import { createCleanup, loadChromium, settleTheme, THEMES } from "./compare-prototype-styles.mjs";
import { startStack } from "./prototype-pages/stack.mjs";

const BATCHES = fileURLToPath(new URL("prototype-pages/", import.meta.url));
const SIDES = ["prototype", "frontend"];
const LANGUAGES = ["zh", "en"];
const PARTS = ["control", "words", "text", "result", "style"];
const USAGE =
  "usage: node scripts/compare-prototype-pages.mjs <batch> --out <dir> [--views <text,...>] [--list]";

/** Parses the command line. Throws with the usage line on anything unexpected. */
export function parseArgs(argv) {
  let parsed;
  try {
    parsed = parse({
      args: argv,
      allowPositionals: true,
      options: {
        out: { type: "string" },
        views: { type: "string", default: "" },
        list: { type: "boolean", default: false },
      },
    });
  } catch {
    throw new Error(USAGE);
  }
  const { values, positionals } = parsed;
  if (positionals.length !== 1 || !/^[a-z][a-z-]*$/.test(positionals[0])) throw new Error(USAGE);
  if (!values.list && !values.out) throw new Error(USAGE);
  const wanted = values.views.split(",").map((part) => part.trim());
  return {
    batch: positionals[0],
    out: values.out ? resolve(values.out) : null,
    views: wanted.filter((part) => part !== ""),
    list: values.list,
  };
}

function keys(value, known, at) {
  if (value === null || typeof value !== "object") throw new Error(`${at} must be an object`);
  for (const key of Object.keys(value))
    if (!known.includes(key)) throw new Error(`${at}: unknown key ${key}`);
}

function oneOf(value, choices, at) {
  if (!choices.includes(value)) throw new Error(`${at} must be one of ${choices.join(", ")}`);
  return value;
}

function parseEntry(entry, at, link) {
  keys(entry, ["id", "what", "match", "views", "in", link], at);
  for (const key of ["id", "what", link])
    if (typeof entry[key] !== "string" || entry[key] === "")
      throw new Error(`${at}.${key} must be a text`);
  const whole = (one) =>
    typeof one === "string"
      ? one !== ""
      : one instanceof RegExp &&
        /^\^.*\$$/s.test(one.source) &&
        // m lets ^ and $ stand inside a text; g and y start where the last test ended.
        !/[mgy]/.test(one.flags);
  if (!Array.isArray(entry.match) || entry.match.length === 0 || !entry.match.every(whole))
    throw new Error(`${at}.match must be a list of whole lines, or patterns from ^ to $`);
  if (
    entry.views !== undefined &&
    !(entry.views instanceof RegExp && !/[gy]/.test(entry.views.flags))
  )
    throw new Error(`${at}.views must be a pattern without the flags g and y`);
  if (entry.in !== undefined) oneOf(entry.in, PARTS, `${at}.in`);
  return entry;
}

/** Checks a batch and fills its defaults. Throws, naming the place, on anything unknown. */
export function parseBatch(batch) {
  keys(batch, ["views", "known", "open", "ignore", "hide", "scaffold", "ids", "seed"], "the batch");
  const views = batch.views.map((view, v) => {
    const at = `views[${v}] (${view.name})`;
    keys(
      view,
      [
        "name",
        "width",
        "theme",
        "language",
        "as",
        "without",
        "answers",
        "parts",
        ...SIDES,
        "elements",
      ],
      at,
    );
    if (typeof view.name !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(view.name))
      throw new Error(`${at}.name must be small letters, digits and hyphens`);
    for (const [i, element] of (view.elements ?? []).entries())
      keys(element, ["name", ...SIDES], `${at}.elements[${i}]`);
    return {
      name: view.name,
      width: view.width ?? 1470,
      theme: oneOf(view.theme ?? "light", THEMES, `${at}.theme`),
      language: oneOf(view.language ?? "zh", LANGUAGES, `${at}.language`),
      as: view.as ?? "main",
      without: view.without ?? [],
      answers: view.answers ?? [],
      // A state that ends on another page compares only where it led.
      parts: (view.parts ?? PARTS).map((part) => oneOf(part, PARTS, `${at}.parts`)),
      elements: view.elements ?? [],
      // A state only the product has is pictured and not compared.
      prototype: view.prototype ? parsePrototypeSide(view.prototype, `${at}.prototype`) : null,
      frontend: parseFrontendSide(view.frontend, `${at}.frontend`),
    };
  });
  const names = views.map((view) => view.name);
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  if (twice !== undefined) throw new Error(`two views are named ${twice}`);
  const known = (batch.known ?? []).map((entry, i) => parseEntry(entry, `known[${i}]`, "ruling"));
  const open = (batch.open ?? []).map((entry, i) => parseEntry(entry, `open[${i}]`, "spec"));
  const ids = [...known, ...open].map((entry) => entry.id);
  const again = ids.find((id, i) => ids.indexOf(id) !== i);
  if (again !== undefined) throw new Error(`two entries have the id ${again}`);
  const none = { prototype: [], frontend: [] };
  return {
    views,
    known,
    open,
    ignore: { ...none, ...batch.ignore },
    hide: { ...none, ...batch.hide },
    scaffold: batch.scaffold ?? [],
    ids: batch.ids ?? [],
    seed: batch.seed,
  };
}

// Reads in the page what a person can see: the controls, the lines of text
// outside them, and where the steps led. `ignore` lists what is not compared,
// `scaffold` the address parameters only a prototype has, and `ids` the ones whose
// value is another one on each side.
function readPage({ ignore, scaffold, ids }) {
  const tidy = (text) => text.replace(/\s+/g, " ").trim();
  const left = (element) => ignore.length > 0 && element.closest(ignore.join(",")) !== null;
  const seen = (element) => {
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const { width, height } = element.getBoundingClientRect();
    return width > 1 && height > 1;
  };
  const BOXES = ["region", "group", "radiogroup", "listbox", "tabpanel", "tree", "treeitem", "log"];
  const CONTROLS =
    "a[href], button, input, select, textarea, summary, [tabindex='0'], [contenteditable=true], " +
    ["button", "switch", "checkbox", "radio", "tab", "option", "combobox", "menuitem", "slider"]
      .map((role) => `[role=${role}]`)
      .join(", ");
  const kindOf = (element) => {
    const role = element.getAttribute("role");
    // A box that only takes the focus, to be scrolled, is no control of its own.
    if (role && !BOXES.includes(role)) return role;
    const tag = element.localName;
    if (tag === "a") return "link";
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (tag !== "input") return ["button", "summary"].includes(tag) ? "button" : "focusable";
    const kinds = { number: "spinbutton", range: "slider", search: "searchbox" };
    const own = ["checkbox", "radio", "button", "file", "color"];
    return own.includes(element.type) ? element.type : (kinds[element.type] ?? "textbox");
  };
  const wordsOf = (element) => {
    const parts = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      const skipped = parent.closest("[aria-hidden=true], svg, select");
      if (skipped && skipped !== element && element.contains(skipped)) continue;
      if (parent.checkVisibility({ visibilityProperty: true })) parts.push(node.data);
    }
    return tidy(parts.join(" "));
  };
  // The star of a required field is part of the name on one side only.
  const nameOf = (element) => nameWithStar(element).replace(/ ?\*$/, "");
  const nameWithStar = (element) => {
    const by = element.getAttribute("aria-labelledby");
    const named = by
      ? tidy(
          by
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent ?? "")
            .join(" "),
        )
      : tidy(element.getAttribute("aria-label") ?? "");
    if (named) return named;
    if (element.labels?.length) return tidy([...element.labels].map(wordsOf).join(" "));
    const typed = ["input", "select", "textarea"].includes(element.localName);
    const own = typed ? "" : wordsOf(element);
    return own || tidy(element.getAttribute("title") ?? element.getAttribute("placeholder") ?? "");
  };
  const yes = (element, name) => element.getAttribute(name) === "true";
  const statesOf = (element) => {
    const states = [];
    if (element.disabled || yes(element, "aria-disabled")) states.push("disabled");
    const on = ["aria-checked", "aria-pressed", "aria-selected"].some((n) => yes(element, n));
    const checks = ["checkbox", "radio"].includes(element.type);
    if (on || (checks && element.checked)) states.push("on");
    if (yes(element, "aria-expanded")) states.push("expanded");
    if (yes(element, "aria-invalid")) states.push("invalid");
    if (element.localName === "select")
      states.push(`value ${tidy(element.selectedOptions[0]?.textContent ?? "")}`);
    else if (["input", "textarea"].includes(element.localName) && !checks) {
      const several = element.value.trimEnd().includes("\n");
      states.push(several ? "text of several lines" : `value ${tidy(element.value)}`);
      if (element.placeholder) states.push(`placeholder ${tidy(element.placeholder)}`);
    }
    return states;
  };
  const drawn = (element) => {
    if (seen(element)) return true;
    // A colour is often picked on a swatch, with the input laid over it unseen.
    if (element.type === "color") return seen(element.parentElement);
    // A switch or a tick box is often drawn by its label, over a hidden input.
    if (!["checkbox", "radio"].includes(element.type)) return false;
    return [...(element.labels ?? [])].some(seen);
  };

  const elements = [...document.body.querySelectorAll(CONTROLS)].filter(
    (element) => !left(element) && drawn(element) && kindOf(element) !== "focusable",
  );
  const controls = elements.map((element) => ({
    kind: kindOf(element),
    name: nameOf(element),
    states: statesOf(element),
  }));

  const texts = elements
    .filter((element) => element.localName === "textarea" && element.value.trimEnd().includes("\n"))
    .map((element) => ({
      name: nameOf(element),
      lines: element.value
        .trimEnd()
        .split("\n")
        .map((line) => line.trimEnd()),
    }));

  // One line per box of text: the text nodes whose nearest element that is not
  // drawn inline is the same.
  const lines = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (tidy(node.data) === "" || left(parent) || !seen(parent)) continue;
    if (parent.closest("script, style, noscript, svg, select, textarea")) continue;
    if (elements.some((element) => element.contains(parent))) continue;
    let box = parent;
    while (getComputedStyle(box).display.startsWith("inline") && box.parentElement)
      box = box.parentElement;
    lines.set(box, `${lines.get(box) ?? ""} ${node.data}`);
  }

  const dialogs = [...document.querySelectorAll("[role=dialog], [role=alertdialog], dialog[open]")]
    .filter((element) => !left(element) && seen(element))
    .map(nameOf);
  const focus = document.activeElement;
  const inside = focus && focus !== document.body && !left(focus);
  const heading = inside && /^h[1-6]$/.test(focus.localName);
  const root = document.documentElement;
  const query = [...new URLSearchParams(location.search)].filter(([n]) => !scaffold.includes(n));
  return {
    controls,
    words: [...lines.values()].map(tidy),
    texts,
    result: {
      address: query.map(([n, value]) => `${n}=${ids.includes(n) ? "…" : value}`).join("&"),
      dialog: dialogs.join(" | "),
      focus: inside
        ? `${heading ? "heading" : kindOf(focus)} "${heading ? wordsOf(focus) : nameOf(focus)}"`
        : "",
      "scrolls sideways": root.scrollWidth > root.clientWidth ? "yes" : "no",
    },
  };
}

const quote = ({ kind, name, states }) =>
  `${kind} "${name}"${states.length > 0 ? ` (${states.join(", ")})` : ""}`;

// The items of `a` and of `b` that the other does not have, counted, by `key`.
function unmatched(a, b, key) {
  const rest = [...b];
  const alone = a.filter((item) => {
    const i = rest.findIndex((other) => key(other) === key(item));
    if (i >= 0) rest.splice(i, 1);
    return i < 0;
  });
  return [alone, rest];
}

// Drops the lines one side draws in several boxes and the other in one: "text"
// and "string" say the same as "text string".
function withoutSplits(a, b) {
  const join = (whole, pieces) => {
    const left = whole.filter((line) => {
      let rest = line;
      const used = [];
      for (;;) {
        const i = pieces.findIndex(
          (piece, n) => !used.includes(n) && (rest === piece || rest.startsWith(`${piece} `)),
        );
        if (i < 0) return true;
        used.push(i);
        rest = rest.slice(pieces[i].length).trim();
        if (rest !== "") continue;
        for (const n of used.sort((x, y) => y - x)) pieces.splice(n, 1);
        return false;
      }
    });
    return left;
  };
  const [left, right] = [[...a], [...b]];
  const one = join(left, right);
  return [one, join(right, one)];
}

/** The differences of two pages as { part, line }, the prototype first. */
export function comparePages(prototype, frontend) {
  const found = [];
  const add = (part, line) => found.push({ part, line });
  const [mine, theirs] = unmatched(prototype.controls, frontend.controls, quote);
  for (const control of mine) {
    const i = theirs.findIndex((other) => other.name === control.name && control.name !== "");
    if (i < 0) {
      add("control", `only in the prototype: ${quote(control)}`);
      continue;
    }
    const [other] = theirs.splice(i, 1);
    add("control", `differs: ${quote(control)} -> ${quote(other)}`);
  }
  for (const control of theirs) add("control", `only in the product: ${quote(control)}`);

  const [gone, added] = withoutSplits(
    ...unmatched(prototype.words, frontend.words, (line) => line),
  );
  for (const line of gone) add("words", `only in the prototype: ${line}`);
  for (const line of added) add("words", `only in the product: ${line}`);

  for (const { name, lines } of prototype.texts) {
    const other = frontend.texts.find((text) => text.name === name)?.lines ?? [];
    const [less, more] = unmatched(lines, other, (line) => line);
    for (const line of less) add("text", `"${name}" only in the prototype: ${line}`);
    for (const line of more) add("text", `"${name}" only in the product: ${line}`);
    // What both have, in the order each has it.
    const common = (all, alone) => {
      const [kept] = unmatched(all, alone, (line) => line);
      return kept.join("\n");
    };
    if (common(lines, less) !== common(other, more))
      add("text", `"${name}" has its lines in another order`);
  }

  for (const [name, value] of Object.entries(prototype.result)) {
    const other = frontend.result[name];
    if (other !== value) add("result", `${name}: ${value || "none"} -> ${other || "none"}`);
  }
  return found;
}

/** The entry of `list` that is about this difference, or undefined. */
export function entryFor(list, { view, part, line }) {
  return list.find(
    (entry) =>
      (entry.in === undefined || entry.in === part) &&
      (entry.views === undefined || entry.views.test(view)) &&
      entry.match.some((one) => (typeof one === "string" ? one === line : one.test(line))),
  );
}

/** Sorts the differences into KNOWN, OPEN and NEW. */
export function sortDifferences(differences, { known, open }) {
  return differences.map((difference) => {
    const accepted = entryFor(known, difference);
    if (accepted) return { ...difference, status: "KNOWN", id: accepted.id };
    const waiting = entryFor(open, difference);
    if (waiting) return { ...difference, status: "OPEN", id: waiting.id };
    return { ...difference, status: "NEW", id: null };
  });
}

// One line per distinct text, with the views it was seen in.
function fold(differences) {
  const lines = new Map();
  for (const { view, part, line } of differences) {
    const text = `${part} · ${line}`;
    lines.set(text, [...(lines.get(text) ?? []), view]);
  }
  return [...lines].map(([text, views]) => `- ${text}  [${views.join(", ")}]`);
}

/** The report as Markdown: NEW first, then OPEN and KNOWN by entry. */
export function formatReport({ sorted, errors, refused, views, batch, whole }) {
  const of = (status) => sorted.filter((d) => d.status === status);
  const section = (title, entries, link) => {
    const parts = entries.flatMap((entry) => {
      const mine = sorted.filter((d) => d.id === entry.id);
      if (mine.length === 0) return [];
      return [`### ${entry.id} ${entry.what}`, "", entry[link], "", ...fold(mine), ""];
    });
    return [`## ${title}`, "", ...(parts.length > 0 ? parts : ["none", ""])];
  };
  const fresh = of("NEW");
  // Only a whole run can say that an entry is no longer seen.
  const unseen = whole
    ? [...batch.known, ...batch.open].filter((e) => !sorted.some((d) => d.id === e.id))
    : [];
  // K04-on and K04-off are one difference, registered apart for two states.
  const count = (list) => {
    const seen = list.filter((e) => sorted.some((d) => d.id === e.id));
    return new Set(seen.map(({ id }) => id.split("-")[0])).size;
  };
  return [
    "# Prototype and product",
    "",
    `${views} view(s): ${fresh.length} new, ${count(batch.open)} open and ${count(batch.known)} known difference(s), ${errors.length} error(s)`,
    "",
    ...errors.map((error) => `- ERROR ${error}`),
    ...(errors.length > 0 ? [""] : []),
    "## NEW",
    "",
    ...(fresh.length > 0 ? fold(fresh) : ["none"]),
    "",
    ...section("OPEN", batch.open, "spec"),
    ...section("KNOWN", batch.known, "ruling"),
    ...(unseen.length > 0
      ? ["## Entries nothing matches", "", ...unseen.map((e) => `- ${e.id} ${e.what}`), ""]
      : []),
    ...(refused.length > 0
      ? [`refused, not on this machine: ${[...new Set(refused)].join(", ")}`, ""]
      : []),
  ].join("\n");
}

export function exitCode({ sorted, errors }) {
  if (errors.length > 0) return 2;
  return sorted.some((d) => d.status === "NEW") ? 1 : 0;
}

// Opens one side of a view and resolves to { read, styles, picture }; `read` is
// null, or the whole answer is, when `errors` got the reason.
async function openSide(stage, { view, side, origin, prefix, state, opened, batch, errors }) {
  const context = await stage.open({
    viewport: { width: view.width, height: 900 },
    colorScheme: view.theme,
    ...(state ? { storageState: state } : {}),
  });
  const fail = (what) => errors.push(`${view.name} ${side}: ${what}`);
  try {
    await context.addInitScript(
      ({ theme, language }) => {
        localStorage.setItem("label-suite-theme", theme);
        localStorage.setItem("labelsuite.lang", language);
      },
      { theme: view.theme, language: view.language },
    );
    const page = await context.newPage();
    if (side === "frontend")
      for (const { url, status } of view.answers)
        await page.route(url, (route) =>
          status === "never" ? undefined : route.fulfill({ status, json: {} }),
        );
    const hidden = batch.hide[side].join(", ");
    const stillThere = await openView(page, {
      ...{ origin, prefix, fail, opened },
      side: view[side],
      // A request that is never answered never leaves the network idle.
      ready: view.answers.some(({ status }) => status === "never") ? "load" : "networkidle",
    });
    // The picture of a step that did not work says more than its error.
    const picture = () => page.screenshot({ fullPage: true });
    if (stillThere === null) return { read: null, picture: await picture() };
    if (hidden) await page.addStyleTag({ content: `${hidden} { display: none !important }` });
    await page.evaluate(() => window.scrollTo(0, 0));
    // Late answers still change the page: read until two rounds agree.
    let read = null;
    for (let round = 0; ; round++) {
      await settleTheme(page, view.theme);
      const now = await page.evaluate(readPage, {
        ignore: batch.ignore[side],
        scaffold: side === "prototype" ? batch.scaffold : [],
        ids: batch.ids,
      });
      if (JSON.stringify(now) === JSON.stringify(read)) break;
      if (round === 20) throw new Error("the page never stopped changing");
      read = now;
      await page.waitForTimeout(250);
    }
    const styles = [];
    for (const element of view.elements)
      styles.push(await measureElement(page.locator(element[side])));
    return { read: stillThere() ? read : null, styles, picture: await picture() };
  } catch (error) {
    fail(error.message.split("\n")[0]);
    return null;
  } finally {
    await context.close();
  }
}

// Writes both pictures next to each other as one.
async function joinPictures(stage, pictures, { view, path }) {
  const context = await stage.open({ viewport: { width: view.width * 2 + 48, height: 600 } });
  try {
    const page = await context.newPage();
    const figures = SIDES.map((side, i) => {
      const data = pictures[i]?.toString("base64") ?? "";
      const title = side === "prototype" ? "Prototype" : "Product";
      return `<figure><figcaption>${title}</figcaption><img src="data:image/png;base64,${data}" width="${view.width}"></figure>`;
    });
    await page.setContent(
      `<style>body{margin:16px;display:flex;gap:16px;align-items:start;background:#888;font:600 16px sans-serif}figure{margin:0}img{display:block}</style>${figures.join("")}`,
    );
    await page.screenshot({ path, fullPage: true });
  } finally {
    await context.close();
  }
}

/** Compares the views of a batch and writes the pictures and the report to `out`. */
export async function comparePagesOf(batch, { views, out, stage, stack, accounts, log }) {
  mkdirSync(out, { recursive: true });
  const [differences, errors] = [[], []];
  const states = new Map();
  const stateOf = async (who) => {
    if (accounts[who] === undefined) throw new Error(`the batch seeds no account ${who}`);
    if (!states.has(who)) states.set(who, await stage.signInAs(accounts[who]));
    return states.get(who);
  };
  for (const view of views) {
    log(view.name);
    const given = { view, batch, errors };
    const place = { side: "prototype", origin: stage.prototype, prefix: "/prototype/" };
    const prototype = view.prototype && (await openSide(stage, { ...given, ...place }));
    const state = await stateOf(view.as);
    const cells = async (command) => {
      for (const [role, key] of view.without)
        await stack.taskDb(command, "--role", role, "--key", key);
    };
    let frontend;
    try {
      frontend = await openSide(stage, {
        ...given,
        side: "frontend",
        origin: stack.origin,
        prefix: "",
        state,
        opened: () => cells("drop-cell"),
      });
    } finally {
      await cells("restore-cell");
    }
    await joinPictures(stage, [prototype?.picture, frontend?.picture], {
      view,
      path: join(out, `${view.name}.png`),
    });
    if (!prototype?.read || !frontend?.read) continue;
    const found = comparePages(prototype.read, frontend.read);
    view.elements.forEach(({ name }, i) => {
      for (const d of compareStyles(prototype.styles[i], frontend.styles[i]))
        found.push({
          part: "style",
          line: `${name} ${d.property}: ${d.prototype} -> ${d.frontend}`,
        });
    });
    for (const difference of found)
      if (view.parts.includes(difference.part))
        differences.push({ view: view.name, ...difference });
  }
  return { sorted: sortDifferences(differences, batch), errors, refused: stage.refused };
}

/** The command; resolves to the exit code. */
export async function main(argv, env = process.env) {
  const cleanup = createCleanup();
  const interrupt = (code) => () => void cleanup().then(() => process.exit(code));
  const [sigint, sigterm] = [interrupt(130), interrupt(143)];
  process.on("SIGINT", sigint);
  process.on("SIGTERM", sigterm);
  const complain = (message) => console.error(`compare-prototype-pages: ${message}`);
  try {
    const args = parseArgs(argv);
    const names = readdirSync(BATCHES).filter((file) => file.endsWith(".mjs"));
    if (args.batch === "stack" || !names.includes(`${args.batch}.mjs`))
      throw new Error(`there is no scripts/prototype-pages/${args.batch}.mjs`);
    const module = await import(new URL(`prototype-pages/${args.batch}.mjs`, import.meta.url));
    const batch = parseBatch(module.default);
    const views = batch.views.filter(
      ({ name }) => args.views.length === 0 || args.views.some((part) => name.includes(part)),
    );
    if (views.length === 0) throw new Error(`no view is named like ${args.views.join(", ")}`);
    if (args.list) {
      for (const view of views) console.log(view.name);
      return 0;
    }
    const chromium = loadChromium();
    const stack = await startStack({ track: cleanup.add, env });
    const accounts = await batch.seed(stack);
    const stage = await openStage({ chromium, frontend: stack.origin, track: cleanup.add });
    const outcome = await comparePagesOf(batch, {
      ...{ views, out: args.out, stage, stack, accounts },
      log: console.log,
    });
    const whole = views.length === batch.views.length;
    const report = formatReport({ ...outcome, views: views.length, batch, whole });
    writeFileSync(join(args.out, "servers.log"), stack.printed());
    writeFileSync(join(args.out, "report.md"), report);
    writeFileSync(join(args.out, "report.json"), `${JSON.stringify(outcome, null, 2)}\n`);
    console.log(report.split("\n")[2]);
    console.log(`pictures and report: ${args.out}`);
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

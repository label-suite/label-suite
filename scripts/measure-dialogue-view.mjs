#!/usr/bin/env node
// measure-dialogue-view.mjs — measures how fast the annotation workspace shows a dialogue, against
// design D5 of dialogue-answering: how long after the answer of the platform it can be marked, how
// long after the mouse is let go a mark is drawn, and how long the marks take to go and to come back.
//
//   node scripts/measure-dialogue-view.mjs
//
//   --turns <n,...>   how many turns (default 25,500,20000)
//   --times <n>       how often each is opened (default 5); the middle one counts, the longest is told
//   --more            also: the last turn, a text of 100,000 characters, an emulated phone, and
//                     Firefox and WebKit where they are installed
//   --no-build        take frontend/dist as it is
//
// Run by hand, not in CI, on an idle machine: the load average is printed with the numbers. It
// builds the frontend for production and serves it itself. The answers of the platform are made up
// here, at once and all of them, so that only the page is measured; what the platform takes is
// measure-annotation-reads.mjs. One mark is in every fourth turn, as a stored draft has it.
//
// The browser's own search cannot be driven by a journey. With xdotool and a screen (DISPLAY, such
// as under xvfb-run) the keys are really pressed in a window; else window.find() stands in for it,
// and that is said.
//
// Exit codes: 0 every limit holds, and so does every check of --more; 1 one of them does not, or a
// number is missing; 2 usage; 3 the measuring itself failed. A browser that is not installed is
// left out, and that is said.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { cpus, loadavg } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const DIST = join(ROOT, "frontend/dist");

/** The most seconds of each part, by the turns, with one block. Lower the design, not these. */
export const LIMITS = {
  25: { ready: 0.2, mark: 0.05, view: 0.05 },
  500: { ready: 0.5, mark: 0.1, view: 0.1 },
  20_000: { ready: 4, mark: 0.3, view: 1 },
};
const PARTS = ["ready", "mark", "view"];
const MOST = 20_000;

/** The middle and the longest of some seconds. */
export function summaryOf(seconds) {
  const sorted = seconds.toSorted((one, other) => one - other);
  return { median: sorted[Math.floor((sorted.length - 1) / 2)], longest: sorted.at(-1) };
}

/**
 * Every limit the measurements break; a number that is missing counts as broken.
 *
 * @param {{turns: number, blocks: number, times: Record<string, number[]>}[]} measured
 * @param {number[]} [asked] the turns that had to be measured
 * @returns {string[]} one line per problem; empty when all is well
 */
export function judge(measured, asked = Object.keys(LIMITS).map(Number)) {
  return asked.flatMap((turns) => {
    const what = `${turns.toLocaleString("en")} turns`;
    const own = measured.find((each) => each.turns === turns && each.blocks === 1);
    if (own === undefined) return [`${what}: not measured`];
    return PARTS.flatMap((part) => {
      const seconds = own.times[part] ?? [];
      if (seconds.length === 0 || !seconds.every(Number.isFinite))
        return [`${what}, ${part}: not measured`];
      const limit = LIMITS[turns]?.[part] ?? Infinity;
      const { median } = summaryOf(seconds);
      if (median <= limit) return [];
      return [`${what}, ${part}: ${median.toFixed(2)} s, the limit is ${limit} s`];
    });
  });
}

/** The checks without a limit that failed, one line each. */
export function problemsOf(checks) {
  return checks.filter(({ isOk }) => !isOk).map(({ what }) => `${what}: no`);
}

/** 0 only when there is no problem at all. */
export function exitCodeOf(problems) {
  return problems.length === 0 ? 0 : 1;
}

/** Whether a browser did not start because it is not there; any other reason is a problem. */
export function isNotInstalled({ message }) {
  return message.includes("Executable doesn't exist");
}

const PATIENCE_MS = 60_000;

/** `waited`, or a failure that names what never happened. */
export async function inTime(waited, what, patience = PATIENCE_MS) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${what}: did not happen in ${patience / 1000} s`));
    }, patience);
  });
  try {
    return await Promise.race([waited, late]);
  } finally {
    clearTimeout(timer);
  }
}

const TYPES = [
  { name: "PER", color: "#6366F1" },
  { name: "ORG", color: "#10B981" },
];
/** Two output types that are marked in the text, as `getAnnotationWorkspace` gives them. */
const OUTPUTS = [
  { key: "entity_recognition", name: "實體辨識", preview: "entity_spans", needsPlace: false },
  { key: "sequence_tagging", name: "序列標註", preview: "span_tagging", needsPlace: true },
].map(({ needsPlace, ...output }) => ({
  ...output,
  group: "sequence",
  showsPreviewTitle: true,
  rendersInput: true,
  rendersEvidence: false,
  entitySource: null,
  allowsBypass: true,
  fields: [
    { key: "entities", kind: "label_list", dimensionKeys: null },
    { key: "snap_unit", kind: "choice", dimensionKeys: null },
  ],
  settings: { entities: TYPES, snap_unit: "character", allow_bypass: true },
  answerRules: {
    labelSetting: "entities",
    lengthSetting: null,
    maxPaths: null,
    overlapSetting: null,
    positionsRequired: needsPlace,
    selectionSetting: null,
  },
}));

/** What the last turn says and no other one does. */
const LAST = "only here";
const TASK = "00000000-0000-4000-8000-000000000001";
const ITEM = "00000000-0000-4000-8000-000000000002";

/** The question with its stored draft: `turns` turns and a mark in every fourth, in each block. */
export function itemOf({ turns, blocks = 1, long = 0 }) {
  const said = Array.from({ length: turns }, (_, index) => ({
    text:
      long > 0
        ? "很長的一則。".repeat(Math.ceil(long / 6)).slice(0, long)
        : `第${String(index + 1).padStart(5, "0")}則 ${index === turns - 1 ? LAST : "台積電在台北"}`,
    speaker: ["王小明", "Lin", "陳大文", null][index % 4],
    number: String(index + 1),
    replyTo: index % 5 === 4 ? String(index) : null,
  }));
  const spans = said.flatMap(({ text }, index) =>
    index % 4 === 0 && long === 0
      ? [{ label: "PER", text: text.slice(0, 7), start: 0, end: 7, utterance: index + 1 }]
      : [],
  );
  return {
    datasetItemId: ITEM,
    fields: [{ name: "talk", role: "input", format: "turns", text: "", turns: said }],
    prefills: [],
    answer: {
      revision: "made-up",
      status: "saved",
      savedAt: "2026-12-24T00:00:00.000Z",
      changeableAfterSubmission: true,
      outputs: OUTPUTS.slice(0, blocks).map(({ key }) => ({
        outputType: key,
        value: { spans },
        bypassed: false,
        bypassReason: "",
      })),
    },
  };
}

const USER = {
  id: "00000000-0000-4000-8000-000000000003",
  name: "量測",
  email: "measure@example.com",
  role: "user",
  avatarUrl: null,
};

/** What the platform answers to the page, by the end of the path. */
function answersOf(item, blocks) {
  const own = `/tasks/${TASK}/acting-roles/annotator/annotation-workspace`;
  const row = {
    datasetItemId: ITEM,
    position: 1,
    status: "saved",
    summary: "量測",
    turnCount: item.fields[0].turns.length,
    speakerCount: 3,
  };
  return {
    "/current-session": { user: USER },
    "/session-refreshes": { user: USER },
    "/auth-options": { selfRegistrationEnabled: false, googleEnabled: false },
    "/dashboard-entry-access": { canCreateTask: false, canViewTaskList: false },
    "/task-role-summary": { heldRoles: ["annotator"] },
    [own]: {
      taskName: "量測",
      outputTypes: OUTPUTS.slice(0, blocks),
      itemNames: [],
      itemCount: 1,
      submittedCount: 0,
      guidelineText: "",
      guidelineId: null,
      guidelineFiles: [],
      guidelineConfirmationRequired: false,
      currentItem: { datasetItemId: ITEM, position: 1 },
    },
    [`${own}-items`]: {
      items: [row],
      total: 1,
      limit: 50,
      offset: 0,
      hasMore: false,
      nextOffset: null,
      totalPages: 1,
    },
    [`${own}-items/${ITEM}`]: item,
  };
}

const KINDS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
KINDS[".svg"] = "image/svg+xml";

/** Serves the built page and the made-up answers; `show` changes what the item is. */
async function startServer() {
  let answers = {};
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    if (pathname.startsWith("/api/v1")) {
      const data = answers[pathname.slice("/api/v1".length)];
      const known = data !== undefined;
      response.writeHead(known ? 200 : 404, {
        "Content-Type": "application/json",
        "Content-Language": "zh-TW",
        "Cache-Control": "no-store",
      });
      const envelope = {
        success: known,
        code: known ? "OK" : "NOT_FOUND",
        message: known ? "Success" : `no made-up answer to ${pathname}`,
        data: data ?? null,
        timestamp: new Date().toISOString(),
        traceId: "measure",
      };
      response.end(JSON.stringify(known ? envelope : { ...envelope, errors: null }));
      return;
    }
    const file = resolve(join(DIST, pathname));
    const found = file.startsWith(DIST + sep) && extname(file) !== "" && existsSync(file);
    const sent = found ? file : join(DIST, "index.html");
    const type = KINDS[extname(sent)] ?? "application/octet-stream";
    response.writeHead(200, { "Content-Type": type });
    response.end(readFileSync(sent));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return {
    // Not 127.0.0.1: every browser takes this name for a safe place.
    origin: `http://localhost:${server.address().port}`,
    show: (item, blocks) => {
      answers = answersOf(item, blocks);
    },
    stop: () =>
      new Promise((done) => {
        server.close(done);
        server.closeAllConnections();
      }),
  };
}

/**
 * Put into the page before its own scripts. `measured.ready` resolves with the seconds from the
 * last byte of the question to the first picture in which it can be marked; `measured.after` waits
 * for an event and then for the first picture in which `done` holds.
 */
function watch(itemId) {
  const painted = () =>
    new Promise((resolvePaint) => {
      // A task that begins after a frame was asked for runs once that frame is on its way.
      requestAnimationFrame(() => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => {
          resolvePaint(performance.now());
        };
        port2.postMessage(null);
      });
    });
  // Asked at each change and not at each frame: frames asked for all the time hold up a slow phone.
  const until = async (done) => {
    if (!done())
      await new Promise((resolveDone) => {
        const changes = new MutationObserver(() => {
          if (!done()) return;
          changes.disconnect();
          resolveDone();
        });
        const all = { subtree: true, childList: true, characterData: true, attributes: true };
        changes.observe(document, all);
      });
    return painted();
  };
  performance.setResourceTimingBufferSize(2_000);
  const last = () =>
    performance
      .getEntriesByType("resource")
      .filter(({ name }) => name.includes(`/annotation-workspace-items/${itemId}`))[0]?.responseEnd;
  const shown = '[data-testid="dialogue-view-plain"]';
  window.measured = {
    ready: until(() => document.querySelector(shown) !== null).then((at) => (at - last()) / 1000),
    after: (event, done) =>
      new Promise((resolveAfter) => {
        window.addEventListener(
          event,
          ({ timeStamp }) => {
            void until(done).then((at) => {
              resolveAfter((at - timeStamp) / 1000);
            });
          },
          { capture: true, once: true },
        );
      }),
  };
}

const ADDRESS = `/annotation/annotation-workspace?task_id=${TASK}&sample_id=${ITEM}&role=annotator&run_type=dry_run`;
const VIEW = { width: 1440, height: 900 };

/** Opens the item, called `what`, in a browser of its own state and waits until it can be marked. */
async function open(browser, server, what, options = {}, before = async () => {}) {
  const context = await browser.newContext({ locale: "zh-TW", viewport: VIEW, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(180_000);
  await page.addInitScript(watch, ITEM);
  await before(page);
  await page.goto(`${server.origin}${ADDRESS}`);
  const ready = await inTime(
    page.evaluate(() => window.measured.ready),
    `${what}, ready`,
  );
  return { context, page, ready };
}

const block = (page) => page.getByTestId("ws-output-block").first();
const turnText = (page, place) =>
  block(page)
    .getByTestId("dialogue-text")
    .nth(place - 1);

/** Where characters `from` and `to` of a turn begin on the screen, once it stands still. */
async function pointsOf(page, place, from, to) {
  const text = turnText(page, place);
  await text.scrollIntoViewIfNeeded();
  return text.evaluate(
    async (element, [first, last]) => {
      const pointAt = (position) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let left = position;
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          if (left < node.data.length) {
            const range = document.createRange();
            range.setStart(node, left);
            range.setEnd(node, left + 1);
            const box = range.getClientRects()[0];
            return { x: box.left, y: box.top + box.height / 2 };
          }
          left -= node.data.length;
        }
        throw new Error("the turn is shorter than that");
      };
      // A long turn is far higher than the screen, so its beginning is brought into the middle.
      const { y } = pointAt(first);
      if (y < 200 || y > window.innerHeight - 200) window.scrollBy(0, y - window.innerHeight / 2);
      let top;
      for (let same = 0; same < 3;) {
        await new Promise((frame) => requestAnimationFrame(frame));
        const now = element.getBoundingClientRect().top;
        same = now === top ? same + 1 : 0;
        top = now;
      }
      return [pointAt(first), pointAt(last)];
    },
    [from, to],
  );
}

/** Drags over a turn that has no mark yet, with the type chosen, and returns the seconds. */
async function mark(page, place) {
  const type = block(page).getByRole("button", { name: "ORG", exact: true });
  if ((await type.getAttribute("aria-pressed")) !== "true") await type.click();
  const [from, to] = await pointsOf(page, place, 1, 6);
  const seconds = page.evaluate((index) => {
    const all = document.querySelector('[data-testid="ws-output-block"]');
    const row = all.querySelectorAll('[data-testid="dialogue-thread-row"]')[index];
    const had = row.querySelectorAll('[data-testid="sequence-span"]').length;
    const more = () => row.querySelectorAll('[data-testid="sequence-span"]').length > had;
    return window.measured.after("mouseup", more);
  }, place - 1);
  await page.mouse.move(from.x + 1, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  return inTime(seconds, `a mark in turn ${place}`);
}

/** Takes the marks away and brings them back; the slower of the two counts. */
async function switchView(page) {
  const times = [];
  for (const [view, drawn] of [
    ["plain", false],
    ["entities", true],
  ]) {
    const button = block(page).getByTestId(`dialogue-view-${view}`);
    await button.scrollIntoViewIfNeeded();
    const seconds = page.evaluate((wanted) => {
      const all = document.querySelector('[data-testid="ws-output-block"]');
      const done = () => (all.querySelector('[data-testid="sequence-span"]') !== null) === wanted;
      return window.measured.after("click", done);
    }, drawn);
    await button.click();
    times.push(await inTime(seconds, `the view "${view}"`));
  }
  return Math.max(...times);
}

const cells = (row) => console.log(`| ${row.join(" | ")} |`);
const said = (seconds) => {
  const { median, longest } = summaryOf(seconds);
  return `${median.toFixed(2)} (longest ${longest.toFixed(2)})`;
};

/** Opens each size as often as asked, with one block and, for the longest, with two. */
async function measureAll(browser, server, sizes, times) {
  const measured = [];
  cells(["turns", "blocks", "ready", "mark", "view", "load average"]);
  cells(["--:", "--:", "--:", "--:", "--:", "--:"]);
  const kinds = sizes.map((turns) => ({ turns, blocks: 1 }));
  if (sizes.includes(MOST)) kinds.push({ turns: MOST, blocks: 2 });
  for (const { turns, blocks } of kinds) {
    server.show(itemOf({ turns, blocks }), blocks);
    const found = { ready: [], mark: [], view: [] };
    const load = loadavg()[0];
    for (let time = 0; time < times; time += 1) {
      const { context, page, ready } = await open(
        browser,
        server,
        `${turns} turns, ${blocks} blocks`,
      );
      const rows = await page.getByTestId("dialogue-thread-row").count();
      if (rows !== turns * blocks) throw new Error(`${rows} rows, not ${turns * blocks}`);
      found.ready.push(ready);
      found.mark.push(await mark(page, 2));
      found.view.push(await switchView(page));
      await context.close();
    }
    measured.push({ turns, blocks, times: found });
    cells([turns, blocks, ...PARTS.map((part) => said(found[part])), load.toFixed(1)]);
  }
  return measured;
}

const inSight = (page, place) =>
  turnText(page, place).evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return top >= 0 && bottom <= window.innerHeight;
  });

/** Searches for what only the last turn says: with the real keys where there is a screen for them. */
async function search(page, hasKeys) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  const started = performance.now();
  if (hasKeys) {
    await page.bringToFront();
    for (const keys of [
      ["key", "ctrl+f"],
      ["type", "--delay", "80", "--file", "-"],
      ["key", "Return"],
    ])
      spawnSync("xdotool", keys, { input: LAST });
  } else {
    const found = await inTime(
      page.evaluate((words) => window.find(words), LAST),
      "the search for the last turn",
    );
    if (!found) return { found: false, seconds: NaN };
  }
  const places = await block(page).getByTestId("dialogue-text").count();
  const limit = performance.now() + 60_000;
  while (performance.now() < limit) {
    if (await inSight(page, places))
      return { found: true, seconds: (performance.now() - started) / 1000 };
    await page.waitForTimeout(50);
  }
  return { found: false, seconds: NaN };
}

/**
 * The last of 20,000 turns: found, scrolled to, marked; and a drag into it from the one before.
 * Returns what had to be so.
 */
async function lastTurn(playwright, server, chromium) {
  const hasKeys =
    process.env.DISPLAY !== undefined && spawnSync("xdotool", ["version"]).status === 0;
  server.show(itemOf({ turns: MOST }), 1);
  const browser = hasKeys ? await playwright.chromium.launch({ headless: false }) : chromium;
  const { context, page } = await open(browser, server, "the last turn");
  const how = hasKeys ? "Ctrl+F, really pressed" : "window.find(), not the keys";
  const { found, seconds } = await search(page, hasKeys);
  console.log(`last of 20,000 turns: found by ${how}: ${found} (${seconds.toFixed(2)} s)`);
  if (hasKeys) spawnSync("xdotool", ["key", "Escape"]);
  console.log(`last of 20,000 turns: marked in ${(await mark(page, MOST)).toFixed(2)} s`);
  const [from] = await pointsOf(page, MOST - 1, 1, 6);
  const [to] = await pointsOf(page, MOST, 3, 6);
  const [again] = await pointsOf(page, MOST - 1, 1, 6);
  await page.mouse.move(from.x + 1, again.y);
  await page.mouse.down();
  await page.mouse.move(to.x, (await turnText(page, MOST).boundingBox()).y + 10, { steps: 5 });
  await page.mouse.up();
  const tray = block(page).getByTestId("dialogue-selection-tray");
  await tray.getByRole("alert").waitFor();
  const [box, row] = [
    await tray.boundingBox(),
    await page.getByTestId("ws-action-row").boundingBox(),
  ];
  const isOver = box.y >= 0 && box.y + box.height <= row.y;
  console.log(`a drag from the turn before it: refused, in sight over the action row: ${isOver}`);
  await context.close();
  if (hasKeys) await browser.close();
  return [
    { what: `the last turn is found by ${how}`, isOk: found },
    { what: "the refusal is in sight over the action row", isOk: isOver },
  ];
}

/** One turn of 100,000 characters, which has no limit. */
async function longTurn(browser, server) {
  server.show(itemOf({ turns: 1, long: 100_000 }), 1);
  const { context, page, ready } = await open(browser, server, "a long turn");
  const seconds = await mark(page, 1);
  console.log(
    `a turn of 100,000 characters: ready in ${ready.toFixed(2)} s, marked in ${seconds.toFixed(2)} s`,
  );
  await context.close();
}

/**
 * Chromium that says it is a phone and is slowed down four times; no real phone. The finger's
 * touches are the browser's own, but its selection is set by a script, as nothing else can.
 */
async function phone(playwright, browser, server) {
  server.show(itemOf({ turns: MOST }), 1);
  let session;
  const slow = async (page) => {
    session = await page.context().newCDPSession(page);
    await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  };
  const device = playwright.devices["Pixel 7"];
  const { context, page, ready } = await open(browser, server, "the phone", device, slow);
  await block(page).getByRole("button", { name: "ORG", exact: true }).click();
  const [from] = await pointsOf(page, 2, 1, 6);
  const seconds = page.evaluate(() => {
    // It is drawn once the browser's own selection is gone; until then it is told and listed.
    const status = document.querySelector('[data-testid="ws-answer-status"]');
    const added = () => status.textContent.includes("已新增");
    return window.measured.after("touchend", added);
  });
  const touchPoints = [{ x: from.x + 2, y: from.y }];
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
  // A long press; a short one would be a tap, whose click drops the selection.
  await page.waitForTimeout(1_500);
  await turnText(page, 2).evaluate((element) => {
    element.dispatchEvent(new Event("selectstart", { bubbles: true }));
    const node = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
    window.getSelection().setBaseAndExtent(node, 1, node, 6);
  });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  const marked = await inTime(seconds, "a mark with the finger");
  const view = await switchView(page);
  console.log(
    `emulated phone (Pixel 7, four times slower), 20,000 turns: ready in ${ready.toFixed(2)} s, added in ${marked.toFixed(2)} s (0.8 s of it the finger's rest), view in ${view.toFixed(2)} s`,
  );
  await context.close();
}

/**
 * Firefox and WebKit: only whether it can be done, with the seconds of one time. Returns what had
 * to be so; nothing for a browser that is not installed.
 */
async function other(playwright, server, name) {
  let browser;
  try {
    browser = await playwright[name].launch();
  } catch (error) {
    if (!isNotInstalled(error)) return [{ what: `${name} starts`, isOk: false }];
    console.log(`${name}: not installed, not looked at`);
    return [];
  }
  try {
    server.show(itemOf({ turns: MOST }), 1);
    const { page, ready } = await open(browser, server, name);
    const marked = await mark(page, 2);
    const { found, seconds } = await search(page, false);
    console.log(
      `${name} ${browser.version()}, 20,000 turns: ready in ${ready.toFixed(2)} s, marked in ${marked.toFixed(2)} s, found by window.find(): ${found} (${seconds.toFixed(2)} s)`,
    );
    return [{ what: `the last turn is found in ${name}`, isOk: found }];
  } catch (error) {
    console.log(`${name}: ${error.message.split("\n")[0]}`);
    return [{ what: `a dialogue can be opened, marked and searched in ${name}`, isOk: false }];
  } finally {
    await browser.close();
  }
}

function usage(message) {
  console.error(
    `${message}\nusage: node scripts/measure-dialogue-view.mjs [--turns 25,500,20000] [--times 5] [--more] [--no-build]`,
  );
  return 2;
}

async function main(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      allowNegative: true,
      options: {
        turns: { type: "string", default: Object.keys(LIMITS).join(",") },
        times: { type: "string", default: "5" },
        more: { type: "boolean", default: false },
        build: { type: "boolean", default: true },
      },
    }));
  } catch (error) {
    return usage(error.message);
  }
  const sizes = values.turns.split(",").map(Number);
  const times = Number(values.times);
  if (!sizes.every((size) => Number.isInteger(size) && size >= 4))
    return usage("--turns takes whole numbers from 4");
  if (!Number.isInteger(times) || times < 1) return usage("--times takes a whole number from 1");

  let server;
  let browser;
  try {
    if (values.build) {
      const env = { ...process.env, VITE_API_BASE_URL: "" };
      const built = spawnSync("pnpm", ["--filter", "frontend", "build"], { cwd: ROOT, env });
      if (built.status !== 0) throw new Error(`the build failed:\n${built.stderr}`);
    }
    const playwright = createRequire(join(ROOT, "e2e/package.json"))("@playwright/test");
    server = await startServer();
    browser = await playwright.chromium.launch();
    const [{ model }] = cpus();
    console.log(`Chromium ${browser.version()}, ${cpus().length} x ${model}, ${process.platform}`);
    const measured = await measureAll(browser, server, sizes, times);
    const checks = [];
    if (values.more) {
      checks.push(...(await lastTurn(playwright, server, browser)));
      await longTurn(browser, server);
      await phone(playwright, browser, server);
      for (const name of ["firefox", "webkit"])
        checks.push(...(await other(playwright, server, name)));
    }
    const problems = [...judge(measured, sizes), ...problemsOf(checks)];
    for (const problem of problems) console.log(`FAIL: ${problem}`);
    if (problems.length === 0) console.log("OK: every limit holds");
    return exitCodeOf(problems);
  } catch (error) {
    console.error(`the measuring failed: ${error.message}`);
    return 3;
  } finally {
    await browser?.close();
    await server?.stop();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main(process.argv.slice(2));

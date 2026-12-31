// leader-rulings-view.mjs — what measure-annotation-reads.mjs measures in a browser of a project
// leader's rulings (#1259; leader-rulings system-design, "花多少"): one page of 100 units, both
// answers of each 5 MiB, under a long question. All are opened one after the other, one item is
// chosen in each with a reason of 500 characters, and the first one is opened again. The page may
// then hold 300 MB after a forced collection and never be busy for more than a second, and all he
// chose has to be there. The answers of the platform are made up here, for only the page is
// measured; it is the frontend as it is built for production, served from here.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join, resolve, sep } from "node:path";

import { ROOT } from "./sample-tasks/transform.mjs";

/** The name of the case; it is not read from a stack. */
export const VIEW_CASE = "leader-rulings-browser";
/** The most MB the page may hold after a collection, and the most seconds it may be busy. */
export const HEAP_LIMIT = 300;
export const BUSY_LIMIT = 1;
export const UNITS = 100;
/** The bytes of each of the two answers of a unit. */
export const ANSWER_BYTES = 5 * 1024 * 1024;
export const REASON_LENGTH = 500;

/** What is judged of the case; `seconds` is only of the longest time the page was busy. */
export function leaderViewCase() {
  return [
    { name: "longest task", limit: BUSY_LIMIT },
    { name: "heap after a collection", limit: Infinity, memory: HEAP_LIMIT },
    { name: "choices and reasons kept", limit: Infinity, total: UNITS },
  ];
}

/** The measured numbers as the reads that `judge` takes, the same in every state. */
export function readsOfTheView({ busy, heap, kept }, states) {
  const read = { status: 200, seconds: 0 };
  return states.flatMap((state) => [
    { ...read, state, name: "longest task", seconds: busy },
    { ...read, state, name: "heap after a collection", memory: heap },
    { ...read, state, name: "choices and reasons kept", total: kept },
  ]);
}

const TASK = "00000000-0000-4000-8000-000000000001";
const DIST = join(ROOT, "frontend/dist");
const TYPE = "free_text";
const unitId = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const person = (name) => ({ name, shortCode: null, deletedCode: null });
/** A reason of its own for each unit, as long as a reason may be. */
export const reasonOf = (n) => `第 ${n} 個單位的理由。`.padEnd(REASON_LENGTH, "理由要寫滿。");

const SENTENCE = "這是一句長度普通的回答，中間有逗號。";
/**
 * Ordinary line breaks: a paragraph of ten sentences, 180 characters, to a line. `Infinity`
 * gives a text without any, which the page lays out in one go: a known limit, not judged.
 */
export const SENTENCES = 10;

/** A text of `ANSWER_BYTES` bytes that differs by unit and by side. */
export function answerOf(n, side, sentences = SENTENCES) {
  const head = `${side} ${n}：`;
  const left = ANSWER_BYTES - Buffer.byteLength(head);
  const line = Number.isFinite(sentences) ? `${SENTENCE.repeat(sentences)}\n` : SENTENCE;
  const text = head + line.repeat(Math.floor(left / Buffer.byteLength(line)));
  return text + "x".repeat(ANSWER_BYTES - Buffer.byteLength(text));
}

const OUTPUT_TYPE = {
  key: TYPE,
  name: "自由文字",
  preview: TYPE,
  group: "generation",
  showsPreviewTitle: false,
  rendersInput: true,
  rendersEvidence: true,
  entitySource: null,
  allowsBypass: true,
  fields: [{ key: "max_length", kind: "number", dimensionKeys: null }],
  settings: { max_length: null },
  answerRules: {
    labelSetting: null,
    lengthSetting: "max_length",
    maxPaths: null,
    overlapSetting: null,
    positionsRequired: false,
    selectionSetting: null,
  },
};
const OUTPUT_TYPES = [OUTPUT_TYPE];

function pageOf(items, more = {}) {
  const total = items.length;
  return {
    ...{ items, total, limit: 100, offset: 0, hasMore: false, nextOffset: null },
    totalPages: total === 0 ? 0 : 1,
    ...more,
  };
}

const ROWS = Array.from({ length: UNITS }, (_, index) => ({
  unitId: unitId(index + 1),
  datasetItemId: `d0000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  sampleId: `s-${index + 1}`,
  annotator: person("王小明"),
  reviewer: person("陳怡"),
  itemCount: 1,
  isBlocked: false,
}));

/** One unit as `getLeaderRuling` gives it. */
function unitOf(n, sentences) {
  const annotator = { text: answerOf(n, "標記員", sentences) };
  const side = (value) => ({ kind: "value", value, relationUses: [] });
  const question = `第 ${n} 題。${"題目很長，要在自己的框裡捲動才讀得完。".repeat(200)}`;
  return {
    unitId: unitId(n),
    fields: [{ name: "text", role: "input", format: "text", text: question, turns: null }],
    answer: [
      { outputType: TYPE, value: annotator, bypassed: false, bypassReason: "", answerMark: null },
    ],
    arbitration: {
      items: [
        {
          ...{ outputType: TYPE, itemKey: `["${TYPE}"]`, isWhole: true },
          ...{
            annotator: side(annotator),
            reviewer: side({ text: answerOf(n, "審核員", sentences) }),
          },
          ...{ reviewerDecision: "modify", reviewerReason: "審核員的理由" },
        },
      ],
      agreedRelations: [],
    },
    ...{ reviewRevision: "1", isBlocked: false, hiddenItems: [] },
  };
}

const USER = {
  ...{ id: "00000000-0000-4000-8000-000000000003", email: "measure@example.com" },
  ...{ name: "量測", role: "user", avatarUrl: null },
};
const LEADS = `/tasks/${TASK}/acting-roles/project_leader`;

/** What the platform answers, by the end of the path. */
const ANSWERS = {
  "/current-session": { user: USER },
  "/session-refreshes": { user: USER },
  "/auth-options": { selfRegistrationEnabled: false, googleEnabled: false },
  "/dashboard-entry-access": { canCreateTask: false, canViewTaskList: true },
  "/task-role-summary": { heldRoles: ["project_leader"] },
  [`/tasks/${TASK}`]: {
    ...{ id: TASK, name: "量測", status: "official_run_in_progress" },
    ...{ annotationStage: "official_run", currentRoundNo: null, totalItemCount: UNITS },
    viewer: {
      ...{ roles: ["project_leader"], canEditSettings: true, canManageMembers: true },
      ...{ canManageLifecycle: true, canViewDataset: true, canReplaceDataset: true },
    },
  },
  [`${LEADS}/leader-rulings`]: pageOf(ROWS, {
    ...{ itemCount: UNITS, opening: "no_arbiter", outputTypes: OUTPUT_TYPES, itemNames: [] },
  }),
  [`${LEADS}/final-exceptions`]: pageOf([]),
  [`${LEADS}/exception-workspace`]: {
    ...{ outputTypes: OUTPUT_TYPES, itemNames: [], firstId: null, guidelineGroups: [] },
    ...{ guidelineId: null, pendingCount: 0, roundNo: null, runType: "official_run" },
    taskName: "量測",
  },
};

function answerTo(path, sentences) {
  const unit = /\/leader-rulings\/a0+-0000-4000-8000-0*(\d+)$/.exec(path);
  return unit === null ? ANSWERS[path] : unitOf(Number(unit[1]), sentences);
}

const KINDS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
KINDS[".svg"] = "image/svg+xml";

/** Serves the built page and the made-up answers; `unknown` collects what has none. */
async function startServer(unknown, sentences) {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    if (pathname.startsWith("/api/v1")) {
      const data = answerTo(pathname.slice("/api/v1".length), sentences);
      const isKnown = data !== undefined;
      if (!isKnown) unknown.add(pathname);
      response.writeHead(isKnown ? 200 : 404, {
        ...{ "Content-Type": "application/json", "Content-Language": "zh-TW" },
        "Cache-Control": "no-store",
      });
      const envelope = {
        ...{ success: isKnown, code: isKnown ? "OK" : "NOT_FOUND", message: "made up" },
        ...{ data: data ?? null, timestamp: new Date().toISOString(), traceId: "measure" },
      };
      response.end(JSON.stringify(isKnown ? envelope : { ...envelope, errors: null }));
      return;
    }
    const file = resolve(join(DIST, pathname));
    const isFile = file.startsWith(DIST + sep) && extname(file) !== "" && existsSync(file);
    const sent = isFile ? file : join(DIST, "index.html");
    response.writeHead(200, {
      "Content-Type": KINDS[extname(sent)] ?? "application/octet-stream",
    });
    response.end(readFileSync(sent));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return {
    // Not 127.0.0.1: every browser takes this name for a safe place.
    origin: `http://localhost:${server.address().port}`,
    stop: () =>
      new Promise((done) => {
        server.close(done);
        server.closeAllConnections();
      }),
  };
}

/** Put into the page before its own scripts: how long each long task took, in ms. */
export function watchTasks() {
  window.longTasks = [];
  const { supportedEntryTypes = [] } = PerformanceObserver;
  // An observer says nothing of a type it does not know, and would then be taken for a calm page.
  if (!supportedEntryTypes.includes("longtask")) return;
  new PerformanceObserver((list) => {
    for (const { duration } of list.getEntries()) window.longTasks.push(duration);
  }).observe({ type: "longtask", buffered: true });
}

/**
 * Keeps the page busy for a moment and waits until that was reported. What came before it was
 * reported by then, too, so without it no number may be taken for how busy the page was.
 */
async function reportsATask({ busyFor, patience }) {
  const before = window.longTasks.length;
  await new Promise((done) => {
    setTimeout(() => {
      const end = performance.now() + busyFor;
      while (performance.now() < end);
      done();
    });
  });
  const last = performance.now() + patience;
  const told = () =>
    window.longTasks.findIndex((duration, at) => at >= before && duration >= busyFor - 1);
  while (told() < 0 && performance.now() < last) await new Promise((next) => setTimeout(next, 20));
  const at = told();
  // It is no task of the page; one that is longer had some of the page's own work in it.
  if (at >= 0 && window.longTasks[at] < busyFor + 20) window.longTasks.splice(at, 1);
  return at >= 0;
}

/** Fails unless the page reports a long task that is made for it. */
export async function proveWatched(page, patience = 5_000) {
  if (!(await page.evaluate(reportsATask, { busyFor: 120, patience })))
    throw new Error("the page does not report its long tasks, so how busy it is cannot be told");
}

/** Opens unit `n` where it is closed, and waits until it can be ruled on. */
async function openUnit(page, n) {
  const line = page.locator(`[data-ruling-unit="${unitId(n)}"]`);
  if ((await line.getAttribute("aria-expanded")) !== "true") await line.click();
  const unit = page.getByTestId("leader-ruling-open").filter({ has: line });
  await unit.getByTestId("ws-arbitration-choose-a").waitFor();
  // Both texts wholly, for that is what may hold up the page, and what a screen reader needs.
  await page.waitForFunction(() =>
    [...document.querySelectorAll("[data-testid=ws-arbitration-item] button *")].every(
      (part) => getComputedStyle(part).contentVisibility === "visible",
    ),
  );
  return unit;
}

/** Whether what was chosen of unit `n` is there: the choice, and the whole reason. */
async function isKept(page, n) {
  const unit = await openUnit(page, n);
  const choice = await unit.getByTestId("ws-arbitration-choose-a").getAttribute("aria-pressed");
  return choice === "true" && (await unit.locator("textarea").inputValue()) === reasonOf(n);
}

/** The MB the page holds after a forced collection. */
async function heapOf(session) {
  await session.send("HeapProfiler.collectGarbage");
  const { usedSize } = await session.send("Runtime.getHeapUsage");
  return Number((usedSize / 1024 / 1024).toFixed(1));
}

/** Goes through `units` units in a browser; returns what `readsOfTheView` takes. */
async function goThrough(browser, origin, units) {
  const context = await browser.newContext({
    ...{ locale: "zh-TW", viewport: { width: 1470, height: 900 } },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  await page.addInitScript(watchTasks);
  await page.goto(
    `${origin}/task-management/task-detail?task_id=${TASK}&tab=annotation-progress&ap_ruling_limit=100`,
  );
  await proveWatched(page);
  const session = await context.newCDPSession(page);
  let heap = 0;
  for (let n = 1; n <= units; n += 1) {
    const unit = await openUnit(page, n);
    await unit.getByTestId("ws-arbitration-choose-a").click();
    await unit.locator("textarea").fill(reasonOf(n));
    if (n % 10 === 0) heap = Math.max(heap, await heapOf(session));
  }
  await openUnit(page, 1);
  heap = Math.max(heap, await heapOf(session));
  await proveWatched(page);
  const busy = (await page.evaluate(() => Math.max(0, ...window.longTasks))) / 1_000;
  let kept = 0;
  for (let n = 1; n <= units; n += 1) if (await isKept(page, n)) kept += 1;
  await context.close();
  return { busy, heap, kept };
}

/**
 * Builds the page and goes through all of it.
 *
 * @param {{ units?: number, build?: boolean, sentences?: number }} [options] fewer units, the page
 *   as it was built, or paragraphs of another length
 */
export async function measureTheView({ units = UNITS, build = true, sentences = SENTENCES } = {}) {
  if (build) {
    const env = { ...process.env, VITE_API_BASE_URL: "" };
    const built = spawnSync("pnpm", ["--filter", "frontend", "build"], { cwd: ROOT, env });
    if (built.status !== 0) throw new Error(`the build failed:\n${built.stderr}`);
  }
  const { chromium } = createRequire(join(ROOT, "e2e/package.json"))("@playwright/test");
  const unknown = new Set();
  const server = await startServer(unknown, sentences);
  let browser;
  try {
    browser = await chromium.launch();
    const measured = await goThrough(browser, server.origin, units);
    if (unknown.size === 0) return measured;
    throw new Error("the page asked for something else");
  } catch (error) {
    const missing = [...unknown].map((path) => `\nno made-up answer to ${path}`);
    throw new Error(`${error.message}${missing.join("")}`, { cause: error });
  } finally {
    await browser?.close();
    await server.stop();
  }
}

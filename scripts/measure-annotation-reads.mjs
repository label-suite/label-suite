#!/usr/bin/env node
// measure-annotation-reads.mjs — measures the reads of the annotation list and of the annotation
// workspace against design D6 of annotation-list-shell, which D9 of annotation-workspace-open takes
// over: 5 s on PostgreSQL and 10 s on SQLite for any single answer. A question whose answers start
// with 1 MiB of the dataset follows design D8 of annotation-answering. The case "submit" measures
// one write: finding the next item of 200,000 when only the last one is left may take 2 s
// (annotation-submission D6).
//
//   node scripts/measure-annotation-reads.mjs --compose docker-compose.yml
//   node scripts/measure-annotation-reads.mjs --compose docker-compose.prod.yml
//
//   --only <case,...>  measure and judge these cases only (see CASES)
//   --port <number>    host port of the public entry (default 18260)
//
// Run by hand, not in CI, on an idle machine: the load average is printed with the numbers. It
// needs Docker and `pnpm install`. For each case it starts the given compose file under a project,
// a network, a port and images of its own, with the backend limited to 2 CPUs and 1 GB, loads
// made-up rows (backend/tests/support/annotation_volume.py), reads through the public entry as the
// annotator who holds them, and takes everything down again.
//
// Exit codes: 0 every limit holds; 1 a limit is exceeded or a number is missing; 2 usage; 3 the
// measuring itself failed.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { cpus, loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { Stack } from "./measure-dataset-import.mjs";
import { ROOT } from "./sample-tasks/transform.mjs";

/** The most seconds one answer may take, by tier. Lower the design, not these. */
export const LIMITS = { lite: 10, production: 5 };

const TIERS = { "docker-compose.yml": "lite", "docker-compose.prod.yml": "production" };
/**
 * The states a case is read in. PostgreSQL has no statistics of rows that were just written and
 * plans badly until it has. That is what a run is like right after it was published, "new": nobody
 * has worked on it. The records of "worked" arrive over days, so there are statistics by then.
 */
export const STATES = { lite: ["worked"], production: ["new", "worked"] };
const PAGE = 100;
const MINE = 200_000;
/** Of ten items worked on, four are submitted and one is a draft (annotation_volume.py). */
const TOTALS = {
  new: { "": MINE, submitted: 0, saved: 0, pending: MINE },
  worked: { "": MINE, submitted: MINE * 0.4, saved: MINE * 0.1, pending: MINE * 0.5 },
};

/** What is searched for: annotation_volume.py names the items ITEM-1 to ITEM-200000. */
const SEARCHES = [
  { name: "that finds all", search: "MADE-up", found: MINE, pages: [false, true] },
  { name: "that finds one", search: "item-200000", found: 1, pages: [false] },
  { name: "that finds nothing", search: "nobody wrote this", found: 0, pages: [false] },
];

/** The reads of one task: the first of a new process, the card, and the ends of each list. */
function readsOfOneTask(runType, state) {
  const path = (task, part) => `/api/v1/tasks/${task}/acting-roles/annotator/${part}`;
  const list = (name, status, last, fresh = false, { search, found } = {}) => {
    const total = found ?? TOTALS[state][status];
    const offset = last ? Math.max(total - PAGE, 0) : 0;
    const filter = status === "" ? "" : `&status=${status}`;
    const typed = search ? `&search=${encodeURIComponent(search)}&timeZone=Asia%2FTaipei` : "";
    const query = `runType=${runType}&limit=${PAGE}&offset=${offset}${filter}${typed}`;
    return { name, fresh, total, url: ([task]) => `${path(task, "annotation-items")}?${query}` };
  };
  const card = { url: ([task]) => `${path(task, "annotation-task")}?runType=${runType}` };
  return [
    list("first list of a new process", "", false, true),
    { name: "card", total: MINE, ...card },
    { name: "first card of a new process", fresh: true, total: MINE, ...card },
    ...Object.keys(TOTALS[state]).flatMap((status) =>
      [false, true].map((last) =>
        list(`${last ? "last" : "first"} page, ${status || "no filter"}`, status, last),
      ),
    ),
    ...SEARCHES.flatMap(({ name, pages, ...what }) =>
      pages.map((last) =>
        list(`${last ? "last" : "first"} page, search ${name}`, "", last, false, what),
      ),
    ),
  ];
}

const OWN = 2_000;
const QUEUE_PAGE = 50;
const OWN_SUBMITTED = { new: 0, worked: OWN * 0.4 };
const workspace = (task, part = "") =>
  `/api/v1/tasks/${task}/acting-roles/annotator/annotation-workspace${part}`;

/** The three reads of the workspace; the loader gives the task and the annotator's last item. */
function readsOfAWorkspace(runType, state) {
  const run = `runType=${runType}`;
  const counts = { total: OWN, submitted: OWN_SUBMITTED[state] };
  const frame = (name, query = "", fresh = false) => ({
    name,
    fresh,
    ...counts,
    url: ([task, ...items]) => `${workspace(task)}?${run}${query.replace("LAST", items.at(-1))}`,
  });
  const page = (name, offset, fresh = false) => ({
    name,
    fresh,
    total: OWN,
    url: ([task]) => `${workspace(task, "-items")}?${run}&limit=${QUEUE_PAGE}&offset=${offset}`,
  });
  return [
    frame("first frame of a new process", "&datasetItemId=LAST", true),
    frame("frame", "&datasetItemId=LAST"),
    frame("frame, an item that is not one's own", "&datasetItemId=none"),
    page("first page of a new process", 0, true),
    page("first page", 0),
    page("last page", OWN - QUEUE_PAGE),
    {
      name: "question",
      url: ([task, ...items]) => `${workspace(task, `-items/${items.at(-1)}`)}?${run}`,
    },
  ];
}

/** What a question of 1 MB may weigh; the most is spec annotation-workspace-access 5 MiB. */
const LARGE = { least: 1_000_000, most: 5 * 1024 * 1024 };

/** The largest contents: three questions, then a page of fifty texts and one of fifty lists. */
function readsOfLargeContents() {
  const question = (name, index) => ({
    name: `question, ${name}`,
    ...LARGE,
    url: ([task, ...items]) => `${workspace(task, `-items/${items[index]}`)}?runType=dry_run`,
  });
  const page = (name, offset) => ({
    name: `page of 50, ${name}`,
    total: 3 + 2 * QUEUE_PAGE,
    url: ([task]) =>
      `${workspace(task, "-items")}?runType=dry_run&limit=${QUEUE_PAGE}&offset=${offset}`,
  });
  return [
    question("1 MB of text", 0),
    question("1 MB in 100 levels", 1),
    question("2,097,152 indented bytes", 2),
    page("1 MB of text each", 3),
    page("1 MB of numbers each", 3 + QUEUE_PAGE),
    {
      name: "list page of 100, 1 MB each",
      total: 3 + 2 * QUEUE_PAGE,
      url: ([task]) =>
        `/api/v1/tasks/${task}/acting-roles/annotator/annotation-items?runType=dry_run&limit=${PAGE}&offset=3`,
    },
  ];
}

/**
 * A question that starts with almost 1 MiB of empty triples (`triples_content` in
 * large_contents.py), which grow most on their way out; spec annotation-prefill allows 10 MiB.
 */
const PREFILL = { least: 5_000_000, most: 10 * 1024 * 1024, total: 38_834 };

function readsOfAPrefill(largest = PREFILL, empty = { total: 0 }) {
  const question = (name, index, expected = {}) => ({
    name: `question, ${name}`,
    ...expected,
    url: ([task, ...items]) => `${workspace(task, `-items/${items[index]}`)}?runType=dry_run`,
  });
  return [question("1 MiB of triples", 0, largest), question("an empty list", 1, empty)];
}

/** The same triples as a reference in the question and, declared as the source, as its prefill. */
const SHOWN = { ...PREFILL, least: 7_000_000, shown: PREFILL.total };

/** The most seconds finding the next item may take, on either tier (annotation-submission D6). */
export const NEXT_ITEM_LIMIT = 2;
const TIMES = 3;

/**
 * One submission, three times. It is not read through the public entry: a probe does it inside the
 * back-end container, because only there can the search and the locks be told from the rest.
 */
function partsOfASubmission() {
  return Array.from({ length: TIMES }, (_, index) => `time ${index + 1}`).flatMap((time) => [
    { name: `next item, ${time}`, limit: NEXT_ITEM_LIMIT, probe: "next item" },
    { name: `submission, ${time}`, probe: "submission" },
    { name: `locks held, ${time}`, probe: "locks held" },
  ]);
}

/** Every case with its reads in a state; the amounts of data are in volume_cases.py. */
export const CASES = {
  official: (state) => readsOfOneTask("official_run", state),
  trial: (state) => readsOfOneTask("dry_run", state),
  tasks: () =>
    [20, 100].map((limit) => ({
      name: `limit ${limit}`,
      total: 100,
      url: () => `/api/v1/annotation-tasks?limit=${limit}`,
    })),
  "own-official": (state) => readsOfAWorkspace("official_run", state),
  "own-trial": (state) => readsOfAWorkspace("dry_run", state),
  content: () => readsOfLargeContents(),
  "prefill-small": () => readsOfAPrefill(),
  prefill: () => readsOfAPrefill(),
  "prefill-shown": () => readsOfAPrefill(SHOWN, { total: 0, shown: 0 }),
  submit: () => partsOfASubmission(),
};

/**
 * Every limit the measurements break; a read that is missing counts as broken.
 *
 * @param {"lite" | "production"} tier
 * @param {Record<string, {state: string, name: string, status: number, seconds: number, total?: number, submitted?: number, bytes: number}[]>} measured
 *   what was read, by case
 * @param {string[]} [cases] the cases that had to be measured
 * @returns {string[]} one line per problem, naming the case and the read; empty when all is well
 */
export function judge(tier, measured, cases = Object.keys(CASES)) {
  return cases.flatMap((name) =>
    STATES[tier].flatMap((state) =>
      CASES[name](state).flatMap((expected) => {
        const what = `${name} (${state}), ${expected.name}`;
        const limit = expected.limit ?? LIMITS[tier];
        const read = (measured[name] ?? []).find(
          (one) => one.state === state && one.name === expected.name,
        );
        if (read === undefined || !Number.isFinite(read.seconds)) return [`${what}: not measured`];
        if (read.status !== 200) return [`${what}: answered ${read.status}`];
        if (read.total !== expected.total)
          return [`${what}: ${read.total} rows, expected ${expected.total}`];
        if (read.submitted !== expected.submitted)
          return [`${what}: ${read.submitted} submitted, expected ${expected.submitted}`];
        if (read.shown !== expected.shown)
          return [`${what}: ${read.shown} triples shown, expected ${expected.shown}`];
        const { least, most } = expected;
        if (most !== undefined && !(read.bytes >= least && read.bytes <= most))
          return [`${what}: ${read.bytes} bytes, expected ${least} to ${most}`];
        if (read.seconds > limit)
          return [`${what}: ${read.seconds.toFixed(2)} s, limit ${limit} s`];
        return [];
      }),
    ),
  );
}

/** Prints the verdict and returns the exit code: 0 only when there is no problem. */
export function report(problems, cases) {
  for (const problem of problems) console.log(`FAIL: ${problem}`);
  if (problems.length === 0) console.log(`OK: every limit holds (${cases.join(", ")})`);
  return problems.length === 0 ? 0 : 1;
}

/** Loads a case for the account, or with "records" the work on it; returns what `url` takes. */
function load(stack, name, email) {
  const output = stack.compose([
    "run",
    "--rm",
    "--no-deps",
    "-T",
    "--volume",
    `${join(ROOT, "backend/tests")}:/measure/tests:ro`,
    "--env",
    "PYTHONPATH=/measure:/app",
    "migrate",
    "python",
    "-m",
    "tests.support.annotation_volume",
    name,
    email,
  ]);
  return JSON.parse(output.trim().split("\n").at(-1));
}

/** Sends SQL to the database container as its owner. */
function sql(stack, statements) {
  const psql = 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"';
  stack.compose(["exec", "-T", "db", "sh", "-c", psql], statements);
}

/** Starts the backend process anew and waits until it is healthy. */
function restart(stack) {
  stack.compose(["restart", "backend"]);
  stack.compose(["up", "--no-recreate", "--wait", "--wait-timeout", "300"]);
}

const PART = '{"text":"","position":null}';
const GIVEN = `{"first":${PART},"relation":${PART},"second":${PART},"relationType":null}`;
const WRITTEN = '{"e1":"","rel":"","e2":""}';

const sameAs = (items, whole) => items.filter((item) => JSON.stringify(item) === whole).length;

/**
 * How many whole triples a question starts with, as `total`, and how many its reference shows, as
 * `shown`; each only when the question has one. A triple with a part missing does not count.
 */
export function triplesOf({ fields = [], prefills = [] }) {
  const reference = fields.find(({ role }) => role === "evidence");
  return {
    ...(prefills.length > 0 && { total: sameAs(prefills[0].value.value, GIVEN) }),
    ...(reference && { shown: sameAs(JSON.parse(reference.text), WRITTEN) }),
  };
}

async function readOnce(stack, headers, url) {
  const started = performance.now();
  // A kept connection would lead to the stack of the case before, which is gone.
  const response = await fetch(`${stack.base}${url}`, {
    headers: { ...headers, Connection: "close" },
  });
  const body = await response.text();
  const seconds = (performance.now() - started) / 1_000;
  if (response.status !== 200) return { status: response.status, seconds };
  const { data } = JSON.parse(body);
  return {
    status: 200,
    seconds,
    total: data.total ?? data.itemCount,
    ...triplesOf(data),
    submitted: data.submittedCount,
    bytes: Buffer.byteLength(body),
  };
}

async function measureCase(stack, name) {
  const headers = await stack.signIn();
  const email = stack.emailOf(stack.accounts);
  const production = stack.tier === "production";
  if (production) sql(stack, "ALTER SYSTEM SET autovacuum = off;\nSELECT pg_reload_conf();\n");
  const tasks = load(stack, name, email);
  const reads = [];
  if (production) await readAll(stack, name, headers, tasks, reads, "new");
  load(stack, "records", email);
  if (production) sql(stack, "ANALYZE;\n");
  await readAll(stack, name, headers, tasks, reads, "worked");
  return reads;
}

const PROBE = join(ROOT, "backend/tests/support/submission_probe.py");

/** Submits once inside the back-end container and returns the seconds of each part. */
function submitOnce(stack) {
  const output = stack.compose(
    ["exec", "-T", "backend", "python", "-"],
    readFileSync(PROBE, "utf8"),
  );
  return JSON.parse(output.trim().split("\n").at(-1));
}

/** Does every read of a case in one state and adds the results to `reads`. */
async function readAll(stack, name, headers, tasks, reads, state) {
  let parts;
  for (const { name: read, fresh, url, probe } of CASES[name](state)) {
    if (fresh) restart(stack);
    const load1 = loadavg()[0];
    stack.resetMemory();
    if (probe === "next item") parts = submitOnce(stack);
    const found = probe
      ? { status: 200, seconds: parts[probe] }
      : await readOnce(stack, headers, url(tasks));
    reads.push({ state, name: read, ...found });
    const memory = stack.memoryMb().toFixed(0);
    const { status, seconds, total, bytes } = reads.at(-1);
    const cells = [name, state, read, status, total ?? "-", bytes ?? "-", seconds.toFixed(2)];
    console.log(`| ${[...cells, memory, load1.toFixed(1)].join(" | ")} |`);
  }
}

function usage(message) {
  console.error(
    `${message}\nusage: node scripts/measure-annotation-reads.mjs --compose <${Object.keys(TIERS).join("|")}> [--only ${Object.keys(CASES).join(",")}] [--port 18260]`,
  );
  return 2;
}

async function main(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        compose: { type: "string" },
        only: { type: "string", default: Object.keys(CASES).join(",") },
        port: { type: "string", default: "18260" },
      },
    }));
  } catch (error) {
    return usage(error.message);
  }
  const tier = TIERS[values.compose];
  const chosen = values.only.split(",");
  if (tier === undefined) return usage("--compose names no orchestration file of this repository");
  if (!chosen.every((name) => Object.hasOwn(CASES, name)))
    return usage("--only names an unknown case");
  if (!/^\d+$/.test(values.port)) return usage("--port is not a number");

  const dir = mkdtempSync(join(tmpdir(), "measure-annotation-reads-"));
  const stack = new Stack(values.compose, tier, Number(values.port), dir, {
    name: "ls-measure-reads",
    subnet: "10.77.248",
  });
  const measured = {};
  const interrupted = () => {
    stack.down();
    stack.removeImages();
    rmSync(dir, { recursive: true, force: true });
    process.exit(3);
  };
  process.on("SIGINT", interrupted);
  process.on("SIGTERM", interrupted);
  console.log(`${tier}: ${values.compose}, backend with 2 CPUs and 1 GB, on ${cpus().length} CPUs`);
  console.log(
    "| case | state | read | status | rows | bytes | seconds | memory MB | load average |",
  );
  console.log("| :-- | :-- | :-- | --: | --: | --: | --: | --: | --: |");
  try {
    for (const name of chosen) {
      stack.up();
      measured[name] = await measureCase(stack, name);
      stack.down();
    }
  } catch (error) {
    console.error(`the measuring failed: ${error.message}`, error.cause ?? "");
    return 3;
  } finally {
    stack.down();
    stack.removeImages();
    rmSync(dir, { recursive: true, force: true });
  }
  return report(judge(tier, measured, chosen), chosen);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main(process.argv.slice(2));

#!/usr/bin/env node
// measure-annotation-reads.mjs — measures the reads of the annotation list against design D6 of
// annotation-list-shell: 5 s on PostgreSQL and 10 s on SQLite for any single answer.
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
import { mkdtempSync, rmSync } from "node:fs";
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

/** The reads of one task: the first of a new process, the card, and the ends of each list. */
function readsOfOneTask(runType, state) {
  const path = (task, part) => `/api/v1/tasks/${task}/acting-roles/annotator/${part}`;
  const list = (name, status, last, fresh = false) => {
    const total = TOTALS[state][status];
    const offset = last ? Math.max(total - PAGE, 0) : 0;
    const filter = status === "" ? "" : `&status=${status}`;
    const query = `runType=${runType}&limit=${PAGE}&offset=${offset}${filter}`;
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
  ];
}

/** Every case with its reads in a state; the amounts of data are in `CASES` of annotation_volume.py. */
export const CASES = {
  official: (state) => readsOfOneTask("official_run", state),
  trial: (state) => readsOfOneTask("dry_run", state),
  tasks: () =>
    [20, 100].map((limit) => ({
      name: `limit ${limit}`,
      total: 100,
      url: () => `/api/v1/annotation-tasks?limit=${limit}`,
    })),
};

/**
 * Every limit the measurements break; a read that is missing counts as broken.
 *
 * @param {"lite" | "production"} tier
 * @param {Record<string, {state: string, name: string, status: number, seconds: number, total: number}[]>} measured
 *   what was read, by case
 * @param {string[]} [cases] the cases that had to be measured
 * @returns {string[]} one line per problem, naming the case and the read; empty when all is well
 */
export function judge(tier, measured, cases = Object.keys(CASES)) {
  const limit = LIMITS[tier];
  return cases.flatMap((name) =>
    STATES[tier].flatMap((state) =>
      CASES[name](state).flatMap((expected) => {
        const what = `${name} (${state}), ${expected.name}`;
        const read = (measured[name] ?? []).find(
          (one) => one.state === state && one.name === expected.name,
        );
        if (read === undefined || !Number.isFinite(read.seconds)) return [`${what}: not measured`];
        if (read.status !== 200) return [`${what}: answered ${read.status}`];
        if (read.total !== expected.total)
          return [`${what}: ${read.total} rows, expected ${expected.total}`];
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

/** Loads a case for the account, or with "records" the work on it; returns the tasks. */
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
  return { status: 200, seconds, total: data.total ?? data.itemCount };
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

/** Does every read of a case in one state and adds the results to `reads`. */
async function readAll(stack, name, headers, tasks, reads, state) {
  for (const { name: read, fresh, url } of CASES[name](state)) {
    if (fresh) restart(stack);
    const load1 = loadavg()[0];
    reads.push({ state, name: read, ...(await readOnce(stack, headers, url(tasks))) });
    const { status, seconds, total } = reads.at(-1);
    const cells = [name, state, read, status, total ?? "-", seconds.toFixed(2)];
    console.log(`| ${[...cells, load1.toFixed(1)].join(" | ")} |`);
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
  console.log("| case | state | read | status | rows | seconds | load average |");
  console.log("| :-- | :-- | :-- | --: | --: | --: | --: |");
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

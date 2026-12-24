#!/usr/bin/env node
// measure-dataset-import.mjs — measures large dataset imports against design D9 of dataset-import,
// the editing of a draft with a large dataset against tasks 4.8 and 12.2 of dataset-classify, and
// the deletion of a replaced version against task 6.2 of unpublished-version-removal.
//
//   node scripts/measure-dataset-import.mjs --compose docker-compose.yml
//   node scripts/measure-dataset-import.mjs --compose docker-compose.prod.yml
//
//   --only <case,...>  measure and judge these cases only (see CASES)
//   --concurrent-mb <number>  size of each of the three simultaneous datasets (default 370); smaller
//                      ones show the queue where the disk cannot hold the full size
//   --port <number>    host port of the public entry (default 18250)
//
// Run by hand, not in CI: one tier takes 10 to 30 minutes. It needs Docker, `pnpm install`, about
// 1 GB in the temporary directory and 8 GB for Docker. For each case it starts the
// given compose file under a project, a network, a port and images of its own, with the backend
// and the worker limited to 2 CPUs and 1 GB each, sends made-up files through the public entry as a signed-in user, and
// takes everything down again, volumes and files included. The backend runs with a stopwatch around
// it (measure-dataset-import/timed_app.py), because the import logs nothing, and so does the worker
// (timed_worker.py), because its line says only what became of a version.
//
// Exit codes: 0 every limit holds; 1 a limit is exceeded or a number is missing; 2 usage; 3 the
// measuring itself failed.
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
  createWriteStream,
  mkdtempSync,
  openAsBlob,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { once } from "node:events";
import { cpus, loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { ROOT, buildSampleTasks } from "./sample-tasks/transform.mjs";

/** Every case; `records50` also measures the triggers. `POLLED` says which also poll. */
export const CASES = [
  "records370",
  "columns1000",
  "triples",
  "nonObjects",
  "records50",
  "concurrent",
  "append",
  "editingRead",
  "editingSave",
  "readDuringImports",
  "createAndChange",
  "removal",
];

/**
 * Design D9 of dataset-import (seconds and MB) and the spec's 300 s for any answer. The memory is
 * that of the whole back end; design D8 of annotation-answering raised it for one import, after
 * unchanged code had passed the 200 MB before it. Lower the design, not these.
 */
export const LIMITS = {
  read: { records370: 30, columns1000: 90, triples: 90, nonObjects: 250 },
  hold: { lite: 50, production: 60 },
  triggers: { lite: 3, production: 10 },
  request: 150,
  response: 300,
  memoryMb: 256,
  memoryMbAtOnce: 400,
  readsAtOnce: 2,
  removal: { records: 200_000, runItems: 100_000 },
  editing: { editingRead: 15, editingSave: 15, readDuringImports: 30 },
};

const TIERS = { "docker-compose.yml": "lite", "docker-compose.prod.yml": "production" };
/** What is read once a second during a case; every answer has to be 200. */
const POLLED = {
  records370: ["task list", "health check"],
  concurrent: ["health check"],
  append: ["task list", "health check"],
  createAndChange: ["task list", "health check"],
  removal: ["task list", "health check"],
};
/** The roles of the edited task: its input, and the public column that becomes the input. */
export const EDITED = { input: "text", unused: "title" };
const MIB = 1024 * 1024;

const fixed = (seconds) => seconds.toFixed(1);

/** What the requests of a case have to answer, when it is not `201`. */
const STATUS = { nonObjects: 400, append: 200 };

/** The most `[start, end]` spans that overlap at one moment; `NaN` when any is incomplete. */
export function mostAtOnce(spans) {
  if (!spans.every((span) => span?.length === 2 && span.every(Number.isFinite))) return NaN;
  const reading = (at) => spans.filter(([start, end]) => start <= at && at < end).length;
  return Math.max(...spans.map(([at]) => reading(at)));
}

/** The longest step of one request, as text; `write` is the time the transaction was open. */
export function slowestStep({ read, store, hold }) {
  const steps = Object.entries({ read, store, write: hold }).filter(([, s]) => Number.isFinite(s));
  const [name, seconds] = steps.sort((a, b) => b[1] - a[1])[0] ?? ["none", 0];
  return `${name} ${fixed(seconds)} s`;
}

function judgeSend(tier, name, send, over, status = STATUS[name] ?? 201) {
  const found = [];
  if (send.status !== status) {
    found.push(`${name}: answered ${send.status}, expected ${status}`);
    // How long it held the lock counts for everybody else, whatever it answered in the end.
    if (Number.isFinite(send.hold))
      over(found, `${name}: writing`, send.hold, LIMITS.hold[tier], "s");
    return found;
  }
  if (status === 400 && send.code !== "too_few_records")
    found.push(`${name}: refused with ${send.code}, expected too_few_records`);
  if (name in LIMITS.read) over(found, `${name}: reading`, send.read, LIMITS.read[name], "s");
  if (status !== 400) over(found, `${name}: writing`, send.hold, LIMITS.hold[tier], "s");
  const alone = !["nonObjects", "concurrent", "append"].includes(name) && send.what === undefined;
  const limit = alone ? LIMITS.request : LIMITS.response;
  over(found, `${name}: the request`, send.total, limit, "s");
  if (found.length > 0) found[0] += `; slowest step: ${slowestStep(send)}`;
  return found;
}

function judgePolls(name, polls) {
  return (POLLED[name] ?? []).flatMap((what) => {
    const mine = polls.filter((poll) => poll.what === what);
    if (mine.length === 0) return [`${name}: ${what} not measured`];
    return [...new Set(mine.map((poll) => poll.status))]
      .filter((status) => status !== 200)
      .map((status) => {
        const bad = mine.filter((poll) => poll.status === status);
        const slowest = Math.max(...bad.map((poll) => poll.seconds));
        return `${name}: ${what} answered ${status} ${bad.length} of ${mine.length} times, after up to ${fixed(slowest)} s`;
      });
  });
}

/**
 * Two very large imports at once. On Lite, whose SQLite has one writer, the later one may wait
 * for longer than the platform does and be refused; that is a known limit (dataset-classify
 * clarification Q11) as long as the other one succeeds and nothing of the refused one is left.
 *
 * @returns {{ problems: string[], known: string[] }} what breaks a limit, and what is known
 */
function judgeTwoImports(tier, one, over) {
  const name = "readDuringImports";
  const [problems, slow] = [[], []];
  const sends = one.sends ?? [];
  if (sends.length !== 2) problems.push(`${name}: ${sends.length} of 2 requests measured`);
  for (const send of sends) {
    if (send.status === 201 || Number.isFinite(send.hold))
      over(slow, `${name}: writing`, send.hold, LIMITS.hold[tier], "s");
    over(problems, `${name}: the request`, send.total, LIMITS.response, "s");
  }
  if (one.readsAtOnce !== LIMITS.readsAtOnce)
    problems.push(
      `${name}: ${one.readsAtOnce} imports read at once, expected ${LIMITS.readsAtOnce}`,
    );
  const failed = sends.filter(({ status }) => status !== 201);
  if (tier !== "lite") {
    for (const { status } of failed)
      problems.push(`${name}: an import answered ${status}, expected 201`);
    return { problems: [...problems, ...slow], known: [] };
  }
  // A missing lock time is no known limit, only one that was measured.
  const isMeasured = sends.every(({ status, hold }) => status !== 201 || Number.isFinite(hold));
  if (!isMeasured) problems.push(...slow);
  const known = isMeasured ? [...slow] : [];
  if (failed.length === 0) return { problems, known };
  if (failed.length > 1) problems.push(`${name}: both imports were refused`);
  for (const { status } of failed)
    if (status !== 500) problems.push(`${name}: an import answered ${status}, expected 201 or 500`);
  const { tasks, versions, files } = one.leftover ?? {};
  if (![tasks, versions, files].every(Number.isFinite))
    problems.push(`${name}: what the refused import left not measured`);
  else if (tasks !== 0 || versions !== 0 || files !== 0)
    problems.push(
      `${name}: the refused import left ${tasks} tasks, ${versions} versions, ${files} files`,
    );
  else
    known.push(
      `${name}: one of the two imports answered 500 after ${fixed(failed[0].total)} s and left nothing`,
    );
  return { problems, known };
}

/**
 * One creation while the files of another task are changed. Both have to succeed, on Lite too:
 * the second writer waits, but not for longer than the platform lets it.
 */
function judgeCreateAndChange(tier, name, one, over) {
  const { sends = [], workedOnAtOnce } = one;
  if (sends.length !== 2) return [`${name}: ${sends.length} of 2 requests measured`];
  const found = sends.flatMap((send) =>
    judgeSend(tier, `${name}: the ${send.what}`, send, over, send.what === "change" ? 200 : 201),
  );
  // From the first part received to the answer; that two files are read at once is what
  // `readDuringImports` shows.
  if (workedOnAtOnce !== 2)
    found.push(`${name}: ${workedOnAtOnce} requests in the back end at once, expected 2`);
  return [...found, ...judgePolls(name, one.polls ?? [])];
}

/**
 * The deletion of a replaced version. What it was measured with counts as well: with fewer rows
 * the time says nothing.
 */
function judgeRemoval(tier, name, one, over) {
  const { result, hold, before, after } = one;
  const found = [];
  if (result !== "deleted") found.push(`${name}: the version was ${result}, expected deleted`);
  over(found, `${name}: writing`, hold, LIMITS.hold[tier], "s");
  const { records, runItems } = LIMITS.removal;
  for (const [what, wanted] of Object.entries({ items: records, texts: records, runItems }))
    if (!(before?.[what] >= wanted))
      found.push(`${name}: ${before?.[what]} ${what} before it, expected at least ${wanted}`);
  if (after?.state !== "content_deleted" || after.items !== 0 || after.texts !== 0)
    found.push(`${name}: ${after?.items} items and ${after?.texts} texts are left`);
  return [...found, ...judgePolls(name, one.polls ?? [])];
}

/** The problems of the reads and saves of a person who edits a task, however many there were. */
function judgeEditing(name, one, over) {
  const reads = one.reads ?? [];
  if (reads.length === 0) return [`${name}: not measured`];
  const found = [];
  for (const status of new Set(reads.map((read) => read.status)))
    if (status !== 200) found.push(`${name}: answered ${status}, expected 200`);
  const slowest = Math.max(...reads.map(({ seconds }) => seconds ?? NaN));
  over(found, `${name}:`, slowest, LIMITS.editing[name], "s");
  return found;
}

function over(found, what, value, limit, unit) {
  if (!Number.isFinite(value)) found.push(`${what} not measured`);
  else if (value > limit) found.push(`${what} ${fixed(value)} ${unit}, limit ${limit} ${unit}`);
}

/**
 * What the measurements show that is a known limit of the tier and no problem.
 *
 * @param {"lite" | "production"} tier
 * @param {Record<string, object>} measured what `measure` returned, by case
 * @returns {string[]} one line each, with the numbers
 */
export function knownLimits(tier, measured) {
  const one = measured.readDuringImports;
  return one === undefined ? [] : judgeTwoImports(tier, one, over).known;
}

/**
 * Every limit the measurements break; a number that is missing counts as broken.
 *
 * @param {"lite" | "production"} tier
 * @param {Record<string, object>} measured what `measure` returned, by case
 * @param {string[]} [cases] the cases that had to be measured
 * @returns {string[]} one line per problem, naming the case; empty when every limit holds
 */
export function judge(tier, measured, cases = CASES) {
  return cases.flatMap((name) => {
    const one = measured[name];
    if (one === undefined) return [`${name}: not measured`];
    if (name in LIMITS.editing) {
      const imports = name === "readDuringImports" ? judgeTwoImports(tier, one, over).problems : [];
      return [...judgeEditing(name, one, over), ...imports];
    }
    if (name === "createAndChange") return judgeCreateAndChange(tier, name, one, over);
    if (name === "removal") return judgeRemoval(tier, name, one, over);
    const found = one.sends.flatMap((send) => judgeSend(tier, name, send, over));
    const expected = name === "concurrent" ? 3 : 1;
    if (one.sends.length !== expected)
      found.push(`${name}: ${one.sends.length} of ${expected} requests measured`);
    // Of several imports at once only `readsAtOnce` are read together. The editing of a draft has
    // no limit of its own.
    const memoryMb = name === "concurrent" ? LIMITS.memoryMbAtOnce : LIMITS.memoryMb;
    if (name !== "append") over(found, `${name}: memory`, one.memoryMb, memoryMb, "MB");
    found.push(...judgePolls(name, one.polls ?? []));
    if (name === "records50")
      over(found, "triggers:", one.triggers?.on - one.triggers?.off, LIMITS.triggers[tier], "s");
    if (name === "concurrent" && !Number.isFinite(one.readsAtOnce))
      found.push(`${name}: reads at once not measured`);
    else if (name === "concurrent" && one.readsAtOnce > LIMITS.readsAtOnce)
      found.push(`${name}: ${one.readsAtOnce} imports read at once, limit ${LIMITS.readsAtOnce}`);
    return found;
  });
}

// --- Made-up files --------------------------------------------------------------------------

const FILLER = "這是一段編造的文字，用來量匯入要多久。The quick brown fox jumps over it. ".repeat(
  80,
);
const FILLER_BYTES_PER_CHAR = Buffer.byteLength(FILLER) / FILLER.length;

async function writeText(path, chunks) {
  const out = createWriteStream(path);
  for (const chunk of chunks) if (!out.write(chunk)) await once(out, "drain");
  out.end();
  await once(out, "finish");
}

/** Rows `first` to `last` as a JSON array of about `bytes` bytes, in pieces of 1,000. */
function* recordRows(first, last, bytes, wide) {
  const average = bytes / (last - first);
  const row = (no, text) => ({
    id: `made-up-${no}`,
    text,
    label: no % 2 === 0 ? "正面" : "負面",
    split: no % 10 === 0 ? "test" : "train",
    person: `Person ${no}`,
    source: "made-up",
    title: `第 ${no} 筆`,
    batch: no % 7,
    ...(wide ? { published: "2026-01-01", score: 0.5 } : {}),
  });
  const plain = Buffer.byteLength(JSON.stringify(row(last, ""))) + 1;
  const text = FILLER.slice(0, Math.floor((average - plain) / FILLER_BYTES_PER_CHAR));
  yield "[";
  for (let no = first; no < last; no += 1_000) {
    const rows = [];
    for (let at = no; at < Math.min(no + 1_000, last); at += 1)
      rows.push(JSON.stringify(row(at, text)));
    yield `${no === first ? "" : ","}${rows.join(",")}`;
  }
  yield "]";
}

/** Repeats `item` in a JSON array until it is just under `bytes`. */
function* repeated(item, bytes) {
  const size = Buffer.byteLength(item) + 1;
  const total = Math.floor((bytes - 2) / size);
  const step = Math.max(1, Math.floor(MIB / size));
  yield "[";
  for (let done = 0; done < total; done += step) {
    const count = Math.min(step, total - done);
    yield `${done === 0 ? "" : ","}${Array(count).fill(item).join(",")}`;
  }
  yield "]";
}

const NARROW = {
  public: ["id", "text", "source", "title", "batch"],
  answer: ["label"],
  split: ["split"],
  other: ["person"],
};
const WIDE = { ...NARROW, public: [...NARROW.public, "published", "score"] };
const COLUMNS = Array.from({ length: 1_000 }, (_, index) => (index + 10).toString(36));
const COLUMNS_ROW = `{${COLUMNS.map((name) => `"${name}":1`).join(",")}}`;

/** The size of the largest realistic dataset, which the simultaneous ones have by default. */
export const CONCURRENT_MB = 370;

/** Two files of `megabytes` MB together, with records of the same size whatever the total. */
export function recordsDataset(megabytes) {
  const half = Math.round((100_000 * megabytes) / CONCURRENT_MB);
  const bytes = (megabytes * MIB) / 2;
  return {
    files: [0, 1].map((n) => () => recordRows(n * half, (n + 1) * half, bytes, true)),
    classification: WIDE,
    input: "text",
    records: 2 * half,
  };
}

/**
 * The dataset of the task that is edited, the 10 records added to it, which make it as many as a
 * dataset may have, and another file for the place of one of its two.
 */
export function editedDataset(megabytes) {
  const added = 10;
  const half = Math.round((100_000 * megabytes) / CONCURRENT_MB) - added / 2;
  const records = 2 * half;
  const bytes = (megabytes * MIB) / 2;
  const recordBytes = Math.floor(bytes / half);
  const shared = { classification: WIDE, input: EDITED.input };
  return {
    base: {
      ...shared,
      files: [0, 1].map((n) => () => recordRows(n * half, (n + 1) * half, bytes, true)),
      records,
    },
    added: {
      ...shared,
      files: [() => recordRows(records, records + added, added * recordBytes, true)],
      records: added,
    },
    half: {
      ...shared,
      files: [() => recordRows(records, records + half, bytes, true)],
      records: half,
    },
  };
}

/** The smallest triple there is, which makes the most of them in a record. */
const TRIPLE = '{"e1":"","rel":"","e2":""}';

/** Two files of `megabytes` MB together, each record a short text and almost 1 MiB of triples. */
export function triplesDataset(megabytes) {
  const count = Math.floor((MIB - 1_024) / (TRIPLE.length + 1));
  const row = `{"text":"made-up","triples":[${Array(count).fill(TRIPLE).join(",")}]}`;
  return {
    files: [0, 1].map(() => () => repeated(row, (megabytes * MIB) / 2)),
    classification: { public: ["text", "triples"], answer: [], split: [], other: [] },
    input: "text",
  };
}

/** What each made-up dataset is: its files, its columns and the column that is annotated. */
const DATASETS = {
  records370: recordsDataset(370),
  columns1000: {
    files: [0, 1].map(() => () => repeated(COLUMNS_ROW, 199.9 * MIB)),
    classification: { public: COLUMNS.slice(1), answer: [COLUMNS[0]], split: [], other: [] },
    input: COLUMNS[1],
  },
  triples: triplesDataset(200),
  nonObjects: {
    files: [0, 1].map(() => () => repeated("1", 199.9 * MIB)),
    classification: NARROW,
    input: "text",
  },
  records50: {
    files: [() => recordRows(0, 200_000, 50 * MIB, false)],
    classification: NARROW,
    input: "text",
    records: 200_000,
  },
};

// --- The measured stack ---------------------------------------------------------------------

const RESULTS = "/tmp/measure-dataset-import.jsonl";
const REMOVALS = "/tmp/measure-dataset-removal.jsonl";
const TRIGGERED = [
  "dataset_version",
  "dataset_import_batch",
  "dataset_item",
  "dataset_item_private",
];
const DROP_LITE_TRIGGERS = `
import os, sqlite3
db = sqlite3.connect(os.environ["SQLITE_PATH"])
names = [n for (n,) in db.execute("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'dataset%'")]
for name in names:
    db.execute(f'DROP TRIGGER "{name}"')
db.commit()
print(len(names))
`;

const COUNT_STORED = `
import json, os, sqlite3
db = sqlite3.connect(os.environ["SQLITE_PATH"])
count = lambda table: db.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
root = os.environ["UPLOAD_STORAGE_ROOT"]
stored = ("dataset-source", "dataset-review")
files = sum(len(names) for each in stored for _, _, names in os.walk(os.path.join(root, each)))
print(json.dumps({"tasks": count("task"), "versions": count("dataset_version"), "files": files}))
`;

/**
 * One compose project of this run: started, used for some cases, and taken down for good.
 * `name` and `subnet` keep it apart from the stacks of the other measuring scripts.
 */
export class Stack {
  constructor(composeFile, tier, port, dir, { name = "ls-measure", subnet = "10.77.249" } = {}) {
    this.tier = tier;
    this.base = `http://127.0.0.1:${port}`;
    this.project = `${name}-${tier}`;
    this.images = ["backend", "frontend"].map((name) => `${this.project}-${name}:latest`);
    this.accounts = 0;
    const [backend, frontend] = this.images;
    const secret = () => randomBytes(32).toString("hex");
    const values = {
      POSTGRES_PASSWORD: secret(),
      AUTH_SECRET: secret(),
      DATASET_DIGEST_KEY: secret(),
      FRONTEND_PORT: String(port),
    };
    let env = readFileSync(join(ROOT, ".env.example"), "utf8");
    for (const [name, value] of Object.entries(values))
      env = env.replace(new RegExp(`^${name}=.*$`, "m"), `${name}=${value}`);
    writeFileSync(join(dir, "stack.env"), env, { mode: 0o600 });
    // Its own subnet: the compose files pin one, which another local stack may be using.
    const override = `
services:
  migrate: { image: "${backend}" }
  worker:
    image: "${backend}"
    cpus: 2
    mem_limit: 1g
    memswap_limit: 1g
    command: [celery, -A, timed_worker, worker, -Q, "default,scoring", --concurrency, "2"]
    environment: { PYTHONPATH: "/measure:/app" }
    volumes: [${JSON.stringify(`${join(ROOT, "scripts/measure-dataset-import")}:/measure:ro`)}]
  scheduler: { image: "${backend}" }
  backend:
    image: "${backend}"
    cpus: 2
    mem_limit: 1g
    memswap_limit: 1g
    command: [uvicorn, "timed_app:create_app", --factory, --app-dir, /measure, --host, 0.0.0.0, --port, "8000"]
    environment: { FORWARDED_ALLOW_IPS: ${subnet}.10 }
    volumes: [${JSON.stringify(`${join(ROOT, "scripts/measure-dataset-import")}:/measure:ro`)}]
  frontend:
    image: "${frontend}"
    networks: { default: { ipv4_address: ${subnet}.10 } }
networks:
  default:
    ipam: !override
      config: [{ subnet: ${subnet}.0/24, ip_range: ${subnet}.128/25 }]
`;
    writeFileSync(join(dir, "override.yml"), override);
    this.options = ["compose", "-p", this.project, "--env-file", join(dir, "stack.env")];
    this.options.push("-f", join(ROOT, composeFile), "-f", join(dir, "override.yml"));
  }

  /** Runs `docker compose <args>` and returns its output. */
  compose(args, input = "") {
    const result = spawnSync("docker", [...this.options, ...args], {
      input,
      encoding: "utf8",
      maxBuffer: 64 * MIB,
    });
    if (result.status !== 0)
      throw new Error(`docker compose ${args[0]} failed:\n${(result.stderr ?? "").slice(-2_000)}`);
    return result.stdout;
  }

  up() {
    this.compose(["up", "--build", "--wait", "--wait-timeout", "300"]);
  }

  down() {
    this.compose(["down", "-v"]);
  }

  removeImages() {
    spawnSync("docker", ["image", "rm", ...this.images], { stdio: "ignore" });
  }

  backend(command, input) {
    return this.compose(["exec", "-T", "backend", ...command], input);
  }

  /** The email of the `number`th account `signIn` made. */
  emailOf(number) {
    return `measure-${number}@example.test`;
  }

  /** Creates an account and signs it in; returns the headers its requests carry. */
  async signIn() {
    this.accounts += 1;
    const email = this.emailOf(this.accounts);
    const password = `Aa1${randomBytes(16).toString("hex")}`;
    this.compose(["cp", join(ROOT, "e2e/shared/account_db.py"), "backend:/tmp/account_db.py"]);
    const add = ["python", "/tmp/account_db.py", "add", "--email", email, "--name", "Measure"];
    this.backend(add, `${password}\n`);
    const response = await fetch(`${this.base}/api/v1/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (response.status !== 201) throw new Error(`signing in answered ${response.status}`);
    const cookies = response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]);
    const csrf = cookies.find((cookie) => cookie.startsWith("__Host-ls_csrf="));
    if (csrf === undefined) throw new Error("signing in set no CSRF cookie");
    return { Cookie: cookies.join("; "), "X-CSRF-Token": csrf.slice(csrf.indexOf("=") + 1) };
  }

  /** Forgets the memory high point so far, so that the next one belongs to one case. */
  resetMemory() {
    this.backend(["sh", "-c", "echo 5 > /proc/1/clear_refs"]);
  }

  /** The most resident memory of the backend process since `resetMemory`, in MB. */
  memoryMb() {
    const status = this.backend(["cat", "/proc/1/status"]);
    return Number(/^VmHWM:\s*(\d+) kB$/m.exec(status)?.[1] ?? NaN) / 1024;
  }

  /** What the stopwatch noted for the requests with these keys. */
  timings(keys) {
    const lines = this.backend(["cat", RESULTS]).trim().split("\n");
    return lines.map((line) => JSON.parse(line)).filter(({ key }) => keys.includes(key));
  }

  /** Runs `removal_rows.py` and returns the numbers it prints. */
  removalRows(...args) {
    const command = ["env", "PYTHONPATH=/app", "python", "/measure/removal_rows.py", ...args];
    return JSON.parse(this.backend(command).trim().split("\n").at(-1));
  }

  /** What the worker's stopwatch noted for this version, or `undefined` before it is done. */
  removalOf(version) {
    const read = ["sh", "-c", `cat ${REMOVALS} 2>/dev/null || true`];
    const lines = this.compose(["exec", "-T", "worker", ...read])
      .split("\n")
      .filter(Boolean);
    return lines.map((line) => JSON.parse(line)).find((line) => line.version === version);
  }

  /** How many tasks, dataset versions and dataset files Lite holds; `undefined` in production. */
  stored() {
    if (this.tier !== "lite") return undefined;
    return JSON.parse(this.backend(["python", "-c", COUNT_STORED]));
  }

  /** Takes the sealing triggers away; this database is thrown away afterwards. */
  removeTriggers() {
    if (this.tier === "lite") {
      const dropped = Number(this.backend(["python", "-c", DROP_LITE_TRIGGERS]));
      if (!(dropped > 0)) throw new Error("no trigger was dropped");
      return;
    }
    const sql = TRIGGERED.map((table) => `ALTER TABLE ${table} DISABLE TRIGGER USER;`).join(" ");
    const psql = 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"';
    this.compose(["exec", "-T", "db", "sh", "-c", psql], sql);
  }
}

/** The `payload` part for one made-up dataset, over the single-label sample's configuration. */
function payloadOf(name, dataset, sample) {
  const review = { outcome: "no_sensitive_content", basis: "編造的內容", evidenceIndex: null };
  return {
    name,
    categories: sample.selection.categories.map((category) => category.key),
    inputType: sample.selection.inputType.key,
    outputTypes: sample.config.outputs.map((output) => output.type),
    config: sample.config,
    fieldRoles: { [dataset.input]: "input" },
    listTitle: null,
    threadFields: null,
    rowSource: [],
    datasetRecordCount: 2,
    samplingValue: 1,
    isolationEnabled: true,
    annotatorGuidelineText: "量測用",
    reviewerGuidelineText: "",
    forceGuideline: false,
    dataset: {
      files: dataset.files.map(() => ({ classification: dataset.classification, review })),
    },
  };
}

/** Reads each of `what` once a second; the returned function stops it and gives the answers. */
function startPolls(base, headers, what) {
  const polls = [];
  const running = [];
  const requests = {
    "task list": ["/api/v1/tasks", { headers }],
    "health check": ["/api/v1/health", {}],
  };
  const read = async (name, [path, init]) => {
    const started = performance.now();
    let status = "nothing";
    try {
      const response = await fetch(`${base}${path}`, {
        ...init,
        signal: AbortSignal.timeout(60_000),
      });
      await response.arrayBuffer();
      status = response.status;
    } catch {
      // stays "nothing": no answer is a failed poll, not a failed measurement
    }
    polls.push({ what: name, status, seconds: (performance.now() - started) / 1_000 });
  };
  const timer = setInterval(() => {
    for (const name of what) running.push(read(name, requests[name]));
  }, 1_000);
  return async () => {
    clearInterval(timer);
    await Promise.all(running);
    return polls;
  };
}

/** Writes a dataset's files, hands them to `use` as blobs, and deletes them afterwards. */
async function withFiles(dir, name, dataset, use) {
  const paths = dataset.files.map((_, index) => join(dir, `${name}-${index}.json`));
  try {
    for (const [index, path] of paths.entries()) await writeText(path, dataset.files[index]());
    return await use(await Promise.all(paths.map((path) => openAsBlob(path))));
  } finally {
    for (const path of paths) rmSync(path, { force: true });
  }
}

/** Creates one task with the files and says how it went; `key` finds its timings again. */
async function create(stack, headers, label, dataset, blobs, key) {
  const sample = buildSampleTasks().find(({ name }) => name === "single-label");
  const form = new FormData();
  const name = `Measure ${label} ${key.slice(0, 8)}`;
  form.append("payload", JSON.stringify(payloadOf(name, dataset, sample)));
  for (const [at, blob] of blobs.entries()) form.append("datasetFiles", blob, `made-up-${at}.json`);
  const started = performance.now();
  const response = await fetch(`${stack.base}/api/v1/tasks`, {
    method: "POST",
    headers: { ...headers, "Idempotency-Key": key },
    body: form,
  });
  const body = await response.text();
  const data = response.status === 201 ? JSON.parse(body).data : null;
  const count = data?.datasetRecordCount ?? null;
  if (dataset.records !== undefined && response.status === 201 && count !== dataset.records)
    throw new Error(`${label}: ${count} records counted, ${dataset.records} sent`);
  return {
    key,
    status: response.status,
    taskId: data?.taskId,
    records: count,
    code: response.status === 400 ? JSON.parse(body).errors?.[0]?.code : null,
    total: (performance.now() - started) / 1_000,
  };
}

/** Adds what the stopwatch noted to the answers of the same requests. */
function withTimings(stack, answers) {
  const timings = stack.timings(answers.map(({ key }) => key));
  return answers.map((answer) => ({ ...timings.find(({ key }) => key === answer.key), ...answer }));
}

const megabytesOf = (blobs) => blobs.reduce((sum, blob) => sum + blob.size, 0) / MIB;

/** Generates one dataset's files, sends them `copies` times at once, and returns the numbers. */
async function measure(stack, dir, datasetName, options = {}) {
  const { copies = 1, polled = [], dataset = DATASETS[datasetName] } = options;
  const headers = await stack.signIn();
  const reader = await stack.signIn();
  return withFiles(dir, datasetName, dataset, async (blobs) => {
    const megabytes = megabytesOf(blobs);
    stack.resetMemory();
    const stopPolls = startPolls(stack.base, reader, polled);
    const answers = await Promise.all(
      Array.from({ length: copies }, () =>
        create(stack, headers, datasetName, dataset, blobs, randomUUID()),
      ),
    );
    const polls = await stopPolls();
    const memoryMb = stack.memoryMb();
    const sends = withTimings(stack, answers);
    const readsAtOnce = mostAtOnce(sends.map(({ readSpan }) => readSpan));
    return { sends, polls, memoryMb, megabytes, readsAtOnce };
  });
}

// --- Editing a draft with a large dataset ---------------------------------------------------

/** Sends one request and returns its status, the parsed `data` and how long the answer took. */
async function timed(url, init) {
  const started = performance.now();
  const response = await fetch(url, init);
  const body = await response.text();
  const seconds = (performance.now() - started) / 1_000;
  const isJson = response.headers.get("content-type")?.startsWith("application/json");
  const data = isJson ? JSON.parse(body).data : null;
  return { status: response.status, data, seconds };
}

/** The basic info section as stored, which both saves send back with their changes. */
async function storedSection(path, headers) {
  const { data } = await timed(`${path}/task-settings-detail`, { headers });
  const kept = ["name", "categories", "inputType", "outputTypes", "fieldRoles"];
  const section = Object.fromEntries(
    [...kept, "listTitle", "threadFields"].map((name) => [name, data[name]]),
  );
  return { revision: data.revision, section };
}

/** Keeps the files `keptSources` of a task and adds the ones of `dataset`; says how it went. */
async function changeFiles(path, headers, keptSources, dataset, blobs) {
  const { revision, section } = await storedSection(path, headers);
  const review = { outcome: "no_sensitive_content", basis: "編造的內容", evidenceIndex: null };
  const files = blobs.map(() => ({ classification: dataset.classification, review }));
  const payload = { ...section, rowSource: [], dataset: { keptSources, files } };
  const form = new FormData();
  form.append("payload", JSON.stringify({ ...payload, acknowledgeResets: true }));
  for (const [at, blob] of blobs.entries()) form.append("datasetFiles", blob, `added-${at}.json`);
  const key = randomUUID();
  const { status, data, seconds } = await timed(`${path}/task-dataset`, {
    method: "PUT",
    headers: { ...headers, "X-Expected-Revision": revision, "X-Measure-Key": key },
    body: form,
  });
  return { key, status, records: data?.totalItemCount ?? null, total: seconds };
}

/** Adds the small file to the kept large ones, polling meanwhile. */
async function append(stack, dir, path, headers, added) {
  const reader = await stack.signIn();
  return withFiles(dir, "added", added, async (blobs) => {
    const stopPolls = startPolls(stack.base, reader, POLLED.append);
    const answer = await changeFiles(path, headers, [1, 2], added, blobs);
    const polls = await stopPolls();
    return { sends: withTimings(stack, [answer]), polls, megabytes: megabytesOf(blobs) };
  });
}

/**
 * How much later the change starts. It is half as large, so it comes in the middle of the other
 * and not first.
 */
const HEAD_START_MS = 5_000;

/** Changes one of the task's two files while somebody else creates a task as large as it. */
async function createAndChange(stack, dir, path, headers, { base, half }, baseBlobs) {
  const [reader, creator] = [await stack.signIn(), await stack.signIn()];
  return withFiles(dir, "half", half, async (blobs) => {
    const stopPolls = startPolls(stack.base, reader, POLLED.createAndChange);
    const [change, creation] = await Promise.all([
      setTimeout(HEAD_START_MS).then(() => changeFiles(path, headers, [1], half, blobs)),
      create(stack, creator, "creation", base, baseBlobs, randomUUID()),
    ]);
    const polls = await stopPolls();
    const answers = [
      { what: "change", ...change },
      { what: "creation", ...creation },
    ];
    const sends = withTimings(stack, answers);
    const workedOnAtOnce = mostAtOnce(sends.map(({ backendSpan }) => backendSpan));
    return { sends, polls, workedOnAtOnce };
  });
}

/** Makes a public column without a role the input, so every record has to be looked at. */
async function saveNewInput(path, headers) {
  const { revision, section } = await storedSection(path, headers);
  const fieldRoles = { [EDITED.unused]: "input" };
  const body = { ...section, revision, fieldRoles, acknowledgeResets: false };
  const answer = await timed(`${path}/task-basic-info`, {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (answer.status === 200 && answer.data.fieldRoles[EDITED.unused] !== "input")
    throw new Error("the save did not change the input");
  return { reads: [answer] };
}

/** Reads the dataset again and again while two imports near the limits are under way. */
async function readDuringImports(stack, path, headers, base, blobs) {
  const importer = await stack.signIn();
  const before = stack.stored();
  let isDone = false;
  const imports = Promise.all(
    [0, 1].map(() => create(stack, importer, "import", base, blobs, randomUUID())),
  ).finally(() => {
    isDone = true;
  });
  const reads = [];
  while (!isDone) reads.push(await timed(`${path}/task-dataset`, { headers }));
  const sends = withTimings(stack, await imports);
  const readsAtOnce = mostAtOnce(sends.map(({ readSpan }) => readSpan));
  if (before === undefined) return { reads, sends, readsAtOnce };
  // What is there beyond the imports that succeeded.
  const after = stack.stored();
  const done = sends.filter(({ status }) => status === 201).length;
  const leftover = {
    tasks: after.tasks - before.tasks - done,
    versions: after.versions - before.versions - done,
    files: after.files - before.files - done * blobs.length,
  };
  return { reads, sends, readsAtOnce, leftover };
}

/** Creates the task with the large dataset, then measures one thing its leader does with it. */
async function measureEditing(stack, dir, name) {
  const edited = editedDataset(CONCURRENT_MB);
  const { base, added } = edited;
  const headers = await stack.signIn();
  return withFiles(dir, "base", base, async (blobs) => {
    const { status, taskId } = await create(stack, headers, "base", base, blobs, randomUUID());
    if (status !== 201) throw new Error(`creating the edited task answered ${status}`);
    const path = `${stack.base}/api/v1/tasks/${taskId}`;
    stack.resetMemory();
    const measured = await {
      append: () => append(stack, dir, path, headers, added),
      editingRead: async () => ({ reads: [await timed(`${path}/task-dataset`, { headers })] }),
      editingSave: () => saveNewInput(path, headers),
      readDuringImports: () => readDuringImports(stack, path, headers, base, blobs),
      createAndChange: () => createAndChange(stack, dir, path, headers, edited, blobs),
    }[name]();
    return { megabytes: megabytesOf(blobs), ...measured, memoryMb: stack.memoryMb() };
  });
}

// --- Deleting a replaced version --------------------------------------------------------------

/** How long to wait for the worker: longer than its own time limit. */
const REMOVAL_WAIT_MS = 330_000;

/** One small file with `records` records, for the place of a large one or for a run. */
const smallDataset = (records) => ({
  files: [() => recordRows(0, records, records * 300, true)],
  classification: WIDE,
  input: "text",
  records,
});

/**
 * Replaces the files of a task with a dataset near the limits, whose search texts are prepared,
 * while the platform has the items of a large run, and waits until the worker deleted them.
 */
async function measureRemoval(stack, dir) {
  const [headers, reader] = [await stack.signIn(), await stack.signIn()];
  const make = (label, dataset) =>
    withFiles(dir, label, dataset, async (blobs) => {
      const made = await create(stack, headers, label, dataset, blobs, randomUUID());
      if (made.status !== 201) throw new Error(`creating ${label} answered ${made.status}`);
      return { taskId: made.taskId, megabytes: megabytesOf(blobs) };
    });
  const { taskId, megabytes } = await make("base", recordsDataset(CONCURRENT_MB));
  const other = await make("run", smallDataset(LIMITS.removal.runItems));
  const before = stack.removalRows("prepare", taskId, other.taskId);
  const path = `${stack.base}/api/v1/tasks/${taskId}`;
  const small = smallDataset(2);
  const stopPolls = startPolls(stack.base, reader, POLLED.removal);
  const change = await withFiles(dir, "small", small, (blobs) =>
    changeFiles(path, headers, [], small, blobs),
  );
  if (change.status !== 200) throw new Error(`changing the files answered ${change.status}`);
  const deadline = performance.now() + REMOVAL_WAIT_MS;
  let removal;
  while (removal === undefined && performance.now() < deadline) {
    await setTimeout(1_000);
    removal = stack.removalOf(before.version);
  }
  const polls = await stopPolls();
  const after = stack.removalRows("count", before.version);
  return { result: "not tried", ...removal, change: change.total, before, after, polls, megabytes };
}

// --- The report -----------------------------------------------------------------------------

const cell = (seconds) => (Number.isFinite(seconds) ? fixed(seconds) : "-");

function printCase(name, one) {
  for (const { status, seconds } of one.reads ?? [])
    console.log(`  ${name}: answered ${status} after ${cell(seconds)} s`);
  for (const send of one.sends ?? []) {
    const numbers = [send.read, send.store, send.hold, send.backend, send.total].map(cell);
    const label = send.what === undefined ? name : `${name}: ${send.what}`;
    const facts = [label, send.status, one.megabytes.toFixed(0), send.records ?? "-", ...numbers];
    console.log(`| ${[...facts, one.memoryMb.toFixed(0)].join(" | ")} |`);
    if (send.code) console.log(`  refused with ${send.code}`);
  }
  if (name === "removal") {
    const { items, texts, runItems } = one.before;
    console.log(
      `  removal: ${one.result}, ${one.megabytes.toFixed(0)} MB, ${items} records, ${texts} search texts, ${runItems} run items; writing ${cell(one.hold)} s of ${cell(one.total)} s; the change answered after ${cell(one.change)} s`,
    );
    const slow = (one.steps ?? []).filter(([, seconds]) => seconds >= 0.1);
    console.log(`  steps: ${slow.map(([what, s]) => `${what} ${fixed(s)} s`).join(", ")}`);
  }
  if (one.triggers)
    console.log(
      `  triggers: written in ${cell(one.triggers.on)} s with, ${cell(one.triggers.off)} s without`,
    );
  for (const what of POLLED[name] ?? []) {
    const mine = one.polls.filter((poll) => poll.what === what);
    const slowest = Math.max(...mine.map((poll) => poll.seconds));
    console.log(`  ${what}: ${mine.length} reads, slowest ${cell(slowest)} s`);
  }
  if (name === "concurrent") console.log(`  imports reading at once: ${one.readsAtOnce}`);
  if (name === "createAndChange")
    console.log(`  requests in the back end at once: ${one.workedOnAtOnce}`);
}

async function measureCase(stack, dir, name, concurrentMb) {
  if (name === "removal") return measureRemoval(stack, dir);
  if (["append", "createAndChange"].includes(name) || name in LIMITS.editing)
    return measureEditing(stack, dir, name);
  if (name === "concurrent")
    return measure(stack, dir, name, {
      copies: 3,
      polled: POLLED[name],
      dataset: recordsDataset(concurrentMb),
    });
  if (name !== "records50") return measure(stack, dir, name, { polled: POLLED[name] });
  // The first import also warms the database up; the pair that is compared runs right after it.
  const first = await measure(stack, dir, name);
  const on = await measure(stack, dir, name);
  stack.removeTriggers();
  const off = await measure(stack, dir, name);
  return { ...first, triggers: { on: on.sends[0].write, off: off.sends[0].write } };
}

function usage(message) {
  console.error(
    `${message}\nusage: node scripts/measure-dataset-import.mjs --compose <${Object.keys(TIERS).join("|")}> [--only ${CASES.join(",")}] [--concurrent-mb ${CONCURRENT_MB}] [--port 18250]`,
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
        only: { type: "string", default: CASES.join(",") },
        "concurrent-mb": { type: "string", default: String(CONCURRENT_MB) },
        port: { type: "string", default: "18250" },
      },
    }));
  } catch (error) {
    return usage(error.message);
  }
  const tier = TIERS[values.compose];
  const chosen = values.only.split(",");
  if (tier === undefined) return usage("--compose names no orchestration file of this repository");
  if (!chosen.every((name) => CASES.includes(name))) return usage("--only names an unknown case");
  const concurrentMb = Number(values["concurrent-mb"]);
  if (!(Number.isInteger(concurrentMb) && concurrentMb >= 1 && concurrentMb <= CONCURRENT_MB))
    return usage(`--concurrent-mb is not a whole number from 1 to ${CONCURRENT_MB}`);
  if (!/^\d+$/.test(values.port)) return usage("--port is not a number");

  const dir = mkdtempSync(join(tmpdir(), "measure-dataset-import-"));
  const stack = new Stack(values.compose, tier, Number(values.port), dir);
  const measured = {};
  const interrupted = () => {
    stack.down();
    rmSync(dir, { recursive: true, force: true });
    process.exit(3);
  };
  process.on("SIGINT", interrupted);
  process.on("SIGTERM", interrupted);
  console.log(`${tier}: ${values.compose}, backend with 2 CPUs and 1 GB, on ${cpus().length} CPUs`);
  console.log(
    "| case | status | MB | records | read s | store s | write s | backend s | request s | memory MB |",
  );
  console.log("| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: |");
  try {
    // A stack of its own for each case: one after another would fill several GB of disk.
    for (const name of chosen) {
      stack.up();
      measured[name] = await measureCase(stack, dir, name, concurrentMb);
      printCase(name, measured[name]);
      console.log(`  load average: ${loadavg().map(fixed).join(" ")}`);
      stack.down();
      // The next stack has the same address. Docker runs while nothing else here does, so let
      // the process notice that its open connections to this one are gone.
      await setTimeout(1_000);
    }
  } catch (error) {
    console.error(`the measuring failed: ${error.message}`, error.cause ?? "");
    return 3;
  } finally {
    stack.down();
    stack.removeImages();
    rmSync(dir, { recursive: true, force: true });
  }
  for (const line of knownLimits(tier, measured)) console.log(`KNOWN LIMIT: ${line}`);
  const problems = judge(tier, measured, chosen);
  for (const problem of problems) console.log(`FAIL: ${problem}`);
  if (problems.length === 0) console.log(`OK: every limit holds (${chosen.join(", ")})`);
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main(process.argv.slice(2));

// Opt-in end-to-end test for scripts/sample-tasks/seed.mjs (#1104) against a real local stack.
//
// Not part of `pnpm run test:scripts` (the name does not match *.test.mjs): it starts the backend
// and the Vite dev server, which takes a minute. Run it with
//
//   node --test scripts/tests/sample-tasks-stack.e2e.mjs
//
// It needs `pnpm install`, `uv sync` in backend/ and Playwright's Chromium. Everything it starts
// lives on free loopback ports with a throwaway SQLite file and upload directory, and is stopped
// at the end: a Seeder admin is created, all 16 samples are created with their datasets, a second
// run must create nothing and skip all 16, every overview must show the dataset's total, what a
// project leader reads while editing must hold no answer, on the page either, and one task must
// publish its first round.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { Session, loadChromium, seedTasks, signIn } from "../sample-tasks/seed.mjs";
import { ROOT, buildSampleTasks } from "../sample-tasks/transform.mjs";

const BACKEND = join(ROOT, "backend");
// The database helpers of the journeys write only below this directory, which Git ignores.
const RESULTS = join(ROOT, "e2e/test-results");
mkdirSync(RESULTS, { recursive: true });
// The upload storage refuses a path with a symlink in it.
const scratch = mkdtempSync(join(realpathSync(RESULTS), "sample-tasks-stack-"));
const servers = [];
let ports;
let env;
const account = {
  email: `seed-${randomBytes(4).toString("hex")}@example.com`,
  password: `Aa1${randomBytes(12).toString("base64url")}`,
};

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function waitFor(url, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`${url} did not come up`);
}

function start(command, args, cwd) {
  const child = spawn(command, args, { cwd, env, stdio: "ignore", detached: true });
  servers.push(child);
}

function countTasks() {
  const output = execFileSync(
    "uv",
    [
      "run",
      "python",
      "-c",
      "import sqlite3, sys; print(sqlite3.connect(sys.argv[1]).execute('SELECT COUNT(*) FROM task').fetchone()[0])",
      env.SQLITE_PATH,
    ],
    { cwd: BACKEND, env, encoding: "utf8" },
  );
  return Number(output.trim());
}

/** Runs one of the e2e database helpers against this run's SQLite file. */
function runHelper(script, args, input = "") {
  execFileSync("uv", ["run", "python", join(ROOT, "e2e/shared", script), ...args], {
    cwd: BACKEND,
    env: { ...env, PYTHONPATH: BACKEND },
    input,
    stdio: ["pipe", "ignore", "inherit"],
  });
}

/** Signs in and hands `use` the page and a function that sends a request and returns its `data`. */
async function asLeader(chromium, use) {
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ locale: "zh-TW" })).newPage();
    const base = new URL(`http://localhost:${String(ports.web)}`);
    const origin = await signIn(new Session(base, [], 60_000), page, account);
    const cookies = await page.context().cookies(origin);
    const csrf = cookies.find((cookie) => cookie.name === "__Host-ls_csrf").value;
    await use(async (method, path, status, data) => {
      const response = await page.context().request.fetch(`${origin}/api/v1${path}`, {
        method,
        headers: { "X-CSRF-Token": csrf, "Idempotency-Key": randomUUID() },
        ...(data === undefined ? {} : { data }),
      });
      assert.equal(response.status(), status, await response.text());
      return (await response.json()).data;
    }, page);
  } finally {
    await browser.close();
  }
}

before(async () => {
  ports = { api: await freePort(), web: await freePort() };
  const web = `http://localhost:${String(ports.web)}`;
  env = Object.fromEntries(
    Object.entries({
      ...process.env,
      SQLITE_PATH: join(scratch, "app.db"),
      UPLOAD_STORAGE_ROOT: join(scratch, "uploads"),
      CORS_ALLOWED_ORIGINS: web,
      PUBLIC_BASE_URL: web,
      CELERY_TASK_ALWAYS_EAGER: "true",
      REDIS_URL: "redis://127.0.0.1:1",
      VITE_API_BASE_URL: `http://localhost:${String(ports.api)}`,
    }).filter(([name]) => name !== "DATABASE_URL"),
  );
  execFileSync("uv", ["run", "alembic", "upgrade", "head"], { cwd: BACKEND, env, stdio: "ignore" });
  execFileSync(
    "uv",
    [
      "run",
      "python",
      "-m",
      "app.scripts.create_seeder",
      "--email",
      account.email,
      "--name",
      "Sample Seeder",
      "--password-stdin",
    ],
    { cwd: BACKEND, env, input: `${account.password}\n`, stdio: ["pipe", "ignore", "ignore"] },
  );
  start(
    "uv",
    [
      "run",
      "uvicorn",
      "app.main:create_app",
      "--factory",
      "--host",
      "localhost",
      "--port",
      String(ports.api),
    ],
    BACKEND,
  );
  start(
    "pnpm",
    [
      "--filter",
      "frontend",
      "dev",
      "--host",
      "localhost",
      "--port",
      String(ports.web),
      "--strictPort",
    ],
    ROOT,
  );
  await waitFor(`http://localhost:${String(ports.api)}/api/v1/health`);
  await waitFor(web);
});

after(() => {
  for (const child of servers) {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // already gone
    }
  }
  rmSync(scratch, { recursive: true, force: true });
});

test("creates the 16 samples with their datasets, then a rerun creates nothing", async () => {
  const options = {
    base: new URL(`http://localhost:${String(ports.web)}`),
    credentials: account,
    samples: buildSampleTasks(),
    chromium: await loadChromium(),
    log: (line) => {
      if (line.startsWith("FAIL")) console.error(line);
    },
  };
  assert.deepEqual(await seedTasks(options), { created: 16, skipped: 0, failed: 0 });
  assert.equal(countTasks(), 16);
  assert.deepEqual(await seedTasks(options), { created: 0, skipped: 16, failed: 0 });
  assert.equal(countTasks(), 16);
});

/** The answer columns and values of `sample` found anywhere in `value`, given as plain JSON. */
function answersIn(value, sample) {
  const said = JSON.stringify(value);
  // A record may be in a body as text, with its quotes escaped once more.
  const text = `${said}\n${said.replaceAll('\\"', '"')}`;
  const { answer } = sample.classification;
  const values = sample.records.flatMap((record) => answer.map((column) => record[column]));
  // A short value, such as a label, is also an option of the configuration and proves nothing.
  const long = values.map((each) => JSON.stringify(each ?? "").slice(1, -1));
  return [
    ...answer.filter((name) => text.includes(JSON.stringify(name))),
    ...long.filter((each) => each.length > 20 && text.includes(each)),
  ];
}

test("nothing a project leader reads while editing holds an answer", async () => {
  await asLeader(await loadChromium(), async (send, page) => {
    const { items } = await send("GET", "/tasks?limit=100", 200);
    const ids = Object.fromEntries(items.map((item) => [item.name, item.id]));
    const samples = buildSampleTasks();
    for (const sample of samples) {
      const path = `/tasks/${ids[sample.taskName]}`;
      const { dataset } = await send("GET", `${path}/task-dataset`, 200);
      const { record } = await send("GET", `${path}/task-label-preview`, 200);
      const first = JSON.parse(record.content);
      assert.deepEqual(Object.keys(first).sort(), Object.keys(sample.roles).sort(), sample.name);
      assert.equal(dataset.itemCount, sample.records.length, sample.name);
      assert.deepEqual(
        dataset.columns.map((column) => column.name).sort(),
        [...sample.classification.public].sort(),
        sample.name,
      );
      const records = dataset.records.map((each) => JSON.parse(each.content));
      assert.deepEqual(answersIn([dataset, records, record, first], sample), [], sample.name);
    }

    const nli = samples.find((sample) => sample.name === "nli");
    const read = [];
    page.on("response", (response) => {
      if (response.url().includes("/api/v1/")) read.push(response.text().catch(() => ""));
    });
    const query = `task_id=${ids[nli.taskName]}&tab=settings&section=labeling`;
    await page.goto(`http://localhost:${String(ports.web)}/task-management/task-detail?${query}`);
    await page.getByRole("button", { name: "編輯標記設定", exact: true }).click();
    const preview = page.getByRole("region", { name: "標記預覽" });
    await preview.waitFor();
    await page.waitForLoadState("networkidle");
    // The first record itself, so that a preview of sample text does not pass.
    await preview.getByText(nli.records[0].Premise).first().waitFor();
    assert.deepEqual(answersIn(await page.locator("body").innerText(), nli), []);
    for (const body of await Promise.all(read)) {
      if (body.startsWith("{")) assert.deepEqual(answersIn(JSON.parse(body), nli), []);
    }
  });
});

test("every overview shows the dataset's total, and one task publishes its first round", async () => {
  await asLeader(await loadChromium(), async (send) => {
    const { items } = await send("GET", "/tasks?limit=100", 200);
    const ids = Object.fromEntries(items.map((item) => [item.name, item.id]));
    for (const sample of buildSampleTasks()) {
      const overview = await send("GET", `/tasks/${ids[sample.taskName]}/task-overview`, 200);
      assert.equal(overview.totalItemCount, sample.records.length, sample.name);
      const unready = overview.publications[0].conditions.filter((c) => c.key === "datasetReady");
      assert.deepEqual(unready, [], sample.name);
    }

    const id = ids["[範例] single-label"];
    const members = ["annotator", "annotator", "reviewer"].map((role, index) => ({
      email: `member-${String(index)}@example.com`,
      role,
    }));
    for (const { email } of members) {
      const password = `Aa1${randomBytes(12).toString("base64url")}`;
      runHelper("account_db.py", ["add", "--email", email, "--name", "範例成員"], password);
    }
    const flags = members.flatMap(({ email, role }) => ["--member", `${email}:${role}`]);
    runHelper("task_db.py", ["add-members", "--task", id, ...flags]);
    const { revision, eligibleReviewers } = await send(
      "GET",
      `/tasks/${id}/task-review-roster`,
      200,
    );
    const reviewers = eligibleReviewers.map(({ membershipId }) => ({
      membershipId,
      arbiter: false,
    }));
    await send("PUT", `/tasks/${id}/task-review-roster`, 200, { revision, reviewers });
    const published = await send("POST", `/tasks/${id}/task-publications`, 201, {
      kind: "dry_run",
      cycleNo: null,
      latestRoundNo: null,
      revisionNotes: null,
    });
    assert.deepEqual([published.roundNo, published.itemCount], [1, 1]);
  });
});

// Opt-in end-to-end test for scripts/sample-tasks/seed.mjs (#1104) against a real local stack.
//
// Not part of `pnpm run test:scripts` (the name does not match *.test.mjs): it starts the backend
// and the Vite dev server, which takes a minute. Run it with
//
//   node --test scripts/tests/sample-tasks-stack.e2e.mjs
//
// It needs `pnpm install`, `uv sync` in backend/ and Playwright's Chromium. Everything it starts
// lives on free loopback ports with a throwaway SQLite file and upload directory, and is stopped
// at the end: a Seeder admin is created, all 16 samples are created through the real New Task
// page, and a second run must create nothing and skip all 16.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { loadChromium, seedTasks } from "../sample-tasks/seed.mjs";
import { ROOT, buildSampleTasks } from "../sample-tasks/transform.mjs";

const BACKEND = join(ROOT, "backend");
const scratch = mkdtempSync(join(tmpdir(), "sample-tasks-stack-"));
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

test("creates the 16 samples through the real New Task page, then a rerun creates nothing", async () => {
  const options = {
    base: new URL(`http://localhost:${String(ports.web)}`),
    credentials: account,
    samples: buildSampleTasks(),
    chromium: await loadChromium(),
    log: () => {},
  };
  assert.deepEqual(await seedTasks(options), { created: 16, skipped: 0, failed: 0 });
  assert.equal(countTasks(), 16);
  assert.deepEqual(await seedTasks(options), { created: 0, skipped: 16, failed: 0 });
  assert.equal(countTasks(), 16);
});

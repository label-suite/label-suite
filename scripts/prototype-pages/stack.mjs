// stack.mjs — the product compare-prototype-pages.mjs compares: a backend and a
// Vite dev server of this checkout, started for one run on free ports, with a
// new SQLite file and made-up accounts. Nothing of the developer's own is read or
// written: no .env, no DATABASE_URL, no running server and no Redis.
//
// The accounts and tasks come from the helpers of the e2e journeys
// (e2e/shared/account_db.py and task_db.py). task_db.py writes only below
// e2e/test-results/, so that is where the run's files are.

import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, openSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { RESERVED_PORTS } from "../compare-prototype-styles.mjs";

const REPO = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const BACKEND = join(REPO, "backend");
const START_TIMEOUT_MS = 120_000;

/** `env` without what would lead a run to the developer's own data. */
export function ownEnvironment(env, own) {
  const kept = Object.entries(env).filter(
    ([name]) =>
      !/^(DATABASE_URL|SQLITE_PATH|REDIS_URL|RESEND_|MAIL_FROM|GOOGLE_|AUTH_|UPLOAD_|VITE_|COMPARE_)/.test(
        name,
      ),
  );
  return { ...Object.fromEntries(kept), ...own };
}

// A port the system says is free and no other local tool owns.
async function freePort() {
  for (;;) {
    const port = await new Promise((done, fail) => {
      const server = createServer();
      server.on("error", fail);
      server.listen(0, "localhost", () => {
        const { port: found } = server.address();
        server.close(() => done(found));
      });
    });
    if (!RESERVED_PORTS.has(port)) return port;
  }
}

// Runs a command to its end and resolves to what it printed.
function run(command, args, { input = "", ...options }) {
  return new Promise((done, fail) => {
    const child = execFile(command, args, { cwd: BACKEND, ...options }, (error, out, err) => {
      if (error) fail(new Error(`${command} ${args.slice(0, 4).join(" ")}: ${err.trim()}`));
      else done(out);
    });
    child.stdin.end(input);
  });
}

// Starts a server in a process group of its own; `track` gets what stops it.
function serve(name, command, args, { cwd, env, log, track }) {
  const child = spawn(command, args, {
    cwd,
    env,
    detached: true,
    stdio: ["ignore", log, log],
  });
  let ended = null;
  child.on("error", (error) => (ended = error.message));
  child.on("exit", (code, signal) => (ended ??= `exit ${code ?? signal}`));
  track(async () => {
    const signal = (kind) => {
      try {
        process.kill(-child.pid, kind);
      } catch {
        // The group is gone already.
      }
    };
    signal("SIGTERM");
    const deadline = Date.now() + 5_000;
    while (ended === null && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    signal("SIGKILL");
  });
  return async (url) => {
    const deadline = Date.now() + START_TIMEOUT_MS;
    for (;;) {
      if (ended !== null) throw new Error(`the ${name} ended while starting (${ended})`);
      const answer = await fetch(url).catch(() => null);
      if (answer?.ok) return;
      if (Date.now() > deadline) throw new Error(`the ${name} did not answer at ${url}`);
      await new Promise((r) => setTimeout(r, 250));
    }
  };
}

/**
 * Starts the product and resolves to its origin and the helpers a batch seeds it
 * with. `track` receives each thing to stop as soon as it exists.
 */
export async function startStack({ track, env = process.env }) {
  const dir = join(REPO, "e2e", "test-results", "prototype-comparison");
  rmSync(dir, { recursive: true, force: true });
  // The backend makes its own private upload directory in it.
  mkdirSync(dir, { recursive: true });
  track(() => rmSync(dir, { recursive: true, force: true }));

  const [apiPort, webPort] = [await freePort(), await freePort()];
  const api = `http://localhost:${apiPort}`;
  const origin = `http://localhost:${webPort}`;
  const own = ownEnvironment(env, {
    SQLITE_PATH: join(dir, "label_suite.db"),
    UPLOAD_STORAGE_ROOT: join(dir, "uploads"),
    CORS_ALLOWED_ORIGINS: origin,
    PUBLIC_BASE_URL: origin,
    CELERY_TASK_ALWAYS_EAGER: "true",
    IAA_STAND_IN_ENABLED: "true",
    // Closed on purpose: the counters fail open instead of reaching a real Redis.
    REDIS_URL: "redis://127.0.0.1:1",
  });
  const logFile = join(dir, "servers.log");
  const log = openSync(logFile, "a");
  await run("uv", ["run", "alembic", "upgrade", "head"], { env: own });
  const backendUp = serve(
    "backend",
    "uv",
    [
      ...["run", "uvicorn", "app.main:create_app", "--factory"],
      ...["--host", "localhost", "--port", String(apiPort)],
    ],
    { cwd: BACKEND, env: own, log, track },
  );
  const frontendUp = serve(
    "frontend",
    "pnpm",
    [
      ...["--filter", "frontend", "dev"],
      ...["--host", "localhost", "--port", String(webPort), "--strictPort"],
    ],
    { cwd: REPO, env: ownEnvironment(env, { VITE_API_BASE_URL: api }), log, track },
  );
  await Promise.all([backendUp(`${api}/api/v1/health`), frontendUp(origin)]);

  const helper = async (file, args, input) => {
    const script = join(REPO, "e2e", "shared", file);
    const env = { ...own, PYTHONPATH: BACKEND };
    const out = await run("uv", ["run", "python", script, ...args], { env, input });
    return JSON.parse(out.trim().split("\n").at(-1));
  };
  return {
    origin,
    /** What both servers printed. */
    log: logFile,
    /** Runs one command of e2e/shared/task_db.py. */
    taskDb: (...args) => helper("task_db.py", args),
    /** Makes an account with a random Email and password; `role` is a system role. */
    async account(name, role = "user") {
      const email = `compare-${randomBytes(6).toString("hex")}@example.com`;
      const password = `Aa1${randomBytes(12).toString("base64url")}`;
      const args = ["add", "--email", email, "--name", name, "--role", role];
      await helper("account_db.py", args, `${password}\n`);
      return { email, password };
    },
  };
}

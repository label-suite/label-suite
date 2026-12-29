// stack.mjs — the product compare-prototype-pages.mjs compares: a backend and a
// Vite dev server of this checkout, started for one run on free ports, with a
// new SQLite file and made-up accounts. Nothing of the developer's own is read or
// written: no .env, no DATABASE_URL, no running server and no Redis.
//
// The accounts and tasks come from the helpers of the e2e journeys
// (e2e/shared/account_db.py and task_db.py). task_db.py writes only below
// e2e/test-results/, so each run makes a folder of its own there, and removes that
// folder and nothing else.

import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { RESERVED_PORTS } from "../compare-prototype-styles.mjs";

const REPO = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const BACKEND = join(REPO, "backend");
const RUNS = join(REPO, "e2e", "test-results");
const START_TIMEOUT_MS = 120_000;
const ATTEMPTS = 3;

// What uv, pnpm, Node and Python need to run at all, on any system. Everything
// else stays outside: a variable of the developer's is never passed on by mistake.
const PASSED_ON = [
  ...["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE"],
  ...["XDG_CACHE_HOME", "XDG_DATA_HOME", "UV_CACHE_DIR", "PNPM_HOME", "COREPACK_HOME"],
  ...["Path", "PATHEXT", "SystemRoot", "ComSpec", "TEMP", "TMP"],
  ...["USERPROFILE", "APPDATA", "LOCALAPPDATA"],
];

/** The environment of the product: what it needs to run, and `own`. */
export function ownEnvironment(env, own) {
  const kept = PASSED_ON.filter((name) => env[name] !== undefined);
  return { ...Object.fromEntries(kept.map((name) => [name, env[name]])), ...own };
}

/** Makes a new folder for one run below `runs`; `track` gets what removes only it. */
export function makeRunFolder(track, runs = RUNS) {
  mkdirSync(runs, { recursive: true });
  const folder = mkdtempSync(join(runs, "prototype-comparison-"));
  track(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/**
 * `count` different ports the system says are free and no other local tool owns.
 * All are held until the last is found, so no port comes twice.
 */
export async function freePorts(count) {
  const held = [];
  const ports = [];
  try {
    while (ports.length < count) {
      const server = createServer();
      await new Promise((done, fail) => {
        server.on("error", fail);
        server.listen(0, "localhost", done);
      });
      held.push(server);
      const { port } = server.address();
      if (!RESERVED_PORTS.has(port)) ports.push(port);
    }
  } finally {
    await Promise.all(held.map((server) => new Promise((done) => server.close(done))));
  }
  return ports;
}

/** Another program took a port between finding it free and listening on it. */
export class PortTaken extends Error {
  name = "PortTaken";
}

/** Runs `start` with two free ports, and again with new ones when one was taken. */
export async function withFreePorts(start, { attempts = ATTEMPTS, find = freePorts } = {}) {
  for (let left = attempts; ; left--) {
    try {
      return await start(await find(2));
    } catch (error) {
      if (!(error instanceof PortTaken) || left <= 1) throw error;
    }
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

/**
 * Starts a server in a process group of its own, printing to `log`. `up` waits
 * until it answers at `url`, and rejects with PortTaken when it could not listen;
 * `stop` ends it. `listening` is what it prints once the port is its own: an
 * answer alone could come from the program that took the port.
 */
export function serve(name, command, args, { cwd, env, log, listening }) {
  const output = openSync(log, "a");
  const child = spawn(command, args, {
    cwd,
    env,
    detached: true,
    stdio: ["ignore", output, output],
  });
  closeSync(output);
  let ended = null;
  child.on("error", (error) => (ended = error.message));
  child.on("exit", (code, signal) => (ended ??= `exit ${code ?? signal}`));
  const printed = () => readFileSync(log, "utf8");
  return {
    async up(url) {
      const deadline = Date.now() + START_TIMEOUT_MS;
      for (;;) {
        if (/address already in use|EADDRINUSE|port \d+ is already in use/i.test(printed()))
          throw new PortTaken(`the port of the ${name} was taken`);
        if (ended !== null) throw new Error(`the ${name} ended while starting (${ended})`);
        const answer = printed().includes(listening) && (await fetch(url).catch(() => null));
        if (answer?.ok) return;
        if (Date.now() > deadline) throw new Error(`the ${name} did not answer at ${url}`);
        await new Promise((r) => setTimeout(r, 250));
      }
    },
    async stop() {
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
    },
  };
}

/**
 * Starts the product and resolves to its origin and the helpers a batch seeds it
 * with. `track` receives each thing to stop as soon as it exists.
 */
export async function startStack({ track, env = process.env }) {
  const folder = makeRunFolder(track);
  const data = {
    SQLITE_PATH: join(folder, "label_suite.db"),
    // The backend makes this one itself, with the permissions it wants.
    UPLOAD_STORAGE_ROOT: join(folder, "uploads"),
    CELERY_TASK_ALWAYS_EAGER: "true",
    IAA_STAND_IN_ENABLED: "true",
    // Closed on purpose: the counters fail open instead of reaching a real Redis.
    REDIS_URL: "redis://127.0.0.1:1",
  };
  await run("uv", ["run", "alembic", "upgrade", "head"], { env: ownEnvironment(env, data) });

  let attempt = 0;
  const started = await withFreePorts(async ([apiPort, webPort]) => {
    attempt += 1;
    const logs = ["backend", "frontend"].map((name) => join(folder, `${name}-${attempt}.log`));
    const api = `http://localhost:${apiPort}`;
    const origin = `http://localhost:${webPort}`;
    const own = ownEnvironment(env, {
      ...data,
      CORS_ALLOWED_ORIGINS: origin,
      PUBLIC_BASE_URL: origin,
    });
    const backend = serve(
      "backend",
      "uv",
      [
        ...["run", "uvicorn", "app.main:create_app", "--factory"],
        ...["--host", "localhost", "--port", String(apiPort)],
      ],
      { cwd: BACKEND, env: own, log: logs[0], listening: `running on ${api}` },
    );
    track(backend.stop);
    const frontend = serve(
      "frontend",
      "pnpm",
      [
        ...["--filter", "frontend", "dev"],
        ...["--host", "localhost", "--port", String(webPort), "--strictPort"],
      ],
      {
        cwd: REPO,
        env: ownEnvironment(env, { VITE_API_BASE_URL: api, NO_COLOR: "1" }),
        log: logs[1],
        listening: `${origin}/`,
      },
    );
    track(frontend.stop);
    try {
      await Promise.all([backend.up(`${api}/api/v1/health`), frontend.up(origin)]);
    } catch (error) {
      await Promise.all([backend.stop(), frontend.stop()]);
      throw error;
    }
    return { origin, own, logs };
  });

  const helper = async (file, args, input) => {
    const script = join(REPO, "e2e", "shared", file);
    const env = { ...started.own, PYTHONPATH: BACKEND };
    const out = await run("uv", ["run", "python", script, ...args], { env, input });
    return JSON.parse(out.trim().split("\n").at(-1));
  };
  return {
    origin: started.origin,
    /** What both servers printed so far. */
    printed: () => started.logs.map((log) => readFileSync(log, "utf8")).join("\n"),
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

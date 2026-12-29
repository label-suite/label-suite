// processes.mjs — starts and stops the QA environment's own processes (#1489).
//
// Each server runs detached in a process group of its own. servers.json keeps its pid and the
// moment the operating system says it started; a pid whose start time no longer matches belongs to
// somebody else and is left alone. Nothing is ever ended by name or by port.
import { execFileSync, spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import { appServers } from "../../e2e/shared/app-servers.ts";
import {
  NO_REDIS,
  PLACEHOLDER,
  RefusedError,
  assertNotDevelopmentDatabase,
  childEnv,
  claimHome,
} from "./settings.mjs";
import { productVersion, writeVersion } from "./version.mjs";

const READY_TIMEOUT_MS = 120_000;
const STOP_TIMEOUT_MS = 10_000;
const POLL_MS = 200;

/** When the process started, as `ps` prints it, or null when there is none. */
export function startTimeOf(pid) {
  try {
    const text = execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], {
      encoding: "utf8",
      env: { ...process.env, LC_ALL: "C" },
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return text === "" ? null : text;
  } catch {
    return null;
  }
}

/** Whether something accepts connections at `url`. */
export function isListening(url) {
  return new Promise((resolve) => {
    const socket = createConnection({ host: url.hostname, port: Number(url.port) });
    const end = (answer) => {
      socket.destroy();
      resolve(answer);
    };
    socket.once("connect", () => end(true));
    socket.once("error", () => end(false));
  });
}

/** The recorded servers, or an empty list. */
export function readServers(settings) {
  try {
    return JSON.parse(readFileSync(settings.serversPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

/** The recorded servers that still run and are still ours. */
export function runningServers(settings) {
  return readServers(settings).filter(
    ({ pid, startedAt }) => startedAt !== null && startTimeOf(pid) === startedAt,
  );
}

/** The three servers of `settings`, as e2e/shared/app-servers.ts describes them. */
export function serversOf(settings) {
  return appServers({
    baseUrl: settings.baseUrl,
    apiUrl: settings.apiUrl,
    mailStubUrl: settings.mailStubUrl,
    redisUrl: NO_REDIS,
    sqlitePath: settings.sqlitePath,
    uploadRoot: settings.uploadRoot,
    // The real measures (#1419), and no Google entrance: nobody can use it here.
    iaaStandIn: false,
    placeholder: PLACEHOLDER,
    googleSignIn: false,
  });
}

/** Starts one server in its own process group and returns its record. */
function launch(server, settings) {
  const log = openSync(join(settings.logDir, `${server.name}.log`), "a", 0o600);
  try {
    const child = spawn("/bin/sh", ["-c", server.command], {
      cwd: server.cwd,
      env: childEnv(server.env),
      detached: true,
      stdio: ["ignore", log, log],
    });
    if (child.pid === undefined) throw new Error(`${server.name} 起不來。`);
    child.unref();
    return { name: server.name, pid: child.pid, startedAt: startTimeOf(child.pid) };
  } finally {
    closeSync(log);
  }
}

/** Waits until `server` answers, failing at once when its process ends. */
async function waitReady(server, record, settings) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (startTimeOf(record.pid) !== record.startedAt) break;
    try {
      const answer = await fetch(server.url, { redirect: "manual" });
      if (answer.ok) return;
    } catch {
      // Not listening yet.
    }
    await pause(POLL_MS);
  }
  const log = join(settings.logDir, `${server.name}.log`);
  throw new Error(`${server.name} 沒有起來，原因見 ${log}。`);
}

/**
 * Starts the three servers on their own ports; does nothing when they already run.
 *
 * @returns {Promise<"started" | "already">}
 * @throws {RefusedError} when a port is taken or the target is not QA's
 */
export async function startServers(settings) {
  if (process.platform === "win32") {
    throw new RefusedError("QA 環境目前只能在 macOS 與 Linux（含 WSL）上跑。");
  }
  assertNotDevelopmentDatabase(settings.sqlitePath, settings.root);
  claimHome(settings.home);
  const running = runningServers(settings);
  const servers = serversOf(settings);
  if (running.length === servers.length) return "already";
  await stopServers(settings);

  for (const [name, url] of [
    ["前端", settings.baseUrl],
    ["後端", settings.apiUrl],
    ["假寄信服務", settings.mailStubUrl],
  ]) {
    if (await isListening(url)) {
      throw new RefusedError(
        `${name}要用的連接埠 ${url.port} 已經有別的程式在用。那不是 QA 環境開的，所以沒有動它；請用 QA_WEB_PORT、QA_API_PORT、QA_MAIL_PORT 換一個。`,
      );
    }
  }
  for (const dir of [settings.dataDir, settings.uploadRoot, settings.logDir]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  // Before the first process, so that a change made while they start is noticed later.
  writeVersion(settings.servingPath, productVersion(settings.root));
  const records = [];
  try {
    for (const server of servers) {
      records.push(launch(server, settings));
      writeFileSync(settings.serversPath, `${JSON.stringify(records, null, 2)}\n`);
    }
    for (const [index, server] of servers.entries()) {
      await waitReady(server, records[index], settings);
    }
  } catch (error) {
    await stopServers(settings);
    throw error;
  }
  return "started";
}

/** Sends `signal` to the process group of `pid`; a group that is gone is fine. */
function signalGroup(pid, signal) {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

/** Whether any process of the group `pid` led is left. */
function groupAlive(pid) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

/**
 * Ends the recorded servers that are still ours, by process group.
 *
 * @returns {Promise<string[]>} the names of those that were running
 */
export async function stopServers(settings) {
  const running = runningServers(settings);
  for (const { pid } of running) signalGroup(pid, "SIGTERM");
  const deadline = Date.now() + STOP_TIMEOUT_MS;
  while (Date.now() < deadline && running.some(({ pid }) => groupAlive(pid))) await pause(POLL_MS);
  for (const { pid } of running) if (groupAlive(pid)) signalGroup(pid, "SIGKILL");
  rmSync(settings.serversPath, { force: true });
  return running.map(({ name }) => name);
}

#!/usr/bin/env node
// run-with-retry.mjs — run a command with a time limit per try and try again when it fails or
// runs out of time (issue #1353). CI uses it for `playwright install --with-deps chromium`, which
// takes 20 to 30 seconds but once hung for 12 minutes.
//
//   node scripts/run-with-retry.mjs [--tries 3] [--timeout 180] [--grace 30] [--pause 5] -- <command> [args...]
//
// Every try runs in its own process group. When the limit is exceeded the whole group gets
// SIGTERM, not just the first process: the command here goes through `sudo` to `apt-get`, and
// sudo relays SIGTERM to the command it started, so apt and dpkg stop cleanly and release their
// locks. Only a group that is still alive after --grace seconds gets SIGKILL. The next try starts
// after the group is gone, so it never meets the lock of the one before. The exit code is the
// last try's; a try that ran out of time counts as 124.
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const TIMED_OUT = 124;

function groupAlive(pid) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    // EPERM means the group still has a process we may not signal, such as root's apt-get.
    return error.code === "EPERM";
  }
}

/** Wait until the group is gone or `seconds` pass; true when it is gone. */
async function waitForGroup(pid, seconds) {
  const end = Date.now() + seconds * 1000;
  while (groupAlive(pid)) {
    if (Date.now() >= end) return false;
    await sleep(100);
  }
  return true;
}

function signalGroup(pid, signal) {
  try {
    process.kill(-pid, signal);
  } catch {
    // The group is already gone.
  }
}

/** One try: the exit code, or 124 after the limit; the group is gone (or killed) on return. */
async function attempt(command, { timeout, grace }, log) {
  const child = spawn(command[0], command.slice(1), { stdio: "inherit", detached: true });
  const exited = new Promise((resolve) => {
    child.on("error", (error) => {
      log(`cannot start ${command[0]}: ${error.message}`);
      resolve(127);
    });
    child.on("exit", (code, signal) => resolve(code ?? (signal ? 128 : 1)));
  });
  let timer;
  const limit = new Promise((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), timeout * 1000);
  });
  const code = await Promise.race([exited, limit]);
  clearTimeout(timer);
  if (code === TIMED_OUT) {
    log(`the try ran for more than ${timeout} s; stopping its process group (SIGTERM)`);
    signalGroup(child.pid, "SIGTERM");
    if (!(await waitForGroup(child.pid, grace))) {
      log(`the group was still alive after ${grace} s; SIGKILL`);
      signalGroup(child.pid, "SIGKILL");
      await waitForGroup(child.pid, 5);
    }
  } else if (!(await waitForGroup(child.pid, grace))) {
    signalGroup(child.pid, "SIGKILL");
  }
  return code;
}

/** Run the CLI; return the exit code. */
export async function main(argv, { stderr = process.stderr } = {}) {
  const log = (line) => stderr.write(`run-with-retry: ${line}\n`);
  const options = { tries: 3, timeout: 180, grace: 30, pause: 5 };
  let i = 0;
  for (; i < argv.length && argv[i] !== "--"; i += 2) {
    const name = argv[i]?.replace(/^--/, "");
    const value = Number(argv[i + 1]);
    if (!(name in options) || !argv[i].startsWith("--") || !(value >= 0)) {
      i = argv.length;
      break;
    }
    options[name] = value;
  }
  const command = argv.slice(i + 1);
  if (argv[i] !== "--" || command.length === 0 || options.tries < 1) {
    log(
      "usage: run-with-retry.mjs [--tries N] [--timeout S] [--grace S] [--pause S] -- <command> [args...]",
    );
    return 2;
  }
  let code = 1;
  for (let n = 1; n <= options.tries; n += 1) {
    if (n > 1) {
      log(`try ${n} of ${options.tries} after ${options.pause} s: ${command.join(" ")}`);
      await sleep(options.pause * 1000);
    }
    code = await attempt(command, options, log);
    if (code === 0) return 0;
    log(
      `try ${n} of ${options.tries} ${code === TIMED_OUT ? "timed out" : `failed with exit code ${code}`}`,
    );
  }
  log(`all ${options.tries} tries failed`);
  return code;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}

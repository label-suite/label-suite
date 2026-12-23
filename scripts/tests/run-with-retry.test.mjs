// Regression tests for scripts/run-with-retry.mjs. Run: node --test scripts/tests/run-with-retry.test.mjs
// The command is a stand-in: a node one-liner that hangs, fails or succeeds as the test arranges.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../run-with-retry.mjs", import.meta.url));
let root;
before(() => {
  root = mkdtempSync(join(tmpdir(), "run-with-retry-"));
});
after(() => rmSync(root, { recursive: true, force: true }));

const FAST = ["--timeout", "1", "--grace", "1", "--pause", "0"];

/** Run the script around `node -e <code> <args>`; the counter file counts the tries. */
function run(code, ...options) {
  const counter = join(root, `counter-${Math.random()}`);
  const result = spawnSync(
    process.execPath,
    [SCRIPT, ...options, "--", process.execPath, "-e", code, counter],
    { encoding: "utf8", timeout: 60_000 },
  );
  const tries = existsSync(counter) ? readFileSync(counter, "utf8").length : 0;
  return { ...result, tries, counter };
}

// Counts the try, then does what the test says; `tries` is the byte length of the counter file.
const COUNT = `const fs=require("fs");const c=process.argv[1];fs.appendFileSync(c,"x");const n=fs.readFileSync(c,"utf8").length;`;

describe("run-with-retry", () => {
  test("a command that succeeds runs once", () => {
    const r = run(`${COUNT}`, ...FAST);
    assert.equal(r.status, 0);
    assert.equal(r.tries, 1);
  });

  test("a command that hangs once is stopped and the second try succeeds", () => {
    const r = run(`${COUNT}if(n===1)setInterval(()=>{},1000)`, ...FAST);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.tries, 2);
    assert.match(r.stderr, /ran for more than 1 s/);
    assert.match(r.stderr, /try 2 of 3/);
  });

  test("a command that fails twice and then succeeds is tried three times", () => {
    const r = run(`${COUNT}process.exit(n<3?7:0)`, ...FAST);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.tries, 3);
    assert.match(r.stderr, /failed with exit code 7/);
  });

  test("a command that fails every time ends the step with its exit code after three tries", () => {
    const r = run(`${COUNT}process.exit(7)`, ...FAST);
    assert.equal(r.status, 7);
    assert.equal(r.tries, 3);
    assert.match(r.stderr, /all 3 tries failed/);
  });

  test("a command that hangs every time fails with 124 after three tries", () => {
    const r = run(`${COUNT}setInterval(()=>{},1000)`, ...FAST);
    assert.equal(r.status, 124);
    assert.equal(r.tries, 3);
  });

  test("a process that ignores SIGTERM, and its child, are killed before the next try", () => {
    const pidFile = join(root, "child.pid");
    const code =
      `${COUNT}process.on("SIGTERM",()=>{});` +
      `if(n===1){const k=require("child_process").spawn(process.execPath,["-e","process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"],{stdio:"ignore"});` +
      `require("fs").writeFileSync(${JSON.stringify(pidFile)},String(k.pid));setInterval(()=>{},1000)}`;
    const r = run(code, ...FAST);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /SIGKILL/);
    const pid = Number(readFileSync(pidFile, "utf8"));
    assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  });

  test("the number of tries and a missing command are checked", () => {
    const one = run(`${COUNT}process.exit(1)`, "--tries", "1", ...FAST);
    assert.equal(one.tries, 1);
    const usage = spawnSync(process.execPath, [SCRIPT, "--tries", "3"], { encoding: "utf8" });
    assert.equal(usage.status, 2);
  });
});

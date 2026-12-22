// Regression tests for scripts/check-e2e-parts.mjs.
// Run: node --test scripts/tests/check-e2e-parts.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../check-e2e-parts.mjs", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "check-e2e-parts-"));
after(() => rmSync(root, { recursive: true, force: true }));
let runs = 0;

/** A Playwright JSON report: `tests` maps "project/title" to its result statuses. */
function report(tests) {
  const specs = Object.entries(tests).map(([key, statuses]) => {
    const [projectName, title] = key.split("/");
    return {
      title,
      line: 7,
      tests: [{ projectName, results: statuses.map((status) => ({ status })) }],
    };
  });
  // The first spec sits in the file, the others in a describe block of it.
  return {
    suites: [
      {
        title: "a.spec.ts",
        file: "a.spec.ts",
        specs: specs.slice(0, 1),
        suites: [{ title: "group", file: "a.spec.ts", specs: specs.slice(1) }],
      },
    ],
  };
}

const LISTED = { "setup/seed": [], "chromium/one": [], "chromium/two": [], "matrix/three": [] };

/** Runs the checker on a list and the parts' reports. */
function check(parts, listed = LISTED) {
  const directory = join(root, String((runs += 1)));
  mkdirSync(join(directory, "parts"), { recursive: true });
  writeFileSync(join(directory, "list.json"), JSON.stringify(report(listed)));
  for (const [name, tests] of Object.entries(parts)) {
    writeFileSync(join(directory, "parts", `${name}.json`), JSON.stringify(report(tests)));
  }
  const result = spawnSync(
    process.execPath,
    [SCRIPT, join(directory, "list.json"), join(directory, "parts")],
    { encoding: "utf8" },
  );
  return { status: result.status, output: result.stdout + result.stderr };
}

const PART_1 = { "setup/seed": ["passed"], "chromium/one": ["passed"] };
const PART_2 = { "setup/seed": ["passed"], "chromium/two": ["failed", "passed"] };
const PART_3 = { "setup/seed": ["passed"], "matrix/three": ["passed"] };

test("passes when every listed test ran in exactly one part; setup may run in each, a retry counts once", () => {
  const { status, output } = check({ 1: PART_1, 2: PART_2, matrix: PART_3 });
  assert.equal(status, 0, output);
  assert.match(output, /4 listed, 4 ran/);
});

test("fails and names the test when no part ran it", () => {
  const { status, output } = check({ 1: PART_1, matrix: PART_3 });
  assert.equal(status, 1);
  assert.match(output, /not run: \[chromium\] a\.spec\.ts:7 › group › two/);
});

test("a skipped or resultless test did not run", () => {
  for (const statuses of [["skipped"], []]) {
    const { status, output } = check({
      1: PART_1,
      2: { ...PART_2, "chromium/two": statuses },
      matrix: PART_3,
    });
    assert.equal(status, 1);
    assert.match(output, /not run: .*two/);
  }
});

test("fails when a test other than setup ran in two parts", () => {
  const { status, output } = check({
    1: PART_1,
    2: { ...PART_2, "chromium/one": ["passed"] },
    matrix: PART_3,
  });
  assert.equal(status, 1);
  assert.match(output, /run by 2 parts: .*one/);
});

test("fails when a part did not run setup, even though the other parts did", () => {
  for (const setup of [{}, { "setup/seed": ["skipped"] }]) {
    const { status, output } = check({
      1: PART_1,
      2: { ...setup, "chromium/two": ["passed"] },
      matrix: PART_3,
    });
    assert.equal(status, 1);
    assert.match(output, /setup not run by 2\.json: \[setup\] .*seed/);
  }
});

test("fails when a part ran a test that is not on the list", () => {
  const { status, output } = check({
    1: PART_1,
    2: PART_2,
    matrix: { ...PART_3, "matrix/extra": ["passed"] },
  });
  assert.equal(status, 1);
  assert.match(output, /not on the list: .*extra/);
});

test("fails on an empty list, no part report, or a wrong call", () => {
  assert.equal(check({ 1: {} }, {}).status, 1);
  assert.equal(check({}).status, 1);
  assert.notEqual(spawnSync(process.execPath, [SCRIPT], { encoding: "utf8" }).status, 0);
});

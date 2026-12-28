// Regression tests for scripts/e2e-test-parts.mjs.
// Run: node --test scripts/tests/e2e-test-parts.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../e2e-test-parts.mjs", import.meta.url));
const WEIGHTS = fileURLToPath(new URL("../../e2e/part-weights.json", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "e2e-test-parts-"));
after(() => rmSync(root, { recursive: true, force: true }));

function run(...args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
}

/** Writes a Playwright JSON report: one test in a describe block per `[file, project, durations]`. */
function report(path, tests) {
  const suites = tests.map(([file, projectName, durations = []]) => {
    const results = durations.map((duration) => ({ duration }));
    const specs = [{ file, tests: [{ projectName, results }] }];
    return { title: file, file, specs: [], suites: [{ title: "group", file, specs }] };
  });
  writeFileSync(path, JSON.stringify({ suites }));
}

describe("select", () => {
  const weighed = Object.keys(JSON.parse(readFileSync(WEIGHTS, "utf8")).files);
  const gone = weighed[0];
  const files = [...weighed.filter((file) => file !== gone), "a/new.spec.ts"];
  const listPath = join(root, "list.json");
  report(listPath, [
    ["account/seeder.setup.ts", "setup"],
    ...files.map((file) => [file, "chromium"]),
    ...files.map((file) => [file, "chromium"]),
    ["admin/last.spec.ts", "matrix-corrupt"],
  ]);

  function select(project, part, parts) {
    const out = join(root, `${project}-${part}.txt`);
    const { status, stderr } = run("select", project, String(part), String(parts), listPath, out);
    assert.equal(status, 0, stderr);
    return readFileSync(out, "utf8").trimEnd().split("\n");
  }

  test("puts every file of the project in one part, a new file included and a gone one not", () => {
    const parts = [1, 2, 3, 4, 5, 6].map((part) => select("chromium", part, 6));
    assert.deepEqual(parts.flat().sort(), [...files].sort());
  });

  test("one part of one has every file of its project and no other project's", () => {
    assert.deepEqual(select("matrix-corrupt", 1, 1), ["admin/last.spec.ts"]);
  });

  test("fails instead of writing an empty list, with which Playwright runs every test", () => {
    const out = join(root, "none.txt");
    for (const [project, part, parts, message] of [
      ["matrix-corrupt", "2", "2", /has no spec file/],
      ["renamed", "1", "1", /has no spec file/],
      ["chromium", "7", "6", /there is no part/],
      ["chromium", "matrix", "6", /there is no part/],
    ]) {
      const { status, stderr } = run("select", project, part, parts, listPath, out);
      assert.equal(status, 1, project);
      assert.match(stderr, message);
    }
    assert.throws(() => readFileSync(out));
  });
});

describe("weigh", () => {
  const directory = join(root, "ran");
  mkdirSync(join(directory, "e2e-ran-1"), { recursive: true });
  mkdirSync(join(directory, "e2e-ran-2"));
  report(join(directory, "e2e-ran-1", "e2e-ran-1.json"), [
    ["b.spec.ts", "chromium", [4000, 6000]],
    ["seeder.setup.ts", "setup", [9000]],
  ]);
  report(join(directory, "e2e-ran-2", "e2e-ran-2.json"), [
    ["a.spec.ts", "chromium", [100]],
    ["a.spec.ts", "chromium", [1900]],
  ]);

  test("adds up each file over the reports, retries included; a new file counts as the average", () => {
    const { status, stdout, stderr } = run("weigh", "chromium", directory);
    assert.equal(status, 0, stderr);
    assert.deepEqual(JSON.parse(stdout), {
      others: 6,
      files: { "a.spec.ts": 2, "b.spec.ts": 10 },
    });
  });

  test("fails when no report has a test of the project", () => {
    const { status, stderr } = run("weigh", "renamed", directory);
    assert.equal(status, 1);
    assert.match(stderr, /no test of renamed/);
  });
});

test("an unknown command or a missing argument prints the usage", () => {
  for (const args of [[], ["select", "chromium", "1"], ["check"]]) {
    const { status, stderr } = run(...args);
    assert.equal(status, 2);
    assert.match(stderr, /^usage:/);
  }
});

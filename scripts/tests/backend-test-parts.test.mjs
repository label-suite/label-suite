// Regression tests for scripts/backend-test-parts.mjs.
// Run: node --test scripts/tests/backend-test-parts.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { collectedTests, junitId, partProblems, split, weigh } from "../backend-test-parts.mjs";

const SCRIPT = fileURLToPath(new URL("../backend-test-parts.mjs", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "backend-test-parts-"));
after(() => rmSync(root, { recursive: true, force: true }));
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });

describe("split", () => {
  const FILES = ["tests/a.py", "tests/b.py", "tests/c.py", "tests/d.py", "tests/e.py"];
  const WEIGHTS = { others: 10, files: { "tests/c.py": 30, "tests/gone.py": 500 } };

  test("gives the heaviest file first, each to the lightest part", () => {
    assert.deepEqual(split(FILES, WEIGHTS, 2), [
      ["tests/c.py", "tests/e.py"],
      ["tests/a.py", "tests/b.py", "tests/d.py"],
    ]);
  });

  test("does not depend on the order the files are read in", () => {
    assert.deepEqual(split([...FILES].reverse(), WEIGHTS, 3), split(FILES, WEIGHTS, 3));
  });

  test("puts every file, listed or new, in exactly one part, and no file that is gone", () => {
    const files = [...FILES, "tests/new.py"];
    assert.deepEqual(split(files, WEIGHTS, 3).flat().sort(), files);
  });
});

describe("select", () => {
  test("the four parts hold every backend test file once", () => {
    const parts = [1, 2, 3, 4].map((part) => {
      const out = join(root, `part-${part}.txt`);
      const result = run("select", String(part), "4", out);
      assert.equal(result.status, 0, result.stderr);
      return readFileSync(out, "utf8").trimEnd().split("\n");
    });
    const files = parts.flat();
    assert.equal(new Set(files).size, files.length);
    for (const file of files) assert.match(file, /^tests\/(.*\/)?test_[^/]*\.py$/);
    const tracked = spawnSync("git", ["ls-files", "backend/tests/**test_*.py"], {
      cwd: fileURLToPath(new URL("../../", import.meta.url)),
      encoding: "utf8",
    });
    for (const file of tracked.stdout.trimEnd().split("\n"))
      assert.ok(files.includes(file.replace("backend/", "")), file);
  });

  test("a part that does not exist fails and writes nothing", () => {
    for (const part of ["0", "5", "x", ""]) {
      const result = run("select", part, "4", join(root, "none.txt"));
      assert.equal(result.status, 1, part);
      assert.match(result.stderr, /there is no part/);
    }
    assert.throws(() => readFileSync(join(root, "none.txt")));
  });
});

test("junitId follows pytest's class names, parameters with separators included", () => {
  assert.equal(junitId("tests/unit/test_a.py::test_x"), "tests.unit.test_a::test_x");
  assert.equal(junitId("tests/test_a.py::TestB::test_x"), "tests.test_a.TestB::test_x");
  assert.equal(junitId("tests/test_a.py::test_x[a::b/c.py]"), "tests.test_a::test_x[a::b/c.py]");
});

const COLLECTED = `tests/test_a.py::test_one
tests/test_a.py::test_two[x<y]
tests/test_b.py::test_three

=== warnings summary ===
tests/test_b.py::not_a_test
3/5 tests collected (2 deselected) in 0.10s
`;

describe("collectedTests", () => {
  test("reads the node ids up to the summary", () => {
    assert.deepEqual(collectedTests(COLLECTED), [
      "tests.test_a::test_one",
      "tests.test_a::test_two[x<y]",
      "tests.test_b::test_three",
    ]);
  });

  test("a list that is empty, cut short or without pytest's count fails", () => {
    for (const output of ["", "\nno tests collected\n", COLLECTED.replace("3/5", "4/5"), "a::b\n"])
      assert.throws(() => collectedTests(output), /tests, pytest collected/);
  });
});

test("partProblems names a test that is lost, ran twice or was never collected", () => {
  assert.deepEqual(partProblems(["a", "b"], [["a"], ["b"]]), []);
  assert.deepEqual(partProblems(["a", "b"], [["a"]]), ["not run: b"]);
  assert.deepEqual(partProblems(["a"], [["a"], ["a"]]), ["run 2 times: a"]);
  assert.deepEqual(partProblems(["a"], [["a", "c"]]), ["not collected: c"]);
  assert.deepEqual(partProblems(["a"], []), ["not run: a"]);
});

/** A pytest JUnit report; `cases` are `[classname, name, seconds]`, the name already escaped. */
const report = (cases, declared = cases.length) =>
  `<?xml version="1.0"?><testsuites><testsuite name="pytest" skipped="0" tests="${declared}">${cases
    .map(([c, n, t]) => `<testcase classname="${c}" name="${n}" time="${t}" />`)
    .join("")}</testsuite></testsuites>`;

const PART_1 = report([
  ["tests.test_a", "test_one", 1],
  ["tests.test_a", "test_two[x&lt;y]", 2],
]);
const PART_2 = report([["tests.test_b", "test_three", 3]]);

describe("check", () => {
  let runs = 0;
  /** Runs the check on the reports as CI downloads them: one directory per part. */
  function check(...reports) {
    const directory = join(root, `check-${(runs += 1)}`);
    mkdirSync(join(directory, "parts"), { recursive: true });
    writeFileSync(join(directory, "collected.txt"), COLLECTED);
    reports.forEach((xml, index) => {
      mkdirSync(join(directory, "parts", `junit-${index + 1}`));
      writeFileSync(join(directory, "parts", `junit-${index + 1}`, "junit.xml"), xml);
    });
    const result = run("check", join(directory, "collected.txt"), join(directory, "parts"));
    return { status: result.status, output: result.stdout + result.stderr };
  }

  test("passes when the parts together ran every test, and prints each part's count", () => {
    const { status, output } = check(PART_1, PART_2);
    assert.equal(status, 0, output);
    assert.match(output, /junit-1\/junit\.xml: 2 tests, 3 s/);
    assert.match(output, /Collected: 3/);
  });

  test("fails when the report of a part is missing", () => {
    const { status, output } = check(PART_1);
    assert.equal(status, 1);
    assert.match(output, /::error::not run: tests\.test_b::test_three/);
  });

  test("fails when there is no report at all", () => {
    assert.equal(check().status, 1);
  });

  test("fails when two parts ran the same test", () => {
    const { status, output } = check(PART_1, PART_2, PART_2);
    assert.equal(status, 1);
    assert.match(output, /run 2 times: tests\.test_b::test_three/);
  });

  test("fails on a report cut short", () => {
    const { status, output } = check(PART_1, report([["tests.test_b", "test_three", 3]], 2));
    assert.equal(status, 1);
    assert.match(output, /declares 2 tests but lists 1/);
  });
});

test("weigh lists the files far above the average and one weight for the rest", () => {
  const files = ["a", "b", "c", "d", "e"].map((name) => `tests/test_${name}.py`);
  const cases = [
    { id: "tests.test_a.TestX::test_1", seconds: 60 },
    { id: "tests.test_a::test_2[1.5]", seconds: 40.4 },
    { id: "tests.test_b::test_1", seconds: 4 },
    { id: "tests.test_c::test_1", seconds: 8 },
    { id: "tests.test_gone::test_1", seconds: 900 },
  ];
  assert.deepEqual(weigh(files, cases), { others: 3, files: { "tests/test_a.py": 100 } });
});

test("an unknown command or a missing argument prints the usage", () => {
  for (const args of [[], ["select", "1"], ["check", "x"], ["other"]]) {
    const { status, stderr } = run(...args);
    assert.equal(status, 2);
    assert.match(stderr, /^usage: /);
  }
});

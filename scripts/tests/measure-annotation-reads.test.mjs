// Regression tests for the judgement of scripts/measure-annotation-reads.mjs.
// Run: node --test scripts/tests/measure-annotation-reads.test.mjs
//
// The measuring itself needs Docker and an idle machine, so it is run by hand. Here made-up
// numbers show that the limits of annotation-list-shell design D6 are enforced for every read,
// and that a read which was never measured is a failure and not a pass.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { CASES, LIMITS, ROUNDS, judge, report } from "../measure-annotation-reads.mjs";

const SCRIPT = fileURLToPath(new URL("../measure-annotation-reads.mjs", import.meta.url));

/** Measurements that keep every limit; `change` may break one. */
function problems(tier, change) {
  const measured = Object.fromEntries(
    Object.entries(CASES).map(([name, reads]) => [
      name,
      Array.from({ length: ROUNDS[tier] }).flatMap(() =>
        reads.map((read) => ({ name: read.name, status: 200, seconds: 1, total: read.total })),
      ),
    ]),
  );
  change?.(measured);
  return judge(tier, measured);
}

describe("judge", () => {
  test("the limits are the ones of design D6", () => {
    assert.deepEqual(LIMITS, { lite: 10, production: 5 });
  });

  test("every read within the limit passes on both tiers", () => {
    assert.deepEqual(problems("lite"), []);
    assert.deepEqual(problems("production"), []);
  });

  test("a read over the limit of its tier is named", () => {
    const slow = (measured) => (measured.trial[0].seconds = 5.01);

    assert.deepEqual(problems("production", slow), [
      "trial, first list of a new process: 5.01 s, limit 5 s",
    ]);
    assert.deepEqual(problems("lite", slow), []);
    assert.deepEqual(
      problems("lite", (measured) => (measured.tasks[1].seconds = 10.5)),
      ["tasks, limit 100: 10.50 s, limit 10 s"],
    );
  });

  test("PostgreSQL is judged without statistics and with them", () => {
    assert.equal(ROUNDS.production, 2);
    const reads = CASES.tasks.length;

    assert.deepEqual(
      problems("production", (measured) => (measured.tasks[0].seconds = 60)),
      ["tasks, limit 20: 60.00 s, limit 5 s"],
    );
    assert.deepEqual(
      problems("production", (measured) => measured.tasks.splice(reads, 1)),
      ["tasks, limit 20: measured 1 of 2 times"],
    );
  });

  test("the limit itself still passes", () => {
    assert.deepEqual(
      problems("production", (measured) => (measured.official[1].seconds = 5)),
      [],
    );
  });

  test("a number that is missing is a failure", () => {
    assert.deepEqual(
      problems("lite", (measured) => measured.official.splice(1, 1)),
      ["official, card: measured 0 of 1 times"],
    );
    assert.deepEqual(
      problems("lite", (measured) => (measured.tasks[0].seconds = NaN)),
      ["tasks, limit 20: not measured"],
    );
    assert.equal(problems("lite", (measured) => delete measured.trial).length, CASES.trial.length);
  });

  test("an answer that is refused or about other data is a failure", () => {
    assert.deepEqual(
      problems("lite", (measured) => (measured.trial[1].status = 500)),
      ["trial, card: answered 500"],
    );
    assert.deepEqual(
      problems("lite", (measured) => (measured.tasks[0].total = 1)),
      ["tasks, limit 20: 1 rows, expected 100"],
    );
  });

  test("a broken limit ends with 1", () => {
    const slow = problems("production", (measured) => (measured.official[0].seconds = 6));

    assert.equal(report(slow, ["official"]), 1);
    assert.equal(report([], ["official"]), 0);
  });

  test("only the chosen cases have to be measured", () => {
    const read = CASES.tasks.map(({ name, total }) => ({ name, total, status: 200, seconds: 1 }));

    assert.deepEqual(judge("lite", { tasks: read }, ["tasks"]), []);
  });
});

describe("the cases", () => {
  test("each amount of data is one the loader knows", () => {
    const loader = readFileSync(
      new URL("../../backend/tests/support/annotation_volume.py", import.meta.url),
      "utf8",
    );
    for (const name of Object.keys(CASES))
      assert.match(loader, new RegExp(`^    "${name}": Case`, "m"));
  });

  test("both ends of the list are read, with and without a filter", () => {
    const urls = CASES.trial.map(({ url }) => url(["T"]));

    for (const end of ["offset=0", "offset=199900", "offset=0&status=saved"])
      assert.ok(
        urls.some((url) => url.endsWith(`limit=100&${end}`)),
        end,
      );
    assert.ok(
      urls.includes("/api/v1/tasks/T/acting-roles/annotator/annotation-task?runType=dry_run"),
    );
  });
});

test("wrong arguments end with 2 and start nothing", () => {
  for (const args of [
    [],
    ["--compose", "other.yml"],
    ["--compose", "docker-compose.yml", "--only", "all"],
    ["--compose", "docker-compose.yml", "--port", "x"],
  ]) {
    const run = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
    assert.equal(run.status, 2, args.join(" "));
    assert.match(run.stderr, /usage:/);
  }
});

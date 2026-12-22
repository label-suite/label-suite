// Regression tests for the judgement of scripts/measure-dataset-import.mjs.
// Run: node --test scripts/tests/measure-dataset-import.test.mjs
//
// The measuring itself needs Docker and most of an hour, so it is run by hand. Here made-up
// numbers show that every limit of dataset-import design D9 is enforced, that a number which
// was never measured is a failure and not a pass, and that a limit names what broke it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CASES,
  CONCURRENT_MB,
  LIMITS,
  judge,
  mostAtOnce,
  recordsDataset,
  slowestStep,
} from "../measure-dataset-import.mjs";

const SCRIPT = fileURLToPath(new URL("../measure-dataset-import.mjs", import.meta.url));

const send = (over = {}) => ({
  status: 201,
  read: 11,
  store: 3,
  hold: 13,
  write: 12.9,
  backend: 38,
  total: 40,
  ...over,
});

/** Measurements of one tier that keep every limit. */
function good() {
  return {
    records370: {
      sends: [send()],
      memoryMb: 150,
      polls: [
        { what: "task list", status: 200, seconds: 0.1 },
        { what: "health check", status: 200, seconds: 0.1 },
      ],
    },
    columns1000: { sends: [send({ read: 33 })], memoryMb: 150 },
    nonObjects: {
      sends: [
        send({
          status: 400,
          code: "too_few_records",
          read: 180,
          store: null,
          hold: null,
          write: null,
          backend: 189,
          total: 190,
        }),
      ],
      memoryMb: 150,
    },
    records50: { sends: [send({ read: 4, hold: 6 })], memoryMb: 150, triggers: { on: 6, off: 5 } },
    concurrent: {
      sends: [send(), send(), send()],
      memoryMb: 180,
      readsAtOnce: 2,
      polls: [{ what: "health check", status: 200, seconds: 0.1 }],
    },
  };
}

function problems(tier, change) {
  const measured = good();
  change?.(measured);
  return judge(tier, measured);
}

describe("judge", () => {
  test("the limits are the ones of design D9", () => {
    assert.deepEqual(LIMITS, {
      read: { records370: 30, columns1000: 90, nonObjects: 250 },
      hold: { lite: 50, production: 60 },
      triggers: { lite: 3, production: 10 },
      request: 150,
      response: 300,
      memoryMb: 200,
      readsAtOnce: 2,
    });
  });

  test("numbers within every limit are no problem, in both tiers", () => {
    assert.deepEqual(problems("lite"), []);
    assert.deepEqual(problems("production"), []);
  });

  test("a number equal to its limit is no problem", () => {
    const atLimit = (m) => {
      Object.assign(m.records370.sends[0], { read: 30, hold: 50, total: 150 });
      m.records370.memoryMb = 200;
      m.records50.triggers = { on: 8, off: 5 };
    };
    assert.deepEqual(problems("lite", atLimit), []);
  });

  for (const [what, tier, change, wanted] of [
    ["reading 370 MB", "lite", (m) => (m.records370.sends[0].read = 30.1), /records370: reading/],
    ["1,000 columns", "lite", (m) => (m.columns1000.sends[0].read = 90.1), /columns1000: reading/],
    ["no objects", "lite", (m) => (m.nonObjects.sends[0].read = 250.1), /nonObjects: reading/],
    ["the Lite write", "lite", (m) => (m.records370.sends[0].hold = 50.1), /records370: writing/],
    [
      "the PostgreSQL write",
      "production",
      (m) => (m.columns1000.sends[0].hold = 60.1),
      /columns1000: writing/,
    ],
    [
      "the Lite triggers",
      "lite",
      (m) => (m.records50.triggers = { on: 8.1, off: 5 }),
      /triggers: 3\.1 s/,
    ],
    [
      "the PostgreSQL triggers",
      "production",
      (m) => (m.records50.triggers = { on: 20.1, off: 10 }),
      /triggers: 10\.1 s/,
    ],
    ["a request", "lite", (m) => (m.records370.sends[0].total = 150.1), /records370: the request/],
    ["memory", "lite", (m) => (m.records370.memoryMb = 200.1), /records370: memory/],
    [
      "a queued request",
      "lite",
      (m) => (m.concurrent.sends[2].total = 300.1),
      /concurrent: the request/,
    ],
    ["three reads at once", "lite", (m) => (m.concurrent.readsAtOnce = 3), /concurrent: 3 imports/],
  ]) {
    test(`${what} over its limit is one problem that names the case`, () => {
      const found = problems(tier, change);
      assert.equal(found.length, 1, found.join("\n"));
      assert.match(found[0], wanted);
    });
  }

  test("the 50 s of the Lite write do not bind PostgreSQL", () => {
    assert.deepEqual(
      problems("production", (m) => (m.records370.sends[0].hold = 55)),
      [],
    );
  });

  test("three imports at once may take the memory of the two that are read at the same time", () => {
    const limit = LIMITS.memoryMb * LIMITS.readsAtOnce;
    assert.equal(limit, 400);
    assert.deepEqual(
      problems("lite", (m) => (m.concurrent.memoryMb = limit)),
      [],
    );
    const found = problems("lite", (m) => (m.concurrent.memoryMb = limit + 0.1));
    assert.deepEqual(found, ["concurrent: memory 400.1 MB, limit 400 MB"]);
  });

  test("three queued requests may each take longer than one alone", () => {
    assert.deepEqual(
      problems("lite", (m) => (m.concurrent.sends[2].total = 200)),
      [],
    );
  });

  test("another status than expected is a problem", () => {
    assert.match(problems("lite", (m) => (m.concurrent.sends[1].status = 500))[0], /answered 500/);
    // Accepting a file without one record would mean that it was not read as one.
    assert.match(problems("lite", (m) => (m.nonObjects.sends[0].status = 201))[0], /answered 201/);
    // Refused for another reason, it may never have been read to its end.
    const other = problems("lite", (m) => (m.nonObjects.sends[0].code = "file_too_large"));
    assert.match(other[0], /refused with file_too_large, expected too_few_records/);
  });

  test("a poll that is not 200 is a problem that says which, how often and how slow", () => {
    const found = problems("lite", (m) =>
      m.records370.polls.push(
        { what: "health check", status: 503, seconds: 5 },
        { what: "health check", status: 503, seconds: 5.2 },
      ),
    );
    assert.equal(found.length, 1);
    assert.match(found[0], /records370: health check answered 503 2 of 3 times.*5\.2 s/);
  });

  test("the health check has to answer during three creations too, the task list is not read", () => {
    // Spec dataset-ingestion, the scenario of three simultaneous imports.
    const failed = [{ what: "health check", status: 503, seconds: 5 }];
    assert.match(problems("lite", (m) => (m.concurrent.polls = failed))[0], /concurrent: health/);
    assert.equal(problems("lite", (m) => (m.concurrent.polls = [])).length, 1);
  });

  test("the whole request is judged, the upload included, and not the time in the backend", () => {
    const upload = (m) => Object.assign(m.records370.sends[0], { backend: 100, total: 151 });
    assert.match(problems("lite", upload)[0], /the request 151\.0 s, limit 150 s/);
    const missing = problems("lite", (m) => delete m.records370.sends[0].total);
    assert.match(missing[0], /the request not measured/);
  });

  test("reads whose start or end is missing are not measured, never none at once", () => {
    for (const span of [undefined, null, [null, null], [0, null], [NaN, NaN]]) {
      const readsAtOnce = mostAtOnce([[0, 10], [1, 11], span]);
      const found = problems("lite", (m) => (m.concurrent.readsAtOnce = readsAtOnce));
      assert.deepEqual(found, ["concurrent: reads at once not measured"], JSON.stringify(span));
    }
  });

  test("a missing number, case or poll is a problem, never a pass", () => {
    assert.match(problems("lite", (m) => (m.records370.sends[0].read = null))[0], /not measured/);
    assert.match(problems("lite", (m) => (m.records370.sends[0].hold = NaN))[0], /not measured/);
    assert.match(problems("lite", (m) => (m.records370.memoryMb = undefined))[0], /not measured/);
    assert.match(problems("lite", (m) => delete m.columns1000)[0], /columns1000: not measured/);
    assert.match(problems("lite", (m) => delete m.records50.triggers)[0], /not measured/);
    assert.match(problems("lite", (m) => (m.concurrent.sends.length = 2))[0], /2 of 3/);
    assert.equal(problems("lite", (m) => (m.records370.polls = [])).length, 2);
  });

  test("with a selection only the chosen cases are judged", () => {
    const { nonObjects } = good();
    assert.deepEqual(judge("lite", { nonObjects }, ["nonObjects"]), []);
    assert.equal(judge("lite", { nonObjects }, ["nonObjects", "columns1000"]).length, 1);
    assert.deepEqual(CASES, Object.keys(good()));
  });
});

test("mostAtOnce counts overlapping reads; one that starts when another ends does not overlap", () => {
  assert.equal(
    mostAtOnce([
      [0, 10],
      [1, 11],
      [10, 20],
    ]),
    2,
  );
  assert.equal(
    mostAtOnce([
      [0, 10],
      [1, 11],
      [9, 20],
    ]),
    3,
  );
});

test("slowestStep names the longest measured step", () => {
  assert.equal(slowestStep(send()), "write 13.0 s");
  assert.equal(slowestStep(send({ read: 40 })), "read 40.0 s");
  assert.equal(slowestStep(send({ store: null, hold: null })), "read 11.0 s");
});

test("an unknown compose file or case is a usage error before anything starts", () => {
  for (const args of [
    [],
    ["--compose", "docker-compose.other.yml"],
    ["--compose", "docker-compose.yml", "--only", "nothing"],
    ["--compose", "docker-compose.yml", "--concurrent-mb", "0"],
    ["--compose", "docker-compose.yml", "--concurrent-mb", "371"],
    ["--compose", "docker-compose.yml", "--concurrent-mb", "some"],
  ]) {
    const result = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stderr, /usage/);
  }
});

test("the stopwatch starts at the first part of a request, not at every one", () => {
  const app = readFileSync(
    new URL("../measure-dataset-import/timed_app.py", import.meta.url),
    "utf8",
  );
  assert.match(app, /if message\["type"\] == "http\.request" and "received" not in marks:/);
});

test("a second stop signal does not kill the script while it takes its stack down", () => {
  // With `once` the handler is gone after the first signal, and the second one leaves the stack up.
  const source = readFileSync(SCRIPT, "utf8");
  for (const signal of ["SIGINT", "SIGTERM"])
    assert.ok(source.includes(`process.on("${signal}", interrupted)`), signal);
});

test("the simultaneous files are full size unless told otherwise; smaller ones have fewer records", () => {
  assert.equal(CONCURRENT_MB, 370);
  assert.equal(recordsDataset(CONCURRENT_MB).records, 200_000);
  const small = recordsDataset(2);
  const files = small.files.map((chunks) => [...chunks()].join(""));
  const records = files.flatMap((file) => JSON.parse(file));
  assert.equal(records.length, small.records);
  assert.equal(new Set(records.map(({ id }) => id)).size, small.records);
  const bytes = files.reduce((sum, file) => sum + Buffer.byteLength(file), 0);
  assert.ok(Math.abs(bytes / (2 * 1024 * 1024) - 1) < 0.05, `${bytes} bytes`);
});

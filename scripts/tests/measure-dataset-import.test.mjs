// Regression tests for the judgement of scripts/measure-dataset-import.mjs.
// Run: node --test scripts/tests/measure-dataset-import.test.mjs
//
// The measuring itself needs Docker and most of an hour, so it is run by hand. Here made-up
// numbers show that every limit of dataset-import design D9 and of dataset-classify tasks 4.8 and
// 12.2 is enforced, that a number which was never measured is a failure and not a pass, and that a limit
// names what broke it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CASES,
  CONCURRENT_MB,
  EDITED,
  LIMITS,
  editedDataset,
  judge,
  knownLimits,
  mostAtOnce,
  recordsDataset,
  slowestStep,
  triplesDataset,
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
    triples: { sends: [send({ read: 32, hold: 2 })], memoryMb: 150 },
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
    append: {
      sends: [send({ status: 200, read: 0.1, hold: 30 })],
      memoryMb: 150,
      polls: [
        { what: "task list", status: 200, seconds: 0.1 },
        { what: "health check", status: 200, seconds: 0.1 },
      ],
    },
    editingRead: { reads: [{ status: 200, seconds: 9 }], memoryMb: 150 },
    editingSave: { reads: [{ status: 200, seconds: 10 }], memoryMb: 150 },
    readDuringImports: {
      reads: [
        { status: 200, seconds: 12 },
        { status: 200, seconds: 25 },
      ],
      sends: [send(), send()],
      memoryMb: 300,
      readsAtOnce: 2,
      leftover: { tasks: 0, versions: 0, files: 0 },
    },
    createAndChange: {
      sends: [send({ what: "change", status: 200, hold: 20 }), send({ what: "creation" })],
      memoryMb: 300,
      workedOnAtOnce: 2,
      polls: [
        { what: "task list", status: 200, seconds: 0.1 },
        { what: "health check", status: 200, seconds: 0.1 },
      ],
    },
    removal: {
      result: "deleted",
      hold: 13,
      total: 14,
      before: { items: 200_000, texts: 200_000, runItems: 100_000 },
      after: { state: "content_deleted", items: 0, texts: 0 },
      polls: [
        { what: "task list", status: 200, seconds: 0.1 },
        { what: "health check", status: 200, seconds: 0.1 },
      ],
    },
  };
}

function problems(tier, change) {
  const measured = good();
  change?.(measured);
  return judge(tier, measured);
}

describe("judge", () => {
  test("the limits are the ones of design D9, the memory that of annotation-answering D8", () => {
    assert.deepEqual(LIMITS, {
      read: { records370: 30, columns1000: 90, triples: 90, nonObjects: 250 },
      hold: { lite: 50, production: 60 },
      triggers: { lite: 3, production: 10 },
      request: 150,
      response: 300,
      memoryMb: 256,
      memoryMbAtOnce: 400,
      readsAtOnce: 2,
      removal: { records: 200_000, runItems: 100_000 },
      editing: { editingRead: 15, editingSave: 15, readDuringImports: 30 },
    });
  });

  test("numbers within every limit are no problem, in both tiers", () => {
    assert.deepEqual(problems("lite"), []);
    assert.deepEqual(problems("production"), []);
  });

  test("a number equal to its limit is no problem", () => {
    const atLimit = (m) => {
      Object.assign(m.records370.sends[0], { read: 30, hold: 50, total: 150 });
      m.records370.memoryMb = 256;
      m.records50.triggers = { on: 8, off: 5 };
    };
    assert.deepEqual(problems("lite", atLimit), []);
  });

  for (const [what, tier, change, wanted] of [
    ["reading 370 MB", "lite", (m) => (m.records370.sends[0].read = 30.1), /records370: reading/],
    ["1,000 columns", "lite", (m) => (m.columns1000.sends[0].read = 90.1), /columns1000: reading/],
    ["triples", "lite", (m) => (m.triples.sends[0].read = 90.1), /triples: reading/],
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
    ["memory", "lite", (m) => (m.records370.memoryMb = 256.1), /records370: memory/],
    ["memory for triples", "lite", (m) => (m.triples.memoryMb = 256.1), /triples: memory/],
    [
      "a queued request",
      "lite",
      (m) => (m.concurrent.sends[2].total = 300.1),
      /concurrent: the request/,
    ],
    ["three reads at once", "lite", (m) => (m.concurrent.readsAtOnce = 3), /concurrent: 3 imports/],
    ["the Lite copy", "lite", (m) => (m.append.sends[0].hold = 50.1), /append: writing 50\.1 s/],
    [
      "the PostgreSQL copy",
      "production",
      (m) => (m.append.sends[0].hold = 60.1),
      /append: writing 60\.1 s, limit 60 s/,
    ],
    ["the whole change", "lite", (m) => (m.append.sends[0].total = 300.1), /append: the request/],
    [
      "reading to edit",
      "lite",
      (m) => (m.editingRead.reads[0].seconds = 15.1),
      /editingRead: 15\.1 s, limit 15 s/,
    ],
    [
      "saving a new input",
      "production",
      (m) => (m.editingSave.reads[0].seconds = 15.1),
      /editingSave: 15\.1 s, limit 15 s/,
    ],
    [
      "one read during two imports",
      "lite",
      (m) => (m.readDuringImports.reads[0].seconds = 30.1),
      /readDuringImports: 30\.1 s, limit 30 s/,
    ],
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

  test("three imports at once have a memory limit of their own", () => {
    const limit = LIMITS.memoryMbAtOnce;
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

  test("a change that copies may take longer than an import, up to the time of any answer", () => {
    assert.deepEqual(
      problems("lite", (m) => (m.append.sends[0].total = 299)),
      [],
    );
    assert.match(
      problems("lite", (m) => (m.append.sends[0].status = 409))[0],
      /append: answered 409/,
    );
    const poll = { what: "task list", status: 504, seconds: 60 };
    assert.match(
      problems("lite", (m) => m.append.polls.push(poll))[0],
      /append: task list answered/,
    );
  });

  test("a read while editing has to succeed, and two imports have to run beside it", () => {
    for (const name of ["editingRead", "editingSave", "readDuringImports"]) {
      const failed = problems("lite", (m) => m[name].reads.push({ status: 503, seconds: 1 }));
      assert.deepEqual(failed, [`${name}: answered 503, expected 200`]);
      assert.deepEqual(
        problems("lite", (m) => (m[name].reads = [])),
        [`${name}: not measured`],
      );
      assert.match(problems("lite", (m) => delete m[name].reads[0].seconds)[0], /not measured/);
    }
    const alone = problems("lite", (m) => (m.readDuringImports.readsAtOnce = 1));
    assert.deepEqual(alone, ["readDuringImports: 1 imports read at once, expected 2"]);
    const lost = problems("production", (m) => (m.readDuringImports.sends[1].status = 500));
    assert.match(lost[0], /readDuringImports: an import answered 500/);
  });

  test("a creation and a change at once both have to succeed within the limits, on both tiers", () => {
    const name = "createAndChange";
    for (const tier of ["lite", "production"]) {
      const limit = LIMITS.hold[tier];
      for (const [at, what, expected] of [
        [0, "change", 200],
        [1, "creation", 201],
      ]) {
        const said = (change) => problems(tier, (m) => Object.assign(m[name].sends[at], change));
        assert.deepEqual(said({ hold: limit, total: 300 }), []);
        assert.match(said({ hold: limit + 1 })[0], new RegExp(`${name}: the ${what}: writing`));
        assert.match(said({ total: 300.1 })[0], new RegExp(`${name}: the ${what}: the request`));
        assert.match(said({ hold: null })[0], /writing not measured/);
        assert.deepEqual(said({ status: 500, hold: null }), [
          `${name}: the ${what}: answered 500, expected ${expected}`,
        ]);
      }
      const measured = good();
      measured[name].sends[1].status = 500;
      assert.deepEqual(knownLimits(tier, measured), []);
      assert.deepEqual(
        problems(tier, (m) => m[name].sends.pop()),
        [`${name}: 1 of 2 requests measured`],
      );
      assert.deepEqual(
        problems(tier, (m) => (m[name].workedOnAtOnce = 1)),
        [`${name}: 1 requests in the back end at once, expected 2`],
      );
      assert.match(problems(tier, (m) => (m[name].workedOnAtOnce = NaN))[0], /NaN requests/);
      const poll = { what: "task list", status: 504, seconds: 60 };
      assert.match(problems(tier, (m) => m[name].polls.push(poll))[0], /task list answered 504/);
    }
  });

  test("the deletion of a version holds the lock no longer than an import may", () => {
    for (const tier of ["lite", "production"]) {
      const limit = LIMITS.hold[tier];
      const said = (change) => problems(tier, (m) => Object.assign(m.removal, change));
      assert.deepEqual(said({ hold: limit }), []);
      assert.deepEqual(said({ hold: limit + 0.1 }), [
        `removal: writing ${limit}.1 s, limit ${limit} s`,
      ]);
      assert.deepEqual(said({ hold: null }), ["removal: writing not measured"]);
      assert.match(said({ result: "failed" })[0], /was failed, expected deleted/);
      assert.match(said({ polls: [] })[0], /task list not measured/);
      const poll = { what: "task list", status: 504, seconds: 60 };
      assert.match(said({ polls: [...good().removal.polls, poll] })[0], /task list answered 504/);
    }
  });

  test("a deletion of too little, or one that left something, is a problem", () => {
    const said = (change) => problems("lite", (m) => change(m.removal));
    for (const what of ["items", "texts", "runItems"]) {
      assert.match(said((m) => (m.before[what] = 10))[0], new RegExp(`10 ${what} before it`));
      assert.equal(said((m) => delete m.before[what]).length, 1);
    }
    assert.match(said((m) => (m.after.texts = 1))[0], /0 items and 1 texts are left/);
    assert.match(said((m) => (m.after.items = 1))[0], /1 items and 0 texts are left/);
    assert.match(said((m) => (m.after.state = "sealed"))[0], /are left/);
    assert.equal(said((m) => delete m.after).length, 1);
  });

  // What was measured on 2026-12-23: SQLite has one writer, so the second import gave up.
  const refused = { status: 500, read: 16, store: 1.4, hold: null, write: null, total: 93.2 };
  const twoOnLite = (m) => {
    Object.assign(m.readDuringImports.sends[0], refused);
    Object.assign(m.readDuringImports.sends[1], { hold: 63.7, total: 94.6 });
  };

  test("on Lite, one of two very large imports may be refused: reported, no problem", () => {
    const measured = good();
    twoOnLite(measured);
    assert.deepEqual(judge("lite", measured), []);
    assert.deepEqual(knownLimits("lite", measured), [
      "readDuringImports: writing 63.7 s, limit 50 s",
      "readDuringImports: one of the two imports answered 500 after 93.2 s and left nothing",
    ]);
    assert.deepEqual(knownLimits("lite", good()), []);
  });

  for (const [what, tier, change, wanted] of [
    ["production", "production", twoOnLite, /an import answered 500/],
    ["both refused", "lite", (m) => (m.readDuringImports.sends[1].status = 500), /both imports/],
    ["another answer", "lite", (m) => (m.readDuringImports.sends[0].status = 504), /answered 504/],
    ["one import only", "lite", (m) => m.readDuringImports.sends.pop(), /1 of 2 requests/],
    ["a task left", "lite", (m) => (m.readDuringImports.leftover.tasks = 1), /left 1 tasks/],
    ["a version left", "lite", (m) => (m.readDuringImports.leftover.versions = 1), /1 versions/],
    ["files left", "lite", (m) => (m.readDuringImports.leftover.files = 2), /2 files/],
    ["nobody looked", "lite", (m) => delete m.readDuringImports.leftover, /left not measured/],
    ["no lock time", "lite", (m) => (m.readDuringImports.sends[1].hold = null), /writing not/],
    [
      "over 300 s",
      "lite",
      (m) => (m.readDuringImports.sends[0].total = 300.1),
      /the request 300.1/,
    ],
  ]) {
    test(`the known limit does not cover ${what}`, () => {
      const measured = good();
      twoOnLite(measured);
      change(measured);
      assert.match(judge(tier, measured).join("\n"), wanted);
    });
  }

  test("the lock time counts when an answer is a 500, and for both imports in production", () => {
    const slow = problems("production", (m) => (m.readDuringImports.sends[1].hold = 60.1));
    assert.deepEqual(slow, ["readDuringImports: writing 60.1 s, limit 60 s"]);
    for (const name of ["append", "records370"]) {
      const both = problems("lite", (m) =>
        Object.assign(m[name].sends[0], { status: 500, hold: 50.1 }),
      );
      assert.match(both.join("\n"), /answered 500/);
      assert.match(both.join("\n"), /writing 50\.1 s, limit 50 s/);
    }
    const measured = good();
    measured.append.sends[0].hold = 50.1;
    assert.deepEqual(knownLimits("lite", measured), []);
  });

  test("the memory limit of one import is not one of the editing of a draft", () => {
    const more = (m) => {
      for (const name of ["append", "createAndChange", ...Object.keys(LIMITS.editing)])
        m[name].memoryMb = 500;
    };
    assert.deepEqual(problems("lite", more), []);
    assert.equal(problems("lite", (m) => (m.records370.memoryMb = 256.1)).length, 1);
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
  assert.match(app, /"backendSpan": \[marks\.get\("received"\), marks\.get\("responded"\)\]/);
});

test("the stopwatch wraps the method that changes the files by the name it has", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const [, wrapped] = /replacements\.(\w+) = _timed_async/.exec(
    read("../measure-dataset-import/timed_app.py"),
  );
  const service = read("../../backend/app/modules/dataset/service/replacing.py");
  assert.ok(service.includes(`async def ${wrapped}(`), `${wrapped} is no method there`);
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

test("the triples are 200 MB of records that are each as large as one may be", () => {
  const { files, classification, input } = triplesDataset(200);
  assert.deepEqual(classification.public, ["text", "triples"]);
  assert.equal(input, "text");
  let [bytes, records] = [0, 0];
  for (const chunks of files) {
    const text = [...chunks()].join("");
    bytes += Buffer.byteLength(text);
    const rows = JSON.parse(text);
    records += rows.length;
    const size = Buffer.byteLength(JSON.stringify(rows[0]));
    assert.ok(size <= 1024 * 1024 && size > 1024 * 1024 * 0.99, `${size} bytes`);
    assert.ok(rows[0].triples.length > 30_000);
    assert.deepEqual(Object.keys(rows[0].triples[0]), ["e1", "rel", "e2"]);
  }
  assert.ok(Math.abs(bytes / (200 * 1024 * 1024) - 1) < 0.02, `${bytes} bytes`);
  assert.ok(records >= 198);
});

test("the edited dataset has room for exactly the records that are added", () => {
  const { base, added } = editedDataset(2);
  const rows = (dataset) => dataset.files.flatMap((chunks) => JSON.parse([...chunks()].join("")));
  const [before, after] = [rows(base), rows(added)];
  assert.equal(before.length, base.records);
  assert.equal(after.length, 10);
  assert.deepEqual(
    Object.keys(after[0]),
    Object.keys(before[0]),
    "the columns have to be the same",
  );
  assert.equal(new Set([...before, ...after].map(({ id }) => id)).size, before.length + 10);
  assert.equal(editedDataset(CONCURRENT_MB).base.records, 199_990);
  const { half } = editedDataset(2);
  const other = rows(half);
  assert.equal(other.length, half.records);
  assert.equal(other.length, before.length / 2, "it takes the place of one of the two files");
  assert.equal(new Set([...before, ...other].map(({ id }) => id)).size, before.length * 1.5);
  // The column that becomes the input has no role before and a value in every record.
  assert.ok(base.classification.public.includes(EDITED.unused));
  assert.notEqual(base.input, EDITED.unused);
  assert.ok(before.every((row) => row[EDITED.unused]));
});

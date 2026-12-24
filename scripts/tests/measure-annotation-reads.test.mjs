// Regression tests for the judgement of scripts/measure-annotation-reads.mjs.
// Run: node --test scripts/tests/measure-annotation-reads.test.mjs
//
// The measuring itself needs Docker and an idle machine, so it is run by hand. Here made-up
// numbers show that the limits of annotation-list-shell design D6, which annotation-workspace-open
// design D9 takes over for its three reads, are enforced for every read,
// and that a read which was never measured is a failure and not a pass.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CASES,
  LIMITS,
  NEXT_ITEM_LIMIT,
  STATES,
  judge,
  report,
  triplesOf,
} from "../measure-annotation-reads.mjs";

/** The amounts of data the loader knows, as Python writes them. */
const AMOUNTS = readFileSync(
  new URL("../../backend/tests/support/volume_cases.py", import.meta.url),
  "utf8",
);
const SCRIPT = fileURLToPath(new URL("../measure-annotation-reads.mjs", import.meta.url));

/** Measurements that keep every limit; `change` may break one. */
function problems(tier, change) {
  const measured = Object.fromEntries(
    Object.entries(CASES).map(([name, reads]) => [
      name,
      STATES[tier].flatMap((state) =>
        reads(state).map((read) => ({
          state,
          name: read.name,
          status: 200,
          seconds: 1,
          total: read.total,
          submitted: read.submitted,
          shown: read.shown,
          bytes: read.least ?? 1,
        })),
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
      "trial (new), first list of a new process: 5.01 s, limit 5 s",
    ]);
    assert.deepEqual(problems("lite", slow), []);
    assert.deepEqual(
      problems("lite", (measured) => (measured.tasks[1].seconds = 10.5)),
      ["tasks (worked), limit 100: 10.50 s, limit 10 s"],
    );
  });

  test("finding the next item has a limit of its own, each of its three times", () => {
    assert.equal(NEXT_ITEM_LIMIT, 2);
    const names = CASES.submit("worked").map(({ name }) => name);
    assert.equal(names.filter((name) => name.startsWith("next item")).length, 3);
    for (const tier of ["lite", "production"])
      assert.deepEqual(
        problems(tier, (measured) => (measured.submit.at(-3).seconds = 2.01)),
        ["submit (worked), next item, time 3: 2.01 s, limit 2 s"],
      );
    assert.deepEqual(
      problems("production", (measured) => {
        measured.submit.at(-2).seconds = 4;
        measured.submit.at(-1).seconds = 5.5;
      }),
      ["submit (worked), locks held, time 3: 5.50 s, limit 5 s"],
    );
    assert.deepEqual(
      problems("lite", (measured) => measured.submit.splice(0, 1)),
      ["submit (worked), next item, time 1: not measured"],
    );
  });

  test("PostgreSQL is judged right after publishing and after the work", () => {
    assert.deepEqual(STATES, { lite: ["worked"], production: ["new", "worked"] });
    const reads = CASES.tasks("new").length;

    assert.deepEqual(
      problems("production", (measured) => (measured.tasks[0].seconds = 60)),
      ["tasks (new), limit 20: 60.00 s, limit 5 s"],
    );
    assert.deepEqual(
      problems("production", (measured) => measured.tasks.splice(reads, 1)),
      ["tasks (worked), limit 20: not measured"],
    );
  });

  test("nobody has worked on a run that was just published", () => {
    const totals = Object.fromEntries(CASES.trial("new").map(({ name, total }) => [name, total]));

    assert.equal(totals["first page, no filter"], 200_000);
    assert.equal(totals["first page, submitted"], 0);
    assert.equal(totals["last page, saved"], 0);
    assert.equal(totals["last page, pending"], 200_000);
  });

  test("a search is measured when it finds everything, one item and nothing", () => {
    for (const name of ["official", "trial"])
      for (const state of ["new", "worked"]) {
        const found = CASES[name](state).filter((read) => read.name.includes("search"));
        const urls = found.map(({ url }) => new URL(url(["T"]), "http://localhost").searchParams);

        assert.deepEqual(
          found.map(({ total }) => total),
          [200_000, 200_000, 1, 0],
        );
        assert.deepEqual(
          urls.map((query) => query.get("offset")),
          ["0", "199900", "0", "0"],
        );
        for (const query of urls) {
          assert.ok(query.get("search"));
          assert.equal(query.get("timeZone"), "Asia/Taipei");
        }
      }
  });

  test("the longest page of the list is measured with the largest contents", () => {
    const [page] = CASES.content("worked").filter((read) => read.name.startsWith("list page"));

    assert.match(page.url(["T"]), /annotation-items\?.*limit=100/);
    assert.equal(page.total, 103);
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
      ["official (worked), card: not measured"],
    );
    assert.deepEqual(
      problems("lite", (measured) => (measured.tasks[0].seconds = NaN)),
      ["tasks (worked), limit 20: not measured"],
    );
    assert.equal(
      problems("lite", (measured) => delete measured.trial).length,
      CASES.trial("worked").length,
    );
  });

  test("an answer that is refused or about other data is a failure", () => {
    assert.deepEqual(
      problems("lite", (measured) => (measured.trial[1].status = 500)),
      ["trial (worked), card: answered 500"],
    );
    assert.deepEqual(
      problems("lite", (measured) => (measured.tasks[0].total = 1)),
      ["tasks (worked), limit 20: 1 rows, expected 100"],
    );
  });

  test("a question has no number of rows, but a size", () => {
    const at = (state, name) =>
      CASES.content(state).findIndex((read) => read.name === name) +
      (state === "worked" ? CASES.content("new").length : 0);
    const text = "question, 1 MB of text";
    const with_ = (state, change) =>
      problems("production", (measured) =>
        Object.assign(measured.content[at(state, text)], change),
      );

    assert.deepEqual(with_("new", { total: undefined, bytes: 5 * 1024 * 1024 }), []);
    assert.deepEqual(with_("worked", { bytes: 5 * 1024 * 1024 + 1 }), [
      `content (worked), ${text}: 5242881 bytes, expected 1000000 to 5242880`,
    ]);
    assert.deepEqual(with_("new", { bytes: 900 }), [
      `content (new), ${text}: 900 bytes, expected 1000000 to 5242880`,
    ]);
  });

  test("a prefill of 1 MiB has a size of its own and all of its triples", () => {
    for (const name of ["prefill-small", "prefill"]) {
      const at = CASES[name]("worked").findIndex(
        (read) => read.name === "question, 1 MiB of triples",
      );
      const with_ = (change) =>
        problems("lite", (measured) => Object.assign(measured[name][at], change));
      const what = `${name} (worked), question, 1 MiB of triples`;

      assert.equal(CASES[name]("worked")[at].total, 38_834);
      assert.deepEqual(with_({ bytes: 10 * 1024 * 1024 }), []);
      assert.deepEqual(with_({ bytes: 10 * 1024 * 1024 + 1 }), [
        `${what}: 10485761 bytes, expected 5000000 to 10485760`,
      ]);
      assert.deepEqual(with_({ total: 38_833 }), [`${what}: 38833 rows, expected 38834`]);
    }
  });

  test("the largest question shows its triples and starts with them", () => {
    const [question] = CASES["prefill-shown"]("worked");
    const with_ = (change) =>
      problems("lite", (measured) => Object.assign(measured["prefill-shown"][0], change));

    assert.equal(question.total, 38_834);
    assert.equal(question.shown, 38_834);
    assert.deepEqual(with_({ bytes: 10 * 1024 * 1024 }), []);
    const what = `prefill-shown (worked), ${question.name}`;
    assert.deepEqual(with_({ shown: 38_833 }), [`${what}: 38833 triples shown, expected 38834`]);
    assert.deepEqual(with_({ total: 38_833 }), [`${what}: 38833 rows, expected 38834`]);
    // A smaller answer has the triples only once.
    assert.deepEqual(with_({ bytes: 5_204_117 }), [
      `prefill-shown (worked), ${question.name}: 5204117 bytes, expected 7000000 to 10485760`,
    ]);
  });

  test("the frame has to count what the annotator submitted", () => {
    const frame = CASES["own-trial"]("worked").findIndex(({ name }) => name === "frame");

    assert.deepEqual(
      problems("lite", (measured) => (measured["own-trial"][frame].submitted = 0)),
      ["own-trial (worked), frame: 0 submitted, expected 800"],
    );
  });

  test("a broken limit ends with 1", () => {
    const slow = problems("production", (measured) => (measured.official[0].seconds = 6));

    assert.equal(report(slow, ["official"]), 1);
    assert.equal(report([], ["official"]), 0);
  });

  test("only the chosen cases have to be measured", () => {
    const read = CASES.tasks("worked").map(({ name, total }) => ({
      state: "worked",
      name,
      total,
      status: 200,
      seconds: 1,
    }));

    assert.deepEqual(judge("lite", { tasks: read }, ["tasks"]), []);
  });
});

test("only whole triples count, those of the question and those it starts with", () => {
  const part = { text: "", position: null };
  const given = { first: part, relation: part, second: part, relationType: null };
  const written = { e1: "", rel: "", e2: "" };
  const question = (value, text) => ({
    fields: [
      { role: "input", text: "t" },
      { role: "evidence", text: JSON.stringify(text, null, 2) },
    ],
    prefills: [{ value: { shape: "triples", value } }],
  });

  assert.deepEqual(triplesOf(question([given, given], [written])), { total: 2, shown: 1 });
  assert.deepEqual(triplesOf(question([given, { ...given, second: null }], [written, {}])), {
    total: 1,
    shown: 1,
  });
  assert.deepEqual(triplesOf(question([], [])), { total: 0, shown: 0 });
  assert.deepEqual(triplesOf({ fields: [{ role: "input", text: "t" }], prefills: [] }), {});
  assert.deepEqual(triplesOf({ items: [] }), {});
});

describe("the cases", () => {
  test("each amount of data is one the loader knows", () => {
    for (const name of Object.keys(CASES))
      assert.match(AMOUNTS, new RegExp(`^    "${name}": Case`, "m"));
  });

  test("both ends of the list are read, with and without a filter", () => {
    const urls = CASES.trial("worked").map(({ url }) => url(["T"]));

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

describe("the cases of the workspace", () => {
  test("the annotator has 2,000 items in runs of 200,000 and 600,000 assignments", () => {
    assert.match(
      AMOUNTS,
      /"own-official": Case\(tasks=1, items=200_000, per_item=1, official=True, mine=2_000\)/,
    );
    assert.match(AMOUNTS, /"own-trial": Case\(tasks=1, items=200_000, per_item=3, mine=2_000\)/);
    for (const name of ["own-official", "own-trial"])
      for (const [state, submitted] of [
        ["new", 0],
        ["worked", 800],
      ]) {
        const reads = Object.fromEntries(CASES[name](state).map((read) => [read.name, read]));
        assert.equal(reads.frame.submitted, submitted);
        assert.equal(reads.frame.total, 2_000);
        assert.equal(reads["first page"].total, 2_000);
        assert.equal(reads.question.total, undefined);
      }
  });

  test("the largest prefill is one item among 10 and one among 200,000", () => {
    for (const [name, items] of [
      ["prefill-small", "10"],
      ["prefill", "200_000"],
    ]) {
      const amount = `"${name}": Case(tasks=1, items=${items}, per_item=1, prefilled=True)`;
      assert.ok(AMOUNTS.includes(amount), amount);
      const [large, empty] = CASES[name]("worked").map(({ url }) => url(["T", "A", "B", "C"]));
      assert.ok(large.endsWith("/annotation-workspace-items/A?runType=dry_run"), large);
      assert.ok(empty.endsWith("/annotation-workspace-items/B?runType=dry_run"), empty);
    }
  });

  test("the column of the largest question is shown and declared as its source", () => {
    const amount = "Case(tasks=1, items=10, per_item=1, prefilled=True, shown=True)";
    assert.ok(AMOUNTS.includes(`"prefill-shown": ${amount}`));
  });

  test("each of the three reads is asked for, at both ends of the left column", () => {
    const path = "/api/v1/tasks/T/acting-roles/annotator/annotation-workspace";
    const urls = CASES["own-official"]("worked").map(({ url }) => url(["T", "A", "Z"]));

    for (const url of [
      `${path}?runType=official_run&datasetItemId=Z`,
      `${path}-items?runType=official_run&limit=50&offset=0`,
      `${path}-items?runType=official_run&limit=50&offset=1950`,
      `${path}-items/Z?runType=official_run`,
    ])
      assert.ok(urls.includes(url), url);
  });

  test("the largest contents are read, and two pages of fifty of them", () => {
    const reads = CASES.content("worked");
    const urls = reads.map(({ url }) => url(["T", "A", "B", "C"]));

    for (const item of ["A", "B", "C"])
      assert.ok(urls.some((url) => url.includes(`annotation-workspace-items/${item}?`)));
    for (const offset of [3, 53])
      assert.ok(urls.some((url) => url.endsWith(`limit=50&offset=${offset}`)));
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

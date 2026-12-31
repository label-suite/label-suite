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

import { ARBITRATION_LIMIT, rulingOf } from "../arbitration-reads.mjs";
import { RECOUNT_LIMIT, SHARED_LIMIT, countingTime, recount } from "../next-item-reads.mjs";
import { LEADER_LIMIT, OPEN, POOL, leaderRuleOnce } from "../leader-ruling-reads.mjs";
import {
  ANSWER_BYTES,
  REASON_LENGTH,
  UNITS,
  VIEW_CASE,
  answerOf,
  proveWatched,
  readsOfTheView,
  reasonOf,
  watchTasks,
} from "../leader-rulings-view.mjs";
import { EXCEPTION_LIMIT, LEFT, exceptionOnce, resolutionOf } from "../exception-reads.mjs";
import {
  CASES,
  DIALOGUE_LIMITS,
  ITEM_LIMIT,
  LIMITS,
  MARKS,
  MEMORY_LIMIT,
  NEXT_ITEM_LIMIT,
  SEND_LIMIT,
  STATES,
  UNIT_LIMIT,
  countedOf,
  judge,
  roundsOf,
  settingsOf,
  summaryOf,
  marksOf,
  notes,
  ofRounds,
  report,
  triplesOf,
  worstOf,
} from "../measure-annotation-reads.mjs";

/** The amounts of data the loader knows, as Python writes them. */
const AMOUNTS = readFileSync(
  new URL("../../backend/tests/support/volume_cases.py", import.meta.url),
  "utf8",
);
/** What the largest contents are, as Python writes them. */
const CONTENTS = readFileSync(
  new URL("../../backend/tests/support/large_contents.py", import.meta.url),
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
          seconds: Math.min(1, read.limit ?? 1),
          total: read.among?.[0] ?? read.total,
          exceptions: [read.exceptions].flat()[0],
          submitted: read.submitted,
          shown: read.shown,
          turns: read.turns,
          marks: read.marks,
          branch: read.branch,
          summary: read.summary,
          memory: read.memory,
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
    const third = (measured, name) =>
      measured.submit.findLast((read) => read.name === `${name}, time 3`);
    for (const tier of ["lite", "production"])
      assert.deepEqual(
        problems(tier, (measured) => (third(measured, "next item").seconds = 2.01)),
        ["submit (worked), next item, time 3: 2.01 s, limit 2 s"],
      );
    assert.deepEqual(
      problems("production", (measured) => {
        third(measured, "the database's part").seconds = 9;
        third(measured, "submission").seconds = 4;
        third(measured, "locks held").seconds = 5.5;
      }),
      ["submit (worked), locks held, time 3: 5.50 s, limit 5 s"],
    );
    assert.deepEqual(
      problems("lite", (measured) => measured.submit.splice(0, 1)),
      ["submit (worked), next item, time 1: not measured"],
    );
  });

  test("a dialogue has limits of its own, for reading it and for submitting its marks", () => {
    assert.deepEqual(DIALOGUE_LIMITS, { 500: 0.3, 20_000: 2 });
    const [submit, question] = ["submission", "question"].map((part) =>
      CASES.dialogue("worked").findIndex(({ name }) => name === `${part}, 20,000 turns`),
    );
    const with_ = (at, change) =>
      problems("lite", (measured) => Object.assign(measured.dialogue[at], change));

    assert.deepEqual(with_(question, { seconds: 2 }), []);
    assert.deepEqual(with_(question, { seconds: 2.01 }), [
      "dialogue (worked), question, 20,000 turns: 2.01 s, limit 2 s",
    ]);
    assert.deepEqual(with_(submit, { seconds: 2.01 }), [
      "dialogue (worked), submission, 20,000 turns: 2.01 s, limit 2 s",
    ]);
    assert.deepEqual(with_(question, { turns: 19_999 }), [
      "dialogue (worked), question, 20,000 turns: 19999 turns, expected 20000",
    ]);
    assert.deepEqual(with_(question, { marks: 0 }), [
      "dialogue (worked), question, 20,000 turns: 0 marks, expected 5000",
    ]);
  });

  test("a dialogue without any text is small, and one text among 524,000 turns is only noted", () => {
    const reads = CASES.dialogue("worked");
    const at = (name) => reads.findIndex((read) => read.name === name);
    const with_ = (name, change) =>
      problems("lite", (measured) => Object.assign(measured.dialogue[at(name)], change));

    assert.deepEqual(with_("question, no turn with a text", { bytes: 2_049 }), [
      "dialogue (worked), question, no turn with a text: 2049 bytes, expected 1 to 2048",
    ]);
    assert.deepEqual(
      with_("question, one turn with a text", { seconds: 600, bytes: 40_000_000 }),
      [],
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

test("three rounds give their middle and their longest", () => {
  const rounds = [3, 1, 2].map((seconds) => ({ status: 200, seconds }));

  assert.deepEqual(ofRounds(rounds), { status: 200, seconds: 2, longest: 3 });
  assert.deepEqual(ofRounds([rounds[0], { status: 500, seconds: 0 }, rounds[1]]), {
    status: 500,
    seconds: 0,
  });
});

test("the marks lie in the text the loader writes, one in every fourth turn", () => {
  const marks = marksOf(20_000, 0);

  assert.equal(marks.length, MARKS[20_000]);
  assert.deepEqual(marks[1], { label: "PER", text: "t00005", start: 0, end: 6, utterance: 5 });
  assert.notEqual(marksOf(500, 1)[0].label, marksOf(500, 0)[0].label);
  // An answer that is stored already is not written again, so no round may repeat the one before.
  const sent = ["new", "worked"].flatMap((state) => {
    const { send, times } = CASES.dialogue(state)[0];
    return Array.from({ length: times }, (_, round) => send(round)[0].label);
  });
  assert.ok(sent.every((label, index) => label !== sent[index + 1]));
  assert.match(CONTENTS, /"t\{number:05\} made-up word"/);
});

describe("the review of a unit", () => {
  const at = (name, read) => CASES[name]("worked").findIndex((one) => one.name === read);

  test("a unit has half a second, on both tiers and in both states", () => {
    assert.equal(UNIT_LIMIT, 0.5);
    const unit = at("review", "unit");
    const slow = (measured) => (measured.review[unit].seconds = 0.51);

    assert.deepEqual(problems("lite", slow), ["review (worked), unit: 0.51 s, limit 0.5 s"]);
    assert.deepEqual(problems("production", slow), ["review (new), unit: 0.51 s, limit 0.5 s"]);
  });

  test("the frame and both ends of the left column have the limits of any other read", () => {
    for (const read of ["frame", "frame, the last unit", "first page", "last page"])
      assert.deepEqual(
        problems("lite", (measured) => (measured.review[at("review", read)].seconds = 10.5)),
        [`review (worked), ${read}: 10.50 s, limit 10 s`],
      );
  });

  test("each is read three times, and the longest counts", () => {
    const rounds = [0.1, 0.6, 0.2].map((seconds) => ({ status: 200, seconds }));

    assert.deepEqual(worstOf(rounds), { status: 200, seconds: 0.6, longest: 0.6 });
    assert.deepEqual(worstOf([rounds[0], { status: 409, seconds: 0 }]), {
      status: 409,
      seconds: 0,
    });
    for (const name of ["review", "review-arbiter"])
      for (const read of CASES[name]("worked")) {
        assert.equal(read.times, 3, read.name);
        assert.equal(read.worst, true, read.name);
      }
  });

  test("the first read of a new process has a new process each time", async () => {
    const happened = async (part) => {
      const done = [];
      const found = await roundsOf(
        part,
        () => done.push("restart"),
        async (round) => done.push(`read ${round}`),
      );
      assert.equal(found.length, part.times ?? 1);
      return done;
    };

    const [first] = CASES.review("worked");
    assert.equal(first.fresh, true);
    assert.deepEqual(await happened(first), [
      ...["restart", "read 0"],
      ...["restart", "read 1"],
      ...["restart", "read 2"],
    ]);
    assert.deepEqual(await happened({ times: 2 }), ["read 0", "read 1"]);
    assert.deepEqual(await happened({ fresh: true }), ["restart", "read 0"]);
  });

  test("a reviewer has 20,000 units, and an arbiter 900 in dispute besides", () => {
    assert.match(AMOUNTS, /"review": Case\(tasks=1, items=200_000, .*reviewers=10\)/);
    assert.match(AMOUNTS, /"review-arbiter": Case\([^)]*settled=100_000, disputed=1_000\s*\)/);
    const frame = (name) => CASES[name]("new")[at(name, "frame")];
    assert.deepEqual([frame("review").total, frame("review").submitted], [20_000, 0]);
    assert.deepEqual(
      [frame("review-arbiter").total, frame("review-arbiter").submitted],
      [20_900, 10_100],
    );
    assert.deepEqual(
      problems("lite", (measured) => (measured.review[at("review", "frame")].total = 1)),
      ["review (worked), frame: 1 rows, expected 20000"],
    );
  });

  test("the unit has to be the one that can be reviewed, or ruled on", () => {
    assert.deepEqual(
      problems("lite", (measured) => (measured.review[at("review", "unit")].branch = "finalized")),
      ["review (worked), unit: branch finalized, expected reviewable"],
    );
    const [unit] = CASES["review-arbiter"]("new").filter(({ name }) => name === "unit");
    assert.equal(unit.branch, "arbitration");
  });

  test("the last page and the last unit are far down the column", () => {
    const urls = CASES.review("worked").map(({ url }) => url(["T", "U", "I", "A"]));
    const path = "/api/v1/tasks/T/acting-roles/reviewer/review-workspace";

    for (const url of [
      `${path}?runType=official_run`,
      `${path}?runType=official_run&datasetItemId=I&annotatorId=A`,
      `${path}-units?runType=official_run&limit=50&offset=19950`,
      `${path}-units/U?runType=official_run`,
    ])
      assert.ok(urls.includes(url), url);
  });
});

describe("sending a review", () => {
  const OFFICIAL = "send-review";
  const TRIAL = "send-review-trial";
  const index = (name, part) => CASES[name]("worked").findIndex((each) => each.name === part);
  const slow = (name, part, seconds) => (measured) =>
    (measured[name][index(name, part)].seconds = seconds);

  test("the official run and opening what is settled have two seconds on both tiers", () => {
    assert.equal(SEND_LIMIT, 2);
    for (const [name, part] of [
      [OFFICIAL, "send"],
      [OFFICIAL, "unit, settled"],
      [TRIAL, "unit, settled"],
    ]) {
      const found = [`${name} (worked), ${part}: 2.01 s, limit 2 s`];
      assert.deepEqual(problems("lite", slow(name, part, 2.01)), found);
    }
  });

  test("a dry run, which looks whether the round is over, has the limit of a read", () => {
    assert.deepEqual(problems("lite", slow(TRIAL, "send", 9.9)), []);
    assert.deepEqual(problems("lite", slow(TRIAL, "send", 10.1)), [
      `${TRIAL} (worked), send: 10.10 s, limit 10 s`,
    ]);
  });

  test("how long the locks are held is noted and has no limit, but may not be missing", () => {
    for (const name of [OFFICIAL, TRIAL]) {
      const held = CASES[name]("worked").filter((each) => each.name.startsWith("locks held"));
      assert.equal(held.length, 3);
      assert.deepEqual(problems("lite", slow(name, held[0].name, 60)), []);
      assert.deepEqual(
        problems("lite", (measured) => measured[name].splice(index(name, held[0].name), 1)),
        [`${name} (worked), ${held[0].name}: not measured`],
      );
    }
  });

  test("each is done three times, the longest counts, and what is opened has to be settled", () => {
    for (const name of [OFFICIAL, TRIAL])
      for (const each of CASES[name]("worked").filter(({ url }) => url))
        assert.deepEqual([each.times, each.worst], [3, true]);
    const other = (measured) =>
      (measured[OFFICIAL][index(OFFICIAL, "unit, settled")].branch = "reviewable");
    assert.deepEqual(problems("lite", other), [
      `${OFFICIAL} (worked), unit, settled: branch reviewable, expected finalized`,
    ]);
  });

  test("whoever else counts the run is measured: the overview and completing the task", () => {
    const names = (name) => CASES[name]("worked").map((each) => each.name);
    assert.ok(names(TRIAL).includes("task overview"));
    assert.ok(names(OFFICIAL).includes("task overview"));
    assert.ok(names(OFFICIAL).includes("completing, refused"));
    assert.ok(!names(TRIAL).includes("completing, refused"));
    assert.deepEqual(problems("lite", slow(OFFICIAL, "completing, refused", 10.1)), [
      `${OFFICIAL} (worked), completing, refused: 10.10 s, limit 10 s`,
    ]);
  });

  test("only the refusal that counts the run is a measurement of completing", () => {
    assert.equal(countedOf(400, { code: "TASK_CLOSURE_INVALID" }), 200);
    assert.equal(countedOf(400, { code: "VALIDATION_FAILED" }), 400);
    assert.equal(countedOf(409, { code: "TASK_LIFECYCLE_CONFLICT" }), 409);
    assert.equal(countedOf(504, null), 504);
  });

  test("there are 200,000 items, and ten reviewers have 20,000 units each", () => {
    const amount = "tasks=1, items=200_000, per_item=1, reviewers=10, leads=True";
    assert.match(AMOUNTS, new RegExp(`"send-review": Case\\(\\s*${amount}\\s*\\)`));
    assert.match(
      AMOUNTS,
      new RegExp(`"send-review-trial": Case\\(\\s*${amount}, trial=True\\s*\\)`),
    );
  });
});

describe("a reviewer's annotation list", () => {
  const at = (name, read) => CASES[name]("worked").findIndex((one) => one.name === read);
  const urls = (name) => CASES[name]("worked").map(({ url }) => url(["T", "U", "I", "A"]));
  const path = "/api/v1/tasks/T/acting-roles/reviewer";

  test("both ends of the list and every state are read, and every search", () => {
    const list = `${path}/review-units?runType=official_run&limit=100`;
    const zone = "timeZone=Asia%2FTaipei";
    const asked = urls("review-arbiter");

    for (const url of [
      `${list}&offset=0`,
      `${list}&offset=20800`,
      `${list}&offset=0&state=disputed`,
      `${list}&offset=9800&state=pending`,
      `${list}&offset=9900&state=finalized`,
      `${list}&offset=20800&search=MADE-up&${zone}`,
      `${list}&offset=0&search=Annotator+9&${zone}`,
      `${path}/review-items/I?runType=official_run`,
    ])
      assert.ok(asked.includes(url), url);
    assert.ok(urls("review-trial").every((url) => url.includes("runType=dry_run")));
  });

  test("the amounts are those of the design", () => {
    const amounts = Object.fromEntries(
      ["review", "review-arbiter", "review-trial", "review-left"].map((name) => [
        name,
        CASES[name]("worked")[at(name, "list, first page")].total,
      ]),
    );

    assert.deepEqual(amounts, {
      review: 20_000,
      "review-arbiter": 20_900,
      "review-trial": 60_000,
      "review-left": 20_000,
    });
    assert.match(
      AMOUNTS,
      /"review-trial": Case\(tasks=1, items=200_000, per_item=3, reviewers=10\)/,
    );
    assert.match(AMOUNTS, /"review-left": Case\([^)]*left=5_000\s*\)/);
    assert.match(AMOUNTS, /"review-large": Case\(tasks=1, items=10, per_item=20, reviewers=10, /);
  });

  test("each is read three times, and the longest has the limit of any other read", () => {
    for (const name of ["review", "review-arbiter", "review-trial", "review-left", "review-large"])
      for (const read of CASES[name]("worked"))
        assert.deepEqual([read.times, read.worst], [3, true], `${name}, ${read.name}`);
    const read = "list, search for one annotator";
    const slow = (measured) => (measured["review-trial"][at("review-trial", read)].seconds = 10.5);
    assert.deepEqual(problems("lite", slow), [
      `review-trial (worked), ${read}: 10.50 s, limit 10 s`,
    ]);
  });

  test("the largest answers have 20 seconds alone and 700 MB", () => {
    assert.deepEqual([ITEM_LIMIT, MEMORY_LIMIT], [20, 700]);
    const [page, item] = CASES["review-large"]("worked").map(({ name }) => name);
    const breaks = (index, change) =>
      problems("lite", (measured) => Object.assign(measured["review-large"][index], change));

    assert.deepEqual(breaks(1, { seconds: 20.5 }), [
      `review-large (worked), ${item}: 20.50 s, limit 20 s`,
    ]);
    for (const memory of [701, NaN])
      assert.deepEqual(breaks(0, { memory }), [
        `review-large (worked), ${page}: ${memory} MB, limit 700 MB`,
      ]);
  });
});

describe("the plans PostgreSQL may keep", () => {
  test("they are asked for with a switch and otherwise left to it", () => {
    assert.match(
      settingsOf(true),
      /plan_cache_mode = 'force_generic_plan';\nSELECT pg_reload_conf/,
    );
    assert.doesNotMatch(settingsOf(false), /plan_cache_mode/);
    for (const kept of [true, false]) assert.match(settingsOf(kept), /autovacuum = off/);
  });

  test("SQLite keeps none, so the switch is refused there", () => {
    const args = [SCRIPT, "--compose", "docker-compose.yml", "--kept-plans"];
    const { status, stderr } = spawnSync(process.execPath, args, { encoding: "utf8" });

    assert.equal(status, 2);
    assert.match(stderr, /PostgreSQL only/);
  });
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

describe("what a reviewer is told of a whole task", () => {
  const names = Object.keys(CASES).filter((name) => name.startsWith("summary-"));
  const at = (name, read) => CASES[name]("worked").findIndex((one) => one.name === read);

  test("three moments of both stages, and the exclusions of this run and of another task", () => {
    assert.deepEqual(names, [
      "summary-new",
      "summary-late",
      "summary-done",
      "summary-trial-new",
      "summary-trial-late",
      "summary-trial-done",
      "summary-excluded",
      "summary-elsewhere",
      "summary-trial-few",
    ]);
    for (const amount of [
      "per_item=1, reviewers=10, open_items=200_000",
      "per_item=1, reviewers=10, open_items=20)",
      "per_item=1, reviewers=10, settled=200_000",
      "per_item=3, reviewers=10, open_items=200_000",
      "per_item=3, reviewers=10, open_items=20)",
      "per_item=3, reviewers=10, settled=600_000",
      "open_items=20, excluded=100_000",
      "open_items=20, elsewhere=600_000",
      "open_items=20, elsewhere=300",
    ])
      assert.ok(AMOUNTS.includes(amount), amount);
  });

  test("each read has the limit of its tier, three times, and the longest counts", () => {
    for (const name of names)
      for (const read of ["summary", "entries, first page", "entries, last page", "next unit"]) {
        const slow = (measured) => (measured[name][at(name, read)].seconds = 10.01);

        assert.deepEqual(problems("lite", slow), [
          `${name} (worked), ${read}: 10.01 s, limit 10 s`,
        ]);
        const { times, worst } = CASES[name]("worked")[at(name, read)];
        assert.deepEqual([times, worst], [3, true]);
      }
    const first = CASES["summary-late"]("worked")[0];
    assert.deepEqual([first.name, first.fresh], ["summary of a new process", true]);
  });

  const LATER = [
    "summary-late",
    "summary-done",
    "summary-trial-late",
    "summary-trial-done",
    "summary-trial-few",
  ];
  const slowNew =
    (name, change = { seconds: 7.27 }) =>
    (measured) =>
      Object.assign(measured[name][at(name, "summary")], change);

  test("without statistics only a run that was just published is held to the limit", () => {
    for (const name of names) {
      const held = [`${name} (new), summary: 7.27 s, limit 5 s`];

      assert.deepEqual(problems("production", slowNew(name)), LATER.includes(name) ? [] : held);
      // With statistics every one of them is, and SQLite has no such state at all.
      const index = CASES[name]("new").length + at(name, "summary");
      assert.deepEqual(
        problems("production", (measured) => (measured[name][index].seconds = 5.01)),
        [`${name} (worked), summary: 5.01 s, limit 5 s`],
      );
    }
  });

  test("what is not held to it is still measured, has to be right and is told", () => {
    const [name] = LATER;
    const what = `${name} (new), summary`;

    assert.deepEqual(problems("production", slowNew(name, { seconds: NaN })), [
      `${what}: not measured`,
    ]);
    assert.deepEqual(problems("production", slowNew(name, { summary: "1/1/1/false" })), [
      `${what}: 1/1/1/false, expected 199980/199980/20/false`,
    ]);
    const slow = [
      { state: "new", name: "summary", seconds: 7.27 },
      { state: "new", name: "next unit", seconds: 4.99 },
      { state: "worked", name: "summary", seconds: 1 },
    ];
    const told = "7.27 s without statistics, over the 5 s that hold with them; a known limit";
    assert.deepEqual(notes("production", { [name]: slow }, [name]), [`${what}: ${told}`]);
    assert.deepEqual(notes("lite", { [name]: slow }, [name]), []);
  });

  test("the numbers have to be those of the case", () => {
    const expected = (name) => CASES[name]("worked")[at(name, "summary")].summary;

    assert.deepEqual(names.map(expected), [
      "0/0/200000/false",
      "199980/199980/20/false",
      "200000/0/0/true",
      "0/0/200000/false",
      "599940/599940/20/false",
      "600000/0/0/true",
      "99980/99980/20/false",
      "199980/199980/20/false",
      "599940/599940/20/false",
    ]);
    assert.deepEqual(
      problems("lite", (measured) => {
        measured["summary-done"][at("summary-done", "summary")].summary = "200000/0/0/false";
      }),
      ["summary-done (worked), summary: 200000/0/0/false, expected 200000/0/0/true"],
    );
    assert.deepEqual(
      problems("lite", (measured) => (measured["summary-excluded"].at(4).total = 19_998)),
      ["summary-excluded (worked), next unit: 19998 rows, expected 9998"],
    );
  });

  test("the summary is told by its own numbers and nothing else by them", () => {
    const data = { unitCount: 4, pendingCount: 1, unsubmittedItemCount: 96, isCompleted: false };

    assert.equal(summaryOf({ ...data, coverageRate: 75 }), "4/1/96/false");
    assert.equal(summaryOf({ total: 4, unitCount: 4 }), undefined);
  });

  test("the three counts are noted alone, from one run of the probe", () => {
    for (const name of names) {
      const alone = CASES[name]("worked").filter(({ probe }) => probe);

      assert.deepEqual(
        alone.map(({ probe, script, limit }) => [probe, script, limit]),
        [
          ["slot counts", "summary_probe.py", Infinity],
          ["unit counts", undefined, Infinity],
          ["item counts", undefined, Infinity],
        ],
      );
    }
  });

  test("both ends of the entries are read, and the stage is the one of the case", () => {
    const urls = CASES["summary-trial-new"]("new").map(({ url }) => url?.(["T"]));

    assert.ok(urls[1].endsWith("/acting-roles/reviewer/review-summary?runType=dry_run"));
    assert.ok(urls[2].endsWith("/unsubmitted-items?runType=dry_run&limit=100&offset=0"));
    assert.ok(urls[3].endsWith("/unsubmitted-items?runType=dry_run&limit=100&offset=199900"));
    assert.ok(urls[4].endsWith("/next-review-unit?runType=dry_run"));
  });
});

describe("the cases of an arbiter", () => {
  const names = Object.keys(CASES).filter((name) => name.startsWith("arbitrate"));
  const at = (name, read) => CASES[name]("worked").findIndex((one) => one.name === read);
  /** Where the read is among the measurements of PostgreSQL, which has both states. */
  const inState = (name, read, state) =>
    at(name, read) + (state === "worked" ? CASES[name]("new").length : 0);
  const slow = (name, read, seconds, state = "worked") =>
    problems("production", (measured) => {
      measured[name][inState(name, read, state)].seconds = seconds;
    });

  test("the amounts are those of the design", () => {
    assert.deepEqual(names, [
      ...["arbitrate", "arbitrate-trial", "arbitrate-elsewhere", "arbitrate-new", "arbitrate-done"],
    ]);
    const shared = "items=200_000,\\s+per_item=1,\\s+reviewers=10,\\s+leads=True,\\s+";
    assert.match(
      AMOUNTS,
      new RegExp(`"arbitrate": Case\\(\\s+tasks=1,\\s+${shared}disputed=20_000,`),
    );
    assert.match(AMOUNTS, /_DISPUTES = Rulings\(left=2_000, many=2, idle=True\)/);
  });

  test("two seconds for everything, but a ruling on a dry run has the limit of a read", () => {
    assert.equal(ARBITRATION_LIMIT, 2);
    for (const read of ["next unit", "list, last page", "the pools", "unit in dispute"])
      for (const name of ["arbitrate", "arbitrate-trial", "arbitrate-elsewhere"])
        assert.deepEqual(slow(name, read, 2.01), [`${name} (worked), ${read}: 2.01 s, limit 2 s`]);
    for (const read of ["rule", "rule on 500 items"]) {
      assert.deepEqual(slow("arbitrate", read, 2.01), [
        `arbitrate (worked), ${read}: 2.01 s, limit 2 s`,
      ]);
      assert.deepEqual(slow("arbitrate-trial", read, 5), []);
      assert.deepEqual(slow("arbitrate-trial", read, 5.01), [
        `arbitrate-trial (worked), ${read}: 5.01 s, limit 5 s`,
      ]);
    }
  });

  test("without statistics only what counts the slots of a dry run loses its limit", () => {
    const counting = ["task overview", "rule", "rule on 500 items"];
    for (const name of names)
      for (const { name: read, limit, probe } of CASES[name]("new")) {
        const what = `${name}, ${read}`;
        if (name === "arbitrate-trial" && counting.includes(read)) {
          assert.equal(limit, Infinity, what);
          assert.deepEqual(slow(name, read, 60, "new"), [], what);
        } else if (!probe) {
          assert.equal(limit, 2, what);
          assert.deepEqual(slow(name, read, 2.01, "new"), [
            `${name} (new), ${read}: 2.01 s, limit 2 s`,
          ]);
        }
      }
    for (const read of counting)
      assert.deepEqual(slow("arbitrate-trial", read, 5.01), [
        `arbitrate-trial (worked), ${read}: 5.01 s, limit 5 s`,
      ]);
  });

  test("what is not held to its limit is told once it takes longer", () => {
    const measured = {
      "arbitrate-trial": [
        { state: "new", name: "rule", seconds: 5.5 },
        { state: "new", name: "task overview", seconds: 4.9 },
        { state: "new", name: "locks held, time 1", seconds: 9 },
      ],
    };
    assert.deepEqual(notes("production", measured, ["arbitrate-trial"]), [
      "arbitrate-trial (new), rule: 5.50 s without statistics, over the 5 s that hold with them; a known limit",
    ]);
  });

  test("the numbers have to be right, before the rulings and after them", () => {
    const with_ = (read, change) =>
      problems("lite", (measured) =>
        Object.assign(measured.arbitrate[at("arbitrate", read)], change),
      );

    assert.deepEqual(with_("next unit", { total: 16_193 }), []);
    assert.deepEqual(with_("next unit", { total: 0 }), [
      "arbitrate (worked), next unit: 0 rows, expected 16200 or 16193",
    ]);
    assert.deepEqual(with_("the pools", { exceptions: 0 }), [
      "arbitrate (worked), the pools: 0 left, expected 2000",
    ]);
    assert.deepEqual(with_("unit of 500 items", { branch: "finalized" }), [
      "arbitrate (worked), unit of 500 items: branch finalized, expected arbitration",
    ]);
  });

  test("each state rules on a large unit of its own, and reads it afterwards", () => {
    const made = ["T", "U", "I", "A", "L1", "L2"];
    const url = (state, read) =>
      CASES.arbitrate(state)
        [at("arbitrate", read)].url(made)
        .match(/units\/(\w+)/)[1];

    assert.equal(url("new", "unit in dispute"), "U");
    for (const read of ["unit of 500 items", "rule on 500 items", "settled unit of 500 items"])
      assert.deepEqual([url("new", read), url("worked", read)], ["L1", "L2"]);
  });

  test("a ruling answers everything that is in dispute", () => {
    const items = ["a", "b"].map((itemKey) => ({ outputType: "x", itemKey, isWhole: false }));
    const data = { reviewRevision: "1", arbitration: { items } };

    assert.deepEqual(rulingOf(data, new Date(0)), {
      reviewRevision: "1",
      startedAt: "1970-01-01T00:00:00.000Z",
      leadTimeMs: 0,
      items: ["a", "b"].map((itemKey) => ({
        ...{ outputType: "x", itemKey, choice: "reviewer", reason: "" },
      })),
    });
  });
});

describe("the next item of a run that many share", () => {
  const cases = ["next-item", "next-item-more"];
  const slow = (name, read, seconds, state = "worked", tier = "production") =>
    problems(tier, (measured) => {
      const all = measured[name].filter((one) => one.state === state);
      all.find((one) => one.name === read).seconds = seconds;
    });

  test("the amounts are those of the design", () => {
    assert.match(AMOUNTS, /"next-item": Case\(tasks=1, items=200_000, per_item=1, people=50\)/);
    assert.match(
      AMOUNTS,
      /"next-item-more": Case\(tasks=1, items=200_000, per_item=1, people=20\)/,
    );
    assert.match(AMOUNTS, /"recount": Case\(tasks=1, items=200_000, per_item=1, submitted=True\)/);
  });

  test("with 4,000 each a tenth of a second holds, however far and with what statistics", () => {
    assert.equal(SHARED_LIMIT, 0.1);
    const searches = CASES["next-item"]("worked").filter(({ name }) => name.startsWith("next"));
    assert.equal(searches.length, 9);
    assert.deepEqual([...new Set(searches.map(({ args }) => args[0]))], ["1", "2", "3"]);
    for (const { name } of searches) {
      for (const state of ["new", "worked"])
        assert.deepEqual(slow("next-item", name, 0.104, state), [
          `next-item (${state}), ${name}: 0.104 s, limit 0.1 s`,
        ]);
      assert.deepEqual(slow("next-item", name, 0.104, "worked", "lite").length, 1);
      assert.deepEqual(slow("next-item-more", name, 5), []);
    }
  });

  test("it is the time from the call to the answer that is judged", () => {
    const [search, database] = CASES["next-item"]("worked");
    assert.deepEqual([search.probe, database.probe], ["next item", "next item, database"]);
    assert.deepEqual(slow("next-item", database.name, 5), []);
    // The database was quick and all else was not.
    assert.equal(slow("next-item", search.name, 0.2).length, 1);
  });

  test("what was not measured is a problem in each of them", () => {
    for (const name of cases)
      assert.deepEqual(
        problems("lite", (measured) => measured[name].splice(0, 1)),
        [`${name} (worked), next item, the last one left, time 1: not measured`],
      );
  });

  test("counting is timed by the database and comes after the searches without statistics", () => {
    const last = CASES["next-item"]("new").at(-1);
    assert.match(
      last.counting,
      /ANALYZE task_annotation_assignment, annotation_record, annotation_review_unit;/,
    );
    assert.equal(
      CASES["next-item"]("worked").some(({ counting }) => counting),
      false,
    );
    assert.equal(countingTime("Timing is on.\nANALYZE\nTime: 412.500 ms\n"), 0.4125);
    assert.equal(countingTime("ANALYZE\nTime: 1412.500 ms (00:01.413)\n"), 1.4125);
    assert.throws(() => countingTime("ANALYZE\n"), /did not say/);
  });

  test("PostgreSQL has to count again in time, and SQLite has nothing to count", () => {
    assert.deepEqual(CASES.recount("worked"), []);
    const calls = [];
    const reads = recount(
      () => calls.push("load"),
      () => (calls.push("check"), { "counted again": 61, "not without the setting": 180 }),
    );
    assert.deepEqual(calls, ["load", "check"]);
    const other = problems("production", (measured) => (measured.recount = reads));
    assert.deepEqual(other, []);
    reads[0].seconds = RECOUNT_LIMIT + 1;
    assert.deepEqual(
      problems("production", (measured) => (measured.recount = reads)),
      ["recount (new), counted again after 3,000 rows: 201.00 s, limit 200 s"],
    );
  });
});

describe("the cases of the exception pool", () => {
  const names = Object.keys(CASES).filter((name) => name.startsWith("resolve"));
  const place = (name, read, state) =>
    CASES[name]("worked").findIndex((one) => one.name === read) +
    (state === "worked" ? CASES[name]("new").length : 0);
  const slow = (name, read, seconds, state = "worked") =>
    problems("production", (measured) => {
      measured[name][place(name, read, state)].seconds = seconds;
    });

  test("the amounts are those of the design", () => {
    assert.deepEqual(names, ["resolve", "resolve-trial", "resolve-elsewhere", "resolve-wide"]);
    assert.match(AMOUNTS, /_LEFT = Rulings\(left=20_000, many=2, idle=True, resolved=10_000\)/);
    assert.equal(LEFT, 10_998);
    assert.match(AMOUNTS, /"resolve": Case\(\s+tasks=1,\s+items=200_000,/);
  });

  test("two seconds for everything, with and without statistics", () => {
    assert.equal(EXCEPTION_LIMIT, 2);
    for (const name of names)
      for (const { name: read, probe } of CASES[name]("new")) {
        if (probe || (name === "resolve-trial" && ["resolve", "task overview"].includes(read)))
          continue;
        for (const state of ["new", "worked"])
          assert.deepEqual(slow(name, read, 2.01, state), [
            `${name} (${state}), ${read}: 2.01 s, limit 2 s`,
          ]);
      }
  });

  test("a resolution in a dry run has the limit of a read, and none without statistics", () => {
    for (const read of ["resolve", "task overview"]) {
      assert.deepEqual(slow("resolve-trial", read, 5), []);
      assert.deepEqual(slow("resolve-trial", read, 5.01), [
        `resolve-trial (worked), ${read}: 5.01 s, limit 5 s`,
      ]);
      assert.deepEqual(slow("resolve-trial", read, 60, "new"), []);
    }
    const atOnce = CASES["resolve-trial"]("new").filter(({ name }) => name.includes("at once"));
    assert.deepEqual(atOnce, []);
  });

  test("the numbers have to be right, before the resolutions and after them", () => {
    const with_ = (name, read, change) =>
      problems("lite", (measured) =>
        Object.assign(measured[name][place(name, read, "new")], change),
      );

    assert.deepEqual(with_("resolve", "exceptions, first page", { total: 10_492 }), []);
    assert.deepEqual(with_("resolve", "exceptions, first page", { total: 0 }), [
      "resolve (worked), exceptions, first page: 0 rows, expected 10998 or 10492",
    ]);
    assert.deepEqual(with_("resolve-trial", "the pools", { exceptions: 20_998 }), [
      "resolve-trial (worked), the pools: 20998 left, expected 10998 or 10992",
    ]);
  });

  test("an answer of his own for many items, and the annotator's side for one", () => {
    const spans = [{ text: "a" }, { text: "b" }];
    const data = { resolutionRevision: 3, answer: [{ value: { spans } }] };
    const same = { resolutionRevision: 3, reason: "", leadTimeMs: 0 };

    const [one, many] = [1, 500].map((count) => resolutionOf(data, count, new Date(0)));

    const startedAt = "1970-01-01T00:00:00.000Z";
    assert.deepEqual(one, { ...same, startedAt, action: "annotator", customAnswer: null });
    const customAnswer = { value: { spans: [{ text: "a" }] }, bypassed: false };
    assert.deepEqual(many, { ...same, startedAt, action: "custom", customAnswer });
  });

  test("what was resolved is counted, and the unit is the one that was asked for", async (t) => {
    const rows = {
      0: [
        { exceptionId: "O", unitId: "other" },
        { exceptionId: "S", unitId: "small" },
      ],
      100: [{ exceptionId: "L", unitId: "large" }],
    };
    const asked = [];
    let left = 9;
    t.mock.method(globalThis, "fetch", async (url, { method = "GET" }) => {
      asked.push(`${method} ${url}`);
      const data = url.includes("limit=")
        ? { total: 10, items: rows[new URL(url, "http://x").searchParams.get("offset")] ?? [] }
        : { pendingCount: left, resolutionRevision: 0, answer: [{ value: { spans: [{}] } }] };
      return { status: 200, text: async () => JSON.stringify({ data }) };
    });
    const made = ["T", "U", "I", "A", "large", "other"];
    const go = (what) => exceptionOnce({ base: "" }, {}, "/exception-items?r=1", made, what);

    assert.equal((await go({ send: 1 })).status, 200);
    assert.deepEqual(asked.slice(1), [
      "GET /exception-items/S?r=1",
      "PUT /exception-items/S/exception-resolution?r=1",
    ]);
    await go({ unit: (all) => all[4] });
    assert.equal(asked.at(-1), "GET /exception-items/L?r=1");
    left = 10;
    await assert.rejects(go({ send: 1 }), /0 items were resolved, not 1/);
    await assert.rejects(go({ unit: () => "none" }), /is not in the list/);
  });
});

describe("the cases of a project leader's rulings", () => {
  const names = Object.keys(CASES).filter((name) => name.startsWith("leader"));
  const place = (name, read, state) =>
    CASES[name]("worked").findIndex((one) => one.name === read) +
    (state === "worked" ? CASES[name]("new").length : 0);
  const slow = (name, read, seconds, state = "worked") =>
    problems("production", (measured) => {
      measured[name][place(name, read, state)].seconds = seconds;
    });
  const COUNTING = ["rule", "rule on 500 items", "task overview"];

  test("the amounts are those of the design", () => {
    assert.deepEqual(names, ["leader", "leader-trial", "leader-two", "leader-pool"]);
    assert.equal(OPEN, 20_000);
    assert.equal(POOL, 20_998);
    assert.match(AMOUNTS, /_OPEN = Rulings\(many=6, idle=True, nobody=True\)/);
    assert.match(AMOUNTS, /_PARTIES = Rulings\(many=6, idle=True, parties=True\)/);
    assert.match(AMOUNTS, /_POOL = Rulings\(left=20_000, many=2, idle=True\)/);
    for (const [name, rulings] of [
      ["leader", "_OPEN"],
      ["leader-trial", "_OPEN"],
      ["leader-two", "_PARTIES"],
      ["leader-pool", "_POOL"],
    ]) {
      const amounts = `disputed=20_000,\\s+rulings=${rulings},`;
      const shared = "items=200_000,\\s+per_item=1,\\s+reviewers=10,\\s+leads=True,\\s+";
      assert.match(
        AMOUNTS,
        new RegExp(`"${name}": Case\\(\\s+tasks=1,\\s+${shared}${amounts}`),
        name,
      );
    }
  });

  test("two seconds for everything, with and without statistics", () => {
    assert.equal(LEADER_LIMIT, 2);
    for (const name of names)
      for (const { name: read, probe } of CASES[name]("new")) {
        if (probe || (name === "leader-trial" && COUNTING.includes(read))) continue;
        for (const state of ["new", "worked"])
          assert.deepEqual(slow(name, read, 2.01, state), [
            `${name} (${state}), ${read}: 2.01 s, limit 2 s`,
          ]);
      }
  });

  test("a ruling in a dry run has the limit of a read, and none without statistics", () => {
    for (const read of COUNTING) {
      assert.deepEqual(slow("leader-trial", read, 5), []);
      assert.deepEqual(slow("leader-trial", read, 5.01), [
        `leader-trial (worked), ${read}: 5.01 s, limit 5 s`,
      ]);
      assert.deepEqual(slow("leader-trial", read, 60, "new"), []);
    }
  });

  test("the numbers have to be right, before the rulings and after them", () => {
    const with_ = (name, read, change) =>
      problems("lite", (measured) =>
        Object.assign(measured[name][place(name, read, "new")], change),
      );

    assert.deepEqual(with_("leader", "units that wait, first page", { total: 19_991 }), []);
    assert.deepEqual(with_("leader", "units that wait, first page", { total: 0 }), [
      "leader (worked), units that wait, first page: 0 rows, expected 20000 or 19991",
    ]);
    assert.deepEqual(with_("leader-pool", "the pool, last page", { total: 20_000 }), [
      "leader-pool (worked), the pool, last page: 20000 rows, expected 20998",
    ]);
  });

  test("six units of 500 items are ruled on, each once, and the slowest of three counts", () => {
    for (const name of ["leader", "leader-trial", "leader-two"]) {
      const large = STATES.production.map((state) =>
        CASES[name](state).find((read) => read.name === "rule on 500 items"),
      );
      assert.deepEqual(
        large.map(({ leads }) => leads),
        [
          [4, 5, 6],
          [7, 8, 9],
        ],
      );
      for (const { times, worst } of large)
        assert.deepEqual({ times, worst }, { times: 3, worst: true });
    }
  });

  test("he rules on the first small unit, or on the one that is named", async (t) => {
    const asked = [];
    let state = "finalized";
    t.mock.method(globalThis, "fetch", async (url, { method = "GET", body } = {}) => {
      asked.push(`${method} ${url}`);
      if (body)
        asked.push(
          JSON.parse(body)
            .items.map(({ choice }) => choice)
            .join(),
        );
      const items = [{ outputType: "a", itemKey: "k" }];
      const data = url.startsWith("/leader-rulings?")
        ? { items: [{ unitId: "L" }, { unitId: "S" }] }
        : { state, reviewRevision: "1", arbitration: { items } };
      const json = { data };
      return { status: 200, json: async () => json, text: async () => JSON.stringify(json) };
    });
    const made = ["T", "U", "I", "A", "L", "M"];
    const go = (which, round) =>
      leaderRuleOnce({ base: "" }, {}, "/leader-rulings/U?r=1", made, which, round);

    assert.equal((await go("next")).status, 200);
    assert.deepEqual(asked, [
      "GET /leader-rulings?r=1",
      "GET /leader-rulings/S?r=1",
      "PUT /leader-rulings/S/leader-ruling?r=1",
      "reviewer",
    ]);
    for (const [round, unit] of ["L", "M"].entries()) {
      await go([4, 5], round);
      assert.equal(asked.at(-2), `PUT /leader-rulings/${unit}/leader-ruling?r=1`);
    }
    state = "disputed";
    await assert.rejects(go([4]), /left its unit in dispute/);
  });
});

describe("a page of the largest rulings in a browser", () => {
  const GOOD = { busy: 0.9, heap: 299, kept: UNITS };
  const judged = (change, tier = "lite") =>
    judge(tier, { [VIEW_CASE]: readsOfTheView({ ...GOOD, ...change }, STATES[tier]) }, [VIEW_CASE]);
  const what = (read) => `leader-rulings-browser (worked), ${read}`;

  test("300 MB, one second, and everything he chose", () => {
    for (const tier of Object.keys(STATES)) assert.deepEqual(judged({}, tier), []);
    assert.deepEqual(judged({ heap: 300, busy: 1 }), []);
    assert.deepEqual(judged({ heap: 300.1 }), [
      `${what("heap after a collection")}: 300.1 MB, limit 300 MB`,
    ]);
    assert.deepEqual(judged({ busy: 1.01 }), [`${what("longest task")}: 1.01 s, limit 1 s`]);
    assert.deepEqual(judged({ kept: 99 }), [
      `${what("choices and reasons kept")}: 99 rows, expected 100`,
    ]);
  });

  /** A page of which an observer reports what `report` makes of the time it was kept busy. */
  const watched = async (t, supportedEntryTypes, report) => {
    const { window, PerformanceObserver } = globalThis;
    t.after(() => Object.assign(globalThis, { window, PerformanceObserver }));
    globalThis.window = {};
    globalThis.PerformanceObserver = class {
      static supportedEntryTypes = supportedEntryTypes;
      constructor(tell) {
        this.tell = tell;
      }
      observe() {
        const durations = report();
        setTimeout(() => this.tell({ getEntries: () => durations }), 200);
      }
    };
    watchTasks();
    await proveWatched({ evaluate: (work, options) => work(options) }, 300);
    return globalThis.window.longTasks;
  };

  test("an observer that is dead or knows no long tasks fails the measuring", async (t) => {
    const told = [{ duration: 121 }];
    // The task that is made for it is not the page's own.
    assert.deepEqual(await watched(t, ["longtask"], () => told), []);
    const two = [{ duration: 90 }, { duration: 121 }, { duration: 700 }];
    assert.deepEqual(await watched(t, ["longtask"], () => two), [90, 700]);
    for (const [types, report] of [
      [["longtask"], () => []],
      [["longtask"], () => [{ duration: 60 }]],
      [["paint"], () => told],
      [undefined, () => told],
    ])
      await assert.rejects(watched(t, types, report), /does not report its long tasks/);
  });

  test("a number that is missing is a failure", () => {
    assert.deepEqual(judge("lite", {}, [VIEW_CASE]).length, 3);
    assert.deepEqual(judged({ heap: undefined }).length, 1);
    assert.deepEqual(judged({ busy: Number.NaN }), [`${what("longest task")}: not measured`]);
  });

  test("the amounts are those of the design", () => {
    assert.deepEqual([UNITS, ANSWER_BYTES, REASON_LENGTH], [100, 5 * 1024 * 1024, 500]);
    assert.equal(Buffer.byteLength(answerOf(100, "審核員")), ANSWER_BYTES);
    assert.equal(answerOf(1, "標記員").split("\n", 1)[0].length, "標記員 1：".length + 180);
    assert.equal(answerOf(1, "標記員", Infinity).includes("\n"), false);
    assert.equal(Buffer.byteLength(answerOf(1, "標記員", Infinity)), ANSWER_BYTES);
    assert.equal(reasonOf(1).length, REASON_LENGTH);
    assert.notEqual(reasonOf(1), reasonOf(2));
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

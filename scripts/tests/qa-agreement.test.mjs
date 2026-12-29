// The QA team's own agreement measure against the worked examples of Krippendorff (2011),
// "Computing Krippendorff's Alpha-Reliability", and the design of the demonstration data (#1489).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { expectedOutcome, nominalAlpha } from "../qa/agreement.mjs";
import {
  GOLD_MARK,
  ITEMS,
  LABELS,
  PROTECTED_COLUMNS,
  SAMPLES_PER_ROUND,
  datasetRecords,
} from "../qa/demo-data.mjs";

/** Turns one line of values per coder ("." for none) into one list per unit. */
function units(...coders) {
  const rows = coders.map((line) => line.split(" ").map((value) => (value === "." ? null : value)));
  return rows[0].map((_, index) => rows.map((row) => row[index]));
}

describe("nominalAlpha", () => {
  test("two coders, binary data (section A): 0.095", () => {
    const alpha = nominalAlpha(units("0 1 0 0 0 0 0 0 1 0", "1 1 1 0 0 1 0 0 0 0"));
    assert.equal(alpha.toFixed(3), "0.095");
  });

  test("two coders, five categories (section B): 0.692", () => {
    const alpha = nominalAlpha(units("a a b b d c c c e d d a", "b a b b b c c c e d d d"));
    assert.equal(alpha.toFixed(3), "0.692");
  });

  test("four coders with values missing (section C): 0.743", () => {
    const alpha = nominalAlpha(
      units(
        "1 2 3 3 2 1 4 1 2 . . .",
        "1 2 3 3 2 2 4 1 2 5 . 3",
        ". 3 3 3 2 3 4 2 2 5 1 .",
        "1 2 3 3 2 4 4 1 2 5 1 .",
      ),
    );
    assert.equal(alpha.toFixed(3), "0.743");
  });

  test("the order of the coders inside a unit does not matter", () => {
    assert.equal(
      nominalAlpha([
        ["x", "y", "y"],
        ["z", "z", "x"],
      ]),
      nominalAlpha([
        ["y", "x", "y"],
        ["x", "z", "z"],
      ]),
    );
  });

  test("full agreement is 1; nothing to compare, or one value only, is no number", () => {
    assert.equal(
      nominalAlpha([
        ["a", "a"],
        ["b", "b"],
      ]),
      1,
    );
    assert.equal(nominalAlpha([]), null);
    assert.equal(nominalAlpha([["a", null], ["b"]]), null);
    assert.equal(
      nominalAlpha([
        ["a", "a"],
        ["a", "a"],
      ]),
      null,
    );
  });
});

describe("expectedOutcome", () => {
  test("counts one dispute for every answer that differs from the standard one", () => {
    const drawn = [
      { no: 1, gold: "x", answers: { a: "x", b: "x", c: "x" } },
      { no: 2, gold: "y", answers: { a: "y", b: "x", c: "z" } },
      { no: 3, gold: "z", answers: { a: "x", b: "x", c: "x" } },
    ];
    const outcome = expectedOutcome(drawn);
    assert.equal(outcome.items, 3);
    assert.equal(outcome.submissions, 9);
    assert.deepEqual(outcome.itemsWithDisagreement, [2]);
    assert.equal(outcome.disputes, 5);
    assert.deepEqual(outcome.disputedItems, [
      { no: 2, annotators: ["b", "c"] },
      { no: 3, annotators: ["a", "b", "c"] },
    ]);
    // By hand: n = 9, x 7, y 1, z 1; observed 6 / 2 = 3 ordered pairs; expected 7*2 + 8 + 8 = 30.
    assert.equal(outcome.alpha.toFixed(4), (1 - (8 * 3) / 30).toFixed(4));
    assert.equal(outcome.verdict, "未通過");
  });
});

describe("the demonstration data", () => {
  test("has thirty different messages, and answers that are labels of the task", () => {
    assert.equal(ITEMS.length, 30);
    assert.equal(new Set(ITEMS.map(({ text }) => text)).size, 30);
    for (const { no, gold, answers } of ITEMS) {
      assert.ok(LABELS.includes(gold), `item ${String(no)}`);
      assert.deepEqual(Object.keys(answers), ["a", "b", "c"]);
      for (const label of Object.values(answers)) assert.ok(LABELS.includes(label));
    }
  });

  test("leaves records for the official run after two rounds", () => {
    assert.ok(ITEMS.length - 2 * SAMPLES_PER_ROUND > 0);
  });

  test("is answered right by everybody in twenty items and disputed in ten", () => {
    const quiet = ITEMS.filter(({ gold, answers }) =>
      Object.values(answers).every((label) => label === gold),
    );
    assert.equal(quiet.length, 20);
    assert.equal(expectedOutcome(ITEMS).disputedItems.length, 10);
  });

  test("marks every standard answer, and no record is declared a test record", () => {
    for (const record of datasetRecords()) {
      assert.ok(record.gold_label.startsWith(`${GOLD_MARK}-`));
      assert.equal(record.source_split, "train");
      for (const column of PROTECTED_COLUMNS) assert.ok(Object.hasOwn(record, column));
    }
  });
});

test("the expectation shares no code with the product", () => {
  for (const file of ["agreement.mjs", "demo-data.mjs"]) {
    const source = readFileSync(new URL(`../qa/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /^import .*(backend|frontend|openapi)/m, file);
    assert.doesNotMatch(source, /import\(|require\(/, file);
  }
});

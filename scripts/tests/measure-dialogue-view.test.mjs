// The rules of scripts/measure-dialogue-view.mjs: what counts, and what is too slow.
import assert from "node:assert/strict";
import test from "node:test";

import { LIMITS, itemOf, judge, summaryOf } from "../measure-dialogue-view.mjs";

const fine = { ready: [1, 2, 3], mark: [0.01, 0.02, 0.03], view: [0.1, 0.2, 0.3] };
const measured = (more = {}) => [
  ...[25, 500, 20_000].map((turns) => ({
    turns,
    blocks: 1,
    times: turns === 20_000 ? fine : { ready: [0.1], mark: [0.01], view: [0.01] },
    ...more[turns],
  })),
];

test("the middle one counts, and the longest is told as well", () => {
  assert.deepEqual(summaryOf([3, 1, 9, 2, 4]), { median: 3, longest: 9 });
  assert.deepEqual(summaryOf([5]), { median: 5, longest: 5 });
});

test("the limits are those of dialogue-answering D5 and its system design", () => {
  assert.deepEqual(LIMITS[20_000], { ready: 4, mark: 0.3, view: 1 });
  assert.deepEqual(LIMITS[500], { ready: 0.5, mark: 0.1, view: 0.1 });
  assert.deepEqual(LIMITS[25], { ready: 0.2, mark: 0.05, view: 0.05 });
});

test("one that is as slow as its limit passes, and a slower one is named", () => {
  assert.deepEqual(judge(measured()), []);
  const at = { times: { ...fine, mark: [0.3, 0.3, 9] } };
  assert.deepEqual(judge(measured({ 20_000: at })), []);
  const over = { times: { ...fine, mark: [0.1, 0.31, 0.4] } };
  assert.deepEqual(judge(measured({ 20_000: over })), [
    "20,000 turns, mark: 0.31 s, the limit is 0.3 s",
  ]);
});

test("what is missing counts as broken, and two blocks have no limit", () => {
  assert.deepEqual(judge(measured().slice(1)), ["25 turns: not measured"]);
  const none = { times: { ...fine, view: [] } };
  assert.deepEqual(judge(measured({ 20_000: none })), ["20,000 turns, view: not measured"]);
  const slow = { turns: 20_000, blocks: 2, times: { ready: [99], mark: [99], view: [99] } };
  assert.deepEqual(judge([...measured(), slow]), []);
});

test("an item has every turn, and a stored mark in one of four, for each block", () => {
  const { fields, answer } = itemOf({ turns: 500, blocks: 2 });
  assert.equal(fields[0].turns.length, 500);
  assert.equal(answer.outputs.length, 2);
  for (const { value } of answer.outputs) {
    assert.equal(value.spans.length, 125);
    for (const { text, start, end, utterance } of value.spans)
      assert.equal(fields[0].turns[utterance - 1].text.slice(start, end), text);
  }
});

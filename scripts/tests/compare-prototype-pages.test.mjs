// Tests for scripts/compare-prototype-pages.mjs that need no browser: the command
// line, the batch, how two pages are compared, how a difference is sorted, and
// the environment the product under comparison starts in.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  comparePages,
  exitCode,
  formatReport,
  parseArgs,
  parseBatch,
  sortDifferences,
} from "../compare-prototype-pages.mjs";
import { ownEnvironment } from "../prototype-pages/stack.mjs";
import taskManagement, { prototypeTasks } from "../prototype-pages/task-management.mjs";

const VIEW = {
  name: "v",
  prototype: { url: "pages/p.html" },
  frontend: { url: "/x" },
};
const batch = (view = {}, rest = {}) => ({ views: [{ ...VIEW, ...view }], ...rest });
const RESULT = { address: "", dialog: "", focus: "", "scrolls sideways": "no" };
const page = (given = {}) => ({ controls: [], words: [], result: RESULT, ...given });
const control = (kind, name, ...states) => ({ kind, name, states });
const lines = (a, b) => comparePages(page(a), page(b)).map(({ part, line }) => `${part} ${line}`);

test("the command needs one batch and a place for the pictures", () => {
  const args = parseArgs(["task-management", "--out", "/tmp/x", "--views", "list, new-"]);
  assert.deepEqual(args, {
    batch: "task-management",
    out: "/tmp/x",
    views: ["list", "new-"],
    list: false,
  });
  assert.equal(parseArgs(["task-management", "--list"]).list, true);
  for (const argv of [[], ["a"], ["a", "b", "--out", "x"], ["../a", "--out", "x"], ["a", "--no"]])
    assert.throws(() => parseArgs(argv), /usage/);
});

test("a batch gets its defaults, and an unknown key or value names its place", () => {
  const { views, known } = parseBatch(batch());
  assert.equal(views[0].width, 1470);
  assert.equal(views[0].theme, "light");
  assert.equal(views[0].as, "main");
  assert.deepEqual(views[0].parts, ["control", "words", "result", "style"]);
  assert.deepEqual(known, []);
  assert.throws(() => parseBatch(batch({ colour: 1 })), /views\[0\] \(v\): unknown key colour/);
  assert.throws(() => parseBatch(batch({ theme: "blue" })), /theme must be one of/);
  assert.throws(() => parseBatch(batch({ parts: ["order"] })), /parts must be one of/);
  assert.throws(() => parseBatch(batch({ name: "A b" })), /small letters/);
  assert.throws(() => parseBatch({ views: [VIEW, VIEW] }), /two views are named v/);
});

test("a state only the product has needs no prototype side", () => {
  const [view] = parseBatch(batch({ prototype: undefined })).views;
  assert.equal(view.prototype, null);
});

test("a known difference needs a ruling, an open one what the spec says", () => {
  const entry = { id: "K1", what: "w", match: /x/ };
  assert.throws(() => parseBatch(batch({}, { known: [entry] })), /known\[0\]\.ruling/);
  assert.throws(() => parseBatch(batch({}, { open: [entry] })), /open\[0\]\.spec/);
  assert.throws(
    () => parseBatch(batch({}, { known: [{ ...entry, ruling: "r", match: "x" }] })),
    /match must be a pattern/,
  );
  const twice = { known: [{ ...entry, ruling: "r" }], open: [{ ...entry, spec: "s" }] };
  assert.throws(() => parseBatch(batch({}, twice)), /two entries have the id K1/);
});

test("the same page has no difference, whatever the order", () => {
  const a = { controls: [control("button", "A"), control("link", "B")], words: ["x", "y"] };
  const b = { controls: [control("link", "B"), control("button", "A")], words: ["y", "x"] };
  assert.deepEqual(lines(a, b), []);
});

test("a control that is missing, added or in another state is a difference", () => {
  assert.deepEqual(
    lines(
      { controls: [control("button", "A"), control("button", "Next"), control("link", "Gone")] },
      {
        controls: [
          control("button", "A"),
          control("button", "Next", "disabled"),
          control("tab", "New"),
        ],
      },
    ),
    [
      'control differs: button "Next" -> button "Next" (disabled)',
      'control only in the prototype: link "Gone"',
      'control only in the product: tab "New"',
    ],
  );
});

test("controls are counted, not only named", () => {
  const remove = control("button", "Remove");
  assert.deepEqual(lines({ controls: [remove, remove] }, { controls: [remove] }), [
    'control only in the prototype: button "Remove"',
  ]);
});

test("words drawn in one box or in several are the same words", () => {
  assert.deepEqual(lines({ words: ["text string", "a"] }, { words: ["text", "string", "a"] }), []);
  assert.deepEqual(lines({ words: ["text", "string"] }, { words: ["text string"] }), []);
  assert.deepEqual(lines({ words: ["text string"] }, { words: ["text"] }), [
    "words only in the prototype: text string",
    "words only in the product: text",
  ]);
});

test("where the steps led is compared", () => {
  const after = { result: { ...RESULT, address: "status=draft", dialog: "Leave?" } };
  assert.deepEqual(lines({}, after), [
    "result address: none -> status=draft",
    "result dialog: none -> Leave?",
  ]);
});

test("a difference is known, open or new, and an entry can be about some views", () => {
  const lists = {
    known: [{ id: "K1", what: "w", ruling: "r", match: /^a/, views: /^list/, in: "words" }],
    open: [{ id: "O1", what: "w", spec: "s", match: /^a/ }],
  };
  const sorted = sortDifferences(
    [
      { view: "list-x", part: "words", line: "a" },
      { view: "list-x", part: "control", line: "a" },
      { view: "new-x", part: "words", line: "a" },
      { view: "new-x", part: "words", line: "b" },
    ],
    lists,
  );
  assert.deepEqual(
    sorted.map(({ status, id }) => [status, id]),
    [
      ["KNOWN", "K1"],
      ["OPEN", "O1"],
      ["OPEN", "O1"],
      ["NEW", null],
    ],
  );
  assert.equal(exitCode({ sorted, errors: [] }), 1);
  assert.equal(exitCode({ sorted: sorted.slice(0, 3), errors: [] }), 0);
  assert.equal(exitCode({ sorted: [], errors: ["e"] }), 2);
});

test("the report folds the views of one difference and names entries nothing matches", () => {
  const lists = {
    known: [
      { id: "K1", what: "first", ruling: "https://ruling", match: /^a/ },
      { id: "K2", what: "second", ruling: "https://other", match: /^zz/ },
    ],
    open: [],
  };
  const differences = ["v1", "v2"].flatMap((view) => [
    { view, part: "words", line: "a" },
    { view, part: "words", line: "b" },
  ]);
  const given = {
    sorted: sortDifferences(differences, lists),
    errors: [],
    refused: [],
    views: 2,
    batch: lists,
  };
  const report = formatReport({ ...given, whole: true });
  assert.match(report, /- words · b {2}\[v1, v2\]/);
  assert.match(report, /### K1 first\n\nhttps:\/\/ruling/);
  assert.match(report, /## Entries nothing matches\n\n- K2 second/);
  assert.doesNotMatch(formatReport({ ...given, whole: false }), /Entries nothing matches/);
});

test("the product starts without the developer's own data and secrets", () => {
  const env = ownEnvironment(
    { PATH: "/bin", DATABASE_URL: "x", REDIS_URL: "x", AUTH_SECRET: "x", COMPARE_PASSWORD: "x" },
    { REDIS_URL: "closed" },
  );
  assert.deepEqual(env, { PATH: "/bin", REDIS_URL: "closed" });
});

test("the task management batch is valid and shows the prototype's own tasks", () => {
  const { views } = parseBatch(taskManagement);
  assert.ok(views.length > 40);
  assert.ok(prototypeTasks().every((task) => task.nameZh && task.status && task.updatedAt));
});

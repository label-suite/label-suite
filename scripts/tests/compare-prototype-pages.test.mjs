// Tests for scripts/compare-prototype-pages.mjs that need no browser: the command
// line, the batch, how two pages are compared, how a difference is sorted, and
// the environment the product under comparison starts in.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { test } from "node:test";

import {
  comparePages,
  exitCode,
  formatReport,
  parseArgs,
  parseBatch,
  sortDifferences,
} from "../compare-prototype-pages.mjs";
import {
  freePorts,
  makeRunFolder,
  ownEnvironment,
  PortTaken,
  serve,
  withFreePorts,
} from "../prototype-pages/stack.mjs";
import taskManagement, { prototypeTasks } from "../prototype-pages/task-management.mjs";

const VIEW = {
  name: "v",
  prototype: { url: "pages/p.html" },
  frontend: { url: "/x" },
};
const batch = (view = {}, rest = {}) => ({ views: [{ ...VIEW, ...view }], ...rest });
const RESULT = { address: "", dialog: "", focus: "", "scrolls sideways": "no" };
const page = (given = {}) => ({ controls: [], words: [], texts: [], result: RESULT, ...given });
const control = (kind, name, ...states) => ({ kind, name, states });
const lines = (a, b) => comparePages(page(a), page(b)).map(({ part, line }) => `${part} ${line}`);

test("the command needs one batch and a place for the pictures", () => {
  const args = parseArgs(["task-management", "--out", "/tmp/x", "--views", "list, new-"]);
  assert.deepEqual(args, {
    batch: "task-management",
    // Windows puts a drive before it.
    out: resolve("/tmp/x"),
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
  assert.deepEqual(views[0].parts, ["control", "words", "text", "result", "style"]);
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
  const entry = { id: "K1", what: "w", match: ["x"] };
  assert.throws(() => parseBatch(batch({}, { known: [entry] })), /known\[0\]\.ruling/);
  assert.throws(() => parseBatch(batch({}, { open: [entry] })), /open\[0\]\.spec/);
  for (const match of [/^x$/, [], [""], [/x/], [/^x/], [/x$/], [/^x$/m], [/^x$/g], [/^x$/y]])
    assert.throws(
      () => parseBatch(batch({}, { known: [{ ...entry, ruling: "r", match }] })),
      /match must be a list of whole lines/,
    );
  const moving = { ...entry, ruling: "r", views: /^v/g };
  assert.throws(() => parseBatch(batch({}, { known: [moving] })), /views must be a pattern/);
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
    known: [{ id: "K1", what: "w", ruling: "r", match: ["a"], views: /^list/, in: "words" }],
    open: [{ id: "O1", what: "w", spec: "s", match: ["a"] }],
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
      { id: "K1", what: "first", ruling: "https://ruling", match: ["a"] },
      { id: "K1-b", what: "first again", ruling: "https://ruling", match: ["b"] },
      { id: "K2", what: "second", ruling: "https://other", match: ["zz"] },
    ],
    open: [],
  };
  const differences = ["v1", "v2"].flatMap((view) => [
    { view, part: "words", line: "a" },
    { view, part: "words", line: "b" },
    { view, part: "words", line: "c" },
  ]);
  const given = {
    sorted: sortDifferences(differences, lists),
    errors: [],
    refused: [],
    views: 2,
    batch: lists,
  };
  const report = formatReport({ ...given, whole: true });
  assert.match(report, /- words · c {2}\[v1, v2\]/);
  assert.match(report, /2 new, 0 open and 1 known difference/);
  assert.match(report, /### K1 first\n\nhttps:\/\/ruling/);
  assert.match(report, /## Entries nothing matches\n\n- K2 second/);
  assert.doesNotMatch(formatReport({ ...given, whole: false }), /Entries nothing matches/);
});

test("a text of several lines is compared line by line, with its order", () => {
  const text = (...all) => ({ texts: [{ name: "YAML", lines: all }] });
  assert.deepEqual(lines(text("a:", "  b: 1"), text("a:", "  b: 1")), []);
  assert.deepEqual(lines(text("a:", "  b: 1"), text("a:", "  b: 1", "  c: null")), [
    'text "YAML" only in the product:   c: null',
  ]);
  assert.deepEqual(lines(text("b: 1", "c: 2"), text("c: 2", "b: 1")), [
    'text "YAML" has its lines in another order',
  ]);
  assert.deepEqual(lines(text("a:", "  b: 1"), text("a:", "b: 1")), [
    'text "YAML" only in the prototype:   b: 1',
    'text "YAML" only in the product: b: 1',
  ]);
});

test("the product gets only what it needs to run, and nothing of the developer's", () => {
  const secrets = ["DATABASE_URL", "AUTH_SECRET", "DATASET_DIGEST_KEY", "COMPARE_PASSWORD"];
  const given = { PATH: "/bin", HOME: "/h", REDIS_URL: "x", MADE_UP_TOMORROW: "x" };
  for (const name of secrets) given[name] = "x";
  assert.deepEqual(ownEnvironment(given, { REDIS_URL: "closed" }), {
    PATH: "/bin",
    HOME: "/h",
    REDIS_URL: "closed",
  });
});

test("each run has a folder of its own and removes only that one", () => {
  const runs = mkdtempSync(join(tmpdir(), "compare-runs-"));
  try {
    writeFileSync(join(runs, "of-an-e2e-run"), "");
    mkdirSync(join(runs, "prototype-comparison"));
    const removals = [];
    const [first, second] = [1, 2].map(() => makeRunFolder((step) => removals.push(step), runs));
    assert.notEqual(first, second);
    writeFileSync(join(first, "a.db"), "");
    removals[0]();
    assert.deepEqual(
      readdirSync(runs).sort(),
      ["of-an-e2e-run", "prototype-comparison", basename(second)].sort(),
    );
  } finally {
    rmSync(runs, { recursive: true, force: true });
  }
});

test("free ports are never the same one", async () => {
  const ports = await freePorts(20);
  assert.equal(new Set(ports).size, 20);
});

test("a port that was taken is tried again with new ones, another error is not", async () => {
  const seen = [];
  let next = 1;
  const find = async () => [next++, next++];
  const start = async (ports) => {
    seen.push(ports);
    if (seen.length < 3) throw new PortTaken("taken");
    return ports;
  };
  assert.deepEqual(await withFreePorts(start, { find }), [5, 6]);
  const never = async () => {
    throw new PortTaken("taken");
  };
  await assert.rejects(withFreePorts(never, { find, attempts: 2 }), PortTaken);
  const broken = async () => {
    seen.push("broken");
    throw new Error("broken");
  };
  await assert.rejects(withFreePorts(broken, { find }), /broken/);
  assert.equal(seen.filter((entry) => entry === "broken").length, 1);
});

test("a server on a port somebody else has is a taken port, not a started one", async () => {
  // The other program answers on the port, which must not pass for our server.
  const other = createServer((request, response) => response.end("ok"));
  await new Promise((done) => other.listen(0, "localhost", done));
  const { port } = other.address();
  const folder = mkdtempSync(join(tmpdir(), "compare-serve-"));
  const code = `require("node:http").createServer((q, r) => r.end("ok")).listen(${port}, "localhost", () => console.log("running on ${port}"))`;
  const server = serve("fake", process.execPath, ["-e", code], {
    cwd: folder,
    env: process.env,
    log: join(folder, "fake.log"),
    listening: `running on ${port}`,
  });
  try {
    await assert.rejects(server.up(`http://localhost:${port}`), PortTaken);
  } finally {
    await server.stop();
    await new Promise((done) => other.close(done));
    rmSync(folder, { recursive: true, force: true });
  }
});

const lists = parseBatch(taskManagement);
const statusOf = (view, part, line) => sortDifferences([{ view, part, line }], lists)[0].id;

test("what only looks like a registered difference stays new", () => {
  const code = '"YAML / JSON 設定"';
  const single = "new-config-single-dim";
  assert.equal(
    statusOf(single, "text", `${code} only in the prototype:   - type: single_dim`),
    "K16",
  );
  for (const [view, part, line] of [
    // The ruling is about the two keys, not about other keys or their order.
    [single, "text", `${code} only in the product:       scale: 5`],
    [single, "text", `${code} has its lines in another order`],
    [
      "new-config-relation-identification",
      "text",
      `${code} only in the prototype:         - causes`,
    ],
    ["new-config-relation-identification", "words", "only in the product: hates"],
    ["new-config-relation-identification", "words", "only in the product: 高血壓 (0,4)"],
    ["new-config-entity-recognition", "words", "only in the product: (2, 5)"],
    [
      "new-config-multi-label-hierarchical",
      "text",
      `${code} only in the product:           color: ""`,
    ],
    // A ruling about some output types says nothing about the others.
    [
      "new-config-single-label",
      "control",
      'only in the product: switch "允許無法判定 (Bypass)" (disabled, on)',
    ],
    [
      "new-config-single-label",
      "words",
      "only in the product: 這種輸出類型一律允許無法判定：文字裡可能沒有東西可標，標記員要有辦法送出。",
    ],
    ["new-config-single-label", "control", 'only in the product: button "套用預設範本：多標籤"'],
    ["new-config-single-label", "words", "only in the prototype: 4"],
    ["new-basics-blank", "words", "only in the product: 請先選擇輸入類型"],
    ["new-basics-blank", "words", "only in the product: New Task"],
    // A choice that got lost on one side.
    ["new-basics-filled", "control", 'only in the product: checkbox "分類"'],
    ["new-startup", "control", 'only in the product: switch "資料隔離"'],
    ["new-config-single-label", "control", 'differs: button "negative" -> button "negative" (on)'],
    ["new-config-single-label", "control", 'only in the prototype: textbox "" (value lost)'],
    // Another value of a property that is registered, and another property.
    ["new-basics-filled", "style", "next button padding: 10px 20px -> 0px 40px"],
    ["new-basics-filled", "style", "next button border-radius: 8px -> 0px"],
    ["list-default", "style", "title font-size: 28px -> 20px"],
    ["list-delete-failed", "style", "error notice color: rgb(255 255 255) -> rgb(0 0 0)"],
    // The right words on a page they are not registered for.
    ["list-default", "words", "only in the product: 5"],
    ["list-default", "control", 'only in the product: button "刪除"'],
  ])
    assert.equal(statusOf(view, part, line), null, `${view}: ${line}`);
});

test("the task management batch is valid and shows the prototype's own tasks", () => {
  const { views } = parseBatch(taskManagement);
  assert.ok(views.length > 40);
  assert.ok(prototypeTasks().every((task) => task.nameZh && task.status && task.updatedAt));
});

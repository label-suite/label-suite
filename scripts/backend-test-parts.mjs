#!/usr/bin/env node
// backend-test-parts.mjs — split the backend tests into parts and check that the parts together
// ran every test exactly once (issue #1168). Run from the repository root or from backend/.
//
//   node scripts/backend-test-parts.mjs select <part> <parts> <out>
//   node scripts/backend-test-parts.mjs check <collected.txt> <directory of JUnit reports>
//   node scripts/backend-test-parts.mjs weigh <directory of JUnit reports>
//
// `select` writes the test files of one part, one per line, for `pytest @<out>`. Files are never
// split, so tests that share a file stay on one machine. The split is computed from the files in
// the checkout: the heaviest file first, each to the part with the least weight so far. A new
// test file therefore gets a part without being listed anywhere.
//
// Weights come from backend/tests/part-weights.json: the files that take much longer than the
// others, and one weight for all the rest. They only balance the parts. A file missing from the
// list, or listed but gone, never changes which tests run. `weigh` prints a new list from the
// reports of a run (all parts, both databases).
//
// `check` compares the reports of all parts with `pytest --collect-only -q`, which knows nothing
// about the split. A test in no report, in two, or on no list fails the check.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { attribute } from "./check-junit-skips.mjs";

const BACKEND = fileURLToPath(new URL("../backend/", import.meta.url));
const WEIGHTS = join(BACKEND, "tests", "part-weights.json");
/** pytest's default `python_files`; backend/pyproject.toml does not change it. */
const TEST_FILE = /(^|\/)(test_[^/]*|[^/]*_test)\.py$/;
/** `weigh` lists a file by name when it takes at least this many times the average file. */
const HEAVY = 3;

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Every file below a directory, as sorted relative paths with forward slashes. */
export function filesBelow(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(directory, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort(byText);
}

/** The backend test files, relative to backend/. */
function testFiles() {
  return filesBelow(join(BACKEND, "tests"))
    .map((path) => `tests/${path}`)
    .filter((path) => TEST_FILE.test(path));
}

/**
 * Split files into parts of about the same weight. The result depends only on the arguments.
 *
 * @param {string[]} files
 * @param {{files: Record<string, number>, others: number}} weights
 * @param {number} parts
 * @returns {string[][]} the sorted files of each part
 */
export function split(files, weights, parts) {
  const weightOf = (file) => weights.files[file] ?? weights.others;
  const result = Array.from({ length: parts }, () => ({ total: 0, files: [] }));
  for (const file of [...files].sort((a, b) => weightOf(b) - weightOf(a) || byText(a, b))) {
    const lightest = result.reduce((least, part) => (part.total < least.total ? part : least));
    lightest.files.push(file);
    lightest.total += weightOf(file);
  }
  return result.map((part) => part.files.sort(byText));
}

/**
 * The test cases of one JUnit report as `{ id, seconds }`, where id is `classname::name`.
 *
 * @throws {Error} when the report does not list as many cases as it declares
 */
export function reportCases(xml) {
  const cases = [...xml.matchAll(/<testcase\b([^>]*)>/g)].map(([, attrs]) => ({
    id: `${attribute(attrs, "classname")}::${attribute(attrs, "name")}`,
    seconds: Number(attribute(attrs, "time")),
  }));
  const declared = [...xml.matchAll(/<testsuite\b([^>]*)>/g)].reduce(
    (sum, [, attrs]) => sum + Number(attribute(attrs, "tests")),
    0,
  );
  if (declared !== cases.length) {
    throw new Error(`the report declares ${declared} tests but lists ${cases.length}`);
  }
  return cases;
}

/** The `classname::name` pytest's JUnit report gives a node id. */
export function junitId(nodeId) {
  const bracket = nodeId.indexOf("[");
  const address = bracket === -1 ? nodeId : nodeId.slice(0, bracket);
  const parameters = bracket === -1 ? "" : nodeId.slice(bracket);
  const [file, ...names] = address.split("::");
  const name = names.pop();
  const classname = [file.replace(/\.py$/, "").replaceAll("/", "."), ...names].join(".");
  return `${classname}::${name}${parameters}`;
}

/**
 * The tests in the output of `pytest --collect-only -q`: node ids up to the first blank line.
 *
 * @throws {Error} when their number is not the one pytest reports at the end
 */
export function collectedTests(output) {
  const lines = output.split(/\r?\n/);
  const nodeIds = lines.slice(0, lines.indexOf(""));
  const declared = Number(/^(\d+)(?:\/\d+)? tests? collected/m.exec(output)?.[1]);
  if (nodeIds.length === 0 || nodeIds.length !== declared) {
    throw new Error(`the list has ${nodeIds.length} tests, pytest collected ${declared}`);
  }
  return nodeIds.map(junitId);
}

/**
 * Every way the reports differ from "each collected test ran exactly once".
 *
 * @param {string[]} collected ids
 * @param {string[][]} reports the ids of each report
 * @returns {string[]}
 */
export function partProblems(collected, reports) {
  const times = new Map();
  for (const id of reports.flat()) times.set(id, (times.get(id) ?? 0) + 1);
  const listed = new Set(collected);
  const problems = [];
  if (listed.size !== collected.length) problems.push("two collected tests have the same name");
  for (const id of listed) {
    const count = times.get(id) ?? 0;
    if (count === 0) problems.push(`not run: ${id}`);
    if (count > 1) problems.push(`run ${count} times: ${id}`);
  }
  for (const id of times.keys()) if (!listed.has(id)) problems.push(`not collected: ${id}`);
  return problems;
}

/** A weight list from the seconds each file took; files no longer in the checkout are left out. */
export function weigh(files, cases) {
  const seconds = new Map(files.map((file) => [file, 0]));
  const modules = new Map(files.map((file) => [junitId(`${file}::`).slice(0, -2), file]));
  for (const { id, seconds: time } of cases) {
    // The class name is the module, plus the test class if there is one.
    let module = id.slice(0, id.indexOf("::"));
    while (module !== "" && !modules.has(module)) {
      module = module.slice(0, Math.max(0, module.lastIndexOf(".")));
    }
    const file = modules.get(module);
    if (file) seconds.set(file, seconds.get(file) + time);
  }
  const all = [...seconds];
  const average = (entries) =>
    entries.reduce((sum, [, time]) => sum + time, 0) / Math.max(1, entries.length);
  const limit = HEAVY * average(all);
  const heavy = all.filter(([, time]) => time >= limit && time > 0);
  return {
    others: Math.max(1, Math.round(average(all.filter(([, time]) => time < limit)))),
    files: Object.fromEntries(heavy.map(([file, time]) => [file, Math.round(time)])),
  };
}

function readReports(directory) {
  return filesBelow(directory)
    .filter((path) => path.endsWith(".xml"))
    .map((path) => ({ path, cases: reportCases(readFileSync(join(directory, path), "utf8")) }));
}

function select(part, parts, out) {
  if (!(Number.isInteger(parts) && Number.isInteger(part) && part >= 1 && part <= parts)) {
    throw new Error(`there is no part ${part} of ${parts}`);
  }
  const files = testFiles();
  const selected = split(files, JSON.parse(readFileSync(WEIGHTS, "utf8")), parts)[part - 1];
  // pytest without a file would run every test.
  if (selected.length === 0) throw new Error(`part ${part} of ${parts} has no test file`);
  writeFileSync(out, `${selected.join("\n")}\n`);
  console.log(`Part ${part} of ${parts}: ${selected.length} of ${files.length} test files`);
}

function check(listPath, directory) {
  const collected = collectedTests(readFileSync(listPath, "utf8"));
  const reports = readReports(directory);
  for (const { path, cases } of reports) {
    const seconds = cases.reduce((sum, test) => sum + test.seconds, 0);
    console.log(`${path}: ${cases.length} tests, ${Math.round(seconds)} s of test time`);
  }
  console.log(`Collected: ${collected.length}`);
  const problems = partProblems(
    collected,
    reports.map(({ cases }) => cases.map((test) => test.id)),
  );
  for (const problem of problems) console.log(`::error::${problem}`);
  return problems.length === 0 ? 0 : 1;
}

function main([command, ...args]) {
  if (command === "select" && args.length === 3) {
    select(Number(args[0]), Number(args[1]), args[2]);
    return 0;
  }
  if (command === "check" && args.length === 2) return check(...args);
  if (command === "weigh" && args.length === 1) {
    const cases = readReports(args[0]).flatMap((report) => report.cases);
    if (cases.length === 0) throw new Error(`no test in the reports below ${args[0]}`);
    console.log(JSON.stringify(weigh(testFiles(), cases), null, 2));
    return 0;
  }
  console.error(
    "usage: backend-test-parts.mjs select <part> <parts> <out>\n" +
      "       backend-test-parts.mjs check <collected.txt> <directory of JUnit reports>\n" +
      "       backend-test-parts.mjs weigh <directory of JUnit reports>",
  );
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`backend-test-parts: ${error.message}`);
    process.exitCode = 1;
  }
}

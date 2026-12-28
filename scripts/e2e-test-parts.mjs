#!/usr/bin/env node
// e2e-test-parts.mjs — split the e2e journeys into parts of about the same time (issue #1353).
// Run from the repository root.
//
//   node scripts/e2e-test-parts.mjs select <project> <part> <parts> <list.json> <out>
//   node scripts/e2e-test-parts.mjs weigh <project> <directory of the parts' reports>
//
// Playwright's own --shard gives every part the same number of tests, whatever they cost, so the
// annotation journeys all ended up in one part that took twice as long as the others.
//
// `select` writes the spec files of one part, one per line, for `playwright test --project=<project>
// <files>`. <list.json> comes from `playwright test --list --reporter=json`, so the files are the
// ones the config gives the project; nothing repeats its ignore lists. Files are never split. The
// split is the backend's (scripts/backend-test-parts.mjs): the heaviest file first, each to the part
// with the least weight so far.
//
// Weights come from e2e/part-weights.json: the seconds of every file, and `others`, their average,
// for a file that is not on the list yet. They only balance the parts: a file missing from the list,
// or listed but gone, never changes which tests run. `weigh` prints a new list from the reports of a
// run. That the parts together ran every test once is judged by scripts/check-e2e-parts.mjs.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { filesBelow, split } from "./backend-test-parts.mjs";

const WEIGHTS = fileURLToPath(new URL("../e2e/part-weights.json", import.meta.url));

/** The seconds each spec file of a project took in a Playwright JSON report; 0 in a list. */
export function fileSeconds(report, project) {
  const seconds = new Map();
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const { projectName, results } of spec.tests) {
        if (projectName !== project) continue;
        // A retry costs time too, so every result counts.
        const time = results.reduce((sum, result) => sum + result.duration / 1000, 0);
        seconds.set(spec.file, (seconds.get(spec.file) ?? 0) + time);
      }
    }
    for (const child of suite.suites ?? []) walk(child);
  };
  walk(report);
  return seconds;
}

/** The weight list for the seconds of each file. */
export function weightList(seconds) {
  const files = [...seconds].sort(([a], [b]) => (a < b ? -1 : 1));
  const total = files.reduce((sum, [, time]) => sum + time, 0);
  return {
    others: Math.max(1, Math.round(total / files.length)),
    files: Object.fromEntries(files.map(([file, time]) => [file, Math.max(1, Math.round(time))])),
  };
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function select(project, part, parts, listPath, out) {
  if (!(Number.isInteger(parts) && Number.isInteger(part) && part >= 1 && part <= parts)) {
    throw new Error(`there is no part ${part} of ${parts}`);
  }
  const files = [...fileSeconds(readJson(listPath), project).keys()];
  const selected = split(files, readJson(WEIGHTS), parts)[part - 1];
  // Playwright without a file would run every test of the project.
  if (selected.length === 0) {
    throw new Error(`part ${part} of ${parts} of the project ${project} has no spec file`);
  }
  writeFileSync(out, `${selected.join("\n")}\n`);
  console.log(`${project}, part ${part} of ${parts}: ${selected.length} of ${files.length} files`);
}

function weigh(project, directory) {
  const seconds = new Map();
  for (const path of filesBelow(directory).filter((name) => name.endsWith(".json"))) {
    for (const [file, time] of fileSeconds(readJson(join(directory, path)), project)) {
      seconds.set(file, (seconds.get(file) ?? 0) + time);
    }
  }
  if (seconds.size === 0)
    throw new Error(`no test of ${project} in the reports below ${directory}`);
  console.log(JSON.stringify(weightList(seconds), null, 2));
}

function main([command, ...args]) {
  if (command === "select" && args.length === 5) {
    select(args[0], Number(args[1]), Number(args[2]), args[3], args[4]);
    return 0;
  }
  if (command === "weigh" && args.length === 2) {
    weigh(...args);
    return 0;
  }
  console.error(
    "usage: e2e-test-parts.mjs select <project> <part> <parts> <list.json> <out>\n" +
      "       e2e-test-parts.mjs weigh <project> <directory of the parts' reports>",
  );
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`e2e-test-parts: ${error.message}`);
    process.exitCode = 1;
  }
}

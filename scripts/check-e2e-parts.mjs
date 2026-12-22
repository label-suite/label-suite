#!/usr/bin/env node
// check-e2e-parts.mjs — fail when the e2e parts together did not run every test
// exactly once (issue #1165).
//
//   node scripts/check-e2e-parts.mjs <list.json> <directory of the parts' reports>
//
// Both sides are Playwright JSON reports: <list.json> comes from
// `playwright test --list`, and the directory holds one report per part. A test
// ran when it has a result other than "skipped", so a test nobody ran, or one
// that skipped itself, fails the check. The setup project must run in every
// part, because each part has its own database; no other test may run twice.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Every test of a JSON report as `{ name, setup, ran }`. */
function testsOf(path) {
  const walk = (suite, titles) => [
    ...(suite.specs ?? []).flatMap((spec) =>
      spec.tests.map((test) => ({
        name: `[${test.projectName}] ${[`${titles[0]}:${spec.line}`, ...titles.slice(1), spec.title].join(" › ")}`,
        setup: test.projectName === "setup",
        ran: test.results.some((result) => result.status !== "skipped"),
      })),
    ),
    ...(suite.suites ?? []).flatMap((child) => walk(child, [...titles, child.title])),
  ];
  return walk(JSON.parse(readFileSync(path, "utf8")), []);
}

const [listPath, partsDirectory] = process.argv.slice(2);
if (!listPath || !partsDirectory) {
  console.error("usage: check-e2e-parts.mjs <list.json> <directory of part reports>");
  process.exit(2);
}

const listed = new Map(testsOf(listPath).map((test) => [test.name, test]));
const setupNames = [...listed.values()].filter((test) => test.setup).map((test) => test.name);
const timesRun = new Map();
const problems = [];
for (const file of readdirSync(partsDirectory).sort()) {
  const ran = testsOf(join(partsDirectory, file)).filter((test) => test.ran);
  console.log(`${file}: ${ran.length} ran`);
  for (const { name } of ran) timesRun.set(name, (timesRun.get(name) ?? 0) + 1);
  for (const name of setupNames) {
    if (!ran.some((test) => test.name === name)) problems.push(`setup not run by ${file}: ${name}`);
  }
}
console.log(`All parts: ${listed.size} listed, ${timesRun.size} ran`);

if (listed.size === 0) problems.push("the list has no test");
for (const { name, setup } of listed.values()) {
  const times = timesRun.get(name) ?? 0;
  if (times === 0) problems.push(`not run: ${name}`);
  if (times > 1 && !setup) problems.push(`run by ${times} parts: ${name}`);
}
for (const name of timesRun.keys()) {
  if (!listed.has(name)) problems.push(`not on the list: ${name}`);
}
for (const problem of problems) console.log(`::error::${problem}`);
process.exit(problems.length === 0 ? 0 : 1);

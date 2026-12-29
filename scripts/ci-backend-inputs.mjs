#!/usr/bin/env node
// ci-backend-inputs.mjs — the pass record of a backend test job (issue #1039, item 3).
//
//   node scripts/ci-backend-inputs.mjs hash --job <name> [--identity <key>=<value>]...
//   node scripts/ci-backend-inputs.mjs write-record --job <name> --hash <hex> --out <file>
//                                      [--identity <key>=<value>]...
//   node scripts/ci-backend-inputs.mjs check-record --job <name> --hash <hex> --record <file>
//
// `hash` hashes every input a backend job's result depends on, read from the commit CI checked
// out (for a pull request, its merge with the base branch):
//   - the mode and blob id of every tracked file in BACKEND_RECORD_INPUTS, the same list the
//     `changes` job routes the backend group with (scripts/ci-changed-paths.mjs), so the two
//     cannot drift apart;
//   - the job name, the Node version this script runs on, the runner image (ImageOS and
//     ImageVersion), and every --identity the workflow passes: the uv version setup-uv
//     resolved, the Python version, and the image id of the job's database or Redis service.
// It appends `hash=<sha256>` to $GITHUB_OUTPUT (or prints it), and fails when an input file in
// the checkout differs from the commit or is untracked, because the hash would then not describe
// what the tests read.
//
// `write-record` writes the record file that is cached under that hash once the job's tests have
// fully passed. It takes the same identities, checks the inputs again and recomputes the hash,
// and writes nothing (failing the job) when either changed since `hash`, because a step in
// between may have changed what the tests read. `check-record` confirms a restored record names
// this job and this hash before the job skips its tests. The cache key already holds both, so
// check-record guards against a workflow bug, not an attacker: who can write a record is decided
// by the cache scope (see agent-hook-contract §H7).
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { BACKEND_RECORD_INPUTS } from "./ci-changed-paths.mjs";

/**
 * Bumped when the hash layout or the files saved with a record change, so an old record can never
 * satisfy a new job. v2: the database jobs run in parts and save their JUnit report too (#1168).
 * v3: the SQLite parts save no coverage data (#1353).
 */
export const HASH_VERSION = "backend-pass-v3";

/**
 * Whether a repository path is an input of the backend jobs.
 *
 * @param {string} path repository-relative path with forward slashes
 * @returns {boolean}
 */
export function isRecordInput(path) {
  return (
    BACKEND_RECORD_INPUTS.exact.includes(path) ||
    BACKEND_RECORD_INPUTS.prefixes.some((prefix) => path.startsWith(prefix))
  );
}

/**
 * Parse `git ls-tree -r -z --full-tree <commit>` output into entries.
 *
 * @param {string} output NUL-separated `<mode> <type> <id>\t<path>` records
 * @returns {{mode: string, type: string, id: string, path: string}[]}
 */
export function parseLsTree(output) {
  return output
    .split("\0")
    .filter((record) => record !== "")
    .map((record) => {
      const tab = record.indexOf("\t");
      const [mode, type, id] = record.slice(0, tab).split(" ");
      return { mode, type, id, path: record.slice(tab + 1) };
    });
}

/**
 * The hash of a job's inputs. Pure: the CLI hands it the tree and the environment.
 *
 * @param {object} input
 * @param {{mode: string, id: string, path: string}[]} input.entries every tracked file
 * @param {string} input.job the job name
 * @param {string} input.node the Node version
 * @param {string} input.runner the runner image
 * @param {string[]} input.identities `<key>=<value>` strings from --identity
 * @returns {{hash: string, filesDigest: string, inputs: string[]}} the hash, the digest of the
 *   input files alone, and the input paths it covers
 */
export function computeHash({ entries, job, node, runner, identities }) {
  const inputs = entries
    .filter((entry) => isRecordInput(entry.path))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const fileLines = inputs.map((entry) => JSON.stringify([entry.mode, entry.id, entry.path]));
  const lines = [
    HASH_VERSION,
    `job=${job}`,
    `node=${node}`,
    `runner=${runner}`,
    ...[...identities].sort().map((identity) => `identity=${identity}`),
    ...fileLines,
  ];
  const hash = createHash("sha256").update(lines.join("\n")).digest("hex");
  // The files alone, so a log can tell a content change from an identity change.
  const filesDigest = createHash("sha256").update(fileLines.join("\n")).digest("hex");
  return { hash, filesDigest, inputs: inputs.map((entry) => entry.path) };
}

/**
 * The input paths whose checkout differs from the commit, or that are untracked and not ignored.
 * For a rename or copy, the destination and the source are both checked.
 *
 * @param {string} porcelain `git status --porcelain=v1 -z` output
 * @returns {string[]}
 */
export function dirtyInputs(porcelain) {
  const dirty = [];
  const records = porcelain.split("\0").filter((record) => record !== "");
  for (let i = 0; i < records.length; i += 1) {
    const status = records[i].slice(0, 2);
    const paths = [records[i].slice(3)];
    // A rename or copy carries its source path as the next record; both sides count, so moving
    // an input out of the inputs is caught as well as moving a file in.
    if (status.includes("R") || status.includes("C")) {
      i += 1;
      if (i < records.length) paths.push(records[i]);
    }
    for (const path of paths) if (isRecordInput(path)) dirty.push(path);
  }
  return dirty;
}

/**
 * The record written once a job has fully passed.
 *
 * @returns {{version: string, job: string, hash: string, runId: string, runAttempt: string, sha: string}}
 */
export function makeRecord({ job, hash, env }) {
  return {
    version: HASH_VERSION,
    job,
    hash,
    runId: env.GITHUB_RUN_ID ?? "",
    runAttempt: env.GITHUB_RUN_ATTEMPT ?? "",
    sha: env.GITHUB_SHA ?? "",
  };
}

/**
 * Problems with a restored record, empty when it names this job and this hash.
 *
 * @returns {string[]}
 */
export function recordProblems(record, { job, hash }) {
  const problems = [];
  if (record?.version !== HASH_VERSION)
    problems.push(`version is ${record?.version}, not ${HASH_VERSION}`);
  if (record?.job !== job) problems.push(`job is ${record?.job}, not ${job}`);
  if (record?.hash !== hash) problems.push(`hash is ${record?.hash}, not ${hash}`);
  return problems;
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function parseOptions(argv) {
  const options = { identity: [] };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (!flag.startsWith("--") || value === undefined) return null;
    const name = flag.slice(2);
    if (name === "identity") options.identity.push(value);
    else options[name] = value;
  }
  return options;
}

function runnerOf(env) {
  return `${env.ImageOS ?? "unknown"}/${env.ImageVersion ?? "unknown"}`;
}

/**
 * Every part of the hash on its own line, so a miss can be traced in the CI log to the part that
 * changed. None of it is secret: file digests, versions and image ids.
 */
function explain(options, env, current) {
  return [
    `  files: ${current.inputs.length} file(s), digest ${current.filesDigest}`,
    `  job: ${options.job}`,
    `  node: ${process.version}`,
    `  runner: ${runnerOf(env)}`,
    ...[...options.identity].sort().map((identity) => `  identity: ${identity}`),
  ]
    .map((line) => `${line}\n`)
    .join("");
}

/** The dirty inputs and the hash of the checkout as it is now. */
function inspectCheckout(options, env, run) {
  const dirty = dirtyInputs(
    run([
      "-c",
      "status.relativePaths=false",
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
    ]),
  );
  const { hash, filesDigest, inputs } = computeHash({
    entries: parseLsTree(run(["ls-tree", "-r", "-z", "--full-tree", "HEAD"])),
    job: options.job,
    node: process.version,
    runner: runnerOf(env),
    identities: options.identity,
  });
  return { dirty, hash, filesDigest, inputs };
}

const USAGE =
  "usage: ci-backend-inputs.mjs hash --job <name> [--identity <key>=<value>]...\n" +
  "       ci-backend-inputs.mjs write-record --job <name> --hash <hex> --out <file> [--identity <key>=<value>]...\n" +
  "       ci-backend-inputs.mjs check-record --job <name> --hash <hex> --record <file>\n";

/** Run the CLI; return the exit code. */
export function main(
  argv,
  { stdout = process.stdout, stderr = process.stderr, env = process.env, run = git } = {},
) {
  const [command, ...rest] = argv;
  const options = parseOptions(rest);
  if (options === null || !options.job) {
    stderr.write(USAGE);
    return 2;
  }

  for (const identity of options.identity) {
    if (!/^[a-z][a-z0-9_-]*=\S/.test(identity)) {
      stderr.write(`ci-backend-inputs: --identity ${identity} is not <key>=<value>\n`);
      return 2;
    }
  }

  if (command === "hash") {
    const current = inspectCheckout(options, env, run);
    if (current.dirty.length > 0) {
      stderr.write(
        `ci-backend-inputs: these inputs differ from the commit, so the hash would not describe ` +
          `what the tests read:\n${current.dirty.map((path) => `  ${path}\n`).join("")}`,
      );
      return 1;
    }
    stdout.write(
      `ci-backend-inputs: ${options.job} hashes ${current.inputs.length} file(s) to ` +
        `${current.hash}\n${explain(options, env, current)}`,
    );
    const line = `hash=${current.hash}\n`;
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, line);
    else stdout.write(line);
    return 0;
  }

  // The checks ran between `hash` and here; a step that changed an input would have passed
  // against content the hash does not describe, so the inputs are checked again before a record
  // is written, and nothing is written when they changed.
  if (command === "write-record" && options.hash && options.out) {
    const current = inspectCheckout(options, env, run);
    if (current.dirty.length > 0) {
      stderr.write(
        `ci-backend-inputs: refusing to write the pass record: these inputs changed after the ` +
          `hash was taken:\n${current.dirty.map((path) => `  ${path}\n`).join("")}`,
      );
      return 1;
    }
    if (current.hash !== options.hash) {
      stderr.write(
        `ci-backend-inputs: refusing to write the pass record: the inputs now hash to ` +
          `${current.hash}, which does not match ${options.hash}\n${explain(options, env, current)}`,
      );
      return 1;
    }
    const record = makeRecord({ job: options.job, hash: options.hash, env });
    writeFileSync(options.out, `${JSON.stringify(record, null, 2)}\n`);
    stdout.write(`ci-backend-inputs: wrote the pass record for ${options.job} ${options.hash}\n`);
    return 0;
  }

  if (command === "check-record" && options.hash && options.record) {
    let record;
    try {
      record = JSON.parse(readFileSync(options.record, "utf8"));
    } catch (error) {
      stderr.write(`ci-backend-inputs: cannot read ${options.record}: ${error.message}\n`);
      return 1;
    }
    const problems = recordProblems(record, { job: options.job, hash: options.hash });
    if (problems.length > 0) {
      stderr.write(`ci-backend-inputs: the restored record is wrong: ${problems.join("; ")}\n`);
      return 1;
    }
    stdout.write(
      `::notice::${options.job}: these exact inputs (${options.hash}) already passed in run ` +
        `${record.runId} attempt ${record.runAttempt} (${record.sha}); the tests are skipped and ` +
        `the files saved with that run's record are reused.\n`,
    );
    return 0;
  }

  stderr.write(USAGE);
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

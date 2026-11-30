#!/usr/bin/env node
// check-handoff-pin.mjs — is the design handoff pinned to the prototype we have?
//
//   node scripts/check-handoff-pin.mjs [--base <ref>] [--head <ref>] [--root <dir>]
//
// design/system/handoff/manifest.json records, in source.prototypeTree, the git
// tree of design/prototype/ it was built from (design-handoff skill, step 1).
// Every component spec under design/system/ is rebuilt from that package, so a
// prototype change that is merged without rerunning the handoff leaves those
// specs describing screens that no longer exist (issue #854: the pin fell 19
// files behind because nothing triggered a rerun).
//
// The check compares that pin with the tree of design/prototype/ at --head
// (default HEAD), both read from git, not from the working tree:
//
//   same tree                                   PASS, exit 0
//   different, and base..head touches
//     design/prototype/ or the manifest         FAIL, exit 1: this change has to
//                                               rerun the handoff (or pin it right)
//   different, but base..head touches neither   WARN, exit 0: the drift came from
//                                               an earlier merge, so an unrelated
//                                               pull request is not blocked by it
//   different, and no --base                    FAIL, exit 1 (local use: strict)
//   base..head cannot be diffed                 treated as touched, so FAIL
//   manifest or prototype tree unreadable       FAIL, exit 2
//
// In CI it runs in the specs job as `--base HEAD^1` on the pull request's merge
// commit, so base..head is exactly what the pull request changes. Under GitHub
// Actions the warning is also printed as a ::warning:: annotation.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const MANIFEST_PATH = "design/system/handoff/manifest.json";
export const PROTOTYPE_PATH = "design/prototype";
const ROOT = fileURLToPath(new URL("..", import.meta.url));

function git(root, args) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/**
 * Read the pinned and actual prototype trees at `head`.
 *
 * @returns {{pinned: string, actual: string, commit: string}}
 * @throws {Error} when the manifest or the prototype tree cannot be read
 */
export function readPin(root, head) {
  let manifest;
  try {
    manifest = JSON.parse(git(root, ["show", `${head}:${MANIFEST_PATH}`]));
  } catch (error) {
    throw new Error(`cannot read ${MANIFEST_PATH} at ${head}: ${error.message.split("\n")[0]}`);
  }
  const pinned = manifest?.source?.prototypeTree;
  if (typeof pinned !== "string" || !/^[0-9a-f]{40}$/.test(pinned)) {
    throw new Error(`${MANIFEST_PATH} has no 40-character source.prototypeTree`);
  }
  let actual;
  try {
    actual = git(root, ["rev-parse", `${head}:${PROTOTYPE_PATH}`]);
  } catch (error) {
    throw new Error(`cannot read ${PROTOTYPE_PATH} at ${head}: ${error.message.split("\n")[0]}`);
  }
  return { pinned, actual, commit: manifest.source.commit ?? "(none)" };
}

/**
 * Whether base..head changes the prototype or the manifest. A diff that fails
 * counts as touched, so an unreadable base can only make the check stricter.
 */
export function touchesPin(root, base, head) {
  try {
    return (
      git(root, ["diff", "--name-only", base, head, "--", PROTOTYPE_PATH, MANIFEST_PATH]) !== ""
    );
  } catch {
    return true;
  }
}

/** Decide the verdict. Returns {status, exitCode, message}. */
export function checkHandoffPin({ root = ROOT, base = null, head = "HEAD" } = {}) {
  let pin;
  try {
    pin = readPin(root, head);
  } catch (error) {
    return { status: "FAIL", exitCode: 2, message: error.message };
  }
  const short = (sha) => sha.slice(0, 12);
  if (pin.pinned === pin.actual) {
    return {
      status: "PASS",
      exitCode: 0,
      message: `the handoff pins design/prototype at tree ${short(pin.actual)}`,
    };
  }
  const drift =
    `${MANIFEST_PATH} pins prototype tree ${short(pin.pinned)} (commit ${short(pin.commit)}), ` +
    `but design/prototype at ${head} is tree ${short(pin.actual)}`;
  const fix =
    "rerun the design-handoff skill (.claude/skills/design-handoff/SKILL.md) on this commit, " +
    "then design-system-setup for the batches its coverage.md marks for re-verification";
  if (base !== null && !touchesPin(root, base, head)) {
    return {
      status: "WARN",
      exitCode: 0,
      message: `${drift}. This change touches neither, so it is not blocked; ${fix}.`,
    };
  }
  const why =
    base === null
      ? "no --base was given"
      : `${base}..${head} changes design/prototype/ or the manifest`;
  return { status: "FAIL", exitCode: 1, message: `${drift}, and ${why}: ${fix}.` };
}

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (!["--base", "--head", "--root"].includes(flag))
      throw new Error(`unknown argument: ${flag}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`${flag} needs a value`);
    options[flag.slice(2)] = value;
    i += 1;
  }
  return options;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`FAIL: check-handoff-pin: ${error.message}`);
    process.exit(2);
  }
  const result = checkHandoffPin(options);
  const line = `${result.status}: check-handoff-pin: ${result.message}`;
  if (result.status === "PASS") console.log(line);
  else console.error(line);
  if (result.status === "WARN" && process.env.GITHUB_ACTIONS === "true") {
    console.log(`::warning title=design handoff is behind the prototype::${result.message}`);
  }
  process.exit(result.exitCode);
}

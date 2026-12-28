// runner.mjs — walks one person's part of a stage and records every check (#1489).
//
// A check is passed only when its own code ran to the end. A check that could not be reached,
// because an earlier one it needs failed or the stage does not exist yet, is 「未測」 with the
// reason; nothing turns it into a pass. Results are written after every check, so a run that is
// cut short leaves what it had.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

import { readPassphrases, redact } from "./people.mjs";

export const PASSED = "通過";
export const FAILED = "失敗";
export const UNTESTED = "未測";

/**
 * @typedef {object} Check
 * @property {string} id unique inside the person's part
 * @property {string} title what is checked, as one sentence
 * @property {string} clause the clause of the specification it comes from
 * @property {string[]} how the steps a person repeats it with
 * @property {string} expected what should be seen
 * @property {boolean} [needed] the rest of the part makes no sense when it fails
 * @property {boolean} [forbidden] it tries something the person must not be able to do
 * @property {string} [security] the area to name when it fails, instead of the details
 * @property {(session: import("./session.mjs").RoleSession, tools: object) => Promise<string>} run
 *   throws when the expectation does not hold; returns what was seen
 */

/** The results file of one person's part of a stage. */
export function resultPath(runDir, stage, role) {
  return join(runDir, "results", `${stage}--${role}.json`);
}

/** A record of a check that was not carried out. */
export function untested(check, reason) {
  return {
    id: check.id,
    title: check.title,
    clause: check.clause,
    how: check.how,
    expected: check.expected,
    forbidden: check.forbidden === true,
    status: UNTESTED,
    actual: reason,
    screenshot: null,
  };
}

/** Writes one part's results. */
export function writeResults(runDir, stage, role, checks) {
  mkdirSync(join(runDir, "results"), { recursive: true });
  const record = { stage, role, finishedAt: new Date().toISOString(), checks };
  writeFileSync(resultPath(runDir, stage, role), `${JSON.stringify(record, null, 2)}\n`);
}

/** What went wrong, in a few lines and with no password in it. */
export function reasonOf(error, passphrases) {
  const text = stripVTControlCharacters(error instanceof Error ? error.message : String(error));
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  return redact(lines.slice(0, 8).join("\n"), passphrases).slice(0, 900);
}

/**
 * Carries out `checks` in order for the person of `session`.
 *
 * @param {Check[]} checks
 * @param {object} tools what the checks share: the state of the run and its helpers
 * @returns {Promise<ReturnType<typeof untested>[]>}
 */
export async function runChecks({ settings, session, stage, role, runDir, checks, tools, log }) {
  const results = [];
  let stopped = null;
  mkdirSync(join(runDir, "shots"), { recursive: true });
  for (const [index, check] of checks.entries()) {
    if (stopped !== null) {
      results.push(untested(check, `沒有做到這一步：「${stopped}」失敗，後面的步驟要靠它。`));
      continue;
    }
    const record = untested(check, "");
    try {
      const actual = await check.run(session, tools);
      if (typeof actual !== "string" || actual === "") {
        throw new Error("這項檢查沒有說出看到什麼，不能當成通過。");
      }
      record.status = PASSED;
      record.actual = redact(actual, readPassphrases(settings));
    } catch (error) {
      record.status = FAILED;
      record.actual = reasonOf(error, readPassphrases(settings));
      if (check.security !== undefined) record.security = check.security;
      if (check.needed === true) stopped = check.title;
    }
    const name = `${stage}--${role}--${String(index + 1).padStart(2, "0")}-${check.id}.png`;
    try {
      await session.page.screenshot({ path: join(runDir, "shots", name) });
      record.screenshot = `shots/${name}`;
    } catch {
      // A page that is gone has no picture; the check's own result stands.
    }
    results.push(record);
    log(`${record.status}：${check.title}`);
    if (record.status === FAILED) log(`  ${record.actual.replaceAll("\n", "\n  ")}`);
    writeResults(runDir, stage, role, results);
  }
  writeResults(runDir, stage, role, results);
  return results;
}

/** One part's stored results, or null. */
export function readResults(runDir, stage, role) {
  try {
    return JSON.parse(readFileSync(resultPath(runDir, stage, role), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

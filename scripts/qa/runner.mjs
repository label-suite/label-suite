// runner.mjs — walks one person's part of a stage and records every check (#1489).
//
// A check is passed only when its own code ran to the end. A check that could not be reached,
// because an earlier one it needs failed or the stage does not exist yet, is 「未測」 with the
// reason; nothing turns it into a pass. Results are written after every check, so a run that is
// cut short leaves what it had.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

import { readPassphrases, redact } from "./people.mjs";
import { findMarks, holdsValue, marksHiddenFrom, pageText } from "./stages/common.mjs";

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
 * @property {boolean} [showsOwnFile] the page shows the person a file of her own, answers included
 * @property {string} [security] the area to name when it fails, instead of the details
 * @property {(session: import("./session.mjs").RoleSession, tools: object) => Promise<string>} run
 *   throws when the expectation does not hold; returns what was seen
 */

/**
 * The last check of every part, whatever became of the others: the browser never left the QA
 * environment. Without it, or when it failed, nothing else of the part can be trusted.
 */
export const BOUNDARY = {
  id: "stayed-inside",
  title: "瀏覽器從頭到尾只連到 QA 環境",
  clause: "docs/development/workflow/qa-team.mdx §QA 環境",
  how: ["走完這個角色的步驟", "核對瀏覽器送出的每一個請求，與每一個分頁最後停的位址"],
  expected: "沒有連到這台電腦以外或別的本機服務，也沒有停在別的網站",
  needed: true,
  security: "QA 環境的邊界",
};

/** Every check of a part, with the one all parts share. */
export const checksOf = (part) => [...part.checks, BOUNDARY];

/** The record of BOUNDARY for the session as it is now. */
export function boundaryRecord(session) {
  const breaches = session.breaches();
  const record = { ...untested(BOUNDARY, ""), forbidden: true };
  return breaches.length === 0
    ? { ...record, status: PASSED, actual: "所有請求與分頁都在 QA 環境裡。" }
    : {
        ...record,
        status: FAILED,
        actual: `${breaches.join("；")}。`,
        security: BOUNDARY.security,
      };
}

/** Whether a breach was recorded for this part in this run; walking it again cannot undo that. */
export function wasBreached(runDir, stage, role) {
  const stored = readResults(runDir, stage, role);
  return stored?.checks.some(({ id, status }) => id === BOUNDARY.id && status === FAILED) ?? false;
}

/** Keeps a problem for the report, with no password in it. */
export function recordFinding(runDir, finding, passphrases) {
  const dir = join(runDir, "findings");
  mkdirSync(dir, { recursive: true });
  const number = String(readdirSync(dir).length + 1).padStart(3, "0");
  const text = redact(JSON.stringify(finding, null, 2), passphrases);
  writeFileSync(join(dir, `${number}-${finding.role}.json`), `${text}\n`, { flag: "wx" });
}

/** The findings of a run, in the order they were kept. */
export function readFindings(runDir) {
  const dir = join(runDir, "findings");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")));
}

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

/** What a locator looks for, in the words on the screen when it has any. */
function targetOf(text) {
  const locator = /^\s*Locator:\s*(.+)$/m.exec(text)?.[1] ?? /waiting for (.+)$/m.exec(text)?.[1];
  if (locator === undefined) return "要找的東西";
  const words = [...locator.matchAll(/(?:name|hasText): '([^']+)'|getByText\('([^']+)'\)/g)].map(
    ([, named, shown]) => named ?? shown,
  );
  return words.length > 0 ? `「${words.at(-1)}」` : `畫面的一塊（${locator.trim()}）`;
}

/**
 * The same reason in plain words. What a check says itself is Chinese already; what the browser
 * library says is English and about locators, so the usual shapes of it are put into a sentence.
 */
export function plainReason(reason) {
  if (!/^(expect\(|locator\.|page\.|Timeout)/.test(reason)) return reason;
  const target = targetOf(reason);
  const expected = /^\s*Expected(?: \w+)?:\s*"?(.*?)"?$/m.exec(reason)?.[1];
  const received = /^\s*Received(?: \w+)?:\s*"?(.*?)"?$/m.exec(reason)?.[1];
  if (/not found|locator\.\w+: Timeout/.test(reason))
    return `等了一段時間，畫面上沒有出現${target}。`;
  if (expected !== undefined && received !== undefined) {
    return `${target}應該是「${expected}」，實際是「${received}」。`;
  }
  return `${target}和預期的不同。`;
}

/** Whether this person's page or API answers hold what she must not see; unknown counts as yes. */
async function showsHidden(session, marks) {
  try {
    return findMarks(marks, await session.answers(), await pageText(session.page)).length > 0;
  } catch {
    return true;
  }
}

/** Removes the picture of a record, if there is one, and says that it is missing on purpose. */
function dropPicture(record, runDir) {
  if (record.status === UNTESTED) return;
  if (record.screenshot !== null) rmSync(join(runDir, record.screenshot), { force: true });
  record.screenshot = null;
  record.pictureNote = NO_PICTURE;
}

/**
 * Takes the picture of a check, unless the person was given what she must not see. The page is
 * searched before the picture and once more after it, since it can change in between.
 *
 * @returns {Promise<boolean>} whether such content was there, and the picture was left out
 */
async function takePicture(session, marks, check, record, runDir, name) {
  if (check.showsOwnFile !== true && (await showsHidden(session, marks))) return true;
  try {
    await session.page.screenshot({ path: join(runDir, "shots", name) });
    record.screenshot = `shots/${name}`;
  } catch {
    // A page that is gone has no picture; the check's own result stands.
    rmSync(join(runDir, "shots", name), { force: true });
  }
  return check.showsOwnFile !== true && (await showsHidden(session, marks));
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
  const marks = marksHiddenFrom(session.person.key);
  let leaked = false;
  // A run that is cut short has no BOUNDARY record, which the report takes as untested; a breach
  // is written as soon as it is there.
  const write = () => {
    const boundary = boundaryRecord(session);
    const breach = boundary.status === FAILED ? [boundary] : [];
    writeResults(runDir, stage, role, [...results, ...breach]);
  };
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
      record.detail = reasonOf(error, readPassphrases(settings));
      record.actual = plainReason(record.detail);
      if (check.security !== undefined) record.security = check.security;
      else if (findMarks(marks, [], record.detail).length > 0) {
        record.security = ISOLATION;
        record.detail = WITHHELD;
        record.actual = WITHHELD;
      }
      if (check.needed === true) stopped = check.title;
    }
    // Also when the check has a security area of its own: only the name of a mark may be kept.
    if (holdsValue(marks, `${record.actual}\n${record.detail ?? ""}`)) {
      if (record.detail !== undefined) record.detail = WITHHELD;
      record.actual = WITHHELD;
    }
    if (!leaked) {
      const name = `${stage}--${role}--${String(index + 1).padStart(2, "0")}-${check.id}.png`;
      leaked = await takePicture(session, marks, check, record, runDir, name);
      if (leaked) {
        // The content can have been there before it was noticed.
        for (const each of results) dropPicture(each, runDir);
      }
    }
    if (leaked) dropPicture(record, runDir);
    results.push(record);
    log(`${record.status}：${check.title}`);
    if (record.status === FAILED) log(`  ${record.actual}`);
    write();
  }
  if (leaked && !results.some(({ status, security }) => status === FAILED && security)) {
    recordFinding(
      runDir,
      {
        role: session.person.key,
        stage,
        title: "走流程時，收到了這個角色不該拿到的內容",
        clause: "規格 04-01 04-01-S35、04-01-S106；PRD §權限矩陣",
        expected: "看不到標準答案，也看不到不該給這個角色的標記",
        actual: "在畫面或 API 回應裡找到受保護內容的記號，截圖故意沒有存",
        how: checks.flatMap(({ how }) => how),
        screenshot: null,
        security: ISOLATION,
      },
      readPassphrases(settings),
    );
  }
  const boundary = boundaryRecord(session);
  results.push(boundary);
  writeResults(runDir, stage, role, results);
  log(`${boundary.status}：${boundary.title}`);
  if (boundary.status === FAILED) log(`  ${boundary.actual}`);
  return results;
}

export const NO_PICTURE = "故意沒有存截圖：畫面上可能有這個角色不該拿到的內容";
const ISOLATION = "標準答案與標記員之間的隔離";
const WITHHELD = "訊息裡有這個角色不該拿到的內容，沒有記下來。";

/** One part's stored results, or null. */
export function readResults(runDir, stage, role) {
  try {
    return JSON.parse(readFileSync(resultPath(runDir, stage, role), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

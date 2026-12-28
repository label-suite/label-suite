// version.mjs — which program a run walks, so that no report names another one (#1489).
//
// The version is the commit plus a digest of what differs from it under backend/ and frontend/.
// It is recorded when the servers start and when a run begins; going on after either has changed
// would mix the results of two programs in one report.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { RefusedError } from "./settings.mjs";

const PRODUCT = ["backend", "frontend"];

/** The program of this checkout as it is now; `changes` is null when it is the commit's. */
export function productVersion(root) {
  const git = (...args) => execFileSync("git", args, { cwd: root, maxBuffer: 256 * 1024 * 1024 });
  const commit = git("rev-parse", "HEAD").toString().trim();
  const diff = git("diff", "HEAD", "--binary", "--no-ext-diff", "--", ...PRODUCT);
  const added = git("ls-files", "-z", "--others", "--exclude-standard", "--", ...PRODUCT)
    .toString()
    .split("\0")
    .filter((path) => path !== "")
    .sort();
  if (diff.length === 0 && added.length === 0) return { commit, changes: null };
  const digest = createHash("sha256").update(diff);
  for (const path of added) digest.update(`\0${path}\0`).update(readFileSync(join(root, path)));
  return { commit, changes: digest.digest("hex") };
}

const same = (a, b) => a.commit === b.commit && a.changes === b.changes;

/** The version in words, for the report. */
export function describeVersion(version) {
  if (version === null) return "這次的紀錄沒有記下程式版本";
  const { commit, changes } = version;
  const more =
    changes === null ? "" : `，而且產品程式有還沒提交的改動（摘要 ${changes.slice(0, 12)}）`;
  return `${commit.slice(0, 9)}${more}`;
}

/** Stores the version at `path`. */
export function writeVersion(path, version) {
  writeFileSync(path, `${JSON.stringify(version, null, 2)}\n`);
}

/** The version stored at `path`, or null. */
export function readVersion(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
}

/** Throws unless the servers and the run both have the program as it is now. */
export function assertSameVersion({ now, serving, begun }) {
  if (serving === null || !same(serving, now)) {
    throw new RefusedError(
      `程式在 QA 環境啟動之後改過（啟動時：${describeVersion(serving)}；現在：${describeVersion(now)}）。先 stop 再 start，然後用 begin 開始新的紀錄。`,
    );
  }
  if (begun === null || !same(begun, now)) {
    throw new RefusedError(
      `程式和這次紀錄開始時不同（開始時：${describeVersion(begun)}；現在：${describeVersion(now)}）。同一份報告不能混兩個版本，請用 begin 開始新的紀錄。`,
    );
  }
}

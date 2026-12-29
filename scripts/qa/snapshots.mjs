// snapshots.mjs — keeps and brings back a stage of the QA environment (#1489).
//
// A snapshot is a copy of the database, the two secrets beside it, the uploads, the accounts and
// the state file, with a manifest that names the database's migration. It is brought back only
// into a checkout whose newest migration is the same one: the program would otherwise read tables
// it does not know, and migrating a snapshot would hide what a stage really left behind.
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync, backup } from "node:sqlite";

import { RefusedError, childEnv, requireHome } from "./settings.mjs";

const NAME = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,59}$/u;
const MANIFEST = "manifest.json";
/** What the environment holds beside the database, by its name under the home directory. */
const DATA_FILES = ["auth_secret", "dataset_digest_key"];
const HOME_FILES = ["accounts.json", "state.json"];

/**
 * Copies a directory with its permissions, which Node's own copy gives up: the backend refuses an
 * upload directory that anybody else on the machine can read.
 */
function copyTree(from, to) {
  mkdirSync(to, { recursive: true });
  chmodSync(to, statSync(from).mode & 0o777);
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const [source, target] = [join(from, entry.name), join(to, entry.name)];
    if (entry.isDirectory()) copyTree(source, target);
    else if (entry.isFile()) {
      copyFileSync(source, target);
      chmodSync(target, statSync(source).mode & 0o777);
    } else throw new Error(`${source} 不是一般的檔案，不能放進快照。`);
  }
}

/** The migration a database file is at, or null when it has none. */
export function databaseRevision(sqlitePath) {
  const database = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    const table = database
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'alembic_version'")
      .get();
    if (table === undefined) return null;
    return database.prepare("SELECT version_num FROM alembic_version").get()?.version_num ?? null;
  } finally {
    database.close();
  }
}

/** The newest migration of this checkout's backend. */
export function codeRevision(root) {
  const text = execFileSync("uv", ["run", "alembic", "heads"], {
    cwd: join(root, "backend"),
    env: childEnv(),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const heads = text
    .split("\n")
    .map((line) => line.trim().split(/\s+/)[0])
    .filter((word) => word !== "");
  if (heads.length !== 1) throw new Error("後端的 migration 不是剛好一個最新版本。");
  return heads[0];
}

function checkName(name) {
  if (typeof name !== "string" || !NAME.test(name)) {
    throw new RefusedError("快照名稱只能用文字、數字、底線與連字號，最長 60 個字。");
  }
  return name;
}

/** The manifest of the snapshot `name`. */
function readManifest(settings, name) {
  const path = join(settings.snapshotDir, checkName(name), MANIFEST);
  if (!existsSync(path)) {
    const known = listSnapshots(settings).map((each) => each.name);
    throw new RefusedError(
      `沒有叫「${name}」的快照。現有的是：${known.join("、") || "（沒有）"}。`,
    );
  }
  return JSON.parse(readFileSync(path, "utf8"));
}

/** Every complete snapshot, oldest first. */
export function listSnapshots(settings) {
  if (!existsSync(settings.snapshotDir)) return [];
  return readdirSync(settings.snapshotDir)
    .map((name) => join(settings.snapshotDir, name, MANIFEST))
    .filter((path) => existsSync(path))
    .map((path) => JSON.parse(readFileSync(path, "utf8")))
    .sort((a, b) => a.savedAt.localeCompare(b.savedAt));
}

/**
 * Keeps the environment as `name`, replacing a snapshot of that name. The servers may be running:
 * the database is copied through SQLite's own online backup.
 */
export async function saveSnapshot(settings, name, now = new Date()) {
  requireHome(settings.home);
  checkName(name);
  if (!existsSync(settings.sqlitePath)) throw new RefusedError("還沒有資料庫可以存。");
  const target = join(settings.snapshotDir, name);
  const part = `${target}.part`;
  rmSync(part, { recursive: true, force: true });
  mkdirSync(join(part, "data"), { recursive: true, mode: 0o700 });
  const source = new DatabaseSync(settings.sqlitePath, { readOnly: true });
  try {
    await backup(source, join(part, "data", "label_suite.db"));
  } finally {
    source.close();
  }
  for (const file of DATA_FILES) {
    const from = join(settings.dataDir, file);
    if (existsSync(from)) copyFileSync(from, join(part, "data", file));
  }
  for (const file of HOME_FILES) {
    const from = join(settings.home, file);
    if (existsSync(from)) copyFileSync(from, join(part, file));
  }
  if (existsSync(settings.uploadRoot)) {
    copyTree(settings.uploadRoot, join(part, "uploads"));
  }
  const manifest = {
    name,
    savedAt: now.toISOString(),
    database: settings.database,
    revision: databaseRevision(join(part, "data", "label_suite.db")),
  };
  writeFileSync(join(part, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  rmSync(target, { recursive: true, force: true });
  renameSync(part, target);
  return manifest;
}

/**
 * Throws, with the reason, when `name` cannot be brought back into this checkout.
 *
 * @param {(root: string) => string} readCode the checkout's newest migration
 */
export function checkRestorable(settings, name, readCode = codeRevision) {
  const manifest = readManifest(settings, name);
  if (manifest.database !== settings.database) {
    throw new RefusedError(
      `快照「${name}」是 ${manifest.database} 的，現在用的是 ${settings.database}，不能還原。`,
    );
  }
  const current = readCode(settings.root);
  if (manifest.revision !== current) {
    throw new RefusedError(
      `不能還原快照「${name}」：它的資料庫版本是 ${String(manifest.revision)}，現在的程式是 ${current}。資料表已經不一樣，還原後的結果不能相信。請切回當時的程式，或用 pnpm run qa reset 清空後重跑。`,
    );
  }
  return manifest;
}

/** Puts the snapshot `name` in the environment's place; the servers must not be running. */
export function restoreSnapshot(settings, name, readCode = codeRevision) {
  requireHome(settings.home);
  const manifest = checkRestorable(settings, name, readCode);
  const from = join(settings.snapshotDir, name);
  clearWork(settings);
  mkdirSync(settings.dataDir, { recursive: true, mode: 0o700 });
  copyTree(join(from, "data"), settings.dataDir);
  for (const file of HOME_FILES) {
    const kept = join(from, file);
    if (!existsSync(kept)) continue;
    copyFileSync(kept, join(settings.home, file));
    chmodSync(join(settings.home, file), 0o600);
  }
  if (existsSync(join(from, "uploads"))) {
    copyTree(join(from, "uploads"), settings.uploadRoot);
  }
  return manifest;
}

/** Removes the database, the uploads, the accounts and the state; snapshots and reports stay. */
export function clearWork(settings) {
  requireHome(settings.home);
  for (const path of [
    settings.dataDir,
    settings.uploadRoot,
    settings.accountsPath,
    settings.statePath,
  ]) {
    rmSync(path, { recursive: true, force: true });
  }
}

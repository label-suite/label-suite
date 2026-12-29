// settings.mjs — where the QA environment lives, and the checks that keep it away from the
// maintainer's own database, servers and credentials (#1489).
//
// Everything the QA environment writes is under one directory, `.qa/` at the repository root
// (gitignored), or QA_HOME. The directory carries a marker file; nothing is written to, restored
// into or removed from a directory without it. The addresses are its own too, on 127.0.0.1 instead
// of localhost: a browser shares cookies between the ports of one host, so signing in to QA on
// localhost would sign the maintainer out of the development server.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import nodePath, { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The repository root of this checkout. */
export const ROOT = fileURLToPath(new URL("../..", import.meta.url)).replace(/[\\/]$/, "");

/** A target or setting the QA environment must not use; the message is for the person. */
export class RefusedError extends Error {
  name = "RefusedError";
}

const HOST = "127.0.0.1";
const DEFAULT_PORTS = { web: 5373, api: 8373, mail: 4373 };
const PORT_VARIABLES = { web: "QA_WEB_PORT", api: "QA_API_PORT", mail: "QA_MAIL_PORT" };

/** Ports of the development servers, the e2e run and the services of this machine. */
const TAKEN_PORTS = new Map([
  [5173, "開發用的前端"],
  [8000, "開發用的後端"],
  [8080, "Docker Compose 的入口"],
  [4319, "E2E 的假寄信服務"],
  [4330, "文件網站"],
  [5432, "PostgreSQL"],
  [6379, "Redis"],
]);

/** The credential every service counts as configured with; valid nowhere. */
export const PLACEHOLDER = "qa-placeholder";
/** Nothing listens on port 1: the counters that would use Redis go down their fail-open path. */
export const NO_REDIS = `redis://${HOST}:1`;

const MARKER = "QA-ENVIRONMENT";
const MARKER_TEXT = "Files of the Label Suite QA environment. `pnpm run qa reset` removes them.\n";

/**
 * The databases QA can be pointed at with QA_DATABASE. The first version starts SQLite only.
 * PostgreSQL needs more than an address: with DATABASE_URL set the backend refuses both the mail
 * stub's address and in-process background work.
 */
export const DATABASES = {
  sqlite: { ready: true },
  postgresql: {
    ready: false,
    reason:
      "PostgreSQL 還沒有驗過，第一版只能用 sqlite。後端設了 DATABASE_URL 時不接受假寄信服務的位址，也不接受在同一個程序裡跑背景工作，要先決定這兩件事怎麼做。",
  },
};

/**
 * The absolute path with every existing part resolved through symbolic links. The native call also
 * writes out Windows short names such as RUNNER~1, which would make one directory look like two.
 */
export function realTarget(path) {
  const absolute = resolve(path);
  if (existsSync(absolute)) return realpathSync.native(absolute);
  const parent = dirname(absolute);
  return parent === absolute ? absolute : join(realTarget(parent), basename(absolute));
}

/** Whether two paths are one file, also through a hard link. */
function isSameFile(a, b) {
  if (!existsSync(a) || !existsSync(b)) return false;
  const [first, second] = [statSync(a), statSync(b)];
  return first.dev === second.dev && first.ino === second.ino;
}

/** Whether a path ends in backend/data/label_suite.db, in any case. */
export function hasDevelopmentName(target, paths = nodePath) {
  const end = target.toLowerCase().split(paths.sep).slice(-3).join("/");
  return end === "backend/data/label_suite.db";
}

/**
 * Whether `home` lies where a program keeps its own files: in the checkout at `root` but not in
 * its `.qa`, or in the `backend/data` of any checkout. On Windows, `relative` gives an absolute
 * path for another drive, so that is looked at before the path is taken apart.
 *
 * @param {import("node:path").PlatformPath} paths the platform's path rules; tests pass the others
 */
export function isProgramPlace(home, root, paths = nodePath) {
  const parts = home.toLowerCase().split(paths.sep);
  if (parts.some((part, index) => part === "backend" && parts[index + 1] === "data")) return true;
  const place = paths.relative(root, home);
  if (paths.isAbsolute(place)) return false;
  const [first] = place.split(paths.sep);
  return first !== ".." && first !== ".qa";
}

/**
 * Throws when the database file is a development database, whatever the way it is spelled: the
 * file of this checkout or of any other one, through a symbolic link or a hard link.
 */
export function assertNotDevelopmentDatabase(sqlitePath, root = ROOT) {
  const target = realTarget(sqlitePath);
  const development = join(root, "backend", "data", "label_suite.db");
  if (
    hasDevelopmentName(target) ||
    target === realTarget(development) ||
    isSameFile(target, development)
  ) {
    throw new RefusedError(
      `目標是開發用的資料庫（${target}），QA 環境不會碰它。請改用別的 QA_HOME，或不要設 QA_HOME。`,
    );
  }
}

/** Throws when `home` is a place of the program (`isProgramPlace`). */
function assertOwnHome(home, root) {
  if (isProgramPlace(home, realTarget(root))) {
    throw new RefusedError(
      `${home} 是程式自己的資料夾，QA 環境不會用它。QA_HOME 要在這個 repo 的外面，或在 .qa/ 裡。`,
    );
  }
}

/** Reads one port, refusing what belongs to something else on this machine. */
function readPort(name, env) {
  const variable = PORT_VARIABLES[name];
  const text = env[variable];
  const port = text === undefined || text === "" ? DEFAULT_PORTS[name] : Number(text);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new RefusedError(`${variable} 要是 1024 到 65535 的整數。`);
  }
  const owner = TAKEN_PORTS.get(port);
  if (owner !== undefined) {
    throw new RefusedError(`${variable} 不能用 ${String(port)}，那是${owner}的連接埠。`);
  }
  return port;
}

/**
 * The QA environment's files, addresses and database.
 *
 * @param {Record<string, string | undefined>} env QA_HOME, QA_WEB_PORT, QA_API_PORT, QA_MAIL_PORT
 *   and QA_DATABASE are read; the root .env never is
 * @throws {RefusedError} when a target belongs to something else
 */
export function qaSettings(env = process.env, root = ROOT) {
  const database = env.QA_DATABASE || "sqlite";
  const choice = Object.hasOwn(DATABASES, database) ? DATABASES[database] : undefined;
  if (choice === undefined) {
    throw new RefusedError(`QA_DATABASE 只能是 ${Object.keys(DATABASES).join("、")}。`);
  }
  if (!choice.ready) throw new RefusedError(choice.reason);

  const home = realTarget(env.QA_HOME || join(root, ".qa"));
  const sqlitePath = join(home, "data", "label_suite.db");
  assertOwnHome(home, root);
  assertNotDevelopmentDatabase(sqlitePath, root);

  const ports = {
    web: readPort("web", env),
    api: readPort("api", env),
    mail: readPort("mail", env),
  };
  if (new Set(Object.values(ports)).size !== 3) {
    throw new RefusedError("QA 的三個連接埠不能重複。");
  }
  const at = (port) => new URL(`http://${HOST}:${String(port)}`);
  return {
    root,
    home,
    database,
    dataDir: join(home, "data"),
    sqlitePath,
    uploadRoot: join(home, "uploads"),
    accountsPath: join(home, "accounts.json"),
    statePath: join(home, "state.json"),
    serversPath: join(home, "servers.json"),
    servingPath: join(home, "serving.json"),
    runLockPath: join(home, "run.lock"),
    logDir: join(home, "logs"),
    snapshotDir: join(home, "snapshots"),
    runDir: join(home, "runs"),
    ports,
    baseUrl: at(ports.web),
    apiUrl: at(ports.api),
    mailStubUrl: at(ports.mail),
  };
}

/** Whether `home` is a directory this tool made. */
export function isQaHome(home) {
  const marker = join(home, MARKER);
  return existsSync(marker) && readFileSync(marker, "utf8") === MARKER_TEXT;
}

/** Keeps git away from everything in `home`, passwords included, whatever repository it is in. */
function ignoreHome(home) {
  writeFileSync(join(home, ".gitignore"), "*\n");
}

/**
 * Makes the directory with its marker; refuses one that already holds something else. QA_HOME can
 * be inside another repository, so the directory brings its own .gitignore.
 */
export function claimHome(home) {
  if (isQaHome(home)) {
    ignoreHome(home);
    return;
  }
  if (existsSync(home) && readdirSync(home).length > 0) {
    throw new RefusedError(`${home} 裡已經有別的東西，而且不是 QA 環境建立的，所以不使用它。`);
  }
  mkdirSync(home, { recursive: true, mode: 0o700 });
  writeFileSync(join(home, MARKER), MARKER_TEXT);
  ignoreHome(home);
}

/** Throws unless `home` carries the marker. */
export function requireHome(home) {
  if (!isQaHome(home)) {
    throw new RefusedError(`${home} 不是 QA 環境的資料夾。先執行 pnpm run qa start。`);
  }
}

/** Variables a child may inherit: what a shell and the tools need, and no setting of the app. */
const INHERITED = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TMPDIR",
  "TERM",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TZ",
  "PNPM_HOME",
  "NVM_DIR",
  "XDG_CACHE_HOME",
  "XDG_DATA_HOME",
  "UV_CACHE_DIR",
  "PLAYWRIGHT_BROWSERS_PATH",
];

/**
 * A child process's environment: the few inherited names and `own`. A DATABASE_URL, a mail key or
 * a Google credential of the maintainer's shell never reaches it.
 */
export function childEnv(own = {}, env = process.env) {
  const inherited = INHERITED.filter((name) => env[name] !== undefined).map((name) => [
    name,
    env[name],
  ]);
  return { ...Object.fromEntries(inherited), ...own };
}

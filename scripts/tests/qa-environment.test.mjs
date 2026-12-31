// The QA environment stays away from the maintainer's database, ports and credentials, and a
// snapshot comes back only into the same migration (#1489). No server and no browser is started.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, posix, win32 } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { DatabaseSync } from "node:sqlite";

import { main } from "../qa/cli.mjs";
import { serversOf, startTimeOf } from "../qa/processes.mjs";
import {
  RefusedError,
  childEnv,
  claimHome,
  hasDevelopmentName,
  isProgramPlace,
  isQaHome,
  qaSettings,
  requireHome,
} from "../qa/settings.mjs";
import {
  checkRestorable,
  clearWork,
  databaseRevision,
  listSnapshots,
  restoreSnapshot,
  saveSnapshot,
} from "../qa/snapshots.mjs";
import { assertSameVersion, describeVersion, productVersion } from "../qa/version.mjs";

const posixOnly = { skip: process.platform === "win32" };
const made = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true });
});

/** An empty directory of its own for one test. */
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "qa-environment-"));
  made.push(dir);
  return dir;
}

/** A stand-in checkout with a development database in it. */
function checkout() {
  const root = tempDir();
  mkdirSync(join(root, "backend", "data"), { recursive: true });
  writeFileSync(join(root, "backend", "data", "label_suite.db"), "development");
  return root;
}

describe("the target", () => {
  test("is the checkout's own .qa directory by default, on ports of its own", () => {
    const root = checkout();
    const settings = qaSettings({}, root);
    assert.ok(settings.sqlitePath.endsWith(join(".qa", "data", "label_suite.db")));
    const ports = Object.values(settings.ports);
    for (const taken of [5173, 8000, 4319, 5432, 6379]) assert.ok(!ports.includes(taken));
    assert.equal(settings.baseUrl.hostname, "127.0.0.1");
  });

  test("is refused when it is a development database, or inside the program's directories", () => {
    const root = checkout();
    for (const home of ["backend", join("backend", "data"), "e2e", "."]) {
      assert.throws(() => qaSettings({ QA_HOME: join(root, home) }, root), RefusedError, home);
    }
    const other = checkout();
    assert.throws(() => qaSettings({ QA_HOME: join(other, "backend") }, root), /開發用的資料庫/);
  });

  test("inside and outside are told apart by the rules of Windows and of POSIX", () => {
    const D = "D:\\a\\label-suite";
    for (const [home, expected] of [
      ["C:\\Users\\runneradmin\\AppData\\Local\\Temp\\qa\\home", false],
      ["D:\\a\\elsewhere", false],
      ["D:\\a\\label-suite-2\\home", false],
      ["\\\\server\\share\\home", false],
      [`${D}\\.qa`, false],
      [`${D}\\.qa\\second`, false],
      [D, true],
      ["d:\\A\\Label-Suite\\e2e", true],
      [`${D}\\..qa`, true],
      ["C:\\other\\Backend\\Data", true],
    ]) {
      assert.equal(isProgramPlace(home, D, win32), expected, home);
    }
    for (const [home, expected] of [
      ["/tmp/home", false],
      ["/repo/.qa", false],
      ["/repo-2", false],
      ["/repo", true],
      ["/repo/e2e/x", true],
      ["/other/backend/data/x", true],
    ]) {
      assert.equal(isProgramPlace(home, "/repo", posix), expected, home);
    }
    assert.ok(hasDevelopmentName("C:\\x\\Backend\\data\\label_suite.db", win32));
    assert.ok(!hasDevelopmentName("C:\\x\\.qa\\data\\label_suite.db", win32));
    assert.ok(hasDevelopmentName("/x/backend/data/label_suite.db", posix));
  });

  test("is refused through a symbolic link and a hard link too", posixOnly, () => {
    const root = checkout();
    const linked = join(tempDir(), "home");
    symlinkSync(join(root, "backend"), linked);
    assert.throws(() => qaSettings({ QA_HOME: linked }, root), RefusedError);

    const hard = tempDir();
    mkdirSync(join(hard, "data"));
    linkSync(join(root, "backend/data/label_suite.db"), join(hard, "data", "label_suite.db"));
    assert.throws(() => qaSettings({ QA_HOME: hard }, root), /開發用的資料庫/);
  });

  test("never uses a port of the development servers, the e2e run or a database", () => {
    const root = checkout();
    for (const [name, port] of [
      ["QA_WEB_PORT", "5173"],
      ["QA_API_PORT", "8000"],
      ["QA_MAIL_PORT", "4319"],
      ["QA_MAIL_PORT", "6379"],
      ["QA_WEB_PORT", "80"],
      ["QA_WEB_PORT", "abc"],
    ]) {
      assert.throws(() => qaSettings({ [name]: port }, root), RefusedError, `${name}=${port}`);
    }
    assert.throws(() => qaSettings({ QA_WEB_PORT: "9001", QA_API_PORT: "9001" }, root), /不能重複/);
  });

  test("PostgreSQL is a known choice that says why it cannot be used yet", () => {
    const root = checkout();
    assert.throws(() => qaSettings({ QA_DATABASE: "postgresql" }, root), /還沒有驗過/);
    assert.throws(() => qaSettings({ QA_DATABASE: "toString" }, root), /只能是/);
    assert.equal(qaSettings({ QA_DATABASE: "sqlite" }, root).database, "sqlite");
  });

  test("keeps its files out of whatever repository it lies in, also in a home made earlier", () => {
    const repository = tempDir();
    const git = (...args) => execFileSync("git", args, { cwd: repository, encoding: "utf8" });
    git("init", "-q");
    const home = join(repository, "qa-home");
    claimHome(home);
    writeFileSync(join(home, "accounts.json"), "{}");
    assert.equal(git("status", "--porcelain", "--untracked-files=all"), "");
    rmSync(join(home, ".gitignore"));
    assert.match(git("status", "--porcelain", "--untracked-files=all"), /accounts\.json/);
    claimHome(home);
    assert.equal(git("status", "--porcelain", "--untracked-files=all"), "");
  });

  test("a directory with somebody else's files is not taken over, nor emptied", () => {
    const home = tempDir();
    writeFileSync(join(home, "thesis.txt"), "keep");
    assert.throws(() => claimHome(home), RefusedError);
    assert.throws(() => requireHome(home), RefusedError);
    assert.throws(() => clearWork(qaSettings({ QA_HOME: home }, checkout())), RefusedError);
    assert.equal(readFileSync(join(home, "thesis.txt"), "utf8"), "keep");
  });
});

describe("the servers", () => {
  const settings = qaSettings({}, checkout());
  const backend = serversOf(settings).find(({ name }) => name === "backend");

  test("the backend gets QA's own files, the real measures, the stub and no Redis", () => {
    assert.equal(backend.env.SQLITE_PATH, settings.sqlitePath);
    assert.equal(backend.env.UPLOAD_STORAGE_ROOT, settings.uploadRoot);
    assert.equal(backend.env.IAA_STAND_IN_ENABLED, "false");
    assert.equal(backend.env.RESEND_API_BASE_URL, settings.mailStubUrl.origin);
    assert.equal(backend.env.REDIS_URL, "redis://127.0.0.1:1");
    assert.equal(backend.env.CORS_ALLOWED_ORIGINS, settings.baseUrl.origin);
    for (const name of Object.keys(backend.env)) assert.doesNotMatch(name, /GOOGLE|DATABASE_URL/);
  });

  test("a child never inherits a database, a mail key or a Google credential of the shell", () => {
    const env = childEnv(backend.env, {
      PATH: "/bin",
      DATABASE_URL: "postgresql://production",
      RESEND_API_KEY: "real",
      GOOGLE_CLIENT_ID: "real",
      AUTH_SECRET: "real",
      VITE_API_BASE_URL: "http://elsewhere",
    });
    assert.equal(env.PATH, "/bin");
    assert.equal(env.RESEND_API_KEY, "qa-placeholder");
    for (const name of ["DATABASE_URL", "GOOGLE_CLIENT_ID", "AUTH_SECRET", "VITE_API_BASE_URL"]) {
      assert.ok(!Object.hasOwn(env, name), name);
    }
  });

  test("start and restore refuse a shell that names a database, before anything is made", async () => {
    // Its port is taken, so that without the refusal this still starts nothing.
    const taken = createServer().listen(0, "127.0.0.1");
    await once(taken, "listening");
    try {
      const home = join(tempDir(), "home");
      const run = async (argv, more) => {
        const said = [];
        const env = { QA_HOME: home, QA_WEB_PORT: String(taken.address().port), ...more };
        return { code: await main(argv, env, (line) => said.push(line)), said: said.join("\n") };
      };
      for (const argv of [["start"], ["restore", "none"]]) {
        for (const name of ["DATABASE_URL", "database_url", "redis_url"]) {
          const { code, said } = await run(argv, { [name]: "made-up://secret@db.example.test" });
          assert.equal(code, 2);
          assert.match(said, new RegExp(`設了 ${name}，`));
          assert.doesNotMatch(said, /secret/);
        }
      }
      assert.equal(existsSync(home), false);
      // Stopping and looking are never held up by it.
      assert.equal((await run(["status"], { DATABASE_URL: "made-up://db.example.test" })).code, 0);
    } finally {
      taken.close();
    }
  });

  test("a process is known by its pid and its start time", posixOnly, () => {
    assert.equal(startTimeOf(process.pid), startTimeOf(process.pid));
    assert.notEqual(startTimeOf(process.pid), null);
    assert.equal(startTimeOf(2 ** 22 + 1), null);
  });
});

describe("the program's version", () => {
  /** A repository with one product file committed. */
  function repository() {
    const root = tempDir();
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    mkdirSync(join(root, "backend"));
    mkdirSync(join(root, "frontend"));
    writeFileSync(join(root, "backend", "a.py"), "one\n");
    git("init", "-q");
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "x");
    return root;
  }

  test("changes with a changed and with an added product file, and not with a document", () => {
    const root = repository();
    const committed = productVersion(root);
    assert.equal(committed.changes, null);
    writeFileSync(join(root, "note.md"), "x");
    assert.deepEqual(productVersion(root), committed);
    writeFileSync(join(root, "backend", "a.py"), "two\n");
    const changed = productVersion(root);
    assert.notEqual(changed.changes, null);
    writeFileSync(join(root, "frontend", "b.ts"), "new\n");
    const added = productVersion(root);
    assert.notEqual(added.changes, changed.changes);
    writeFileSync(join(root, "frontend", "b.ts"), "newer\n");
    assert.notEqual(productVersion(root).changes, added.changes);
    assert.match(describeVersion(changed), /還沒提交的改動（摘要/);
  });

  test("a run goes on only while the servers, the run and the checkout agree", () => {
    const now = { commit: "a".repeat(40), changes: null };
    const other = { ...now, changes: "f".repeat(64) };
    assertSameVersion({ now, serving: { ...now }, begun: { ...now } });
    assert.throws(() => assertSameVersion({ now, serving: other, begun: now }), /先 stop 再 start/);
    assert.throws(() => assertSameVersion({ now, serving: now, begun: other }), /begin/);
    assert.throws(() => assertSameVersion({ now, serving: now, begun: null }), RefusedError);
    assert.throws(() => assertSameVersion({ now, serving: null, begun: now }), RefusedError);
  });
});

describe("snapshots", () => {
  let settings;
  const atRevision = (revision) => () => revision;

  beforeEach(() => {
    settings = qaSettings({ QA_HOME: join(tempDir(), "home") }, checkout());
    claimHome(settings.home);
    mkdirSync(settings.dataDir);
    const database = new DatabaseSync(settings.sqlitePath);
    database.exec("CREATE TABLE alembic_version (version_num TEXT); CREATE TABLE note (text TEXT)");
    database.exec(
      "INSERT INTO alembic_version VALUES ('rev1'); INSERT INTO note VALUES ('before')",
    );
    database.close();
    writeFileSync(join(settings.dataDir, "auth_secret"), "secret");
    writeFileSync(settings.statePath, '{"done":["accounts/admin"]}');
    mkdirSync(join(settings.uploadRoot, "batch"), { recursive: true });
    chmodSync(settings.uploadRoot, 0o700);
    chmodSync(join(settings.uploadRoot, "batch"), 0o700);
    writeFileSync(join(settings.uploadRoot, "batch", "file"), "upload", { mode: 0o600 });
  });

  function noteOf() {
    const database = new DatabaseSync(settings.sqlitePath, { readOnly: true });
    const { text } = database.prepare("SELECT text FROM note").get();
    database.close();
    return text;
  }

  test("a stage comes back whole: database, secret, uploads with their permissions, progress", async () => {
    await saveSnapshot(settings, "試標前");
    const database = new DatabaseSync(settings.sqlitePath);
    database.exec("UPDATE note SET text = 'after'");
    database.close();
    writeFileSync(settings.statePath, '{"done":[]}');
    writeFileSync(join(settings.uploadRoot, "batch", "later"), "x");

    restoreSnapshot(settings, "試標前", atRevision("rev1"));

    assert.equal(noteOf(), "before");
    assert.equal(readFileSync(settings.statePath, "utf8"), '{"done":["accounts/admin"]}');
    assert.equal(readFileSync(join(settings.dataDir, "auth_secret"), "utf8"), "secret");
    assert.deepEqual(readdirSync(join(settings.uploadRoot, "batch")), ["file"]);
    if (process.platform !== "win32") {
      assert.equal(statSync(settings.uploadRoot).mode & 0o777, 0o700);
      assert.equal(statSync(join(settings.uploadRoot, "batch", "file")).mode & 0o777, 0o600);
    }
  });

  test("is refused, with both versions named, when the migration differs; nothing changes", async () => {
    await saveSnapshot(settings, "old");
    assert.throws(
      () => restoreSnapshot(settings, "old", atRevision("rev2")),
      (error) =>
        error instanceof RefusedError && /rev1/.test(error.message) && /rev2/.test(error.message),
    );
    assert.equal(noteOf(), "before");
    assert.ok(existsSync(settings.uploadRoot));
    assert.equal(checkRestorable(settings, "old", atRevision("rev1")).name, "old");
  });

  test("a name cannot lead out of the snapshot directory, and an unknown one lists the known", async () => {
    for (const name of ["../x", "a/b", "", ".", undefined, "x".repeat(61)]) {
      await assert.rejects(() => saveSnapshot(settings, name), RefusedError, String(name));
    }
    await saveSnapshot(settings, "one");
    assert.throws(() => checkRestorable(settings, "two", atRevision("rev1")), /現有的是：one/);
  });

  test("clearing removes the work and keeps the snapshots and the reports", async () => {
    await saveSnapshot(settings, "kept");
    mkdirSync(join(settings.runDir, "20261228-000000"), { recursive: true });
    clearWork(settings);
    assert.ok(!existsSync(settings.sqlitePath) && !existsSync(settings.uploadRoot));
    assert.ok(!existsSync(settings.accountsPath) && !existsSync(settings.statePath));
    assert.deepEqual(
      listSnapshots(settings).map(({ name }) => name),
      ["kept"],
    );
    assert.ok(isQaHome(settings.home) && existsSync(join(settings.runDir, "20261228-000000")));
  });

  test("a database without a migration table has no version", () => {
    const path = join(tempDir(), "empty.db");
    new DatabaseSync(path).close();
    assert.equal(databaseRevision(path), null);
  });
});

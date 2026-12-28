// Regression tests for scripts/ci-backend-inputs.mjs. Run: node --test scripts/tests/*.test.mjs
//
// The backend pass record lets a backend job skip tests whose exact inputs already passed
// (issue #1039, item 3). A hit is only correct when every input of the job is in the hash, so
// the input list is checked path by path against the backend group of ci-changed-paths.mjs and
// against every script the backend jobs run.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { parse } from "yaml";

import {
  HASH_VERSION,
  computeHash,
  dirtyInputs,
  isRecordInput,
  main,
  makeRecord,
  parseLsTree,
  recordProblems,
} from "../ci-backend-inputs.mjs";
import { BACKEND_GROUP, BACKEND_RECORD_INPUTS, touchesGlobal } from "../ci-changed-paths.mjs";

const WORKFLOW = parse(
  readFileSync(fileURLToPath(new URL("../../.github/workflows/ci.yml", import.meta.url)), "utf8"),
);
const BACKEND_JOBS = ["backend-sqlite-parts", "backend-postgres-parts", "backend-redis"];

/** One concrete file for every exact path and every prefix of a matcher. */
const samplePaths = ({ exact, prefixes }) => [
  ...exact,
  ...prefixes.map((prefix) => `${prefix}any/file.txt`),
];

const BASE = {
  job: "backend-sqlite",
  node: "v26.0.0",
  runner: "ubuntu24/20261201.1",
  identities: ["python=Python 3.12.8"],
};
const blob = (n) => n.toString(16).padStart(40, "0");
const entry = (path, id = blob(1), mode = "100644") => ({ mode, type: "blob", id, path });

/** A tree with one file at every input path and a few files that are not inputs. */
const OUTSIDE = [
  "docs/index.mdx",
  "frontend/src/main.tsx",
  "e2e/package.json",
  "pnpm-lock.yaml",
  "README.md",
  ".github/PULL_REQUEST_TEMPLATE.md",
  "scripts/check-specs.mjs",
];
const TREE = [...samplePaths(BACKEND_RECORD_INPUTS), ...OUTSIDE].map((path) => entry(path));
const hashOf = (overrides = {}) => computeHash({ ...BASE, entries: TREE, ...overrides }).hash;
const withChanged = (path, change) =>
  TREE.map((item) => (item.path === path ? { ...item, ...change } : item));

describe("the hashed input list", () => {
  test("covers every path of the backend group, exactly as the changes job routes it", () => {
    const paths = samplePaths(BACKEND_GROUP);
    assert.ok(paths.length > 0, "the backend group lists nothing");
    for (const path of paths) {
      assert.equal(isRecordInput(path), true, path);
      assert.ok(BACKEND_RECORD_INPUTS.exact.includes(path) || !BACKEND_GROUP.exact.includes(path));
    }
    for (const prefix of BACKEND_GROUP.prefixes) {
      assert.ok(BACKEND_RECORD_INPUTS.prefixes.includes(prefix), prefix);
    }
  });

  test("a change to any single input changes the hash", () => {
    const before = hashOf();
    for (const path of samplePaths(BACKEND_RECORD_INPUTS)) {
      assert.notEqual(hashOf({ entries: withChanged(path, { id: blob(2) }) }), before, path);
      assert.notEqual(hashOf({ entries: withChanged(path, { mode: "100755" }) }), before, path);
      assert.notEqual(
        hashOf({ entries: TREE.filter((item) => item.path !== path) }),
        before,
        `removing ${path}`,
      );
    }
    assert.notEqual(
      hashOf({ entries: [...TREE, entry("backend/app/new_module.py")] }),
      before,
      "adding a file under backend/",
    );
  });

  test("a change outside the inputs keeps the hash", () => {
    const before = hashOf();
    for (const path of OUTSIDE) {
      assert.equal(isRecordInput(path), false, path);
      assert.equal(hashOf({ entries: withChanged(path, { id: blob(2) }) }), before, path);
    }
  });

  test("includes the workflow, .nvmrc, .gitignore and the two routing scripts", () => {
    for (const path of [
      ".github/workflows/ci.yml",
      ".nvmrc",
      ".gitignore",
      "scripts/ci-changed-paths.mjs",
      "scripts/ci-backend-inputs.mjs",
      "backend/uv.lock",
      "backend/.python-version",
      "backend/pyproject.toml",
      ".python-version",
      "frontend/src/lib/i18n/locales/en.json",
      "NOTICE",
      "scripts/build-han-strokes.py",
    ]) {
      assert.equal(isRecordInput(path), true, path);
    }
  });

  test("every input outside the backend group is a global trigger, so changing it reruns the group", () => {
    for (const path of BACKEND_RECORD_INPUTS.exact) {
      if (BACKEND_GROUP.exact.includes(path)) continue;
      assert.equal(touchesGlobal([path]), true, path);
    }
    assert.deepEqual(BACKEND_RECORD_INPUTS.prefixes, BACKEND_GROUP.prefixes);
  });

  test("every repository script a backend job runs is an input", () => {
    for (const name of BACKEND_JOBS) {
      const scripts = new Set();
      for (const step of WORKFLOW.jobs[name].steps) {
        for (const match of String(step.run ?? "").matchAll(/(?:\.\.\/)?(scripts\/[\w./-]+)/g)) {
          scripts.add(match[1]);
        }
      }
      assert.ok(scripts.size > 0, `${name} runs no repository script`);
      for (const path of scripts) assert.equal(isRecordInput(path), true, `${name}: ${path}`);
    }
  });

  test("the job, Node version, runner image and each identity are in the hash", () => {
    const before = hashOf();
    assert.notEqual(hashOf({ job: "backend-postgres" }), before);
    // Two parts of one round never share a record (issue #1168).
    assert.notEqual(hashOf({ job: "backend-sqlite-1" }), hashOf({ job: "backend-sqlite-2" }));
    assert.notEqual(hashOf({ node: "v26.0.1" }), before);
    assert.notEqual(hashOf({ runner: "ubuntu24/20261208.1" }), before);
    assert.notEqual(hashOf({ identities: ["python=Python 3.12.9"] }), before);
    assert.notEqual(hashOf({ identities: [...BASE.identities, "service=sha256:abc"] }), before);
    assert.notEqual(
      hashOf({ identities: [...BASE.identities, "service=sha256:abc"] }),
      hashOf({ identities: [...BASE.identities, "service=sha256:abd"] }),
    );
  });

  test("the identity order and the tree order do not matter", () => {
    const identities = ["service=sha256:abc", "python=Python 3.12.8"];
    assert.equal(hashOf({ identities }), hashOf({ identities: [...identities].reverse() }));
    assert.equal(hashOf({ entries: [...TREE].reverse() }), hashOf());
  });

  // A record of v1 was written by an undivided job and holds no JUnit report (issue #1168).
  test("a record from before the parts is refused", () => {
    const record = { version: "backend-pass-v1", job: "backend-sqlite-1", hash: "a" };
    assert.match(
      recordProblems(record, { job: "backend-sqlite-1", hash: "a" }).join(),
      /version is backend-pass-v1/,
    );
  });

  test("reports which paths it hashed", () => {
    const { inputs, hash } = computeHash({ ...BASE, entries: TREE });
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.deepEqual(inputs, [...samplePaths(BACKEND_RECORD_INPUTS)].sort());
  });
});

describe("parseLsTree and dirtyInputs", () => {
  test("parses NUL-separated ls-tree records, paths with spaces included", () => {
    const output = `100644 blob ${blob(1)}\tbackend/a b.py\u0000100755 blob ${blob(2)}\tscripts/x.sh\u0000`;
    assert.deepEqual(parseLsTree(output), [
      { mode: "100644", type: "blob", id: blob(1), path: "backend/a b.py" },
      { mode: "100755", type: "blob", id: blob(2), path: "scripts/x.sh" },
    ]);
  });

  test("lists modified and untracked inputs, but no other file", () => {
    const porcelain = [
      " M backend/app/main.py",
      "?? backend/stray.py",
      " M docs/index.mdx",
      "?? frontend/src/new.tsx",
    ].join("\u0000");
    assert.deepEqual(dirtyInputs(`${porcelain}\u0000`), [
      "backend/app/main.py",
      "backend/stray.py",
    ]);
  });

  // Porcelain -z writes a rename or copy as the destination, then the source in its own record.
  test("a rename out of the inputs reports the input source", () => {
    assert.deepEqual(dirtyInputs("R  docs/moved.py\u0000backend/app/original.py\u0000"), [
      "backend/app/original.py",
    ]);
  });

  test("a rename into the inputs reports the input destination", () => {
    assert.deepEqual(dirtyInputs("R  backend/app/new.py\u0000docs/old.py\u0000"), [
      "backend/app/new.py",
    ]);
  });

  test("a copy reports every input among its destination and source", () => {
    assert.deepEqual(dirtyInputs("C  backend/app/copy.py\u0000backend/app/main.py\u0000"), [
      "backend/app/copy.py",
      "backend/app/main.py",
    ]);
    assert.deepEqual(dirtyInputs("C  docs/copy.py\u0000backend/app/main.py\u0000"), [
      "backend/app/main.py",
    ]);
  });

  test("a rename or copy outside the inputs reports nothing, and the next record is still read", () => {
    assert.deepEqual(dirtyInputs("R  docs/a.md\u0000docs/b.md\u0000 M backend/app/main.py\u0000"), [
      "backend/app/main.py",
    ]);
  });
});

describe("the record", () => {
  const env = { GITHUB_RUN_ID: "42", GITHUB_RUN_ATTEMPT: "1", GITHUB_SHA: "abc" };

  test("names its version, job, hash and the run that wrote it", () => {
    assert.deepEqual(makeRecord({ job: "backend-redis", hash: "h", env }), {
      version: HASH_VERSION,
      job: "backend-redis",
      hash: "h",
      runId: "42",
      runAttempt: "1",
      sha: "abc",
    });
  });

  test("a record of another job, another hash or another version is rejected", () => {
    const record = makeRecord({ job: "backend-redis", hash: "h", env });
    assert.deepEqual(recordProblems(record, { job: "backend-redis", hash: "h" }), []);
    assert.equal(recordProblems(record, { job: "backend-sqlite", hash: "h" }).length, 1);
    assert.equal(recordProblems(record, { job: "backend-redis", hash: "g" }).length, 1);
    assert.equal(
      recordProblems({ ...record, version: "old" }, { job: "backend-redis", hash: "h" }).length,
      1,
    );
    assert.equal(recordProblems(null, { job: "backend-redis", hash: "h" }).length, 3);
  });
});

describe("the CLI", () => {
  let dir;
  const sink = () => {
    const chunks = [];
    return { write: (chunk) => chunks.push(chunk), text: () => chunks.join("") };
  };
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const runIn = (argv, env = {}) => {
    const stdout = sink();
    const stderr = sink();
    const code = main(argv, {
      stdout,
      stderr,
      env,
      run: (args) =>
        execFileSync("git", ["-C", dir, ...args], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        }),
    });
    return { code, stdout: stdout.text(), stderr: stderr.text() };
  };
  const hashLine = (result) => result.stdout.match(/^hash=([0-9a-f]{64})$/m)?.[1];

  before(() => {
    dir = mkdtempSync(join(tmpdir(), "ci-backend-inputs-"));
    git("init", "-q");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "test");
    write("backend/app/main.py", "print(1)\n");
    write("backend/.gitignore", ".coverage*\n");
    write("docs/index.mdx", "# docs\n");
    write(".github/workflows/ci.yml", "name: CI\n");
    git("add", "-A");
    git("commit", "-q", "-m", "init");
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  test("hash prints one sha256 line and what it covered", () => {
    const result = runIn(["hash", "--job", "backend-sqlite", "--identity", "python=Python 3"]);
    assert.equal(result.code, 0, result.stderr);
    assert.ok(hashLine(result));
    assert.match(result.stdout, /backend-sqlite hashes 3 file\(s\)/);
  });

  // A miss must be diagnosable from the CI log: each part of the hash is printed on its own line.
  test("hash prints each part of the hash separately, the file digest included", () => {
    const result = runIn(
      [
        "hash",
        "--job",
        "backend-sqlite",
        "--identity",
        "uv=0.13.15",
        "--identity",
        "python=Python 3",
      ],
      {
        ImageOS: "ubuntu26",
        ImageVersion: "20261129.15.1",
      },
    );
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /^ {2}files: 3 file\(s\), digest [0-9a-f]{64}$/m);
    assert.match(result.stdout, /^ {2}job: backend-sqlite$/m);
    assert.match(
      result.stdout,
      new RegExp(`^ {2}node: ${process.version.replace(/\./g, "\\.")}$`, "m"),
    );
    assert.match(result.stdout, /^ {2}runner: ubuntu26\/20261129\.15\.1$/m);
    assert.match(result.stdout, /^ {2}identity: uv=0\.13\.15$/m);
    assert.match(result.stdout, /^ {2}identity: python=Python 3$/m);
  });

  test("the file digest changes with an input and nothing else does", () => {
    const digest = () =>
      runIn(["hash", "--job", "backend-sqlite"]).stdout.match(/digest ([0-9a-f]{64})/)[1];
    const before = digest();
    assert.equal(
      runIn(["hash", "--job", "backend-redis", "--identity", "uv=1"]).stdout.match(
        /digest ([0-9a-f]{64})/,
      )[1],
      before,
      "the job and the identities are not in the file digest",
    );
    write("backend/app/digest.py", "x = 1\n");
    git("add", "backend/app/digest.py");
    git("commit", "-q", "-m", "digest");
    assert.notEqual(digest(), before);
  });

  test("hash appends to GITHUB_OUTPUT when it is set", () => {
    const output = join(dir, "..", `${basename(dir)}-output`);
    writeFileSync(output, "");
    const result = runIn(["hash", "--job", "backend-sqlite"], { GITHUB_OUTPUT: output });
    assert.equal(result.code, 0, result.stderr);
    assert.match(readFileSync(output, "utf8"), /^hash=[0-9a-f]{64}\n$/);
    rmSync(output);
  });

  // The record must hit on the next push of the same backend content: no commit id, parent or
  // merge base may reach the hash, only the content of the inputs.
  test("two commits with the same inputs but different HEADs hash the same", () => {
    const first = hashLine(runIn(["hash", "--job", "backend-sqlite"]));
    const firstHead = git("rev-parse", "HEAD").trim();
    git("commit", "-q", "--allow-empty", "-m", "an empty commit");
    assert.notEqual(git("rev-parse", "HEAD").trim(), firstHead);
    assert.equal(hashLine(runIn(["hash", "--job", "backend-sqlite"])), first);

    // A merge commit whose other parent changed only a file outside the inputs, as when the base
    // branch moves with a docs-only merge.
    git("checkout", "-q", "-b", "side", firstHead);
    write("docs/side.mdx", "# side\n");
    git("add", "docs/side.mdx");
    git("commit", "-q", "-m", "side");
    git("checkout", "-q", "-");
    git("merge", "-q", "--no-ff", "-m", "merge side", "side");
    assert.equal(hashLine(runIn(["hash", "--job", "backend-sqlite"])), first);
  });

  test("a commit that changes an input changes the hash", () => {
    const first = hashLine(runIn(["hash", "--job", "backend-sqlite"]));
    write("backend/app/main.py", "print('another')\n");
    git("commit", "-q", "-am", "change an input");
    assert.notEqual(hashLine(runIn(["hash", "--job", "backend-sqlite"])), first);
  });

  test("hash follows the committed content of an input and ignores other commits", () => {
    const first = hashLine(runIn(["hash", "--job", "backend-sqlite"]));
    write("docs/index.mdx", "# docs, changed\n");
    git("commit", "-q", "-am", "docs");
    assert.equal(hashLine(runIn(["hash", "--job", "backend-sqlite"])), first);
    write("backend/app/main.py", "print(2)\n");
    git("commit", "-q", "-am", "backend");
    assert.notEqual(hashLine(runIn(["hash", "--job", "backend-sqlite"])), first);
  });

  test("hash fails when an input in the checkout is modified or untracked", () => {
    write("backend/app/main.py", "print(3)\n");
    let result = runIn(["hash", "--job", "backend-sqlite"]);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /backend\/app\/main\.py/);
    git("checkout", "--", "backend/app/main.py");

    write("backend/app/stray.py", "x = 1\n");
    result = runIn(["hash", "--job", "backend-sqlite"]);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /backend\/app\/stray\.py/);
    rmSync(join(dir, "backend/app/stray.py"));
  });

  test("hash ignores an ignored file and a dirty file that is not an input", () => {
    write("backend/.coverage.sqlite", "data");
    write("docs/index.mdx", "# dirty\n");
    const result = runIn(["hash", "--job", "backend-sqlite"]);
    assert.equal(result.code, 0, result.stderr);
    git("checkout", "--", "docs/index.mdx");
  });

  test("hash rejects an identity that is not <key>=<value>, such as an empty command output", () => {
    const result = runIn(["hash", "--job", "backend-sqlite", "--identity", "python="]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /--identity python=/);
  });

  /** The hash `hash` prints for the checkout as it is now. */
  const currentHash = () => {
    const result = runIn(["hash", "--job", "backend-postgres", "--identity", "python=Python 3"]);
    assert.equal(result.code, 0, result.stderr);
    return hashLine(result);
  };
  const writeRecord = (hash, out, env = {}, identity = "python=Python 3") =>
    runIn(
      [
        "write-record",
        "--job",
        "backend-postgres",
        "--hash",
        hash,
        "--identity",
        identity,
        "--out",
        out,
      ],
      env,
    );

  test("write-record then check-record accepts the same job and hash and rejects another", () => {
    const record = join(dir, "..", `${basename(dir)}-record.json`);
    const env = { GITHUB_RUN_ID: "7", GITHUB_RUN_ATTEMPT: "2", GITHUB_SHA: "abc" };
    const hash = currentHash();
    const written = writeRecord(hash, record, env);
    assert.equal(written.code, 0, written.stderr);
    const check = (h, file = record) =>
      runIn(["check-record", "--job", "backend-postgres", "--hash", h, "--record", file]);
    const hit = check(hash);
    assert.equal(hit.code, 0, hit.stderr);
    assert.match(hit.stdout, /^::notice::backend-postgres: .*run 7 attempt 2/);
    const wrong = check("h2");
    assert.equal(wrong.code, 1);
    assert.match(wrong.stderr, new RegExp(`hash is ${hash}, not h2`));
    assert.equal(check(hash, join(dir, "none.json")).code, 1);
    rmSync(record);
  });

  // A step between `hash` and `write-record` (ruff, mypy, pytest) could change an input; the
  // tests would then have passed against content the hash does not describe.
  describe("write-record refuses when the inputs changed after hash", () => {
    let out;
    let hash;
    before(() => {
      out = join(dir, "..", `${basename(dir)}-refused.json`);
      hash = currentHash();
    });
    const refused = (pattern) => {
      const result = writeRecord(hash, out);
      assert.equal(result.code, 1, result.stdout);
      assert.match(result.stderr, pattern);
      assert.equal(existsSync(out), false, "no record file is written");
    };

    test("a modified input", () => {
      write("backend/app/main.py", "print('changed by a step')\n");
      refused(/backend\/app\/main\.py/);
      git("checkout", "--", "backend/app/main.py");
    });

    test("an untracked input", () => {
      write("backend/app/generated.py", "x = 1\n");
      refused(/backend\/app\/generated\.py/);
      rmSync(join(dir, "backend/app/generated.py"));
    });

    test("a deleted input", () => {
      rmSync(join(dir, "backend/app/main.py"));
      refused(/backend\/app\/main\.py/);
      git("checkout", "--", "backend/app/main.py");
    });

    test("an input renamed out of the inputs", () => {
      git("mv", "backend/app/main.py", "docs/main.py");
      refused(/backend\/app\/main\.py/);
      git("mv", "docs/main.py", "backend/app/main.py");
      git("reset", "-q");
    });

    test("a new commit that changes an input", () => {
      write("backend/app/main.py", "print('committed by a step')\n");
      git("commit", "-q", "-am", "a step committed");
      refused(/does not match/);
      git("reset", "-q", "--hard", "HEAD~1");
    });

    test("a different identity", () => {
      const result = writeRecord(hash, out, {}, "python=Python 4");
      assert.equal(result.code, 1);
      assert.match(result.stderr, /does not match/);
      assert.equal(existsSync(out), false);
    });

    test("the unchanged checkout is written", () => {
      const result = writeRecord(hash, out);
      assert.equal(result.code, 0, result.stderr);
      assert.equal(JSON.parse(readFileSync(out, "utf8")).hash, hash);
      rmSync(out);
    });
  });

  test("an unknown command or a missing option prints the usage and exits 2", () => {
    for (const argv of [[], ["hash"], ["nope", "--job", "x"], ["write-record", "--job", "x"]]) {
      const result = runIn(argv);
      assert.equal(result.code, 2, argv.join(" "));
      assert.match(result.stderr, /^usage:/);
    }
  });
});

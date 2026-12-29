// Regression tests for scripts/ci-changed-paths.mjs. Run: node --test scripts/tests/*.test.mjs
//
// The `changes` job decides which path-conditioned jobs run (system-design D13,
// design D15, the path table approved on issue #823). When the base commit cannot
// be used, or a global trigger changed, every answer must be "changed": an extra
// run is cheap, a skipped one hides a broken job.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, test } from "node:test";

import {
  BACKEND_GROUP,
  BACKEND_RECORD_INPUTS,
  OUTPUTS,
  matchOutputs,
  touchesCompose,
  touchesGlobal,
} from "../ci-changed-paths.mjs";

const SCRIPT = fileURLToPath(new URL("../ci-changed-paths.mjs", import.meta.url));

describe("touchesCompose", () => {
  test("only docs/ changed: false", () => {
    assert.equal(touchesCompose(["docs/development/architecture.mdx", "docs/index.mdx"]), false);
  });

  test("docker-compose.yml changed: true", () => {
    assert.equal(touchesCompose(["docs/a.mdx", "docker-compose.yml"]), true);
  });

  test("docker-compose.prod.yml changed: true", () => {
    assert.equal(touchesCompose(["docker-compose.prod.yml"]), true);
  });

  test("a file under backend/ changed: true", () => {
    assert.equal(touchesCompose(["backend/app/main.py"]), true);
  });

  test("a file under frontend/ changed: true", () => {
    assert.equal(touchesCompose(["frontend/src/main.tsx"]), true);
  });

  test("a Dockerfile or .dockerignore at any path, and frontend/nginx.conf: true", () => {
    for (const path of [
      "Dockerfile",
      "worker/Dockerfile",
      ".dockerignore",
      "backend/.dockerignore",
      "frontend/nginx.conf",
    ]) {
      assert.equal(touchesCompose([path]), true, path);
    }
  });

  test("the header and db log checks, the e2e config and the public-entry and shared e2e files: true", () => {
    for (const path of [
      "scripts/check-security-headers.sh",
      "scripts/check-dataset-db-log.sh",
      "e2e/playwright.config.ts",
      "e2e/public-entry/shell.spec.ts",
      "e2e/public-entry/another.spec.ts",
      "e2e/shared/fixtures/index.ts",
    ]) {
      assert.equal(touchesCompose([path]), true, path);
    }
  });

  // email-celery-worker design D11: the compose job starts both tiers from
  // .env.example, so the mail settings in it decide whether they can start.
  test(".env.example alone: true", () => {
    assert.equal(touchesCompose([".env.example"]), true);
  });

  test("look-alike env files do not match", () => {
    for (const path of [".env", "docs/.env.example", ".env.example.bak"]) {
      assert.equal(touchesCompose([path]), false, path);
    }
  });

  test("another e2e journey alone: false", () => {
    assert.equal(touchesCompose(["e2e/system-health/dev-health.spec.ts"]), false);
  });

  test("look-alike names do not match", () => {
    for (const path of [
      "backend-notes.md",
      "docs/Dockerfile.md",
      "docker-compose.yml.bak",
      "e2e/x.spec.ts",
      ".github/workflows/ci.yml",
    ]) {
      assert.equal(touchesCompose([path]), false, path);
    }
  });

  test("no changed files: false", () => {
    assert.equal(touchesCompose([]), false);
  });
});

describe("matchOutputs: one positive and one negative example per output", () => {
  // [output, a path that turns it on, a path that leaves it off]
  const CASES = [
    ["backend", "backend/app/main.py", "e2e/system-health/dev-health.spec.ts"],
    // backend/tests/unit/task/test_status_labels.py reads the frontend's locale files.
    ["backend", "frontend/src/lib/i18n/locales/en.json", "frontend/src/main.tsx"],
    ["backend", "frontend/src/lib/i18n/locales/zh-TW.json", "frontend/src/lib/i18n/index.ts"],
    ["frontend", "design/system/tokens/tokens.css", "design/prototype/assets/tokens.css"],
    ["frontend", "frontend/src/main.tsx", "e2e/x.spec.ts"],
    ["e2e", "e2e/system-health/dev-health.spec.ts", "design/prototype/assets/data-palette.css"],
    ["e2e", "design/system/tokens/data-palette.css", "docs/index.mdx"],
    ["e2e", "backend/app/main.py", "docs/index.mdx"],
    // The e2e-checks job runs the browser tests of both style comparisons, so their scripts and
    // the prototype server they serve through turn it on; other scripts do not.
    ["e2e", "scripts/compare-prototype-styles.mjs", "scripts/check-specs.mjs"],
    [
      "e2e",
      "scripts/tests/compare-prototype-styles-browser.test.mjs",
      "scripts/tests/compare-prototype-styles.test.mjs",
    ],
    ["e2e", "scripts/compare-prototype-impl.mjs", "scripts/check-flows.mjs"],
    [
      "e2e",
      "scripts/tests/compare-prototype-impl-browser.test.mjs",
      "scripts/tests/compare-prototype-impl.test.mjs",
    ],
    ["e2e", "scripts/serve-prototype.mjs", "scripts/tests/serve-prototype.test.mjs"],
    // The e2e-checks job runs the sample task browser tests: the command, its test and fixture, and
    // the snapshots it transforms turn it on; the unit test alone does not.
    ["e2e", "scripts/sample-tasks/seed.mjs", "scripts/tests/sample-tasks.test.mjs"],
    ["e2e", "scripts/tests/sample-tasks-browser.test.mjs", "scripts/tests/check.test.mjs"],
    ["e2e", "scripts/tests/fixtures/sample-tasks/fake-app.mjs", "scripts/tests/fixtures/x.mjs"],
    ["e2e", "docs/product/task-configs/nli.json", "docs/product/roadmap.mdx"],
    ["e2e", "docs/product/example-data/nli.json", "docs/product/README.md"],
    // The e2e job runs the script that compares the parts with the full list.
    ["e2e", "scripts/check-e2e-parts.mjs", "scripts/tests/check-e2e-parts.test.mjs"],
    ["e2e", "scripts/e2e-test-parts.mjs", "scripts/tests/e2e-test-parts.test.mjs"],
    // e2e-test-parts.mjs uses its split.
    ["e2e", "scripts/backend-test-parts.mjs", "scripts/tests/backend-test-parts.test.mjs"],
    // scripts-tests runs the transform's unit test, which reads the snapshots and the catalogs.
    ["scripts", "docs/product/example-data/nli.json", "docs/product/README.md"],
    ["scripts", "docs/product/task-configs/nli.json", "docs/product/story-map.mdx"],
    ["scripts", "backend/app/modules/task/output_types.json", "backend/app/main.py"],
    ["scripts", "backend/app/modules/task/creation_options.json", "backend/app/modules/task/x.py"],
    // compare-prototype-styles.test.mjs reads every prototype file and the token names (issue #1290).
    ["scripts", "design/prototype/pages/login.html", "design/system/MASTER.md"],
    ["scripts", "design/system/tokens/tokens.css", "design/system/components/tooltip.md"],
    ["api_contract", "frontend/src/api/client.ts", "frontend/src/pages/Login.tsx"],
    [
      "api_contract",
      "docs/diagrams/architecture/api.openapi.json",
      "docs/diagrams/architecture/x.mdx",
    ],
    ["api_contract", "backend/app/main.py", "e2e/x.spec.ts"],
    ["api_contract", "frontend/orval.config.ts", "frontend/vite.config.ts"],
    ["api_contract", "frontend/package.json", "frontend/tsconfig.json"],
    ["backend", "scripts/check-coverage.mjs", "scripts/check-specs.mjs"],
    ["backend", "scripts/check-critical-coverage.mjs", "scripts/tests/check-coverage.test.mjs"],
    ["backend", "scripts/check-junit-skips.mjs", "scripts/dev.mjs"],
    // Splits the backend tests into parts and checks that every test ran (issue #1168).
    ["backend", "scripts/backend-test-parts.mjs", "scripts/tests/backend-test-parts.test.mjs"],
    // The license statements and the table of strokes are compared by backend unit tests (#1370).
    ["backend", "NOTICE", "LICENSE"],
    ["backend", "scripts/build-han-strokes.py", "scripts/check-specs.mjs"],
    ["frontend", "scripts/check-coverage.mjs", "scripts/check-specs.mjs"],
    ["docs_site", "docs/index.mdx", "backend/app/main.py"],
    ["docs_site", ".notecraft/components/x.tsx", "scripts/check-specs.mjs"],
    ["docs_site", "design/prototype/pages/login.html", "openspec/config.yaml"],
    ["scripts", "scripts/check-specs.mjs", "docs/index.mdx"],
    ["scripts", "scripts/check-specs.mjs", ".gitattributes"],
    ["hooks", "docs/index.mdx", "design/prototype/pages/login.html"],
    ["hooks", "AGENTS.md", "README.md"],
    ["hooks", ".claude/settings.json", "openspec/config.yaml"],
    ["hooks", ".codex/hooks.json", ".notecraft/components/x.tsx"],
    ["hooks", ".agents/skills/x/SKILL.md", "CHANGELOG.md"],
    ["hooks", ".semgrep/rules.yml", "CHANGELOG.md"],
    ["hooks", "e2e/x.spec.ts", "design/system/MASTER.md"],
    // macOS runs only for the files that hold the checkers and their tests (issue #1353).
    ["hooks_macos", "scripts/check-specs.mjs", "docs/index.mdx"],
    ["hooks_macos", ".claude/settings.json", "openspec/config.yaml"],
    ["hooks_macos", ".codex/hooks.json", ".notecraft/components/x.tsx"],
    ["hooks_macos", ".agents/skills/x/SKILL.md", "design/system/MASTER.md"],
    ["hooks_macos", ".semgrep/rules.yml", "CHANGELOG.md"],
    ["hooks_macos", "AGENTS.md", "README.md"],
    ["hooks_macos", "CLAUDE.md", "docs/development/architecture.mdx"],
    ["compose", "docker-compose.yml", "e2e/system-health/dev-health.spec.ts"],
  ];

  for (const [output, on, off] of CASES) {
    test(`${output}: ${on} turns it on, ${off} leaves it off`, () => {
      assert.equal(matchOutputs([on])[output], true, on);
      assert.equal(matchOutputs([off])[output], false, off);
    });
  }

  test("every output has at least one example", () => {
    for (const name of OUTPUTS) {
      assert.ok(
        CASES.some(([output]) => output === name),
        `${name} has no example`,
      );
    }
  });

  test("a docs-only change runs docs-site and hooks, and no backend, frontend or e2e job", () => {
    const outputs = matchOutputs(["docs/development/architecture.mdx"]);
    assert.deepEqual(outputs, {
      backend: false,
      frontend: false,
      e2e: false,
      api_contract: false,
      docs_site: true,
      scripts: false,
      hooks: true,
      hooks_macos: false,
      compose: false,
    });
  });

  // Issue #1353: macOS runners are scarce and the suites only test the checkers.
  test("a back-end and front-end change runs hooks on ubuntu and Windows, not macOS", () => {
    const outputs = matchOutputs(["backend/app/main.py", "frontend/src/main.tsx", "e2e/x.spec.ts"]);
    assert.equal(outputs.hooks, true);
    assert.equal(outputs.hooks_macos, false);
  });

  test("a tool file of any prefix turns hooks_macos on together with hooks", () => {
    for (const path of ["scripts/dev.mjs", ".claude/agents/ops.md", ".codex/hooks.json"]) {
      const outputs = matchOutputs([path]);
      assert.equal(outputs.hooks, true, path);
      assert.equal(outputs.hooks_macos, true, path);
    }
  });

  test("a change to .agents/ alone runs hooks and hooks_macos, so all three systems", () => {
    const outputs = matchOutputs([".agents/skills/x/SKILL.md"]);
    assert.equal(outputs.hooks, true);
    assert.equal(outputs.hooks_macos, true);
  });

  test("the workflow file turns hooks_macos on, through the global trigger", () => {
    assert.equal(matchOutputs([".github/workflows/ci.yml"]).hooks_macos, true);
  });

  // Issue #1039 item 2: backend-sqlite, backend-postgres and backend-redis read `backend`.
  test("a frontend-only change skips the backend jobs and still runs frontend and e2e", () => {
    const outputs = matchOutputs(["frontend/src/main.tsx", "frontend/src/pages/Login.tsx"]);
    assert.equal(outputs.backend, false);
    assert.equal(outputs.frontend, true);
    assert.equal(outputs.e2e, true);
  });

  test("a design-token-only change skips the backend jobs and runs frontend and e2e", () => {
    const outputs = matchOutputs(["design/system/tokens/tokens.css"]);
    assert.equal(outputs.backend, false);
    assert.equal(outputs.frontend, true);
    assert.equal(outputs.e2e, true);
  });

  test("a locale change runs the backend jobs as well as frontend and e2e", () => {
    const outputs = matchOutputs(["frontend/src/lib/i18n/locales/zh-TW.json"]);
    assert.equal(outputs.backend, true);
    assert.equal(outputs.frontend, true);
    assert.equal(outputs.e2e, true);
  });

  test("a backend change runs the backend jobs, and frontend and e2e as well", () => {
    const outputs = matchOutputs(["backend/app/main.py"]);
    assert.equal(outputs.backend, true);
    assert.equal(outputs.frontend, true);
    assert.equal(outputs.e2e, true);
  });

  test("the root .gitignore runs the backend jobs (ruff respects it)", () => {
    assert.equal(matchOutputs([".gitignore"]).backend, true);
  });

  // tests/lint/test_answer_isolation_paths.py reads it, so a pull request that only changes the
  // list must not reuse the pass record of a run with another list (issue #1279).
  test("the critical-path list is an input of the backend tests", () => {
    assert.equal(BACKEND_RECORD_INPUTS.exact.includes("critical-coverage.json"), true);
    assert.equal(matchOutputs(["critical-coverage.json"]).backend, true);
  });

  // None of these exist today. ruff, mypy, pytest and uv look for them in the parent
  // directories of backend/ as well, so creating one could change what the backend jobs do.
  test("a Python tool config at the repository root runs the backend jobs", () => {
    for (const path of [
      "pyproject.toml",
      "ruff.toml",
      ".ruff.toml",
      "mypy.ini",
      ".mypy.ini",
      "setup.cfg",
      "pytest.ini",
      "tox.ini",
      ".importlinter",
      "uv.toml",
      ".python-version",
    ]) {
      assert.equal(matchOutputs([path]).backend, true, path);
    }
  });

  test("look-alikes of the root Python configs do not run the backend jobs", () => {
    for (const path of ["docs/pyproject.toml", "e2e/ruff.toml", "frontend/.python-version"]) {
      assert.equal(matchOutputs([path]).backend, false, path);
    }
  });

  // coverage reads `frontend` and needs the backend jobs' result, so every path that runs the
  // backend group must run the frontend group too, or a backend-only change would skip coverage.
  // The cases come from the backend matcher itself, so a path added to it later is covered.
  test("every path the backend matcher accepts also turns frontend and e2e on", () => {
    const paths = [
      ...BACKEND_GROUP.exact,
      ...BACKEND_GROUP.prefixes.map((prefix) => `${prefix}any/file.txt`),
    ];
    assert.ok(paths.length > 0, "the backend matcher lists nothing");
    for (const path of paths) {
      const outputs = matchOutputs([path]);
      assert.equal(outputs.backend, true, path);
      assert.equal(outputs.frontend, true, `${path} turns backend on but not frontend`);
      assert.equal(outputs.e2e, true, `${path} turns backend on but not e2e`);
    }
  });

  test("no changed files: every output is false", () => {
    for (const name of OUTPUTS) assert.equal(matchOutputs([])[name], false, name);
  });
});

describe("global triggers", () => {
  const GLOBAL = [
    ".github/workflows/ci.yml",
    ".github/PULL_REQUEST_TEMPLATE.md",
    "pnpm-lock.yaml",
    "backend/uv.lock",
    "package.json",
    "pnpm-workspace.yaml",
    "backend/pyproject.toml",
    ".prettierrc.json",
    ".prettierignore",
    ".lintstagedrc.mjs",
    "coverage-baseline.json",
    "critical-coverage.json",
    "scripts/ci-changed-paths.mjs",
    // Computes the backend pass record's key (issue #1039).
    "scripts/ci-backend-inputs.mjs",
    ".nvmrc",
    // ruff check reads every .gitignore up to the repository root, and the scripts tests run
    // `git check-ignore`, so the root .gitignore changes what the backend and scripts jobs do.
    ".gitignore",
  ];

  for (const path of GLOBAL) {
    test(`${path} turns every output on`, () => {
      assert.equal(touchesGlobal([path]), true);
      for (const name of OUTPUTS) assert.equal(matchOutputs([path])[name], true, name);
    });
  }

  test("look-alike names are not global triggers", () => {
    for (const path of [
      "frontend/package.json",
      "e2e/package.json",
      "docs/pnpm-lock.yaml.md",
      "github/workflows/ci.yml",
      "scripts/ci-changed-paths.test.mjs",
    ]) {
      assert.equal(touchesGlobal([path]), false, path);
    }
  });
});

describe("CLI", () => {
  let repo;
  let base;
  let docsHead;
  let backendHead;
  let lockHead;
  let renameHead;
  let frontendHead;
  let localeHead;
  let workflowHead;

  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.com",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      {
        cwd: repo,
        encoding: "utf8",
      },
    ).trim();
  const commitFile = (path, text) => {
    mkdirSync(join(repo, dirname(path)), { recursive: true });
    writeFileSync(join(repo, path), text);
    git("add", path);
    git("commit", "-q", "-m", `change ${path}`);
    return git("rev-parse", "HEAD");
  };

  before(() => {
    repo = mkdtempSync(join(tmpdir(), "ci-changed-paths-"));
    git("init", "-q", "-b", "main");
    base = commitFile("README.md", "x\n");
    docsHead = commitFile("docs/a.mdx", "a\n");
    backendHead = commitFile("backend/app/main.py", "print()\n");
    lockHead = commitFile("pnpm-lock.yaml", "lockfileVersion: 9\n");
    git("mv", "backend/app/main.py", "docs/main.py");
    git("commit", "-q", "-m", "move main.py out of backend/");
    renameHead = git("rev-parse", "HEAD");
    frontendHead = commitFile("frontend/src/main.tsx", "export {};\n");
    localeHead = commitFile("frontend/src/lib/i18n/locales/en.json", "{}\n");
    workflowHead = commitFile(".github/workflows/ci.yml", "name: CI\n");
  });

  after(() => rmSync(repo, { recursive: true, force: true }));

  /** Run the script in the temp repo; return its result and what it wrote to $GITHUB_OUTPUT. */
  function run(args, { githubOutput = true } = {}) {
    const outFile = join(dirname(repo), `${basename(repo)}-output.txt`);
    writeFileSync(outFile, "previous=1\n");
    const env = { ...process.env };
    delete env.GITHUB_OUTPUT;
    if (githubOutput) env.GITHUB_OUTPUT = outFile;
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo, encoding: "utf8", env });
    const written = readFileSync(outFile, "utf8");
    rmSync(outFile);
    return { ...r, written };
  }

  /** The $GITHUB_OUTPUT lines for the outputs set to true; every other output is false. */
  const expected = (...on) =>
    "previous=1\n" + OUTPUTS.map((name) => `${name}=${on.includes(name)}\n`).join("");

  test("a range that only touches docs/ writes docs_site and hooks only to $GITHUB_OUTPUT", () => {
    const r = run(["--base", base, "--head", docsHead]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.written, expected("docs_site", "hooks"));
  });

  test("a range that touches backend/ writes backend, frontend, e2e, api_contract, hooks and compose", () => {
    const r = run(["--base", docsHead, "--head", backendHead]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(
      r.written,
      expected("backend", "frontend", "e2e", "api_contract", "hooks", "compose"),
    );
  });

  test("a range that touches only frontend/ writes backend=false", () => {
    const r = run(["--base", renameHead, "--head", frontendHead]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.written, expected("frontend", "e2e", "hooks", "compose"));
    assert.match(r.stdout, /skipping backend,/);
  });

  test("a range that touches a locale file writes backend=true", () => {
    const r = run(["--base", frontendHead, "--head", localeHead]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.written, expected("backend", "frontend", "e2e", "hooks", "compose"));
  });

  test("a range that touches the workflow writes every output true", () => {
    const r = run(["--base", localeHead, "--head", workflowHead]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.written, expected(...OUTPUTS));
    assert.match(r.stdout, /global-trigger list/);
  });

  test("a range that touches a global trigger writes every output true and says why", () => {
    const r = run(["--base", backendHead, "--head", lockHead]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.written, expected(...OUTPUTS));
    assert.match(r.stdout, /global-trigger list/);
  });

  test("a file moved out of backend/ into docs/ still runs the backend group", () => {
    const r = run(["--base", lockHead, "--head", renameHead]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.written, /^backend=true$/m);
    assert.match(r.written, /^docs_site=true$/m);
  });

  test("without $GITHUB_OUTPUT the result goes to stdout", () => {
    const r = run(["--base", base, "--head", docsHead], { githubOutput: false });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^compose=false$/m);
    assert.match(r.stdout, /^docs_site=true$/m);
    assert.equal(r.written, "previous=1\n");
  });

  for (const [label, value, reason] of [
    ["empty", "", /base commit is empty/],
    ["all zeros", "0000000000000000000000000000000000000000", /base commit is all zeros/],
    ["not in the repository", "1234567890abcdef1234567890abcdef12345678", /cannot diff/],
  ]) {
    test(`a base that is ${label} answers true for every output and says why`, () => {
      const r = run(["--base", value, "--head", docsHead]);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.written, expected(...OUTPUTS));
      assert.match(r.stdout, reason);
      assert.match(r.stdout, /skipping none/);
    });
  }

  test("a missing --head is a usage error", () => {
    const r = run(["--base", base]);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /usage/i);
  });
});

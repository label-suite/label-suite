// Regression tests for .github/workflows/ci.yml. Run: node --test scripts/tests/ci-workflow.test.mjs
//
// The workflow is parsed as YAML and its structure is asserted: which jobs exist,
// which conditions they carry, and the order of their steps (design D14, D4 C1-C11).
// Steps are found by the command they run, never by their display name, so renaming
// a step does not break the test (design R10). Each task that adds a job adds its
// assertions here; this file currently covers C1, C2, C3, C4, C5, C6, C7, C8, C9, C10 and C11,
// plus the scenario-coverage wiring of #820.
// C7 includes the header comparison, the production browser check and the failure-only report upload.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { parse } from "yaml";

const WORKFLOW_PATH = fileURLToPath(new URL("../../.github/workflows/ci.yml", import.meta.url));
const workflow = parse(readFileSync(WORKFLOW_PATH, "utf8"));

/** The jobs that existed before #506; C1 checks that they are still present. */
const EXISTING_JOBS = ["commit-messages", "docs-site", "format", "specs"];

/** Jobs that every pull request must run (C1; issue #823's approved path table). */
const ALWAYS_RUN_JOBS = [
  "commit-messages",
  "format",
  "specs",
  "semgrep",
  "dependency-audit",
  "changes",
  "scenario-coverage",
];

/**
 * Jobs that run only when `changes` says their paths changed, and the output each
 * reads (issue #823). The backend jobs read `backend` (issue #1039); coverage reads
 * `frontend`, whose paths include every path of `backend`, plus the backend jobs' results.
 */
const CONDITIONAL_JOBS = {
  hooks: "hooks",
  "docs-site": "docs_site",
  "backend-sqlite-parts": "backend",
  "backend-sqlite": "backend",
  "backend-postgres-parts": "backend",
  "backend-postgres": "backend",
  "backend-redis": "backend",
  frontend: "frontend",
  "e2e-checks": "e2e",
  "e2e-parts": "e2e",
  e2e: "e2e",
  coverage: "frontend",
  "api-contract": "api_contract",
  "scripts-tests": "scripts",
  "scripts-tests-windows": "scripts",
  compose: "compose",
};

/**
 * The job-level `if` of a conditional job: it runs when its output is true, and also
 * when `changes` did not succeed, so a failed `changes` cannot skip it as passing.
 */
const changesCondition = (output) =>
  `\${{ !cancelled() && (needs.changes.result != 'success' || needs.changes.outputs.${output} == 'true') }}`;

/** Jobs that judge other jobs' results; their own tests check their job-level `if`. */
const JUDGING_JOBS = ["coverage", "e2e", "backend-sqlite", "backend-postgres"];

function job(name) {
  const found = workflow.jobs?.[name];
  assert.ok(found, `job ${name} is missing from ci.yml`);
  return found;
}

/** Index of the first step whose `run` text matches, or -1. */
function stepIndex(steps, pattern) {
  return steps.findIndex((step) => typeof step.run === "string" && pattern.test(step.run));
}

/** Index of the first step that matches; fails the test with the pattern when none does. */
function requireStep(jobName, pattern) {
  const steps = job(jobName).steps;
  const index = stepIndex(steps, pattern);
  assert.notEqual(index, -1, `${jobName} has no step running ${pattern}`);
  return index;
}

function uploadSteps(jobName) {
  return job(jobName).steps.filter(
    (step) => typeof step.uses === "string" && step.uses.startsWith("actions/upload-artifact@"),
  );
}

describe("C1: every pull request runs the always-on jobs", () => {
  test("the always-on jobs exist, have no job-level if and no continue-on-error", () => {
    for (const name of ALWAYS_RUN_JOBS) {
      const found = job(name);
      assert.equal("if" in found, false, `${name} must not have a job-level if`);
      assert.equal("continue-on-error" in found, false, `${name} must not set continue-on-error`);
    }
  });

  test("no step of the always-on jobs is conditional or allowed to fail", () => {
    for (const name of ALWAYS_RUN_JOBS) {
      for (const step of job(name).steps) {
        assert.equal("continue-on-error" in step, false, `${name}: ${JSON.stringify(step)}`);
      }
    }
  });

  test("every job is either always-on or conditional, never both and never neither", () => {
    for (const name of Object.keys(workflow.jobs)) {
      const always = ALWAYS_RUN_JOBS.includes(name);
      const conditional = name in CONDITIONAL_JOBS;
      assert.ok(always !== conditional, `${name} must be in exactly one of the two lists`);
    }
  });

  test("on.pull_request has no paths or paths-ignore filter", () => {
    const trigger = workflow.on.pull_request;
    assert.ok(trigger === null || typeof trigger === "object");
    assert.equal("paths" in (trigger ?? {}), false);
    assert.equal("paths-ignore" in (trigger ?? {}), false);
  });

  test("the four existing jobs are still present", () => {
    for (const name of EXISTING_JOBS) job(name);
  });
});

describe("superseded pull request runs are cancelled (issue #1039)", () => {
  test("concurrency group is the workflow plus the PR number, or the run id outside a PR", () => {
    assert.equal(
      workflow.concurrency?.group,
      "${{ github.workflow }}-${{ github.event.pull_request.number || github.run_id }}",
    );
  });

  test("cancel-in-progress is on for pull_request events only", () => {
    assert.equal(
      workflow.concurrency?.["cancel-in-progress"],
      "${{ github.event_name == 'pull_request' }}",
    );
  });
});

describe("conditional jobs read their own changes output (issue #823)", () => {
  test("each needs changes and has a job-level if on its output, with no continue-on-error", () => {
    for (const [name, output] of Object.entries(CONDITIONAL_JOBS)) {
      const found = job(name);
      const needs = [].concat(found.needs ?? []);
      assert.ok(needs.includes("changes"), `${name} must need changes`);
      if (!JUDGING_JOBS.includes(name)) {
        assert.equal(
          found.if,
          changesCondition(output),
          `${name} must run on the ${output} output or when changes did not succeed`,
        );
      }
      assert.equal("continue-on-error" in found, false, `${name} must not set continue-on-error`);
    }
  });

  test("changes exposes every output a conditional job reads, from the paths step", () => {
    const outputs = job("changes").outputs ?? {};
    for (const output of new Set(Object.values(CONDITIONAL_JOBS))) {
      assert.match(
        String(outputs[output] ?? ""),
        new RegExp(`steps\\.paths\\.outputs\\.${output}\\b`),
        `changes does not expose ${output}`,
      );
    }
  });

  // The job-level if must not filter on the backend results: a job skipped by its if reports
  // as passing to the ruleset, so an illegal mix (one backend job skipped, or failed) has to
  // reach the first step, which fails the job (issue #1039 review).
  test("coverage starts whenever frontend succeeded on a relevant change, whatever the backend did", () => {
    const condition = String(job("coverage").if).replace(/\s+/g, " ").trim();
    assert.equal(
      condition,
      "${{ !cancelled() && needs.frontend.result == 'success'" +
        " && (needs.changes.result != 'success' || needs.changes.outputs.frontend == 'true') }}",
    );
    assert.doesNotMatch(condition, /backend/);
  });

  // A cancelled workflow never reaches coverage's first step. That is safe: the required backend
  // checks then report failure or cancelled, not success or skipped, so the ruleset still blocks the merge.
  test("coverage does not start in a cancelled workflow, so it never reports a pass there", () => {
    assert.match(String(job("coverage").if), /^\$\{\{ !cancelled\(\)/);
    assert.doesNotMatch(String(job("coverage").if), /always\(\)/);
  });

  test("every job that runs backend tests shares the backend condition (issue #1039)", () => {
    for (const name of ["backend-sqlite-parts", "backend-postgres-parts", "backend-redis"]) {
      assert.equal(job(name).if, changesCondition("backend"), name);
    }
  });

  test("frontend and e2e keep their own wider conditions, so a frontend-only change still runs them", () => {
    assert.equal(job("frontend").if, changesCondition("frontend"));
    assert.equal(job("e2e-checks").if, changesCondition("e2e"));
    assert.equal(job("e2e-parts").if, changesCondition("e2e"));
  });

  test("no job reads the removed code output", () => {
    assert.doesNotMatch(JSON.stringify(workflow), /outputs\.code\b/);
  });
});

// Issue #1353: macOS joins the hooks matrix only for tool files, or when `changes` failed.
describe("hooks matrix keeps macOS for tool files (issue #1353)", () => {
  /** Evaluate the matrix expression the way Actions does; `&&` and `||` behave the same in JS. */
  function matrixFor(result, hooksMacos) {
    const raw = String(job("hooks").strategy.matrix.os);
    const match = /^\$\{\{ (.*) \}\}$/.exec(raw);
    assert.ok(match, `hooks matrix os is not one expression: ${raw}`);
    const js = match[1]
      .replaceAll("needs.changes.outputs.hooks_macos", "hooksMacos")
      .replaceAll("needs.changes.result", "result")
      .replace("fromJSON(", "JSON.parse(");
    return new Function("result", "hooksMacos", `return ${js};`)(result, hooksMacos);
  }

  const ALL = ["ubuntu-latest", "macos-latest", "windows-latest"];

  test("changes exposes hooks_macos from the paths step", () => {
    assert.match(
      String(job("changes").outputs.hooks_macos),
      /steps\.paths\.outputs\.hooks_macos\b/,
    );
  });

  test("a tool-file change (hooks_macos true) runs all three systems", () => {
    assert.deepEqual(matrixFor("success", "true"), ALL);
  });

  test("a change without tool files runs ubuntu and Windows only", () => {
    assert.deepEqual(matrixFor("success", "false"), ["ubuntu-latest", "windows-latest"]);
  });

  test("a changes job that did not succeed runs all three systems, whatever the output", () => {
    for (const result of ["failure", "cancelled", "skipped"]) {
      assert.deepEqual(matrixFor(result, ""), ALL, result);
    }
  });

  test("the job keeps its condition", () => {
    assert.equal(job("hooks").if, changesCondition("hooks"));
  });
});

describe("C4: the backend-sqlite parts", () => {
  const pytest =
    /pytest -n auto -m "not redis and not lint" --junitxml=test-results\/junit-sqlite\.xml @test-results\/part-files\.txt$/;

  const archLint = /^uv run pytest -m lint -p no:xdist tests\/lint$/;

  test("steps run in the order ruff check, ruff format, mypy, lint-imports, architecture lint, pytest, skip summary", () => {
    const order = [
      requireStep("backend-sqlite-parts", /\buv sync --locked\b/),
      requireStep("backend-sqlite-parts", /\bruff check\b/),
      requireStep("backend-sqlite-parts", /\bruff format --check\b/),
      requireStep("backend-sqlite-parts", /^uv run mypy --strict app tests\/support$/),
      requireStep("backend-sqlite-parts", /\blint-imports\b/),
      requireStep("backend-sqlite-parts", archLint),
      requireStep("backend-sqlite-parts", pytest),
      requireStep("backend-sqlite-parts", /check-junit-skips\.mjs --summary\b/),
    ];
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
    assert.equal(new Set(order).size, order.length, "each command is its own step");
  });

  test("the architecture lint step is named, follows the pass record and takes no coverage", () => {
    const steps = job("backend-sqlite-parts").steps;
    const lintIndex = requireStep("backend-sqlite-parts", archLint);
    const step = steps[lintIndex];
    assert.equal(step.name, "Check the architecture lint");
    assert.equal(step.if, "matrix.part == 1 && steps.record.outputs.cache-hit != 'true'");
    assert.doesNotMatch(step.run, /--cov|--junitxml|(^|\s)-n\s/);
    assert.equal(lintIndex, requireStep("backend-sqlite-parts", /\blint-imports\b/) + 1);
  });

  test("the skipped count goes to the job summary and reads the SQLite report", () => {
    const steps = job("backend-sqlite-parts").steps;
    const run =
      steps[requireStep("backend-sqlite-parts", /check-junit-skips\.mjs --summary\b/)].run;
    assert.match(run, /test-results\/junit-sqlite\.xml/);
    assert.match(run, /\$GITHUB_STEP_SUMMARY/);
  });

  test("the pytest step runs without TEST_DATABASE_URL", () => {
    const step = job("backend-sqlite-parts").steps[requireStep("backend-sqlite-parts", pytest)];
    assert.equal(step.env?.PYTEST_ADDOPTS, "--durations=30");
    assert.equal("TEST_DATABASE_URL" in (step.env ?? {}), false);
    assert.equal("TEST_DATABASE_URL" in (job("backend-sqlite-parts").env ?? {}), false);
  });

  // Only the PostgreSQL round and backend-redis measure coverage (#1353).
  test("no step measures, stores or uploads coverage", () => {
    for (const step of job("backend-sqlite-parts").steps) {
      const { name, ...rest } = step;
      assert.doesNotMatch(JSON.stringify(rest), /--cov\b|COVERAGE_FILE|coverage/, name);
    }
  });

  test("the JUnit report is uploaded even when the tests fail", () => {
    const junit = uploadSteps("backend-sqlite-parts").filter((step) =>
      step.with.name.startsWith("junit-"),
    );
    assert.equal(junit.length, 1);
    assert.equal(junit[0].with.name, "junit-backend-sqlite-${{ matrix.part }}");
    assert.equal(junit[0].with.path, "backend/test-results/junit-sqlite.xml");
    // Also after a pass-record hit, with the restored report: the judging job counts it.
    assert.equal(junit[0].if, "always()");
    assert.equal(junit[0].with["if-no-files-found"], "warn");
  });
});

describe("C4: the backend-postgres parts", () => {
  const pytest =
    /pytest -n auto -m "not redis and not lint" --cov=app --cov-branch --junitxml=test-results\/junit-postgres\.xml @test-results\/part-files\.txt$/;

  test("uses a postgres:16 service container", () => {
    const services = Object.values(job("backend-postgres-parts").services ?? {});
    assert.ok(
      services.some((service) => service.image === "postgres:16"),
      "backend-postgres needs a postgres:16 service container",
    );
  });

  test("steps run in the order uv sync, pytest, skip check without --summary", () => {
    const order = [
      requireStep("backend-postgres-parts", /\buv sync --locked\b/),
      requireStep("backend-postgres-parts", pytest),
      requireStep("backend-postgres-parts", /check-junit-skips\.mjs\b/),
    ];
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
    const run = job("backend-postgres-parts").steps[order[2]].run;
    assert.doesNotMatch(run, /--summary/);
    assert.match(run, /test-results\/junit-postgres\.xml/);
  });

  test("the pytest step points TEST_DATABASE_URL at the service and writes this part's coverage file", () => {
    const step = job("backend-postgres-parts").steps[requireStep("backend-postgres-parts", pytest)];
    assert.equal(step.env?.COVERAGE_FILE, ".coverage.postgres.${{ matrix.part }}");
    assert.equal(step.env?.PYTEST_ADDOPTS, "--durations=30");
    const url = step.env?.TEST_DATABASE_URL ?? "";
    assert.match(url, /^postgresql\+asyncpg:\/\/postgres:[^@]+@localhost:5432\//);
    // The password is derived from the run, never a literal (AGENTS.md hard rule 8).
    assert.match(url, /\$\{\{ github\.run_id \}\}/);
    const service = Object.values(job("backend-postgres-parts").services).find(
      (candidate) => candidate.image === "postgres:16",
    );
    assert.match(service.env?.POSTGRES_PASSWORD ?? "", /\$\{\{ github\.run_id \}\}/);
  });

  test("the coverage upload keeps hidden files and fails when the file is missing", () => {
    const uploads = uploadSteps("backend-postgres-parts").filter((step) =>
      step.with.name.startsWith("coverage-"),
    );
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].with.name, "coverage-backend-postgres-${{ matrix.part }}");
    assert.equal(uploads[0].with.path, "backend/.coverage.postgres.${{ matrix.part }}");
    assert.equal(uploads[0].with["include-hidden-files"], true);
    assert.equal(uploads[0].with["if-no-files-found"], "error");
  });

  test("the JUnit report is uploaded even when the tests fail", () => {
    const junit = uploadSteps("backend-postgres-parts").filter((step) =>
      step.with.name.startsWith("junit-"),
    );
    assert.equal(junit.length, 1);
    assert.equal(junit[0].with.name, "junit-backend-postgres-${{ matrix.part }}");
    assert.equal(junit[0].with.path, "backend/test-results/junit-postgres.xml");
    // Also after a pass-record hit, with the restored report: the judging job counts it.
    assert.equal(junit[0].if, "always()");
    assert.equal(junit[0].with["if-no-files-found"], "warn");
  });
});

describe("C4: the architecture lint runs only in the SQLite parts", () => {
  test("the PostgreSQL parts and backend-redis have no step selecting the lint marker", () => {
    for (const name of ["backend-postgres-parts", "backend-redis"]) {
      for (const step of job(name).steps) {
        assert.doesNotMatch(String(step.run ?? ""), /-m lint\b/, name);
      }
    }
  });
});

describe("C4: backend-redis", () => {
  const pytest =
    /pytest -m redis -p no:xdist --cov=app --cov-branch --junitxml=test-results\/junit-redis\.xml/;
  const redisService = () =>
    Object.values(job("backend-redis").services ?? {}).find(
      (service) => service.image === "redis:7-alpine",
    );

  test("uses a redis:7-alpine service on host port 6380 with a redis-cli ping health check", () => {
    const service = redisService();
    assert.ok(service, "backend-redis needs a redis:7-alpine service container");
    assert.deepEqual(service.ports, ["6380:6379"]);
    assert.match(String(service.options), /--health-cmd "redis-cli ping"/);
    for (const option of ["--health-interval 5s", "--health-timeout 5s", "--health-retries 10"]) {
      assert.ok(String(service.options).includes(option), option);
    }
  });

  test("starts no PostgreSQL and no worker", () => {
    const services = Object.values(job("backend-redis").services ?? {});
    assert.equal(
      services.some((service) => String(service.image).startsWith("postgres")),
      false,
    );
    for (const step of job("backend-redis").steps) {
      assert.doesNotMatch(String(step.run ?? ""), /celery[^\n]*\bworker\b/);
    }
  });

  test("steps run in the order uv sync, pytest -m redis, skip check without --summary", () => {
    const order = [
      requireStep("backend-redis", /\buv sync --locked\b/),
      requireStep("backend-redis", pytest),
      requireStep("backend-redis", /check-junit-skips\.mjs\b/),
    ];
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
    const run = job("backend-redis").steps[order[2]].run;
    assert.doesNotMatch(run, /--summary/);
    assert.match(run, /test-results\/junit-redis\.xml/);
  });

  test("the pytest step runs in one process, with no -n and the xdist plugin off", () => {
    const step = job("backend-redis").steps[requireStep("backend-redis", pytest)];
    assert.doesNotMatch(step.run, /(^|\s)(-n|--numprocesses)(\s|=|$)/);
    assert.match(step.run, / -p no:xdist /);
    // Nothing can hand the step a PYTEST_ADDOPTS that asks for workers.
    for (const env of [workflow.env, job("backend-redis").env, step.env]) {
      assert.equal("PYTEST_ADDOPTS" in (env ?? {}), false);
    }
  });

  test("the pytest step points TEST_REDIS_URL at the service and writes .coverage.redis", () => {
    const step = job("backend-redis").steps[requireStep("backend-redis", pytest)];
    assert.equal(step.env?.COVERAGE_FILE, ".coverage.redis");
    assert.equal(step.env?.TEST_REDIS_URL, "redis://localhost:6380/2");
    assert.equal("TEST_DATABASE_URL" in (step.env ?? {}), false);
  });

  test("the coverage upload keeps hidden files and fails when the file is missing", () => {
    const uploads = uploadSteps("backend-redis");
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].with.name, "coverage-backend-redis");
    assert.match(uploads[0].with.path, /\.coverage\.redis$/);
    assert.equal(uploads[0].with["include-hidden-files"], true);
    assert.equal(uploads[0].with["if-no-files-found"], "error");
  });
});

describe("C4: the three backend jobs do not collide", () => {
  const coverageFile = (name) =>
    job(name).steps.find((s) => s.env?.COVERAGE_FILE).env.COVERAGE_FILE;
  const names = ["backend-sqlite-parts", "backend-postgres-parts", "backend-redis"];

  test("COVERAGE_FILE values and artifact names differ", () => {
    assert.notEqual(coverageFile("backend-postgres-parts"), coverageFile("backend-redis"));
    assert.equal(new Set(names.map((name) => uploadSteps(name)[0].with.name)).size, 3);
  });

  test("the SQLite and PostgreSQL jobs leave the redis- and lint-marked tests to their own steps", () => {
    for (const name of ["backend-sqlite-parts", "backend-postgres-parts"]) {
      const runs = job(name).steps.map((step) => String(step.run ?? ""));
      const pytest = runs.filter((run) => /\bpytest\b/.test(run) && !/-m lint\b/.test(run));
      assert.equal(pytest.length, 1, name);
      assert.match(pytest[0], /-m "not redis and not lint"/, name);
    }
  });
});

describe("C4: the parts of the database rounds (issue #1168)", () => {
  const SELECT =
    /^mkdir -p test-results && node \.\.\/scripts\/backend-test-parts\.mjs select \$\{\{ matrix\.part \}\} (\d+) test-results\/part-files\.txt$/;

  // PostgreSQL measures coverage, so it is the slower round and gets more machines (#1353).
  for (const [round, parts] of [
    ["backend-sqlite", [1, 2]],
    ["backend-postgres", [1, 2, 3, 4, 5, 6]],
  ]) {
    const name = `${round}-parts`;

    test(`${name}: ${parts.length} parts under their own names, and a failing one cancels no other`, () => {
      const found = job(name);
      assert.equal(found.name, `${round} (\${{ matrix.part }})`);
      assert.deepEqual(found.strategy, { "fail-fast": false, matrix: { part: parts } });
      assert.equal(found["timeout-minutes"], 60);
      assert.equal("continue-on-error" in found, false);
    });

    test(`${name}: selects its files out of as many parts as the matrix has, right before the tests`, () => {
      const { steps, strategy } = job(name);
      const select = requireStep(name, SELECT);
      assert.equal(Number(SELECT.exec(steps[select].run)[1]), strategy.matrix.part.length);
      assert.equal(steps[select].if, "steps.record.outputs.cache-hit != 'true'");
      assert.equal(requireStep(name, /\bpytest -n auto\b/), select + 1);
    });
  }

  test("the checks without a database run in part 1 of the SQLite round only, and nothing else does", () => {
    const MISS = "steps.record.outputs.cache-hit != 'true'";
    const once = job("backend-sqlite-parts").steps.filter((step) => /matrix\.part/.test(step.if));
    assert.deepEqual(
      once.map((step) => step.run),
      [
        "uv run ruff check .",
        "uv run ruff format --check .",
        "uv run mypy --strict app tests/support",
        "uv run lint-imports",
        "uv run pytest -m lint -p no:xdist tests/lint",
      ],
    );
    for (const step of once) assert.equal(step.if, `matrix.part == 1 && ${MISS}`, step.run);
    for (const step of job("backend-postgres-parts").steps)
      assert.doesNotMatch(String(step.if), /matrix\.part/);
  });
});

for (const [round, url] of [
  ["backend-sqlite", undefined],
  ["backend-postgres", "postgresql+asyncpg://collect@localhost:5432/postgres"],
]) {
  describe(`C4: the ${round} check (issue #1168)`, () => {
    test("keeps the required name and waits for changes and every part", () => {
      assert.equal(job(round).name, round);
      assert.equal("strategy" in job(round), false);
      assert.deepEqual(job(round).needs, ["changes", `${round}-parts`]);
    });

    // A skipped check passes, so always() keeps the job from being skipped after a failed or
    // cancelled part; it is skipped only when changes said the backend tests are not needed.
    test("is skipped only when changes succeeded and the backend group did not change", () => {
      assert.equal(job(round).if, changesCondition("backend").replace("!cancelled()", "always()"));
    });

    test("its first step fails unless the parts succeeded", () => {
      const step = job(round).steps[0];
      assert.deepEqual(step.env, { PARTS: `\${{ needs.${round}-parts.result }}` });
      for (const [PARTS, expected] of [
        ["success", 0],
        ["failure", 1],
        ["cancelled", 1],
        ["skipped", 1],
        ["", 1],
      ]) {
        const { status } = spawnSync("bash", ["-e", "-c", step.run], {
          env: { PATH: process.env.PATH, PARTS },
        });
        assert.equal(status, expected, `parts=${PARTS}`);
      }
    });

    test("then collects the round's tests without the split and compares them with the reports", () => {
      const { steps } = job(round);
      const collect = requireStep(
        round,
        /^uv run pytest --collect-only -q -m "not redis and not lint" > "\$RUNNER_TEMP\/collected\.txt"$/,
      );
      assert.equal(steps[collect].env?.TEST_DATABASE_URL, url);
      const downloads = steps.filter((step) => step.uses?.startsWith("actions/download-artifact@"));
      // Not merged: the reports of the parts have the same file name.
      assert.deepEqual(
        downloads.map((step) => step.with),
        [{ pattern: `junit-${round}-*`, path: "backend/test-results/parts" }],
      );
      const check = requireStep(
        round,
        /^node \.\.\/scripts\/backend-test-parts\.mjs check "\$RUNNER_TEMP\/collected\.txt" test-results\/parts$/,
      );
      assert.ok(collect < check && steps.indexOf(downloads[0]) < check);
      assert.equal(check, steps.length - 1);
    });

    test("no step is conditional or allowed to fail", () => {
      for (const step of job(round).steps) {
        assert.equal("if" in step, false, JSON.stringify(step));
        assert.equal("continue-on-error" in step, false, JSON.stringify(step));
      }
    });
  });
}

describe("the backend pass record (issue #1039)", () => {
  const MISS = "steps.record.outputs.cache-hit != 'true'";
  const ONCE = `matrix.part == 1 && ${MISS}`;
  const HIT = "steps.record.outputs.cache-hit == 'true'";
  const SAME_REPO = "github.event.pull_request.head.repo.full_name == github.repository";
  const SAVE_IF = `success() && ${MISS} && ${SAME_REPO}`;
  const RECORD = "backend/.ci-pass-record.json";
  /**
   * Each job, the name its record carries, the files saved with the record, the service its
   * identity names, and the commands it checks with. `once` commands run in part 1 only.
   */
  const JOBS = {
    "backend-sqlite-parts": {
      record: "backend-sqlite-${{ matrix.part }}",
      coverage: null,
      report: "backend/test-results/junit-sqlite.xml",
      service: null,
      once: [
        /\bruff check\b/,
        /\bruff format --check\b/,
        /\bmypy --strict app\b/,
        /\blint-imports\b/,
        /\bpytest -m lint\b/,
      ],
      checks: [/\bpytest -n auto\b/, /check-junit-skips\.mjs --summary\b/],
    },
    "backend-postgres-parts": {
      record: "backend-postgres-${{ matrix.part }}",
      coverage: "backend/.coverage.postgres.${{ matrix.part }}",
      report: "backend/test-results/junit-postgres.xml",
      service: "postgres",
      once: [],
      checks: [/\bpytest\b/, /check-junit-skips\.mjs test-results\/junit-postgres\.xml/],
    },
    "backend-redis": {
      record: "backend-redis",
      coverage: "backend/.coverage.redis",
      report: null,
      service: "redis",
      once: [],
      checks: [/\bpytest\b/, /check-junit-skips\.mjs test-results\/junit-redis\.xml/],
    },
  };
  const usesIndex = (name, action) =>
    job(name).steps.findIndex(
      (step) => typeof step.uses === "string" && step.uses.startsWith(`${action}@`),
    );
  const pathsOf = (step) => String(step.with.path).trim().split("\n").sort();

  /**
   * The steps that run in one part (part 1 unless given), given whether the record was hit, whether the pull request comes from a
   * branch of this repository, and that every step so far passed. Only the condition forms the
   * jobs use are understood; any other condition fails the test, so a new form is reviewed here.
   */
  function plan(name, { hit, sameRepo, part = 1 }) {
    const restored = hit && sameRepo;
    const runs = (condition) => {
      switch (condition) {
        case undefined:
          return true;
        case MISS:
          return !restored;
        case ONCE:
          return !restored && part === 1;
        case "always()":
          return true;
        case HIT:
          return restored;
        case SAME_REPO:
          return sameRepo;
        case SAVE_IF:
          return !restored && sameRepo;
        default:
          throw new Error(`${name}: unexpected step condition ${condition}`);
      }
    };
    return job(name).steps.filter((step) => runs(step.if));
  }
  const runsCommand = (steps, pattern) =>
    steps.some((step) => typeof step.run === "string" && pattern.test(step.run));
  const usesAction = (steps, action) =>
    steps.some((step) => typeof step.uses === "string" && step.uses.startsWith(`${action}@`));

  for (const [name, { record, coverage, report, service, once, checks }] of Object.entries(JOBS)) {
    const allChecks = [...once, ...checks];
    const saved = [RECORD, coverage, report].filter((path) => path !== null).sort();
    describe(name, () => {
      test("hashes its inputs after uv sync, naming the job, the Python version and its service", () => {
        const hash = requireStep(name, /ci-backend-inputs\.mjs hash\b/);
        const step = job(name).steps[hash];
        assert.equal(step.id, "inputs");
        assert.ok(hash > requireStep(name, /\buv sync --locked\b/), "hash after uv sync");
        assert.ok(step.run.includes(`--job ${record} --identity `));
        assert.match(step.run, /--identity "python=\$\(uv run --locked python -VV\)"/);
        // The resolved uv version is part of the identity, and uv is pinned so that it (and the
        // uv-managed Python build it picks) cannot change between two pushes of the same content.
        const setupUv = usesIndex(name, "astral-sh/setup-uv");
        assert.equal(job(name).steps[setupUv].id, "setup-uv");
        assert.match(String(job(name).steps[setupUv].with?.version), /^\d+\.\d+\.\d+$/);
        assert.ok(setupUv < hash, "setup-uv before the hash");
        assert.equal(step.env?.UV_VERSION, "${{ steps.setup-uv.outputs.uv-version }}");
        assert.match(step.run, /--identity "uv=\$UV_VERSION"/);
        if (service) {
          assert.match(
            step.run,
            /--identity "service=\$\(docker inspect --format '\{\{\.Image\}\}' "\$SERVICE"\)"/,
          );
          assert.equal(step.env?.SERVICE, `\${{ job.services.${service}.id }}`);
        } else {
          assert.doesNotMatch(step.run, /service=/);
        }
        assert.equal(step.if, undefined, "the hash is computed on every run");
      });

      test("every tool resolved at run time is pinned or named in the identity", () => {
        // Actions are pinned to a commit; of those, setup-node resolves Node (hashed as the
        // script's own version) and setup-uv resolves uv (the uv identity). Python comes from uv
        // (the python identity), Python packages from uv.lock, the service from its image id.
        const covered = new Set([
          "actions/checkout",
          "actions/setup-node",
          "astral-sh/setup-uv",
          "actions/cache/restore",
          "actions/cache/save",
          "actions/upload-artifact",
        ]);
        for (const step of job(name).steps) {
          if (typeof step.uses === "string") {
            const [action, ref] = step.uses.split("@");
            assert.match(ref, /^[0-9a-f]{40}$/, `${step.uses} is pinned to a commit`);
            assert.ok(covered.has(action), `${action} resolves something the hash does not name`);
          }
          assert.doesNotMatch(
            String(step.run ?? ""),
            /\b(pip3? install|pipx|apt-get|apt install|brew install|curl|wget|npm install|uv tool|uvx)\b/,
            "a run step installs a tool the hash does not name",
          );
        }
      });

      test("restores only an exact key of this job and hash, and only for a branch of this repository", () => {
        const index = usesIndex(name, "actions/cache/restore");
        assert.ok(index > requireStep(name, /ci-backend-inputs\.mjs hash\b/));
        const step = job(name).steps[index];
        assert.equal(step.id, "record");
        assert.equal(step.if, SAME_REPO);
        assert.equal(step.with.key, `backend-pass-${record}-\${{ steps.inputs.outputs.hash }}`);
        assert.equal("restore-keys" in step.with, false, "a partial key match is never a pass");
        assert.equal(step["continue-on-error"], undefined);
        assert.deepEqual(pathsOf(step), saved);
      });

      test("a hit is checked against the record before anything is skipped", () => {
        const check = requireStep(name, /ci-backend-inputs\.mjs check-record\b/);
        const step = job(name).steps[check];
        assert.equal(step.if, HIT);
        assert.ok(
          step.run.includes(`--job ${record} --hash "$HASH" --record .ci-pass-record.json`),
        );
        assert.equal(step.env?.HASH, "${{ steps.inputs.outputs.hash }}");
        assert.ok(check > usesIndex(name, "actions/cache/restore"));
        for (const pattern of allChecks)
          assert.ok(check < requireStep(name, pattern), String(pattern));
      });

      test("every check step runs exactly when the record was not hit", () => {
        for (const pattern of allChecks) {
          const step = job(name).steps[requireStep(name, pattern)];
          assert.equal(step.if, once.includes(pattern) ? ONCE : MISS, String(pattern));
          assert.equal(step["continue-on-error"], undefined, String(pattern));
        }
      });

      test("the record is written and saved only after every check passed, under the restored key and paths", () => {
        const steps = job(name).steps;
        const write = requireStep(name, /ci-backend-inputs\.mjs write-record\b/);
        const save = usesIndex(name, "actions/cache/save");
        assert.equal(
          steps.filter((step) => String(step.uses ?? "").startsWith("actions/cache/save@")).length,
          1,
        );
        assert.equal(steps[write].if, SAVE_IF);
        assert.equal(steps[save].if, SAVE_IF);
        assert.match(steps[write].run, /--out \.ci-pass-record\.json/);
        // write-record recomputes the hash, so it gets the same identities and environment.
        const hashStep = steps[requireStep(name, /ci-backend-inputs\.mjs hash\b/)];
        const after = (run, marker) => run.slice(run.indexOf(marker) + marker.length);
        const hashIdentities = after(hashStep.run, `--job ${record} `);
        assert.match(hashIdentities, /^--identity /);
        assert.equal(after(steps[write].run, "--out .ci-pass-record.json "), hashIdentities);
        for (const [key, value] of Object.entries(hashStep.env ?? {})) {
          assert.equal(steps[write].env?.[key], value, key);
        }
        assert.ok(save > write, "the record file exists before it is saved");
        for (const pattern of allChecks)
          assert.ok(write > requireStep(name, pattern), String(pattern));
        const restore = steps[usesIndex(name, "actions/cache/restore")];
        assert.equal(steps[save].with.key, restore.with.key);
        assert.deepEqual(pathsOf(steps[save]), pathsOf(restore));
        for (const step of steps) assert.equal(step["continue-on-error"], undefined);
      });

      test("a miss runs every check, and writes and saves the record", () => {
        const steps = plan(name, { hit: false, sameRepo: true });
        for (const pattern of allChecks) assert.ok(runsCommand(steps, pattern), String(pattern));
        assert.ok(runsCommand(steps, /ci-backend-inputs\.mjs write-record\b/));
        assert.ok(usesAction(steps, "actions/cache/save"));
        assert.equal(runsCommand(steps, /check-record\b/), false);
      });

      test("a hit runs no check, saves nothing, and uploads the restored files", () => {
        const steps = plan(name, { hit: true, sameRepo: true });
        for (const pattern of allChecks)
          assert.equal(runsCommand(steps, pattern), false, String(pattern));
        assert.ok(runsCommand(steps, /ci-backend-inputs\.mjs check-record\b/));
        assert.equal(usesAction(steps, "actions/cache/save"), false);
        const uploads = steps.filter(
          (step) =>
            String(step.uses ?? "").startsWith("actions/upload-artifact@") &&
            step.with.name.startsWith("coverage-"),
        );
        assert.deepEqual(
          uploads.map((step) => step.with.path),
          coverage ? [coverage] : [],
        );
        for (const upload of uploads) assert.equal(upload.with["if-no-files-found"], "error");
        const restore = job(name).steps[usesIndex(name, "actions/cache/restore")];
        // The judging job counts the tests of the saved report.
        const reports = steps.filter((step) => String(step.with?.name).startsWith("junit-"));
        assert.deepEqual(
          reports.map((step) => step.with.path),
          report ? [report] : [],
        );
        for (const upload of [...uploads, ...reports]) {
          assert.ok(
            pathsOf(restore).includes(upload.with.path),
            "the upload reads a restored file",
          );
        }
      });

      test("a fork neither reads nor writes a record and runs every check", () => {
        const steps = plan(name, { hit: true, sameRepo: false });
        assert.equal(usesAction(steps, "actions/cache/restore"), false);
        assert.equal(usesAction(steps, "actions/cache/save"), false);
        assert.equal(runsCommand(steps, /write-record\b/), false);
        for (const pattern of allChecks) assert.ok(runsCommand(steps, pattern), String(pattern));
      });
    });
  }

  test("every backend job pins the same uv version, the judging jobs included", () => {
    const versions = [...Object.keys(JOBS), "backend-sqlite", "backend-postgres"].map(
      (name) => job(name).steps[usesIndex(name, "astral-sh/setup-uv")].with?.version,
    );
    assert.equal(new Set(versions).size, 1, versions.join(", "));
  });

  test("the PostgreSQL skip check still fails the job on a miss, before the record is written", () => {
    const steps = plan("backend-postgres-parts", { hit: false, sameRepo: true });
    const check = steps.findIndex(
      (step) => typeof step.run === "string" && /check-junit-skips\.mjs\b/.test(step.run),
    );
    assert.notEqual(check, -1, "the skip check runs on a miss");
    assert.doesNotMatch(steps[check].run, /--summary/);
    const write = steps.findIndex((step) => /write-record\b/.test(String(step.run ?? "")));
    assert.ok(check < write);
  });

  test("the other SQLite part runs their tests on a miss, without the checks of part 1", () => {
    const { once, checks } = JOBS["backend-sqlite-parts"];
    for (const part of job("backend-sqlite-parts").strategy.matrix.part.slice(1)) {
      const steps = plan("backend-sqlite-parts", { hit: false, sameRepo: true, part });
      for (const pattern of once) assert.equal(runsCommand(steps, pattern), false);
      for (const pattern of checks) assert.ok(runsCommand(steps, pattern), String(pattern));
    }
  });

  test("no other job reads or writes a backend pass record", () => {
    for (const [name, found] of Object.entries(workflow.jobs)) {
      if (name in JOBS) continue;
      assert.doesNotMatch(JSON.stringify(found), /backend-pass-|ci-backend-inputs\.mjs /, name);
    }
  });
});

describe("C5: frontend", () => {
  const stepsOf = () => job("frontend").steps;

  test("sets a job timeout", () => {
    assert.equal(typeof job("frontend")["timeout-minutes"], "number");
  });

  test("checks run in the order install, lint, typecheck, test:coverage, build", () => {
    const order = [
      requireStep("frontend", /\bpnpm install --frozen-lockfile\b/),
      requireStep("frontend", /\bfrontend lint\b/),
      requireStep("frontend", /\bfrontend typecheck\b/),
      requireStep("frontend", /\bfrontend test:coverage\b/),
      requireStep("frontend", /\bfrontend build\b/),
    ];
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
    assert.equal(new Set(order).size, order.length, "each command is its own step");
  });

  test("lint is the first check step, so nothing runs before it but setup", () => {
    const lint = requireStep("frontend", /\bfrontend lint\b/);
    const install = requireStep("frontend", /\bpnpm install --frozen-lockfile\b/);
    const earlierRuns = stepsOf()
      .slice(0, lint)
      .map((step, index) => ({ step, index }))
      .filter(({ step }) => typeof step.run === "string" && step.run !== undefined);
    assert.deepEqual(
      earlierRuns.map(({ index }) => index),
      [install],
    );
  });

  test("no step runs always() or is allowed to fail, and checkout is clean", () => {
    for (const step of stepsOf()) {
      assert.equal("continue-on-error" in step, false, JSON.stringify(step));
      assert.doesNotMatch(String(step.if ?? ""), /always\(\)/, JSON.stringify(step));
      if (typeof step.uses === "string" && step.uses.startsWith("actions/checkout@")) {
        assert.notEqual(step.with?.clean, false);
      }
    }
  });

  test("the coverage summary upload fails when the file is missing", () => {
    const uploads = uploadSteps("frontend");
    assert.equal(uploads.length, 1);
    assert.match(uploads[0].with.path, /coverage-summary\.json$/);
    assert.equal(uploads[0].with["if-no-files-found"], "error");
    const build = requireStep("frontend", /\bfrontend build\b/);
    assert.ok(stepsOf().indexOf(uploads[0]) > build, "upload comes after build");
  });
});

describe("C8: the e2e checks that run once", () => {
  test("runs the static checks, then Chromium, then the browser tests and the full list", () => {
    const order = [
      requireStep("e2e-checks", /\bpnpm install --frozen-lockfile\b/),
      requireStep("e2e-checks", /\be2e test:static\b/),
      requireStep("e2e-checks", /\bplaywright install --with-deps chromium\b/),
      requireStep(
        "e2e-checks",
        /^node --test scripts\/tests\/compare-prototype-styles-browser\.test\.mjs\s*$/m,
      ),
      requireStep(
        "e2e-checks",
        /^node --test scripts\/tests\/compare-prototype-impl-browser\.test\.mjs\s*$/m,
      ),
      requireStep(
        "e2e-checks",
        /^node --test scripts\/tests\/sample-tasks-browser\.test\.mjs\s*$/m,
      ),
      requireStep("e2e-checks", /\bplaywright test --list --reporter=json\s*$/m),
    ];
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
    assert.equal(new Set(order).size, order.length, "each command is its own step");
  });

  test("no part repeats them", () => {
    assert.doesNotMatch(JSON.stringify(job("e2e-parts")), /test:static|node --test/);
  });

  test("leaves the opt-in sample task stack test out of CI", () => {
    assert.doesNotMatch(readFileSync(WORKFLOW_PATH, "utf8"), /sample-tasks-stack/);
  });

  test("uploads the full list for the e2e job", () => {
    const uploads = uploadSteps("e2e-checks");
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].with.name, "e2e-list");
    assert.equal(uploads[0].with["if-no-files-found"], "error");
  });
});

describe("C8: the e2e parts (issue #1165)", () => {
  const JOURNEYS =
    /^mapfile -t files < "\$RUNNER_TEMP\/part-files\.txt"\npnpm --filter e2e test --project=\$\{\{ matrix\.project \}\} "\$\{files\[@\]\}" /;
  const SELECT =
    /^pnpm --filter e2e exec playwright test --list --reporter=json\nnode scripts\/e2e-test-parts\.mjs select \$\{\{ matrix\.project \}\} \$\{\{ matrix\.split \}\} "\$PLAYWRIGHT_JSON_OUTPUT_FILE" "\$RUNNER_TEMP\/part-files\.txt"\s*$/;

  test("are the chromium project in six by spec file and one part with the matrix projects", () => {
    // A list of files limits only the project named on the command line. matrix-corrupt is the last of the chained matrix projects and pulls in the others.
    assert.deepEqual(job("e2e-parts").strategy.matrix.include, [
      { part: 1, project: "chromium", split: "1 6" },
      { part: 2, project: "chromium", split: "2 6" },
      { part: 3, project: "chromium", split: "3 6" },
      { part: 4, project: "chromium", split: "4 6" },
      { part: 5, project: "chromium", split: "5 6" },
      { part: 6, project: "chromium", split: "6 6" },
      { part: "matrix", project: "matrix-corrupt", split: "1 1", without_chromium: "true" },
    ]);
  });

  test("a failing part does not cancel the others, each part has 60 minutes and the checks job 25", () => {
    assert.equal(job("e2e-parts").strategy["fail-fast"], false);
    assert.equal(job("e2e-parts")["timeout-minutes"], 60);
    assert.equal(job("e2e-checks")["timeout-minutes"], 25);
  });

  test("no part carries the check name e2e", () => {
    assert.equal(job("e2e-parts").name, "e2e (${{ matrix.part }})");
  });

  test("install everything before the journeys, the backend from its own directory", () => {
    const sync = requireStep("e2e-parts", /\buv sync --locked\b/);
    const order = [
      requireStep("e2e-parts", /\bpnpm install --frozen-lockfile\b/),
      sync,
      requireStep("e2e-parts", /\bplaywright install --with-deps chromium\b/),
      requireStep("e2e-parts", SELECT),
      requireStep("e2e-parts", JOURNEYS),
    ];
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
    assert.match(job("e2e-parts").steps[sync].run, /\bcd backend\b/);
  });

  test("the files come from the config's own list, read the way the journeys run", () => {
    const { steps } = job("e2e-parts");
    const select = steps[requireStep("e2e-parts", SELECT)];
    const journeys = steps[requireStep("e2e-parts", JOURNEYS)];
    assert.equal(select.env.E2E_WITHOUT_CHROMIUM, journeys.env.E2E_WITHOUT_CHROMIUM);
    assert.notEqual(
      select.env.PLAYWRIGHT_JSON_OUTPUT_FILE,
      journeys.env.PLAYWRIGHT_JSON_OUTPUT_FILE,
    );
    assert.doesNotMatch(JSON.stringify(steps), /--shard/);
  });

  test("the journeys step writes the JSON report the e2e job counts", () => {
    const step = job("e2e-parts").steps[requireStep("e2e-parts", JOURNEYS)];
    assert.match(step.run, /--reporter=list,html,json\s*$/);
    assert.equal(step.env.E2E_WITHOUT_CHROMIUM, "${{ matrix.without_chromium }}");
    assert.match(step.env.PLAYWRIGHT_JSON_OUTPUT_FILE, /e2e-ran-\$\{\{ matrix\.part \}\}\.json$/);
  });

  test("a failing part uploads its report, a passing part its results, each under its own name", () => {
    const [report, ran, ...rest] = uploadSteps("e2e-parts");
    assert.equal(rest.length, 0);
    assert.equal(report.if, "failure()");
    assert.equal(report.with.name, "playwright-report-${{ matrix.part }}");
    assert.equal(report.with.path, "e2e/playwright-report");
    assert.equal(report.with["if-no-files-found"], "error");
    assert.equal("if" in ran, false);
    assert.equal(ran.with.name, "e2e-ran-${{ matrix.part }}");
    assert.equal(ran.with["if-no-files-found"], "error");
  });

  test("no other step is conditional or allowed to fail", () => {
    for (const name of ["e2e-checks", "e2e-parts", "e2e"]) {
      for (const step of job(name).steps) {
        if (step.with?.name?.startsWith("playwright-report")) continue;
        assert.equal("if" in step, false, JSON.stringify(step));
        assert.equal("continue-on-error" in step, false, JSON.stringify(step));
      }
    }
  });
});

describe("C8: the e2e check (issue #1165)", () => {
  test("keeps the name and waits for changes, the checks and every part", () => {
    assert.equal(job("e2e").name, "e2e");
    assert.deepEqual(job("e2e").needs, ["changes", "e2e-checks", "e2e-parts"]);
  });

  // A skipped check passes, so the job may be skipped only when changes said e2e is not needed:
  // always() keeps it from being skipped after a failed or cancelled part.
  test("is skipped only when changes succeeded and e2e is not needed", () => {
    assert.equal(job("e2e").if, changesCondition("e2e").replace("!cancelled()", "always()"));
  });

  test("its first step fails unless the checks and the parts both succeeded", () => {
    const step = job("e2e").steps[0];
    assert.equal(step.env.CHECKS, "${{ needs.e2e-checks.result }}");
    assert.equal(step.env.PARTS, "${{ needs.e2e-parts.result }}");
    const results = ["success", "failure", "cancelled", "skipped"];
    for (const CHECKS of results) {
      for (const PARTS of results) {
        const { status } = spawnSync("bash", ["-e", "-c", step.run], {
          env: { PATH: process.env.PATH, CHECKS, PARTS },
        });
        const expected = CHECKS === "success" && PARTS === "success" ? 0 : 1;
        assert.equal(status, expected, `checks=${CHECKS} parts=${PARTS}`);
      }
    }
  });

  test("then compares the tests that ran with the full list", () => {
    const { steps } = job("e2e");
    const downloads = steps.filter((step) => step.uses?.startsWith("actions/download-artifact@"));
    assert.deepEqual(
      downloads.map((step) => step.with),
      [
        { name: "e2e-list", path: "e2e-results" },
        { pattern: "e2e-ran-*", path: "e2e-results/parts", "merge-multiple": true },
      ],
    );
    const compare = requireStep(
      "e2e",
      /^node scripts\/check-e2e-parts\.mjs e2e-results\/e2e-list\.json e2e-results\/parts\s*$/,
    );
    assert.equal(compare, steps.length - 1);
  });
});

describe("C6: api-contract", () => {
  const exportCmd = /\buv run python -m app\.scripts\.export_openapi\b/;
  const generateCmd = /\bpnpm --filter frontend api:generate\b/;
  const checkOpenapi = /git (?:diff|status)[^\n]*backend\/openapi\.json/;
  const COPY = "docs/diagrams/architecture/api.openapi.json";
  const checkGenerated = /git (?:diff|status)[^\n]*frontend\/src\/api\/generated/;

  test("runs export, compares openapi.json, regenerates, then compares the generated client", () => {
    const order = [
      requireStep("api-contract", /\buv sync --locked\b/),
      requireStep("api-contract", exportCmd),
      requireStep("api-contract", checkOpenapi),
      requireStep("api-contract", generateCmd),
      requireStep("api-contract", checkGenerated),
    ];
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
    assert.equal(new Set(order).size, order.length, "each command is its own step");
    const install = requireStep("api-contract", /\bpnpm install --frozen-lockfile\b/);
    assert.ok(install < order[3], "dependencies are installed before the client is regenerated");
  });

  test("each comparison fails on a diff and on an untracked file, and lists the file names", () => {
    for (const pattern of [checkOpenapi, checkGenerated]) {
      const steps = job("api-contract").steps;
      const run = steps[requireStep("api-contract", pattern)].run;
      assert.match(run, /git diff --exit-code/);
      assert.match(run, /git status --porcelain/);
      assert.match(run, /--name-only|--porcelain/);
      assert.match(run, /exit 1/);
    }
  });

  test("the openapi.json comparison also covers the docs copy and names it in the hint", () => {
    const run = job("api-contract").steps[requireStep("api-contract", checkOpenapi)].run;
    assert.match(run, new RegExp(`git diff[^\\n]*${COPY.replaceAll(".", "\\.")}`));
    assert.match(run, new RegExp(`git status[^\\n]*${COPY.replaceAll(".", "\\.")}`));
    assert.match(run, /pnpm run api:sync/);
    assert.doesNotMatch(run, /\bcmp\b/);
  });

  test("the export step is not run from the repository root", () => {
    const step = job("api-contract").steps[requireStep("api-contract", exportCmd)];
    assert.ok(
      /\bcd backend\b/.test(step.run) || step["working-directory"] === "backend",
      "the export must run in backend/",
    );
  });
});

describe("C7: changes and compose", () => {
  const COMPOSE_VERSION = /docker compose version/;
  const LITE_CONFIG = /^docker compose config --quiet\s*$/m;
  const PROD_CONFIG =
    /POSTGRES_PASSWORD="?\$\{?[A-Z_]+\}?"? docker compose -f docker-compose\.prod\.yml config --quiet/;
  const CORS_REJECTED = /if [^\n]*CORS_ALLOWED_ORIGINS= docker compose config --quiet/;
  const PASSWORD_REJECTED =
    /if [^\n]*POSTGRES_PASSWORD= docker compose -f docker-compose\.prod\.yml config --quiet/;
  const STATIC = /config --format json/;
  const LITE_UP = /^docker compose up --build --wait --wait-timeout 300\s*$/m;
  const PROD_UP =
    /POSTGRES_PASSWORD="?\$\{?[A-Z_]+\}?"? docker compose -f docker-compose\.prod\.yml up --build --wait --wait-timeout 300/;
  const HEALTH = /localhost:8080\/api\/v1\/health/;
  const LITE_DOWN = /^docker compose down -v\s*$/m;
  const PROD_DOWN = /docker compose -f docker-compose\.prod\.yml down -v/;
  const HEADERS = /scripts\/check-security-headers\.sh http:\/\/localhost:8080\s*$/m;
  const HEADERS_DOWN = /scripts\/check-security-headers\.sh --backend-down http:\/\/localhost:8080/;
  const BROWSER =
    /E2E_TARGET=compose E2E_BASE_URL=http:\/\/localhost:8080 pnpm --filter e2e test\s*$/m;
  const LITE_STOP = /^docker compose stop backend\s*$/m;
  const PROD_STOP =
    /POSTGRES_PASSWORD="?\$\{?[A-Z_]+\}?"? docker compose -f docker-compose\.prod\.yml stop backend/;
  const CHROMIUM = /\bplaywright install --with-deps chromium\b/;
  const RESTART = /^scripts\/check-login-survives-restart\.sh http:\/\/localhost:8080\s*$/m;
  // email-celery-worker design D11: each tier proves its worker reaches the broker.
  const LITE_PING = /^docker compose exec -T worker celery -A app\.worker inspect ping\s*$/m;
  const PROD_PING =
    /POSTGRES_PASSWORD="?\$\{?[A-Z_]+\}?"? docker compose -f docker-compose\.prod\.yml exec -T worker celery -A app\.worker inspect ping\s*$/m;
  // daily-scheduler design D10: each tier proves beat announced itself and that a
  // manual trigger of the demonstration job reaches the worker within 60 seconds.
  const LITE_SCHEDULER =
    /^docker compose logs --no-color scheduler \| grep -F 'scheduler=enabled'\s*$/m;
  const PROD_SCHEDULER =
    /POSTGRES_PASSWORD="?\$\{?[A-Z_]+\}?"? docker compose -f docker-compose\.prod\.yml logs --no-color scheduler \| grep -F 'scheduler=enabled'\s*$/m;
  const LITE_TRIGGER =
    /^docker compose run --rm --no-deps -T backend python -m app\.scripts\.run_daily_jobs --job daily_heartbeat\s*$/m;
  const PROD_TRIGGER =
    /^docker compose -f docker-compose\.prod\.yml run --rm --no-deps -T backend python -m app\.scripts\.run_daily_jobs --job daily_heartbeat\s*$/m;

  const stepsOf = () => job("compose").steps;
  const indexes = (pattern) =>
    stepsOf().flatMap((step, i) =>
      typeof step.run === "string" && pattern.test(step.run) ? [i] : [],
    );

  test("changes checks out the full history and calls ci-changed-paths.mjs, exposing compose", () => {
    const steps = job("changes").steps;
    const checkout = steps.find((s) => s.uses?.startsWith("actions/checkout@"));
    assert.equal(checkout.with["fetch-depth"], 0);
    const run = steps[requireStep("changes", /node scripts\/ci-changed-paths\.mjs\b/)].run;
    assert.match(run, /--base\b/);
    assert.match(run, /--head\b/);
    assert.match(String(job("changes").outputs?.compose ?? ""), /steps\.[\w-]+\.outputs\.compose/);
    assert.equal("if" in job("changes"), false);
    assert.equal("needs" in job("changes"), false);
  });

  test("compose needs changes, reads its output, and has a 35 minute timeout", () => {
    const found = job("compose");
    const needs = [].concat(found.needs ?? []);
    assert.ok(needs.includes("changes"));
    assert.match(String(found.if), /needs\.changes\.outputs\.compose/);
    assert.equal(found["timeout-minutes"], 35);
    assert.equal("continue-on-error" in found, false);
  });

  test("the version check is the first run step and compares against 2.20.0", () => {
    const first = stepsOf().findIndex((step) => typeof step.run === "string");
    assert.equal(first, requireStep("compose", COMPOSE_VERSION));
    const run = stepsOf()[first].run;
    assert.match(run, /2\.20\.0/);
    assert.match(run, /exit 1/);
  });

  test("steps run in order: config checks, rejections, static assertions, Lite, then production", () => {
    const at = (pattern) => {
      const found = indexes(pattern);
      assert.ok(found.length > 0, `compose has no step running ${pattern}`);
      return found[0];
    };
    const order = [
      at(COMPOSE_VERSION),
      at(/\bcp \.env\.example \.env\b/),
      at(LITE_CONFIG),
      at(PROD_CONFIG),
      at(CORS_REJECTED),
      at(PASSWORD_REJECTED),
      at(STATIC),
      at(CHROMIUM),
      at(LITE_UP),
      at(HEALTH),
      at(LITE_PING),
      at(LITE_SCHEDULER),
      at(LITE_TRIGGER),
      indexes(HEADERS)[0],
      at(RESTART),
      at(LITE_STOP),
      indexes(HEADERS_DOWN)[0],
      at(LITE_DOWN),
      at(PROD_UP),
      indexes(HEALTH)[1],
      at(PROD_PING),
      at(PROD_SCHEDULER),
      at(PROD_TRIGGER),
      indexes(HEADERS)[1],
      at(BROWSER),
      at(PROD_STOP),
      indexes(HEADERS_DOWN)[1],
      at(PROD_DOWN),
    ];
    for (const entry of order) assert.notEqual(entry, undefined, "a compose step is missing");
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
      "compose steps are out of order",
    );
    // Each health check sits between its own up and down; two of them in all.
    const health = indexes(HEALTH);
    assert.equal(health.length, 2, "one health check per tier");
    assert.ok(at(LITE_UP) < health[0] && health[0] < at(LITE_DOWN));
    assert.ok(at(PROD_UP) < health[1] && health[1] < at(PROD_DOWN));
  });

  test("each tier compares the headers once and again with --backend-down after stopping the backend", () => {
    assert.equal(indexes(HEADERS).length, 2, "one header comparison per tier");
    assert.equal(indexes(HEADERS_DOWN).length, 2, "one --backend-down comparison per tier");
    assert.equal(indexes(LITE_STOP).length, 1);
    assert.equal(indexes(PROD_STOP).length, 1);
    const [liteDown, prodDown] = indexes(HEADERS_DOWN);
    assert.ok(indexes(LITE_UP)[0] < indexes(HEADERS)[0]);
    assert.ok(indexes(LITE_STOP)[0] < liteDown && liteDown < indexes(LITE_DOWN)[0]);
    assert.ok(indexes(PROD_STOP)[0] < prodDown && prodDown < indexes(PROD_DOWN)[0]);
  });

  test("the restart check runs once, on the Lite tier after its headers and before its backend stop", () => {
    // login-auth-guard task 4.5: spec container-runtime "重啟後登入狀態仍有效".
    const restart = indexes(RESTART);
    assert.equal(restart.length, 1, "exactly one restart check");
    assert.ok(indexes(HEADERS)[0] < restart[0] && restart[0] < indexes(LITE_STOP)[0]);
    assert.equal("env" in stepsOf()[restart[0]], false, "Lite runs with .env only");
  });

  test("the real image is asked for the old time zone names while Lite is up", () => {
    const zones = indexes(/search_rules import known_zone/);
    assert.equal(zones.length, 1);
    assert.ok(indexes(LITE_UP)[0] < zones[0] && zones[0] < indexes(LITE_STOP)[0]);
    assert.match(stepsOf()[zones[0]].run, /^docker compose exec -T backend python - <</);
    const names = stepsOf()[zones[0]].run.match(/"[A-Z]\w+\/\w+"/g);
    assert.equal(names.length, 6);
  });

  test("the browser check runs once, on the production tier between its up and its backend stop", () => {
    const browser = indexes(BROWSER);
    assert.equal(browser.length, 1, "exactly one browser check");
    assert.ok(indexes(PROD_UP)[0] < browser[0] && browser[0] < indexes(PROD_STOP)[0]);
  });

  test("Chromium and the e2e dependencies are installed before the Lite tier starts", () => {
    const chromium = indexes(CHROMIUM);
    assert.equal(chromium.length, 1);
    assert.ok(chromium[0] < indexes(LITE_UP)[0]);
    const install = indexes(/\bpnpm install --frozen-lockfile --filter e2e\.\.\./);
    assert.equal(install.length, 1);
    assert.ok(install[0] < chromium[0]);
  });

  test("a failure-only step uploads the Playwright report under its own name and tolerates its absence", () => {
    const uploads = uploadSteps("compose");
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].if, "failure()");
    assert.match(uploads[0].with.path, /e2e\/playwright-report/);
    assert.equal(uploads[0].with.name, "playwright-report-public-entry");
    assert.notEqual(uploads[0].with.name, "playwright-report");
    assert.equal(uploads[0].with["if-no-files-found"], "ignore");
  });

  test("both rejection checks require a non-zero exit and name the variable in the output", () => {
    const run = (pattern) => stepsOf()[indexes(pattern)[0]].run;
    assert.match(run(CORS_REJECTED), /grep -q "?CORS_ALLOWED_ORIGINS/);
    assert.match(run(PASSWORD_REJECTED), /grep -q "?POSTGRES_PASSWORD/);
  });

  test("the production tier reads its password from a value generated inside the job", () => {
    const steps = stepsOf();
    const generate = steps.findIndex((s) => /openssl rand/.test(s.run ?? ""));
    assert.notEqual(generate, -1, "compose has no step generating a password");
    const run = steps[generate].run;
    assert.ok(run.indexOf("::add-mask::") !== -1, "the value is masked");
    assert.ok(run.indexOf("::add-mask::") < run.indexOf("GITHUB_ENV"), "mask before export");
    assert.ok(generate < indexes(PROD_CONFIG)[0], "generated before it is first used");
    for (const pattern of [PROD_CONFIG, PROD_UP]) {
      assert.doesNotMatch(
        steps[indexes(pattern)[0]].run,
        /POSTGRES_PASSWORD="?[A-Za-z0-9]{6,}"? /,
        "no literal password",
      );
    }
    assert.doesNotMatch(JSON.stringify(job("compose")), /secrets\./);
  });

  test("the static assertions read both files and check ports, depends_on and the health check", () => {
    const run = stepsOf()[indexes(STATIC)[0]].run;
    assert.match(run, /docker compose config --format json/);
    assert.match(
      run,
      /POSTGRES_PASSWORD="?\$\{?[A-Z_]+\}?"? docker compose -f docker-compose\.prod\.yml config --format json/,
    );
    assert.match(run, /\bports\b/);
    assert.match(run, /service_healthy/);
    assert.match(run, /interval/);
    assert.match(run, /\/api\/v1\/health/);
  });

  test("the static assertions require redis and worker with the designed structure", () => {
    // email-celery-worker design D11; spec container-runtime and ci-quality-gates.
    const run = stepsOf()[indexes(STATIC)[0]].run;
    assert.doesNotMatch(run, /select\(test\("redis\|worker"\)\)\] \| length == 0/);
    assert.match(run, /\.services\.redis\b/);
    assert.match(run, /\.services\.worker\b/);
    assert.match(run, /\.services\.worker\.image == \.services\.backend\.image/);
    assert.match(run, /stop_grace_period/);
    assert.match(run, /default,scoring/);
    assert.match(run, /label-suite-data/);
    assert.match(run, /redis-cli/);
    assert.match(run, /inspect ping/);
    for (const name of ["REDIS_URL", "RESEND_API_KEY", "MAIL_FROM", "CELERY_TASK_ALWAYS_EAGER"]) {
      assert.match(run, new RegExp(name), name);
    }
  });

  test("the static assertions pass PUBLIC_BASE_URL to the backend only and RESEND_API_BASE_URL to nobody", () => {
    // self-register design D6, D7; spec runtime-config "兩層編排把佇列與寄信設定傳進後端與 worker".
    const run = stepsOf()[indexes(STATIC)[0]].run;
    assert.match(run, /\.services\.backend\.environment \| has\("PUBLIC_BASE_URL"\)/);
    assert.match(run, /\.services\.worker\.environment \| has\("PUBLIC_BASE_URL"\) \| not/);
    assert.match(
      run,
      /\[\.services\[\] \| \(\.environment \/\/ \{\}\) \| has\("RESEND_API_BASE_URL"\)\] \| any \| not/,
    );
  });

  test("the static assertions pass IAA_STAND_IN_ENABLED to the Lite backend and worker only, off", () => {
    // iaa-calculation-interface design D4; spec ci-quality-gates "IAA 替身的設定傳錯時 CI 失敗".
    const run = stepsOf()[indexes(STATIC)[0]].run;
    const lines = run.split("\n").filter((line) => line.includes("IAA_STAND_IN_ENABLED"));
    const forTier = (/** @type {string} */ tier) =>
      lines.filter((line) => line.includes(`"$RUNNER_TEMP/${tier}.json"`));
    assert.equal(forTier("lite").length, 1);
    assert.match(
      forTier("lite")[0],
      /select\(\.value\.environment \/\/ \{\} \| has\("IAA_STAND_IN_ENABLED"\)\).*== \{"backend": "false", "worker": "false"\}/,
    );
    assert.match(forTier("lite")[0], /::error::lite: [^"]*IAA_STAND_IN_ENABLED[^"]*"; exit 1; \}/);
    // .env.example is copied to .env before this step, so the ":-" default in the Lite file is
    // only reached when the value is empty; the second resolution makes the step read it.
    assert.match(
      run,
      /\n\s*IAA_STAND_IN_ENABLED= docker compose config --format json > "\$RUNNER_TEMP\/lite-empty\.json"/,
    );
    const empty = lines.filter(
      (line) => line.includes('"$RUNNER_TEMP/lite-empty.json"') && line.includes("jq"),
    );
    assert.equal(empty.length, 1);
    assert.match(
      empty[0],
      /select\(\.value\.environment \/\/ \{\} \| has\("IAA_STAND_IN_ENABLED"\)\).*== \{"backend": "false", "worker": "false"\}/,
    );
    assert.match(empty[0], /::error::lite: [^"]*empty[^"]*IAA_STAND_IN_ENABLED[^"]*"; exit 1; \}/);
    assert.equal(forTier("prod").length, 1);
    assert.match(
      forTier("prod")[0],
      /\[\.services\[\] \| \(\.environment \/\/ \{\}\) \| has\("IAA_STAND_IN_ENABLED"\)\] \| any \| not/,
    );
    assert.match(forTier("prod")[0], /::error::prod: [^"]*IAA_STAND_IN_ENABLED[^"]*"; exit 1; \}/);
  });

  test("the static assertions refuse DATASET_SOURCE_STAND_IN_ENABLED in both tiers", () => {
    // dataset-import; spec ci-quality-gates: no service of either tier may get it.
    const run = stepsOf()[indexes(STATIC)[0]].run;
    const lines = run
      .split("\n")
      .filter((line) => line.includes("DATASET_SOURCE_STAND_IN_ENABLED"));
    assert.equal(lines.length, 1);
    assert.match(
      lines[0],
      /\[\.services\[\] \| \(\.environment \/\/ \{\}\) \| has\("DATASET_SOURCE_STAND_IN_ENABLED"\)\] \| any \| not/,
    );
    assert.match(lines[0], /"\$RUNNER_TEMP\/\$file\.json"/);
    assert.match(
      lines[0],
      /::error::\$file: [^"]*DATASET_SOURCE_STAND_IN_ENABLED[^"]*"; exit 1; \}/,
    );
    const loop = run.slice(run.indexOf("for file in lite prod; do"));
    assert.ok(loop.slice(0, loop.indexOf("\ndone")).includes(lines[0]));
  });

  test("a missing DATASET_DIGEST_KEY is rejected before anything starts, and the rejection names it", () => {
    // Spec ci-quality-gates "資料集的部署設定錯誤時 CI 失敗": a default value would make this succeed.
    const rejected = indexes(
      /if [^\n]*DATASET_DIGEST_KEY= AUTH_SECRET="\$GENERATED_AUTH_SECRET" POSTGRES_PASSWORD="\$GENERATED_POSTGRES_PASSWORD" docker compose -f docker-compose\.prod\.yml config --quiet/,
    );
    assert.equal(rejected.length, 1);
    assert.ok(rejected[0] < indexes(LITE_UP)[0]);
    const { run } = stepsOf()[rejected[0]];
    assert.match(run, /::error::prod: an empty DATASET_DIGEST_KEY was accepted/);
    assert.match(run, /grep -q DATASET_DIGEST_KEY/);
    assert.equal(run.match(/exit 1/g)?.length, 2);
  });

  test("the digest key is generated for this run and masked, and every production command gets it", () => {
    // Spec ci-quality-gates "展開正式層時提供摘要密鑰".
    const steps = stepsOf();
    const generated = steps.flatMap((step, i) =>
      /GENERATED_DATASET_DIGEST_KEY=[^\n]*GITHUB_ENV/.test(step.run ?? "") ? [i] : [],
    );
    assert.equal(generated.length, 1);
    const lines = steps[generated[0]].run.trim().split("\n");
    assert.match(lines[0], /^(\w+)=\$\(openssl rand -hex 32\)$/);
    assert.match(lines[1], /^echo "::add-mask::\$\w+"$/);
    assert.match(lines[2], /^echo "GENERATED_DATASET_DIGEST_KEY=\$\w+" >> "\$GITHUB_ENV"$/);
    assert.equal(lines.length, 3);
    let checked = 0;
    for (const [i, step] of steps.entries()) {
      if (step.env?.COMPOSE_FILE === "docker-compose.prod.yml") {
        assert.match(String(step.env.DATASET_DIGEST_KEY), /env\.GENERATED_DATASET_DIGEST_KEY/);
        checked += 1;
      }
      for (const line of String(step.run ?? "").split("\n")) {
        if (!/docker compose [^\n]*docker-compose\.prod\.yml|check-dataset-db-log\.sh/.test(line))
          continue;
        checked += 1;
        assert.ok(generated[0] < i, line);
        if (step.env?.DATASET_DIGEST_KEY !== undefined)
          assert.match(String(step.env.DATASET_DIGEST_KEY), /env\.GENERATED_DATASET_DIGEST_KEY/);
        else assert.match(line, /DATASET_DIGEST_KEY=("\$GENERATED_DATASET_DIGEST_KEY")? /, line);
      }
    }
    assert.ok(checked > 10, `only ${checked} production commands were found`);
  });

  test("the static assertions pass DATASET_DIGEST_KEY to the backend only, in both tiers", () => {
    // Spec ci-quality-gates "資料集的部署設定錯誤時 CI 失敗".
    const run = stepsOf()[indexes(STATIC)[0]].run;
    const checks = run
      .split("\n")
      .filter((line) => line.includes("jq") && line.includes("DATASET_DIGEST_KEY"));
    assert.equal(checks.length, 1);
    assert.ok(
      checks[0].includes(
        '[.services | to_entries[] | select(.value.environment // {} | has("DATASET_DIGEST_KEY")) | .key] == ["backend"]',
      ),
    );
    assert.match(checks[0], /"\$RUNNER_TEMP\/\$file\.json"/);
    assert.match(checks[0], /::error::\$file: [^"]*DATASET_DIGEST_KEY[^"]*"; exit 1; \}/);
  });

  test("the static assertions require both log settings of the production db, one error each", () => {
    // Spec ci-quality-gates "資料集的部署設定錯誤時 CI 失敗": the output names the setting.
    const run = stepsOf()[indexes(STATIC)[0]].run;
    for (const setting of ["log_error_verbosity=terse", "log_parameter_max_length=0"]) {
      const checks = run
        .split("\n")
        .filter((line) => line.includes("jq") && line.includes(`index("${setting}")`));
      assert.equal(checks.length, 1, setting);
      assert.match(checks[0], /\.services\.db\.command/);
      assert.match(checks[0], /"\$RUNNER_TEMP\/prod\.json"/);
      assert.match(checks[0], new RegExp(`::error::prod: [^"]*${setting}[^"]*"; exit 1; \\}`));
    }
  });

  test("the db log check runs once, on the production tier between its health check and its headers", () => {
    // Spec dataset-protected-content "寫入失敗時資料庫紀錄沒有內容".
    const check = indexes(/^scripts\/check-dataset-db-log\.sh\s*$/m);
    assert.equal(check.length, 1);
    assert.ok(indexes(HEALTH)[1] < check[0] && check[0] < indexes(HEADERS)[1]);
    const { env } = stepsOf()[check[0]];
    for (const name of ["AUTH_SECRET", "DATASET_DIGEST_KEY", "POSTGRES_PASSWORD"])
      assert.equal(env?.[name], `\${{ env.GENERATED_${name} }}`, name);
    for (const name of ["scripts-tests", "scripts-tests-windows"])
      requireStep(name, /scripts\/tests\/check-dataset-db-log\.test\.mjs/);
  });

  test("each tier pings its worker once, after its health check and before its headers", () => {
    const [liteHealth, prodHealth] = indexes(HEALTH);
    for (const [ping, health, headers, down] of [
      [indexes(LITE_PING), liteHealth, indexes(HEADERS)[0], indexes(LITE_DOWN)[0]],
      [indexes(PROD_PING), prodHealth, indexes(HEADERS)[1], indexes(PROD_DOWN)[0]],
    ]) {
      assert.equal(ping.length, 1, "exactly one worker ping per tier");
      assert.ok(health < ping[0] && ping[0] < headers && headers < down);
    }
  });

  test("each tier checks the scheduler and triggers the heartbeat once, between its ping and its headers", () => {
    const [liteHeaders, prodHeaders] = indexes(HEADERS);
    for (const [ping, scheduler, trigger, headers] of [
      [indexes(LITE_PING), indexes(LITE_SCHEDULER), indexes(LITE_TRIGGER), liteHeaders],
      [indexes(PROD_PING), indexes(PROD_SCHEDULER), indexes(PROD_TRIGGER), prodHeaders],
    ]) {
      assert.equal(scheduler.length, 1, "exactly one scheduler check per tier");
      assert.equal(trigger.length, 1, "exactly one heartbeat trigger per tier");
      assert.ok(ping[0] < scheduler[0] && scheduler[0] < trigger[0] && trigger[0] < headers);
      const run = stepsOf()[trigger[0]].run;
      assert.match(run, /seq 1 60/);
      assert.match(
        run,
        /logs --no-color worker \| grep -qF 'dailyJob=daily_heartbeat outcome=succeeded'/,
      );
      assert.match(run, /exit 1\s*$/);
    }
    const prodTrigger = stepsOf()[indexes(PROD_TRIGGER)[0]];
    assert.match(String(prodTrigger.env?.POSTGRES_PASSWORD), /env\.GENERATED_POSTGRES_PASSWORD/);
    assert.match(String(prodTrigger.env?.AUTH_SECRET), /env\.GENERATED_AUTH_SECRET/);
  });

  test("the static assertions require one scheduler with the designed structure", () => {
    // daily-scheduler design D1, D2, D10; spec container-runtime and runtime-config.
    const run = stepsOf()[indexes(STATIC)[0]].run;
    assert.match(run, /\.services\.scheduler\.image == \.services\.backend\.image/);
    assert.match(run, /index\("beat"\)/);
    assert.match(run, /\(\.services\.scheduler\.depends_on \| keys\) == \["redis"\]/);
    assert.match(
      run,
      /\(\.services\.scheduler\.environment \| keys\) == \["DAILY_JOBS_UTC_TIME", "LOG_LEVEL", "REDIS_URL"\]/,
    );
    assert.match(run, /has\("DAILY_JOBS_UTC_TIME"\)\) \| \.key\] == \["scheduler"\]/);
    assert.match(run, /\.services\.scheduler\.restart == "unless-stopped"/);
    assert.match(run, /\.services\.scheduler\.deploy\.replicas == null/);
    assert.match(run, /\.services\.scheduler\.healthcheck\.interval == "30s"/);
    assert.match(run, /label-suite-beat\.alive/);
    assert.match(run, /\(\.services\.scheduler\.scale \/\/ 1\) == 1/);
    // Matched inside each command element, so `sh -c "... worker -B"` fails too.
    assert.match(run, /test\("\(\^\|\\\\s\)\(-B\|--beat\|beat\)\(\\\\s\|\$\)"\)/);
    assert.doesNotMatch(run, /\. == "-B" or \. == "--beat"/);
    assert.match(run, /lite:label-suite-beat prod:beat-state/);
    assert.match(run, /\/app\/beat/);
  });

  test("the backend test jobs start no Redis and no worker", () => {
    // Spec ci-quality-gates "後端測試不需要佇列服務".
    for (const name of ["backend-sqlite-parts", "backend-postgres-parts"]) {
      const found = job(name);
      const services = JSON.stringify(found.services ?? {});
      assert.doesNotMatch(services, /redis/i, name);
      for (const step of found.steps) {
        assert.doesNotMatch(String(step.run ?? ""), /celery[^\n]*\bworker\b|redis-server/, name);
      }
    }
  });

  test("every up waits with a timeout, and nothing in compose is allowed to fail silently", () => {
    for (const pattern of [LITE_UP, PROD_UP]) assert.equal(indexes(pattern).length, 1);
    for (const step of stepsOf()) {
      assert.equal("continue-on-error" in step, false, JSON.stringify(step));
    }
  });
});

describe("the deployment settings of datasets", () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  const compose = (path) => parse(read(path), { merge: true });
  const LITE = "docker-compose.yml";
  const PROD = "docker-compose.prod.yml";

  test("only the backend gets the digest key; production has no default for it", () => {
    // Spec runtime-config "只有後端拿到摘要密鑰"; container-runtime "正式層編排缺摘要密鑰時拒絕啟動".
    for (const [path, value] of [
      [LITE, /^\$\{DATASET_DIGEST_KEY:-\}$/],
      [PROD, /^\$\{DATASET_DIGEST_KEY:\?[^}]*DATASET_DIGEST_KEY[^}]*\}$/],
    ]) {
      const { services } = compose(path);
      const holders = Object.keys(services).filter((name) =>
        JSON.stringify(services[name]).includes("DATASET_DIGEST_KEY"),
      );
      assert.deepEqual(holders, ["backend"], path);
      assert.match(services.backend.environment.DATASET_DIGEST_KEY, value, path);
    }
  });

  test("the production db writes no row content and no parameters to its log", () => {
    assert.deepEqual(compose(PROD).services.db.command, [
      "postgres",
      "-c",
      "log_error_verbosity=terse",
      "-c",
      "log_parameter_max_length=0",
    ]);
  });

  test("the example file lists the digest key empty and says how to keep it", () => {
    // Spec container-runtime "範例檔說明摘要密鑰".
    const lines = read(".env.example").split("\n");
    const at = lines.findIndex((line) => line.startsWith("DATASET_DIGEST_KEY"));
    assert.equal(lines[at], "DATASET_DIGEST_KEY=");
    assert.equal(lines.filter((line) => /^#?\s*DATASET_DIGEST_KEY=/.test(line)).length, 1);
    let start = at;
    while (lines[start - 1]?.startsWith("#")) start -= 1;
    const comment = lines
      .slice(start, at)
      .map((line) => line.replace(/^#\s*/, ""))
      .join(" ");
    for (const point of [
      /Lite tier[^:]*: may stay unset/,
      /Production tier: required/,
      /at least 32 characters/,
      /do not change it/i,
      /digests[^.]*can never be checked again/,
      /back it up together with the database and the uploaded files/i,
    ]) {
      assert.match(comment, point);
    }
  });

  test("only the routes that take source files accept them; no other limit is raised", () => {
    // Spec container-runtime "其他路徑的上限沒有放寬". A location without a line keeps nginx's 1m.
    const limits = {};
    let location = "server";
    for (const line of read("frontend/nginx.conf").split("\n")) {
      const opened = line.match(/^\s*location (.+) \{$/);
      if (opened) location = opened[1];
      const limit = line.match(/^\s*client_max_body_size ([^;]+);/);
      if (limit) limits[location] = limit[1];
    }
    assert.deepEqual(limits, {
      "= /api/v1/current-profile-avatar": "6m",
      "= /api/v1/tasks": "1010m",
      "~ ^/api/v1/tasks/[^/]+/task-guideline$": "410m",
      "~ ^/api/v1/tasks/[^/]+/task-dataset$": "610m",
      "~ ^/api/v1/tasks/[^/]+/(task-basic-info|task-basic-info-impacts|task-dataset-impacts|task-label-config|task-sampling|task-review-roster|task-memberships(/[^/]+)?|task-membership-statuses/[^/]+|task-member-invitations(/[^/]+)?)$":
        "3m",
      "~ ^/api/v1/tasks/[^/]+/acting-roles/[^/]+/annotation-workspace-items/[^/]+/annotation-(draft|submission)$":
        "6m",
      "~ ^/api/v1/tasks/[^/]+/acting-roles/[^/]+/review-workspace-units/[^/]+/review-(submission|arbitration)$":
        "6m",
      "~ ^/api/v1/tasks/[^/]+/acting-roles/[^/]+/leader-rulings/[^/]+/leader-ruling$": "6m",
      "~ ^/api/v1/tasks/[^/]+/acting-roles/[^/]+/exception-items/[^/]+/exception-resolution$": "6m",
      "= /api/v1/task-invitation-acceptances": "3m",
    });
  });
});

describe("C11: semgrep", () => {
  const image = () => job("semgrep").container?.image ?? job("semgrep").container;

  test("uses the official image at a pinned tag, not latest", () => {
    assert.match(String(image()), /^semgrep\/semgrep:\d+\.\d+\.\d+$/);
  });

  test("runs the rule tests before the scan, and the scan uses the single rule file", () => {
    const test = requireStep("semgrep", /^semgrep --test \.semgrep\/\s*$/m);
    const scan = requireStep("semgrep", /semgrep scan --error\b/);
    assert.ok(test < scan);
    const run = job("semgrep").steps[scan].run;
    assert.match(run, /--config \.semgrep\/label-suite\.yml\b/);
    assert.doesNotMatch(run, /--config \.semgrep\/(\s|$)/);
    assert.match(run, /backend\/ frontend\/ e2e\//);
  });

  // T4, T6 and #562: the test-boundary check is its own step after the rule
  // tests, and the project-rule scan above is left as it was.
  test("checks the tests for self-mocks in one step after the rule tests, apart from the project scan", () => {
    const steps = job("semgrep").steps;
    const boundary = steps
      .map((step, index) => ({ step, index }))
      .filter(
        ({ step }) =>
          typeof step.run === "string" &&
          /--config \.semgrep\/test-boundaries\.yml\b/.test(step.run),
      );
    assert.equal(
      boundary.length,
      1,
      "semgrep must have exactly one step loading test-boundaries.yml",
    );
    const { step, index } = boundary[0];
    assert.match(step.run, /semgrep scan --error\b/);
    assert.match(step.run, /--x-ignore-semgrepignore-files\b/);
    assert.match(step.run, /\s--config \.semgrep\/test-boundaries\.yml backend\/\s*$/);
    assert.doesNotMatch(step.run, /label-suite\.yml/);
    assert.ok(
      requireStep("semgrep", /^semgrep --test \.semgrep\/\s*$/m) < index,
      "the rule tests must run first",
    );
    const scan = steps[requireStep("semgrep", /semgrep scan --error\b/)].run;
    assert.doesNotMatch(scan, /test-boundaries\.yml/);
  });
});

describe("dependency-audit", () => {
  test("runs pip-audit without --fail-on and pnpm audit for production dependencies at high", () => {
    const steps = job("dependency-audit").steps;
    const pip = steps[requireStep("dependency-audit", /\buv run pip-audit\b/)].run;
    assert.doesNotMatch(pip, /--fail-on/);
    const pnpm = steps[requireStep("dependency-audit", /\bpnpm audit\b/)].run;
    assert.match(pnpm, /--prod\b/);
    assert.match(pnpm, /--audit-level high\b/);
  });

  test("turns the automatic pnpm cache off, because the job never runs pnpm install and has no store to save", () => {
    const steps = job("dependency-audit").steps;
    assert.equal(stepIndex(steps, /\bpnpm install\b/), -1);
    for (const step of steps.filter((s) => String(s.uses).startsWith("actions/setup-node@"))) {
      assert.equal(step.with?.["package-manager-cache"], false);
    }
  });

  test("installs the backend environment before auditing it", () => {
    assert.ok(
      requireStep("dependency-audit", /\buv sync --locked\b/) <
        requireStep("dependency-audit", /\buv run pip-audit\b/),
    );
  });
});

/**
 * The only jobs allowed to declare `permissions`, and the exact value each must
 * declare (spec ci-quality-gates "CI 檢查只有讀取權限且不使用 secret", #820).
 */
const ISSUE_READ_JOBS = { "scenario-coverage": { contents: "read", issues: "read" } };

const REPORT_STEP = /\bnode scripts\/check-scenario-coverage\.mjs\b/;
const GITHUB_TOKEN = "${{ github.token }}";

/**
 * Every permission and token problem in a parsed workflow, as messages naming
 * the job. Pure, so the negative cases can hand it a modified copy instead of
 * editing ci.yml. Walks every job, existing ones included: checking only new
 * jobs would let `specs` gain `issues: read` unnoticed.
 */
function permissionProblems(wf) {
  const problems = [];
  try {
    assert.deepEqual(wf.permissions, { contents: "read" });
  } catch {
    problems.push(
      `the workflow must grant contents: read only, not ${JSON.stringify(wf.permissions)}`,
    );
  }
  for (const [name, found] of Object.entries(wf.jobs ?? {})) {
    if (!("permissions" in found)) continue;
    const allowed = ISSUE_READ_JOBS[name];
    if (allowed === undefined) {
      problems.push(
        `${name} must inherit permissions, not declare ${JSON.stringify(found.permissions)}`,
      );
      continue;
    }
    try {
      assert.deepEqual(found.permissions, allowed);
    } catch {
      problems.push(
        `${name} permissions must be exactly ${JSON.stringify(allowed)}, not ${JSON.stringify(found.permissions)}`,
      );
    }
  }
  for (const name of Object.keys(ISSUE_READ_JOBS)) {
    const found = wf.jobs?.[name];
    if (!found) {
      problems.push(`${name} is missing`);
      continue;
    }
    if (!("permissions" in found)) problems.push(`${name} must declare its permissions`);
    if (found.env && "GH_TOKEN" in found.env)
      problems.push(`${name}: GH_TOKEN must be given to the report step only, not the job env`);
    const steps = found.steps ?? [];
    const reports = steps.filter(
      (step) => typeof step.run === "string" && REPORT_STEP.test(step.run),
    );
    if (reports.length !== 1) problems.push(`${name} must have exactly one report step`);
    for (const step of steps) {
      const isReport = reports.includes(step);
      const token = step.env?.GH_TOKEN;
      if (!isReport && token !== undefined)
        problems.push(`${name}: only the report step may have GH_TOKEN`);
      if (isReport) {
        if (token !== GITHUB_TOKEN)
          problems.push(`${name}: the report step's GH_TOKEN must be ${GITHUB_TOKEN}`);
        if (/--offline|--issues|--check-input/.test(step.run))
          problems.push(`${name}: the report step must query issues, not run ${step.run}`);
      }
    }
  }
  return problems;
}

const cloneWorkflow = () => structuredClone(workflow);

describe("C10: jobs use no secrets and only the report job reads issues", () => {
  const newJobs = () => Object.keys(workflow.jobs).filter((name) => !EXISTING_JOBS.includes(name));

  test("the workflow grants contents: read only", () => {
    assert.deepEqual(workflow.permissions, { contents: "read" });
  });

  test("only scenario-coverage declares permissions, exactly contents and issues read", () => {
    assert.deepEqual(permissionProblems(workflow), []);
    assert.deepEqual(job("scenario-coverage").permissions, { contents: "read", issues: "read" });
  });

  test("no new job references secrets.", () => {
    assert.ok(newJobs().length >= ALWAYS_RUN_JOBS.length);
    for (const name of newJobs()) {
      assert.doesNotMatch(JSON.stringify(workflow.jobs[name]), /secrets\./, name);
    }
  });

  test("no new job gates a step on hashFiles()", () => {
    for (const name of newJobs()) {
      assert.doesNotMatch(JSON.stringify(workflow.jobs[name]), /hashFiles\(/, name);
    }
  });

  test("an existing job that gains issues: read is caught", () => {
    const wf = cloneWorkflow();
    wf.jobs.specs.permissions = { contents: "read", issues: "read" };
    assert.match(permissionProblems(wf).join("\n"), /^specs must inherit permissions/m);
  });

  test("scenario-coverage asking for a write permission is caught", () => {
    const wf = cloneWorkflow();
    wf.jobs["scenario-coverage"].permissions = {
      contents: "read",
      issues: "read",
      "pull-requests": "write",
    };
    assert.match(
      permissionProblems(wf).join("\n"),
      /^scenario-coverage permissions must be exactly/m,
    );
  });

  test("GH_TOKEN moved to the job env of scenario-coverage is caught", () => {
    const wf = cloneWorkflow();
    const found = wf.jobs["scenario-coverage"];
    found.env = { ...(found.env ?? {}), GH_TOKEN: GITHUB_TOKEN };
    for (const step of found.steps) if (step.env) delete step.env.GH_TOKEN;
    const problems = permissionProblems(wf).join("\n");
    assert.match(problems, /GH_TOKEN must be given to the report step only, not the job env/);
  });
});

describe("scenario coverage in CI (#820)", () => {
  test("scenario-coverage runs the report with the built-in token on that step only", () => {
    const found = job("scenario-coverage");
    assert.equal("needs" in found, false, "the report job must not wait for changes");
    assert.equal(found.env?.GH_TOKEN, undefined);
    const index = requireStep("scenario-coverage", REPORT_STEP);
    const step = found.steps[index];
    assert.equal(step.run.trim(), "node scripts/check-scenario-coverage.mjs");
    assert.equal(step.env?.GH_TOKEN, GITHUB_TOKEN);
    assert.equal(step.env?.GH_REPO, "${{ github.repository }}");
    for (const [i, other] of found.steps.entries())
      if (i !== index) assert.equal(other.env?.GH_TOKEN, undefined, JSON.stringify(other));
  });

  test("scenario-coverage installs no dependencies and reads the Node version from .nvmrc", () => {
    const found = job("scenario-coverage");
    assert.doesNotMatch(JSON.stringify(found), /pnpm install|npm ci|uv sync/);
    const setup = found.steps.find(
      (step) => typeof step.uses === "string" && step.uses.startsWith("actions/setup-node@"),
    );
    assert.ok(setup, "scenario-coverage needs actions/setup-node");
    assert.equal(setup.with?.["node-version-file"], ".nvmrc");
    assert.equal(setup.with?.["package-manager-cache"], false);
  });

  test("specs checks out two commits and compares the specs with HEAD^1", () => {
    const checkout = job("specs").steps.find(
      (step) => typeof step.uses === "string" && step.uses.startsWith("actions/checkout@"),
    );
    assert.equal(checkout?.with?.["fetch-depth"], 2);
    const index = requireStep("specs", /\bnode scripts\/check-specs\.mjs\b/);
    assert.match(
      job("specs").steps[index].run,
      /^node scripts\/check-specs\.mjs docs --base HEAD\^1$/,
    );
  });

  test("specs runs the checker's regression tests, then validates its inputs after the flows", () => {
    const tests = requireStep(
      "specs",
      /node --test scripts\/tests\/check-scenario-coverage\.test\.mjs/,
    );
    const flows = requireStep("specs", /\bnode scripts\/check-flows\.mjs\b/);
    const input = requireStep(
      "specs",
      /\bnode scripts\/check-scenario-coverage\.mjs --check-input\b/,
    );
    assert.ok(tests < input, "the regression tests must run before --check-input");
    assert.ok(flows < input, "--check-input must run after the flow check");
  });

  test("specs checks the handoff pin against HEAD^1, after its regression tests (#854)", () => {
    const tests = requireStep("specs", /node --test scripts\/tests\/check-handoff-pin\.test\.mjs/);
    const check = requireStep("specs", /\bnode scripts\/check-handoff-pin\.mjs\b/);
    assert.match(
      job("specs").steps[check].run,
      /^node scripts\/check-handoff-pin\.mjs --base HEAD\^1$/,
    );
    assert.ok(tests < check, "the regression tests must run before the pin check");
    assert.equal(
      job("specs")["continue-on-error"],
      undefined,
      "a broken manifest must still fail the job",
    );
  });
});

describe("C2: the workflow reruns when a label is added or removed", () => {
  test("on.pull_request.types has the default types plus labeled and unlabeled", () => {
    const types = workflow.on.pull_request?.types;
    assert.ok(Array.isArray(types), "on.pull_request.types is missing");
    for (const type of ["opened", "synchronize", "reopened", "labeled", "unlabeled"]) {
      assert.ok(types.includes(type), `on.pull_request.types lacks ${type}`);
    }
  });
});

describe("C3: coverage", () => {
  // Seven named files: coverage combine fails when one of them is missing.
  const combine =
    /^uv run coverage combine \.coverage\.postgres\.1 \.coverage\.postgres\.2 \.coverage\.postgres\.3 \.coverage\.postgres\.4 \.coverage\.postgres\.5 \.coverage\.postgres\.6 \.coverage\.redis$/;

  test("needs exactly changes and the four checks it judges", () => {
    assert.deepEqual([...job("coverage").needs].sort(), [
      "backend-postgres",
      "backend-redis",
      "backend-sqlite",
      "changes",
      "frontend",
    ]);
  });

  test("checkout fetches the full history so the base branch can be read", () => {
    const checkout = job("coverage").steps.find(
      (step) => typeof step.uses === "string" && step.uses.startsWith("actions/checkout@"),
    );
    assert.ok(checkout, "coverage has no checkout step");
    assert.equal(checkout.with?.["fetch-depth"], 0);
  });

  test("the base baseline is read with git show from origin/<base_ref>", () => {
    const run =
      job("coverage").steps[
        requireStep("coverage", /git show "?origin\/\$\{?BASE_REF\}?"?:coverage-baseline\.json/)
      ];
    assert.match(JSON.stringify(run), /github\.base_ref/);
  });

  test("every coverage artifact is downloaded before the data is combined", () => {
    const steps = job("coverage").steps;
    assert.deepEqual(
      steps
        .filter((step) => String(step.uses).startsWith("actions/download-artifact@"))
        .map((step) => step.with),
      [
        { pattern: "coverage-backend-*", path: "backend", "merge-multiple": true },
        { name: "coverage-frontend", path: "frontend/coverage" },
      ],
    );
    const lastDownload = Math.max(
      ...steps.map((step, i) =>
        String(step.uses).startsWith("actions/download-artifact@") ? i : -1,
      ),
    );
    assert.ok(requireStep("coverage", combine) > lastDownload);
  });

  test("combines one file per PostgreSQL part and the Redis file, and nothing else", () => {
    const run = job("coverage").steps[requireStep("coverage", combine)].run;
    const parts = job("backend-postgres-parts").strategy.matrix.part;
    assert.deepEqual(
      run
        .trim()
        .split(/\s+/)
        .filter((word) => word.startsWith(".coverage.")),
      [...parts.map((part) => `.coverage.postgres.${part}`), ".coverage.redis"],
    );
  });

  test("the data is combined, and only then exported to JSON", () => {
    const combineIndex = requireStep("coverage", combine);
    const jsonIndex = requireStep("coverage", /\bcoverage json\b/);
    assert.ok(combineIndex < jsonIndex);
    assert.ok(jsonIndex < requireStep("coverage", /check-coverage\.mjs\b/));
  });

  test("combine and json run in backend/ where the recorded paths resolve", () => {
    const steps = job("coverage").steps;
    for (const pattern of [combine, /\bcoverage json\b/]) {
      const step = steps[requireStep("coverage", pattern)];
      const where =
        step["working-directory"] ?? job("coverage").defaults?.run?.["working-directory"];
      assert.equal(where, "backend", `${pattern} must run in backend/`);
    }
  });

  test("check-coverage gets both baselines and a suggested-out path", () => {
    const run = job("coverage").steps[requireStep("coverage", /check-coverage\.mjs\b/)].run;
    for (const option of [
      "--backend",
      "--frontend",
      "--baseline",
      "--base-baseline",
      "--suggested-out",
    ]) {
      assert.match(run, new RegExp(option), `check-coverage.mjs is called without ${option}`);
    }
  });

  test("--allow-lower appears only in a step conditioned on the coverage-baseline-lower label", () => {
    const offenders = [];
    let found = 0;
    for (const step of job("coverage").steps) {
      if (typeof step.run !== "string" || !step.run.includes("--allow-lower")) continue;
      found += 1;
      if (!/coverage-baseline-lower/.test(JSON.stringify({ if: step.if, env: step.env }))) {
        offenders.push(step.run);
      }
    }
    assert.ok(found > 0, "no step passes --allow-lower");
    assert.deepEqual(offenders, []);
  });

  test("--allow-lower appears in no other job", () => {
    for (const [name, other] of Object.entries(workflow.jobs)) {
      if (name === "coverage") continue;
      assert.doesNotMatch(JSON.stringify(other), /--allow-lower/, name);
    }
  });

  test("the suggested baseline is uploaded even when the comparison fails", () => {
    const upload = uploadSteps("coverage").find(
      (step) => step.with?.name === "coverage-baseline-suggested",
    );
    assert.ok(upload, "coverage does not upload coverage-baseline-suggested");
    assert.match(String(upload.if), /always\(\)/);
    const steps = job("coverage").steps;
    assert.ok(steps.indexOf(upload) > requireStep("coverage", /check-coverage\.mjs\b/));
  });

  test("the critical-path check reads the list and both reports after the JSON export", () => {
    // login-auth-guard task 9.1, design D10: authentication and authorization at 90% branches.
    const index = requireStep("coverage", /node scripts\/check-critical-coverage\.mjs\b/);
    const step = job("coverage").steps[index];
    for (const option of [
      /--list critical-coverage\.json\b/,
      /--backend backend\/coverage\.json\b/,
      /--frontend frontend\/coverage\/coverage-summary\.json\b/,
    ]) {
      assert.match(step.run, option);
    }
    assert.ok(requireStep("coverage", /\bcoverage json\b/) < index);
    assert.ok(requireStep("coverage", /check-coverage\.mjs\b/) < index);
    assert.equal("working-directory" in step, false, "it runs from the repository root");
    assert.equal("continue-on-error" in step, false);
    assert.equal("if" in step, false);
  });

  // Issue #1039 item 2: when the backend jobs were skipped, the backend is not re-measured.
  const MEASURED = "steps.backend.outputs.measured == 'true'";
  const decideStep = () => job("coverage").steps.find((step) => step.id === "backend");

  /** Run the decide step's script under bash with the given needs results; return outputs. */
  function decide(env) {
    const dir = mkdtempSync(join(tmpdir(), "coverage-decide-"));
    const output = join(dir, "output.txt");
    writeFileSync(output, "");
    try {
      const r = spawnSync("bash", ["-c", decideStep().run], {
        encoding: "utf8",
        env: { ...process.env, ...env, GITHUB_OUTPUT: output },
      });
      return { status: r.status, out: r.stdout + r.stderr, written: readFileSync(output, "utf8") };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test("the first step decides whether the backend was measured, from the needs results", () => {
    const step = decideStep();
    assert.ok(step, "coverage has no step with id backend");
    assert.equal(job("coverage").steps.indexOf(step), 0);
    assert.equal("if" in step, false);
    assert.deepEqual(step.env, {
      SQLITE: "${{ needs.backend-sqlite.result }}",
      POSTGRES: "${{ needs.backend-postgres.result }}",
      REDIS: "${{ needs.backend-redis.result }}",
      CHANGES: "${{ needs.changes.result }}",
      BACKEND_CHANGED: "${{ needs.changes.outputs.backend }}",
    });
  });

  const SUCCESS = { SQLITE: "success", POSTGRES: "success", REDIS: "success" };
  const SKIPPED = { SQLITE: "skipped", POSTGRES: "skipped", REDIS: "skipped" };
  for (const [label, env, expected] of [
    [
      "all three backend jobs succeeded",
      { ...SUCCESS, CHANGES: "success", BACKEND_CHANGED: "true" },
      "true",
    ],
    [
      "changes failed and the backend jobs ran",
      { ...SUCCESS, CHANGES: "failure", BACKEND_CHANGED: "" },
      "true",
    ],
    [
      "all three skipped because the backend group did not change",
      { ...SKIPPED, CHANGES: "success", BACKEND_CHANGED: "false" },
      "false",
    ],
  ]) {
    test(`decide: ${label} gives measured=${expected}`, () => {
      const r = decide(env);
      assert.equal(r.status, 0, r.out);
      assert.equal(r.written, `measured=${expected}\n`);
    });
  }

  for (const [label, env] of [
    [
      "one backend job skipped, the others succeeded",
      { ...SUCCESS, REDIS: "skipped", CHANGES: "success", BACKEND_CHANGED: "true" },
    ],
    [
      "all skipped although the backend group changed",
      { ...SKIPPED, CHANGES: "success", BACKEND_CHANGED: "true" },
    ],
    [
      "all skipped while changes did not succeed",
      { ...SKIPPED, CHANGES: "failure", BACKEND_CHANGED: "" },
    ],
    [
      "a backend job failed",
      { ...SUCCESS, POSTGRES: "failure", CHANGES: "success", BACKEND_CHANGED: "true" },
    ],
    // Not a cancelled workflow: coverage's `!cancelled()` keeps it from starting then (see the
    // job-level condition test). This is one job ending cancelled while the run goes on; GitHub
    // has no per-job cancel, so a job-level timeout is the only route, and it is illegal anyway.
    [
      "a single backend job ended cancelled while the workflow continued",
      { ...SUCCESS, SQLITE: "cancelled", CHANGES: "success", BACKEND_CHANGED: "true" },
    ],
    [
      "one skipped and one failed while the backend group did not change",
      { ...SKIPPED, REDIS: "failure", CHANGES: "success", BACKEND_CHANGED: "false" },
    ],
  ]) {
    test(`decide: ${label} fails the job`, () => {
      const r = decide(env);
      assert.notEqual(r.status, 0);
      assert.equal(r.written, "");
      assert.match(r.out, /::error::Unexpected backend results/);
    });
  }

  test("every backend-only step runs only when the backend was measured", () => {
    const steps = job("coverage").steps;
    const backendOnly = [
      steps.find((step) => String(step.uses).startsWith("astral-sh/setup-uv@")),
      steps[requireStep("coverage", /\buv sync --locked\b/)],
      ...steps.filter(
        (step) =>
          String(step.uses).startsWith("actions/download-artifact@") &&
          step.with?.pattern === "coverage-backend-*",
      ),
      steps[requireStep("coverage", combine)],
      steps[requireStep("coverage", /\bcoverage json\b/)],
    ];
    assert.equal(backendOnly.length, 5);
    for (const step of backendOnly) assert.equal(step?.if, MEASURED, JSON.stringify(step));
  });

  test("the frontend download, the base baseline and both checks run either way", () => {
    const steps = job("coverage").steps;
    const always = [
      steps.find((step) => step.with?.name === "coverage-frontend"),
      steps[
        requireStep("coverage", /git show "?origin\/\$\{?BASE_REF\}?"?:coverage-baseline\.json/)
      ],
      steps[requireStep("coverage", /check-coverage\.mjs\b/)],
      steps[requireStep("coverage", /node scripts\/check-critical-coverage\.mjs\b/)],
    ];
    for (const step of always) assert.equal("if" in step, false, JSON.stringify(step));
  });

  test("both checks pass --backend when measured and --skip-backend otherwise", () => {
    const steps = job("coverage").steps;
    for (const pattern of [
      /check-coverage\.mjs\b/,
      /node scripts\/check-critical-coverage\.mjs\b/,
    ]) {
      const step = steps[requireStep("coverage", pattern)];
      assert.equal(step.env?.BACKEND_MEASURED, "${{ steps.backend.outputs.measured }}");
      assert.match(
        step.run,
        /if \[ "\$BACKEND_MEASURED" = "true" \]; then\s+\w+\+?=\(--backend backend\/coverage\.json\)\s+else\s+\w+\+?=\(--skip-backend\)\s+fi/,
      );
    }
  });

  test("the job asks for no permission beyond the workflow's contents: read", () => {
    assert.equal("permissions" in job("coverage"), false);
    assert.deepEqual(workflow.permissions, { contents: "read" });
  });
});

describe("C9: scripts-tests", () => {
  const SCRIPT_TESTS = [
    "backend-test-parts",
    "check-coverage",
    "check-critical-coverage",
    "check-junit-skips",
    "check-security-headers",
    "ci-changed-paths",
    "check",
    "dev",
    "e2e-test-parts",
    "ci-workflow",
    "compare-prototype-impl",
    "compare-prototype-styles",
    "sample-tasks",
  ];

  test("needs only changes, so a failed test job cannot hide it", () => {
    assert.deepEqual([].concat(job("scripts-tests").needs), ["changes"]);
    assert.deepEqual([].concat(job("scripts-tests-windows").needs), ["changes"]);
  });

  test("installs dependencies, then runs every script test and the workflow test with node --test", () => {
    const install = requireStep("scripts-tests", /\bpnpm install --frozen-lockfile\b/);
    const run = requireStep("scripts-tests", /\bnode --test\b/);
    assert.ok(install < run);
    const text = job("scripts-tests").steps[run].run;
    for (const name of SCRIPT_TESTS) {
      assert.match(text, new RegExp(`scripts/tests/${name}\\.test\\.mjs`), `${name} is not run`);
    }
  });
});

describe("C9: scripts-tests-windows", () => {
  test("is a separate, non-matrix job on windows-latest so the required scripts-tests name is untouched", () => {
    const windows = job("scripts-tests-windows");
    assert.equal(windows.name, "scripts-tests-windows");
    assert.equal(windows["runs-on"], "windows-latest");
    assert.equal("strategy" in job("scripts-tests"), false);
    assert.equal(job("scripts-tests")["runs-on"], "ubuntu-latest");
  });

  test("runs the same node --test command as scripts-tests, under bash", () => {
    const windows = job("scripts-tests-windows");
    assert.equal(windows.defaults?.run?.shell, "bash");
    const a = job("scripts-tests").steps[requireStep("scripts-tests", /\bnode --test\b/)].run;
    const b = windows.steps[requireStep("scripts-tests-windows", /\bnode --test\b/)].run;
    assert.equal(b, a);
  });
});

describe("hooks: three platforms, Windows under bash (#830)", () => {
  // The expression itself is evaluated in "hooks matrix keeps macOS for tool files" (issue #1353).
  test("the matrix lists ubuntu, macOS and Windows, macOS only behind hooks_macos", () => {
    const os = String(job("hooks").strategy?.matrix?.os);
    assert.match(os, /\["ubuntu-latest","macos-latest","windows-latest"\]/);
    assert.match(os, /\["ubuntu-latest","windows-latest"\]/);
    assert.equal(job("hooks").strategy?.["fail-fast"], false);
  });

  test("every step runs under bash, and Windows gets python3 before the suites", () => {
    assert.equal(job("hooks").defaults?.run?.shell, "bash");
    const shim = requireStep("hooks", /python3-shim/);
    const suites = requireStep("hooks", /scripts\/tests\/\*-tests\.sh/);
    assert.ok(shim < suites, "the python3 shim must come before the suites that need it");
    assert.equal(job("hooks").steps[shim].if, "runner.os == 'Windows'");
  });
});

describe("one Node major version from .nvmrc (#827)", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const read = (path) => readFileSync(root + path, "utf8");
  const readOptional = (path) => (existsSync(root + path) ? read(path) : null);
  const nvmrc = () => read(".nvmrc").trim();
  const manifests = ["package.json", "frontend/package.json", "e2e/package.json"];

  test(".nvmrc is a bare major version number", () => {
    assert.match(read(".nvmrc"), /^\d+\s*$/);
  });

  test("every setup-node step reads .nvmrc, with a checkout before it", () => {
    let count = 0;
    for (const [name, def] of Object.entries(workflow.jobs)) {
      const steps = def.steps ?? [];
      steps.forEach((step, i) => {
        if (!String(step.uses ?? "").startsWith("actions/setup-node@")) return;
        count += 1;
        assert.equal(step.with?.["node-version-file"], ".nvmrc", `${name} must use .nvmrc`);
        assert.equal(step.with?.["node-version"], undefined, `${name} must not pin node-version`);
        const checkout = steps.findIndex((s) =>
          String(s.uses ?? "").startsWith("actions/checkout@"),
        );
        assert.ok(checkout !== -1 && checkout < i, `${name} must check out before setup-node`);
      });
    }
    assert.ok(count >= 15, `expected at least 15 setup-node steps, found ${count}`);
  });

  test("the frontend Dockerfile base image matches .nvmrc and installs pnpm without corepack", () => {
    const dockerfile = read("frontend/Dockerfile");
    const from = dockerfile.match(/^FROM node:(\d+)-alpine@sha256:[0-9a-f]{64}\b/m);
    assert.ok(from, "the builder stage must be node:<N>-alpine pinned by digest");
    assert.equal(from[1], nvmrc());
    assert.ok(!/corepack/i.test(dockerfile), "the Dockerfile must not mention corepack");
    assert.ok(!/pnpm@\d/.test(dockerfile), "the pnpm version must come from packageManager");
    assert.match(
      dockerfile,
      /^RUN npm install -g "pnpm@\$\(node -p [^\n]*packageManager[^\n]*\)"/m,
      "the Dockerfile must install pnpm at the version read from packageManager",
    );
  });

  test("each package.json declares engines.node with the .nvmrc major as the floor", () => {
    for (const path of manifests) {
      const engines = JSON.parse(read(path)).engines;
      assert.ok(engines?.node, `${path} needs engines.node`);
      assert.equal(engines.node.match(/(\d+)/)[1], nvmrc(), `${path} engines.node floor`);
    }
  });

  test("engine-strict is not set", () => {
    const npmrc = readOptional(".npmrc");
    if (npmrc !== null) assert.ok(!/engine-strict\s*=\s*true/.test(npmrc));
  });

  test("packageManager is pnpm@<x.y.z>", () => {
    assert.match(JSON.parse(read("package.json")).packageManager, /^pnpm@\d+\.\d+\.\d+$/);
  });

  test("the pre-commit message names the .nvmrc major", () => {
    const message = read("scripts/git-hooks/pre-commit").match(/Node (\d+)[^"\n]* is needed/);
    assert.ok(message, "the pre-commit node message must name a Node version");
    assert.equal(message[1], nvmrc());
  });
});

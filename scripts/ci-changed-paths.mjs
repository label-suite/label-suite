#!/usr/bin/env node
// ci-changed-paths.mjs — decide which path-conditioned CI jobs have to run
// (system-design D13, design D15; the path table was approved on issue #823).
//
//   node scripts/ci-changed-paths.mjs --base <sha> --head <sha>
//
// Lists the files changed in `git diff --name-only --no-renames <base>...<head>`
// (a renamed file counts under both its old and its new path) and answers
// one `<output>=true|false` line per entry of OUTPUTS below, appended to
// $GITHUB_OUTPUT, or printed to stdout when that is not set. The `changes` job
// in ci.yml exposes each line, and every conditional job reads one of them.
//
// Two cases answer `true` for every output, with the reason printed:
//   - a changed file is on the global-trigger list (GLOBAL_EXACT,
//     GLOBAL_PREFIXES): the workflow, the lockfiles, the shared tool settings,
//     the coverage baselines and this script itself can change what any job
//     does, so a change to one of them reruns all of them;
//   - the base is empty, all zeros (the first push of a new branch), or not a
//     commit git can diff.
// Running a job once too often is cheap; skipping it when it mattered is not.
// The workflow checks out with fetch-depth: 0 so the merge base is available.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";

/** A change to any of these runs every conditional job. */
const GLOBAL_EXACT = new Set([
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
  // Computes the backend pass record's key (issue #1039); a change to it must rerun the tests.
  "scripts/ci-backend-inputs.mjs",
  // Every job that sets up Node reads its version from here, the backend jobs included.
  ".nvmrc",
  // ruff check (backend jobs) honours every .gitignore up to the repository root, and
  // scripts/tests/check.test.mjs runs `git check-ignore`.
  ".gitignore",
]);
const GLOBAL_PREFIXES = [".github/"];

const COMPOSE_EXACT = new Set([
  "docker-compose.yml",
  "docker-compose.prod.yml",
  // The compose job starts both tiers from it (email-celery-worker design D11).
  ".env.example",
  "frontend/nginx.conf",
  "scripts/check-dataset-db-log.sh",
  "scripts/check-security-headers.sh",
  "e2e/playwright.config.ts",
]);
const COMPOSE_BASENAMES = new Set(["Dockerfile", ".dockerignore"]);
const COMPOSE_PREFIXES = ["backend/", "frontend/", "e2e/public-entry/", "e2e/shared/"];

/**
 * The coverage and skip gates, and the script that splits the backend tests into parts and checks
 * that the parts ran them all (issue #1168). Every job in the backend and frontend groups runs one of
 * them, so a change to one runs the real gate, not only its unit tests.
 */
const GATE_SCRIPTS = [
  "scripts/backend-test-parts.mjs",
  "scripts/check-coverage.mjs",
  "scripts/check-critical-coverage.mjs",
  "scripts/check-junit-skips.mjs",
];
/**
 * The backend group: backend-sqlite, backend-postgres and backend-redis. It lists every file the
 * backend jobs read, including the ones outside backend/: the status-label test compares the
 * backend's labels with the frontend's locale files. The workflow, the lockfiles and the Node
 * version (.nvmrc) are global triggers, which run this group too.
 */
/**
 * Python tool configs at the repository root. None exists today; ruff, mypy, pytest and uv also
 * look in the parent directories of backend/, so creating one could change the backend jobs.
 */
const ROOT_PYTHON_CONFIGS = [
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
];
/** Read by the unit tests of the table of strokes: its license statement and its script (#1370). */
const HAN_STROKES = ["NOTICE", "scripts/build-han-strokes.py"];
const BACKEND_EXACT = [...GATE_SCRIPTS, ...ROOT_PYTHON_CONFIGS, ...HAN_STROKES];
const BACKEND_PREFIXES = ["backend/", "frontend/src/lib/i18n/locales/"];
/** The backend matcher, exported so the tests can check every path of it. */
export const BACKEND_GROUP = { exact: BACKEND_EXACT, prefixes: BACKEND_PREFIXES };
/**
 * Global triggers the backend jobs also read. A change to one already runs the backend group, but
 * the pass record (scripts/ci-backend-inputs.mjs) must hash them too: the workflow that runs the
 * tests, the Node version the gate script runs on, the .gitignore ruff honours, the critical-path
 * list a lint test compares with the program, and the two scripts that decide the group and
 * compute the hash.
 */
const BACKEND_GLOBAL_INPUTS = [
  ".github/workflows/ci.yml",
  ".nvmrc",
  ".gitignore",
  "critical-coverage.json",
  "scripts/ci-changed-paths.mjs",
  "scripts/ci-backend-inputs.mjs",
];
/**
 * Every repository file whose content a backend job's result depends on: the backend group plus
 * the global triggers above. The pass record hashes exactly these paths, so the group and the
 * hash cannot drift apart.
 */
export const BACKEND_RECORD_INPUTS = {
  exact: [...BACKEND_EXACT, ...BACKEND_GLOBAL_INPUTS],
  prefixes: BACKEND_PREFIXES,
};
/**
 * The frontend group (frontend, coverage) and the base of the e2e group. It holds every path of
 * the backend group, because coverage reads `frontend` and also judges the backend jobs' result:
 * a path that ran only the backend would skip coverage.
 */
const CODE_EXACT = [...GATE_SCRIPTS, ...ROOT_PYTHON_CONFIGS, ...HAN_STROKES];
const CODE_PREFIXES = ["backend/", "frontend/"];
/** The token source, read by the frontend's token extraction, the dashboard e2e journey and the scripts tests. */
const DESIGN_TOKENS = "design/system/tokens/";
/** The style comparisons and the prototype server they use; the e2e-checks job runs their browser tests. */
const STYLE_COMPARISON = [
  "scripts/compare-prototype-impl.mjs",
  "scripts/compare-prototype-styles.mjs",
  "scripts/tests/compare-prototype-impl-browser.test.mjs",
  "scripts/tests/compare-prototype-styles-browser.test.mjs",
  "scripts/serve-prototype.mjs",
];
/** The snapshots the sample task command transforms (scripts/sample-tasks/). */
const SAMPLE_SNAPSHOTS = ["docs/product/task-configs/", "docs/product/example-data/"];
/** Split the e2e journeys into parts and check that the parts ran every test; the e2e jobs run them. */
const E2E_PARTS = ["scripts/check-e2e-parts.mjs", "scripts/e2e-test-parts.mjs"];
/** The sample task command, its browser test and fixture; the e2e-checks job runs that test. */
const SAMPLE_TASKS_BROWSER = [
  "scripts/sample-tasks/",
  "scripts/tests/sample-tasks-browser.test.mjs",
  "scripts/tests/fixtures/sample-tasks/",
  ...SAMPLE_SNAPSHOTS,
];

/**
 * The path table. Each output is true when a changed path equals one of
 * `exact` or starts with one of `prefixes`; `compose` keeps its own matcher.
 */
const TABLE = {
  backend: BACKEND_GROUP,
  frontend: { exact: CODE_EXACT, prefixes: [...CODE_PREFIXES, DESIGN_TOKENS] },
  e2e: {
    exact: [...CODE_EXACT, ...STYLE_COMPARISON, ...E2E_PARTS],
    prefixes: [...CODE_PREFIXES, DESIGN_TOKENS, "e2e/", ...SAMPLE_TASKS_BROWSER],
  },
  api_contract: {
    exact: [
      "docs/diagrams/architecture/api.openapi.json",
      "frontend/orval.config.ts",
      "frontend/package.json",
    ],
    prefixes: ["backend/", "frontend/src/api/"],
  },
  docs_site: { exact: [], prefixes: ["docs/", ".notecraft/", "design/"] },
  // .gitignore, a scripts input too, is a global trigger.
  // The sample task unit test also reads the snapshots and the two task catalogs.
  scripts: {
    exact: [
      "backend/app/modules/task/creation_options.json",
      "backend/app/modules/task/output_types.json",
      // qa-walk.test.mjs compares the stages of scripts/qa/ with the command that names them.
      ".claude/commands/qa.md",
    ],
    // compare-prototype-styles.test.mjs scans the whole prototype for the tokens it uses, and
    // scripts/qa/ walks the pages with the helpers of e2e/shared/.
    prefixes: ["scripts/", "design/prototype/", "e2e/shared/", DESIGN_TOKENS, ...SAMPLE_SNAPSHOTS],
  },
  hooks: {
    exact: ["AGENTS.md", "CLAUDE.md"],
    prefixes: [
      "scripts/",
      ".claude/",
      ".codex/",
      ".agents/",
      ".semgrep/",
      "backend/",
      "frontend/",
      "e2e/",
      "docs/",
    ],
  },
  // macOS runs the hooks job only for the files that hold the checkers and their tests; for a
  // change to documents, the back end or the front end it repeats what ubuntu already proved,
  // and GitHub often has no macOS machine to give (issue #1353). The global triggers and an
  // undecidable base answer true here like everywhere else.
  hooks_macos: {
    exact: ["AGENTS.md", "CLAUDE.md"],
    prefixes: ["scripts/", ".claude/", ".codex/", ".agents/", ".semgrep/"],
  },
};

/** The output names, in the order they are written. */
export const OUTPUTS = [...Object.keys(TABLE), "compose"];

/**
 * Whether a list of changed paths touches anything the compose job builds or runs.
 *
 * @param {string[]} paths repository-relative paths with forward slashes
 * @returns {boolean}
 */
export function touchesCompose(paths) {
  return paths.some(
    (path) =>
      COMPOSE_EXACT.has(path) ||
      COMPOSE_BASENAMES.has(posix.basename(path)) ||
      COMPOSE_PREFIXES.some((prefix) => path.startsWith(prefix)),
  );
}

/**
 * Whether a list of changed paths touches the global-trigger list.
 *
 * @param {string[]} paths repository-relative paths with forward slashes
 * @returns {boolean}
 */
export function touchesGlobal(paths) {
  return paths.some(
    (path) => GLOBAL_EXACT.has(path) || GLOBAL_PREFIXES.some((prefix) => path.startsWith(prefix)),
  );
}

/**
 * Every output for a list of changed paths, global triggers included.
 *
 * @param {string[]} paths repository-relative paths with forward slashes
 * @returns {Record<string, boolean>}
 */
export function matchOutputs(paths) {
  if (touchesGlobal(paths)) return allTrue();
  const outputs = {};
  for (const [name, { exact, prefixes }] of Object.entries(TABLE)) {
    outputs[name] = paths.some(
      (path) => exact.includes(path) || prefixes.some((prefix) => path.startsWith(prefix)),
    );
  }
  outputs.compose = touchesCompose(paths);
  return outputs;
}

function allTrue() {
  return Object.fromEntries(OUTPUTS.map((name) => [name, true]));
}

/**
 * Decide for a commit range. `diff` returns the changed paths or throws.
 *
 * @returns {{outputs: Record<string, boolean>, reason: string}}
 */
export function decide({ base, head, diff }) {
  if (base.trim() === "") return { outputs: allTrue(), reason: "the base commit is empty" };
  if (/^0+$/.test(base.trim()))
    return { outputs: allTrue(), reason: "the base commit is all zeros" };
  let paths;
  try {
    paths = diff(base.trim(), head.trim());
  } catch (error) {
    const detail = String(error.stderr ?? error.message)
      .trim()
      .split("\n")[0];
    return { outputs: allTrue(), reason: `git cannot diff ${base}...${head} (${detail})` };
  }
  if (touchesGlobal(paths)) {
    return { outputs: allTrue(), reason: "a file on the global-trigger list changed" };
  }
  return {
    outputs: matchOutputs(paths),
    reason: `${paths.length} changed file(s) matched against the path table`,
  };
}

function gitDiff(base, head) {
  // --no-renames lists a moved file under its old path as well as its new one, so
  // moving a file out of backend/ still counts as a backend change.
  const output = execFileSync("git", ["diff", "--name-only", "--no-renames", `${base}...${head}`], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return output.split("\n").filter((line) => line !== "");
}

/** Run the CLI; return the exit code. */
export function main(
  argv,
  { stdout = process.stdout, stderr = process.stderr, env = process.env } = {},
) {
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if ((flag !== "--base" && flag !== "--head") || value === undefined) {
      options.invalid = true;
      break;
    }
    options[flag] = value;
  }
  if (options.invalid || options["--base"] === undefined || options["--head"] === undefined) {
    stderr.write("usage: ci-changed-paths.mjs --base <sha> --head <sha>\n");
    return 2;
  }

  const { outputs, reason } = decide({
    base: options["--base"],
    head: options["--head"],
    diff: gitDiff,
  });
  const running = OUTPUTS.filter((name) => outputs[name]);
  const skipping = OUTPUTS.filter((name) => !outputs[name]);
  stdout.write(
    `ci-changed-paths: ${reason}; running ${running.join(", ") || "none"}; ` +
      `skipping ${skipping.join(", ") || "none"}\n`,
  );
  const lines = OUTPUTS.map((name) => `${name}=${outputs[name]}\n`).join("");
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, lines);
  else stdout.write(lines);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

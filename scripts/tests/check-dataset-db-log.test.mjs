// Regression tests for scripts/check-dataset-db-log.sh.
// Run: node --test scripts/tests/check-dataset-db-log.test.mjs
//
// Each case puts a fake `docker` first on PATH. It answers `compose ... logs db` from
// one text before the probe has run and from another one after it, and answers
// `compose ... exec backend python -` with chosen facts, so what is tested is the
// judging: a leaked marker, a log without the errors and a wrong setting each fail.
// The real stack is checked by the compose job, which calls the same script.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../check-dataset-db-log.sh", import.meta.url));

const FAKE_DOCKER = `#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
printf '%s\\n' "$*" >> "$here/calls"
case " $* " in
  *" logs "*)
    [ -f "$here/logs-fail" ] && exit 1
    if [ -f "$here/probe-stdin" ]; then cat "$here/after"; else cat "$here/before"; fi
    ;;
  *" exec "*)
    cat > "$here/probe-stdin"
    cat "$here/facts"
    [ -f "$here/probe-fail" ] && exit 1
    ;;
esac
exit 0
`;

const START = "db-1  | LOG:  database system is ready to accept connections\n";
const STATEMENT = "db-1  | STATEMENT:  INSERT INTO dataset_item_private VALUES ($1, $2, $3)\n";
const CHECK_LINE =
  'db-1  | ERROR:  new row for relation "dataset_item_private" violates check constraint "ck_dataset_item_private_declared_split_allowed"\n';
const JSON_LINE = "db-1  | ERROR:  invalid input syntax for type json\n";
const CLEAN = START + CHECK_LINE + STATEMENT + JSON_LINE + STATEMENT;

const FACTS = {
  log_error_verbosity: "terse",
  log_parameter_max_length: "0",
  check: "23514",
  json: "22P02",
};

/**
 * Runs the script against the fake docker.
 *
 * @param {{before?: string, after?: string, facts?: object, args?: string[], flags?: string[]}} options
 * `flags` are the failures to switch on: "logs-fail" or "probe-fail".
 */
function run({ before = START, after = CLEAN, facts = {}, args = [], flags = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "check-dataset-db-log-"));
  try {
    writeFileSync(join(dir, "docker"), FAKE_DOCKER);
    chmodSync(join(dir, "docker"), 0o755);
    writeFileSync(join(dir, "before"), before);
    writeFileSync(join(dir, "after"), after);
    const lines = Object.entries({ ...FACTS, ...facts }).map(([name, value]) => `${name}=${value}`);
    writeFileSync(join(dir, "facts"), `${lines.join("\n")}\n`);
    for (const flag of flags) writeFileSync(join(dir, flag), "");
    const result = spawnSync("bash", [SCRIPT, ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${dir}${delimiter}${process.env.PATH}`,
        CHECK_DB_LOG_WAIT_SECONDS: "0",
      },
    });
    const read = (name) =>
      existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "";
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      errors: result.stdout.split("\n").filter((line) => line.startsWith("::error::")),
      calls: read("calls").trim().split("\n"),
      probe: read("probe-stdin"),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("check-dataset-db-log.sh", () => {
  test("both errors in the log, no marker and both settings: exit 0", () => {
    const result = run();
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(result.errors, []);
  });

  for (const [what, marker, leak] of [
    [
      "the refused row on a DETAIL line",
      "CANARY-DB-1",
      'db-1  | DETAIL:  Failing row contains (7f3a, CANARY-DB-1, {"answer": "CANARY-DB-1"}).\n',
    ],
    [
      "the invalid JSON on a CONTEXT line",
      "CANARY-DB-2",
      'db-1  | CONTEXT:  JSON data, line 1: {"answer": "CANARY-DB-2", broken...\n',
    ],
  ]) {
    test(`${what}: exit 1, naming ${marker}`, () => {
      const result = run({ after: CLEAN + leak });
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.equal(result.errors.length, 1);
      assert.match(result.errors[0], new RegExp(`contains the protected value ${marker}`));
    });
  }

  test("a log without any error line: exit 1, once per missing error", () => {
    const result = run({ after: START });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.errors.length, 2);
    assert.match(result.errors[0], /no error line for the broken constraint/);
    assert.match(result.errors[1], /no error line for the invalid JSON/);
  });

  test("errors left by an earlier run do not count as new ones", () => {
    const result = run({ before: CLEAN, after: CLEAN });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.errors.length, 2);
  });

  for (const [name, value, wanted] of [
    ["log_error_verbosity", "default", "terse"],
    ["log_parameter_max_length", "-1", "0"],
  ]) {
    test(`${name} is ${value}: exit 1, naming the setting`, () => {
      const result = run({ facts: { [name]: value } });
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.deepEqual(result.errors, [
        `::error::prod: db must run with ${name}=${wanted} (expected ${wanted}, got ${value})`,
      ]);
    });
  }

  for (const name of ["check", "json"]) {
    test(`the ${name} row was accepted: exit 1`, () => {
      const result = run({ facts: { [name]: "accepted" } });
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.equal(result.errors.length, 1);
      assert.match(result.errors[0], /got accepted/);
    });
  }

  test("a compose failure or a probe that does not finish is exit 2, never a pass", () => {
    assert.equal(run({ flags: ["logs-fail"] }).status, 2);
    assert.equal(run({ flags: ["probe-fail"] }).status, 2);
  });

  test("the production file is the default, and other compose options replace it", () => {
    for (const call of run().calls) assert.match(call, /^compose -f docker-compose\.prod\.yml /);
    const { calls } = run({ args: ["-p", "other", "-f", "a.yml", "-f", "b.yml"] });
    for (const call of calls) assert.match(call, /^compose -p other -f a\.yml -f b\.yml /);
  });

  test("the rows are written in the backend container with bound values, not with psql", () => {
    const { calls, probe } = run();
    assert.ok(
      calls.some((call) => / exec -T backend python - CANARY-DB-1 CANARY-DB-2$/.test(call)),
    );
    assert.ok(!calls.some((call) => call.includes("psql")));
    // The markers arrive as arguments, so no SQL text can contain one.
    assert.doesNotMatch(probe, /CANARY-DB/);
    assert.match(probe, /VALUES \(:item, :split, CAST\(:answer AS json\), :now\)/);
  });

  // Without a database: a required column the probe forgets only fails in the compose job.
  for (const [model, file] of [
    ["Dataset", "datasets"],
    ["DatasetVersion", "versions"],
    ["DatasetImportBatch", "import_batches"],
    ["DatasetItem", "items"],
  ]) {
    test(`the probe fills every required column of ${model}`, () => {
      const path = `../../backend/app/modules/dataset/models/${file}.py`;
      const source = readFileSync(new URL(path, import.meta.url), "utf8");
      const [, body] = source.split(`class ${model}(Base):`);
      const required = body
        .split(/^ {4}(?=\w+: Mapped\[)/m)
        .slice(1)
        .filter((column) => !/^\w+: Mapped\[.*\| None\] =/.test(column))
        .filter((column) => !/\bdefault=/.test(column))
        .map((column) => /^\w+/.exec(column)[0]);
      assert.ok(required.length > 0, "no column was found in the model");
      const [, made] = new RegExp(` = ${model}\\(([^]*?)^    session\\.add`, "m").exec(run().probe);
      const missing = required.filter((name) => !new RegExp(`\\b${name}=`).test(made));
      assert.deepEqual(missing, []);
    });
  }
});

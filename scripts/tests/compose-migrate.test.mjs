// The one-off migrate service of both orchestration files (spec container-runtime
// "遷移先於後端完成"). Run: node --test scripts/tests/compose-migrate.test.mjs
//
// The command is run by a real shell with a fake `alembic` and a fake `python`, so what is tested
// is what happens after a migration that fails or succeeds. The compose job of CI runs both real
// tiers; there the step that fills the search texts is only checked to be present here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, test } from "node:test";

import { parse } from "yaml";

const read = (path) =>
  parse(readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"), { merge: true });
const FILES = ["docker-compose.yml", "docker-compose.prod.yml"];
const FILL = "-m app.scripts.fill_search_texts";

/** Runs the service's command with stand-ins that end with these codes; returns what was called. */
function run([program, ...args], codes) {
  const dir = mkdtempSync(join(tmpdir(), "compose-migrate-"));
  try {
    for (const [name, code] of Object.entries(codes)) {
      writeFileSync(
        join(dir, name),
        `#!/bin/sh\necho "${name} $*" >> "$CALLS"\nexit ${String(code)}\n`,
      );
      chmodSync(join(dir, name), 0o755);
    }
    const calls = join(dir, "calls");
    const { status } = spawnSync(program, args, {
      env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}`, CALLS: calls },
    });
    const lines = existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [];
    return { status, lines };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("the migrate service", () => {
  test("is the same command in both tiers", () => {
    const [lite, production] = FILES.map((file) => read(file).services.migrate.command);
    assert.deepEqual(lite, production);
  });

  test("fills the search texts after a successful upgrade and ends like that command", () => {
    const { command } = read(FILES[0]).services.migrate;
    const called = ["alembic upgrade head", `python ${FILL}`];
    assert.deepEqual(run(command, { alembic: 0, python: 0 }), { status: 0, lines: called });
    assert.deepEqual(run(command, { alembic: 0, python: 1 }), { status: 1, lines: called });
  });

  test("fills nothing after a failed upgrade and fails", () => {
    const { command } = read(FILES[0]).services.migrate;
    assert.deepEqual(run(command, { alembic: 3, python: 0 }), {
      status: 3,
      lines: ["alembic upgrade head"],
    });
  });

  test("ends before the backend and the worker start, and never starts again", () => {
    for (const file of FILES) {
      const { services } = read(file);
      for (const name of ["backend", "worker"])
        assert.equal(
          services[name].depends_on.migrate.condition,
          "service_completed_successfully",
          `${file}: ${name}`,
        );
      assert.equal(services.migrate.restart, "no", file);
    }
  });

  test("gets the settings of the database and no others", () => {
    const [lite, production] = FILES.map((file) => read(file).services.migrate.environment);
    assert.deepEqual(Object.keys(lite), ["SQLITE_PATH"]);
    assert.deepEqual(Object.keys(production), ["DATABASE_URL"]);
  });

  test("is checked with a task without search texts in both tiers of the compose job", () => {
    const { steps } = read(".github/workflows/ci.yml").jobs.compose;
    const found = steps.filter(({ run: script = "" }) =>
      script.includes("tests.support.unprepared_task"),
    );
    assert.deepEqual(
      found.map(({ env }) => env?.COMPOSE_FILE),
      [undefined, "docker-compose.prod.yml"],
    );
  });
});

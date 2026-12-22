// The order of the Playwright projects, with and without E2E_WITHOUT_CHROMIUM
// (issue #1165). The matrix projects change the global permission matrix, so in
// an ordinary run they must wait for the chromium project; only the CI part that
// runs them alone on its own database may leave it out.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const E2E_DIR = fileURLToPath(new URL("..", import.meta.url));
const PLAYWRIGHT = fileURLToPath(import.meta.resolve("@playwright/test/cli"));

/** Runs node in e2e/ with E2E_WITHOUT_CHROMIUM set to `value`, or unset. */
function run(args, value) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (name.startsWith("E2E_")) delete env[name];
  if (value !== undefined) env.E2E_WITHOUT_CHROMIUM = value;
  return execFileSync(process.execPath, args, {
    cwd: E2E_DIR,
    env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** The projects `--project=matrix-corrupt` runs, by name. */
function selected(value) {
  const list = run([PLAYWRIGHT, "test", "--list", "--project=matrix-corrupt"], value);
  return new Set([...list.matchAll(/^\s+\[([\w-]+)\] › /gm)].map((match) => match[1]));
}

/** The projects matrix-corrupt waits for, first to last, itself included. */
function chain(value) {
  const print =
    "const { default: config } = await import('./playwright.config.ts');" +
    "console.log(JSON.stringify(config.projects.map((p) => [p.name, p.dependencies ?? []])));";
  const dependencies = new Map(JSON.parse(run(["--input-type=module", "-e", print], value)));
  const order = ["matrix-corrupt"];
  while (dependencies.get(order[0]).length > 0) {
    assert.equal(dependencies.get(order[0]).length, 1, `${order[0]} waits for one project`);
    order.unshift(dependencies.get(order[0])[0]);
  }
  return order;
}

const MATRIX = ["matrix-exclusive", "matrix-ceiling", "matrix-corrupt"];

describe("the matrix projects", () => {
  for (const value of [undefined, "", "false"]) {
    it(`follow the chromium project when E2E_WITHOUT_CHROMIUM is ${JSON.stringify(value)}`, () => {
      assert.deepEqual(chain(value), ["setup", "chromium", ...MATRIX]);
    });
  }

  it("follow the setup project, in the same order, when it is true", () => {
    assert.deepEqual(chain("true"), ["setup", ...MATRIX]);
  });

  it("bring the chromium tests along unless it is true", () => {
    assert.deepEqual(selected(undefined), new Set(["setup", "chromium", ...MATRIX]));
    assert.deepEqual(selected("true"), new Set(["setup", ...MATRIX]));
  });
});

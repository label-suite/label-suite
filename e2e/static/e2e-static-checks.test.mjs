// Static checks over the e2e package (spec e2e-testing; design D7): run by
// `pnpm --filter e2e test:static` before any browser starts.
//
// The samples below build host names and ports from pieces on purpose: this
// file is itself scanned by the "no host or port outside the config" check.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CONFIG_FILE,
  findFixedWaits,
  findFixtureDataFiles,
  findHostsAndPorts,
  findMisplacedSpecs,
  findUncleanedFetchInterceptors,
  listE2eFiles,
  readE2eFiles,
} from "./e2e-static-checks.mjs";

const E2E_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const LOCAL_HOST = ["local", "host"].join("");
const LOOPBACK = ["127", "0", "0", "1"].join(".");
const PORT = [":", "51", "73"].join("");

describe("findHostsAndPorts", () => {
  it("flags a host name, a loopback address and a port outside the config file", () => {
    const found = findHostsAndPorts([
      { path: "a/b.spec.ts", content: `await page.goto("http://${LOCAL_HOST}/x");` },
      { path: "a/c.spec.ts", content: `const api = "http://${LOOPBACK}/api";` },
      { path: "shared/fixtures/index.ts", content: `const origin = "http://example.test${PORT}";` },
    ]);
    assert.deepEqual(
      found.map((hit) => hit.path),
      ["a/b.spec.ts", "a/c.spec.ts", "shared/fixtures/index.ts"],
    );
  });

  it("ignores the config file, the one place allowed to hold defaults", () => {
    const found = findHostsAndPorts([
      { path: CONFIG_FILE, content: `const base = "http://${LOCAL_HOST}${PORT}";` },
    ]);
    assert.deepEqual(found, []);
  });

  it("accepts a relative path", () => {
    assert.deepEqual(
      findHostsAndPorts([{ path: "a/b.spec.ts", content: 'await page.goto("/dev/health");' }]),
      [],
    );
  });
});

describe("findFixedWaits", () => {
  it("flags waitForTimeout, setTimeout and sleep in a spec file", () => {
    const found = findFixedWaits([
      { path: "a/b.spec.ts", content: "await page.waitForTimeout(3000);" },
      { path: "a/c.spec.ts", content: "await new Promise((r) => setTimeout(r, 500));" },
      { path: "a/d.spec.ts", content: "await sleep(1);" },
    ]);
    assert.deepEqual(
      found.map((hit) => hit.path),
      ["a/b.spec.ts", "a/c.spec.ts", "a/d.spec.ts"],
    );
  });

  it("accepts a conditional wait", () => {
    const found = findFixedWaits([
      { path: "a/b.spec.ts", content: "await expect(page.getByText('ok')).toBeVisible();" },
    ]);
    assert.deepEqual(found, []);
  });
});

describe("findFixtureDataFiles", () => {
  it("flags any non-TypeScript file under shared/fixtures/", () => {
    assert.deepEqual(
      findFixtureDataFiles([
        "shared/fixtures/index.ts",
        "shared/fixtures/answers.json",
        "shared/fixtures/rows.csv",
        "shared/fixtures/items.jsonl",
        "shared/fixtures/notes.txt",
      ]),
      [
        "shared/fixtures/answers.json",
        "shared/fixtures/rows.csv",
        "shared/fixtures/items.jsonl",
        "shared/fixtures/notes.txt",
      ],
    );
  });
});

describe("findMisplacedSpecs", () => {
  it("accepts e2e/<module>/<page>.spec.ts only", () => {
    assert.deepEqual(
      findMisplacedSpecs([
        "system-health/dev-health.spec.ts",
        "top-level.spec.ts",
        "account/login/form.spec.ts",
        "shared/fixtures/helper.spec.ts",
        "shared/sample.spec.ts",
      ]),
      [
        "top-level.spec.ts",
        "account/login/form.spec.ts",
        "shared/fixtures/helper.spec.ts",
        "shared/sample.spec.ts",
      ],
    );
  });
});

describe("findUncleanedFetchInterceptors", () => {
  const INTERCEPTOR = [
    'test("a", async ({ page }) => {',
    '  await page.route("**/x", async (route) => {',
    "    const response = await route.fetch();",
    "    await route.fulfill({ response });",
    "  });",
    "});",
  ].join("\n");
  const HOOK = [
    "test.afterEach(async ({ page }) => {",
    '  await page.unrouteAll({ behavior: "wait" });',
    "});",
  ].join("\n");

  it("accepts a file whose file-level afterEach waits for the interceptors", () => {
    assert.deepEqual(
      findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: `${HOOK}\n${INTERCEPTOR}` }]),
      [],
    );
  });

  it("flags a file that fetches in a route handler but has no afterEach", () => {
    const found = findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: INTERCEPTOR }]);
    assert.deepEqual(
      found.map((hit) => hit.path),
      ["a/b.spec.ts"],
    );
  });

  it("flags an unroute written at the end of a test body instead of a hook", () => {
    const body = INTERCEPTOR.replace(
      "  });\n});",
      '  });\n  await page.unrouteAll({ behavior: "wait" });\n});',
    );
    const found = findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: body }]);
    assert.equal(found.length, 1);
  });

  it("flags an afterEach that does not use behavior wait", () => {
    const hook = HOOK.replace('{ behavior: "wait" }', "");
    const found = findUncleanedFetchInterceptors([
      { path: "a/b.spec.ts", content: `${hook}\n${INTERCEPTOR}` },
    ]);
    assert.equal(found.length, 1);
  });

  it("flags a real ignoreErrors behavior but not the word in a comment", () => {
    const real = `${HOOK}\n${INTERCEPTOR}\nawait page.unrouteAll({ behavior: "ignoreErrors" });`;
    assert.equal(
      findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: real }]).length,
      1,
    );
    const comment = `${HOOK}\n// never use ignoreErrors here\n${INTERCEPTOR}`;
    assert.deepEqual(
      findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: comment }]),
      [],
    );
  });

  it("flags a context route that is only cleaned up through the page", () => {
    const content = `${HOOK}\n${INTERCEPTOR.replace("page.route", "context.route")}`;
    assert.equal(findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content }]).length, 1);
    const fixed = content.replace("page.unrouteAll", "context.unrouteAll");
    assert.deepEqual(findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: fixed }]), []);
  });

  it("detects a handler whose parameter has another name", () => {
    const content = INTERCEPTOR.replace("(route)", "(r)").replace("route.fetch", "r.fetch");
    assert.equal(findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content }]).length, 1);
  });

  it("detects a fetching route registered by an imported helper", () => {
    const helper = {
      path: "shared/stubs.ts",
      content: [
        "export async function linked(page: Page) {",
        '  await page.route("**/x", async (route) => {',
        "    await route.fetch();",
        "  });",
        "}",
      ].join("\n"),
    };
    const spec = [
      'import { linked } from "../shared/stubs.ts";',
      'test("a", async ({ page }) => { await linked(page); });',
    ].join("\n");
    assert.equal(
      findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: spec }, helper]).length,
      1,
    );
    assert.deepEqual(
      findUncleanedFetchInterceptors([
        { path: "a/b.spec.ts", content: `${HOOK}\n${spec}` },
        helper,
      ]),
      [],
    );
  });

  it("does not count an unrouteAll that only appears in a comment or a string", () => {
    const content = [
      '// test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: "wait" }); });',
      "const text = \"test.afterEach(() => page.unrouteAll({ behavior: 'wait' }))\";",
      INTERCEPTOR,
    ].join("\n");
    assert.equal(findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content }]).length, 1);
  });

  it("accepts an afterEach scoped to the describe that holds the route", () => {
    const inside = `test.describe("g", () => {\n${HOOK}\n${INTERCEPTOR}\n});`;
    assert.deepEqual(
      findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: inside }]),
      [],
    );
    const elsewhere = `test.describe("g", () => {\n${HOOK}\n});\n${INTERCEPTOR}`;
    assert.equal(
      findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: elsewhere }]).length,
      1,
    );
  });

  it("tracks the exact receiver, not just page or context", () => {
    const other = INTERCEPTOR.replace("page.route", "otherPage.route");
    assert.equal(
      findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: `${HOOK}\n${other}` }])
        .length,
      1,
    );
    const fixed = `${HOOK.replace("page.unrouteAll", "otherPage.unrouteAll")}\n${other}`;
    assert.deepEqual(findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: fixed }]), []);
  });

  it("resolves a const alias of page.context() and requires cleanup through the same context", () => {
    const route = INTERCEPTOR.replace(
      '  await page.route("**/x"',
      '  const ctx = page.context();\n  await ctx.route("**/x"',
    );
    // The separate `context` fixture is a different owner, so it does not clean `ctx`.
    const viaFixture = HOOK.replace("page.unrouteAll", "context.unrouteAll");
    assert.equal(
      findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: `${viaFixture}\n${route}` }])
        .length,
      1,
    );
    const viaPage = HOOK.replace("page.unrouteAll", "page.context().unrouteAll");
    assert.deepEqual(
      findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: `${viaPage}\n${route}` }]),
      [],
    );
    const hookAlias = `test.afterEach(async ({ page }) => {\n  const ctx = page.context();\n  await ctx.unrouteAll({ behavior: "wait" });\n});`;
    assert.deepEqual(
      findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: `${hookAlias}\n${route}` }]),
      [],
    );
  });

  it("keeps two pages created by context.newPage() apart", () => {
    const route = (name) =>
      INTERCEPTOR.replace(
        '  await page.route("**/x"',
        `  const ${name} = await context.newPage();\n  await ${name}.route("**/x"`,
      );
    const two = `${route("firstPage")}\n${route("secondPage")}`;
    const hook = (name) => HOOK.replace("page.unrouteAll", `${name}.unrouteAll`);
    const check = (content) => findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content }]);
    // Each page's own unrouteAll clears only that page's route.
    assert.equal(check(`${hook("secondPage")}\n${two}`).length, 1);
    assert.equal(check(`${hook("firstPage")}\n${two}`).length, 1);
    assert.deepEqual(check(`${hook("firstPage")}\n${hook("secondPage")}\n${two}`), []);
  });

  describe("a helper that registers the route", () => {
    const helper = {
      path: "shared/stubs.ts",
      content: [
        "export async function install(target: Page) {",
        '  await target.route("**/x", async (route) => {',
        "    await route.fetch();",
        "  });",
        "}",
        "export async function installFixture({ page }: { page: Page }) {",
        '  await page.route("**/x", async (route) => {',
        "    await route.fetch();",
        "  });",
        "}",
      ].join("\n"),
    };
    const IMPORT = 'import { install, installFixture } from "../shared/stubs.ts";';

    /** @param {string} content */
    const check = (content) =>
      findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content }, helper]);

    it("takes the owner from the call argument", () => {
      const spec = `${IMPORT}\ntest("a", async ({ page, otherPage }) => { await install(otherPage); });`;
      assert.equal(check(`${HOOK}\n${spec}`).length, 1);
      assert.deepEqual(
        check(`${HOOK.replace("page.unrouteAll", "otherPage.unrouteAll")}\n${spec}`),
        [],
      );
    });

    it("takes the owner from a destructured fixture argument", () => {
      const spec = `${IMPORT}\ntest("a", async ({ page }) => { await installFixture({ page }); });`;
      assert.equal(check(spec).length, 1);
      assert.deepEqual(check(`${HOOK}\n${spec}`), []);
    });

    it("sees a registrar passed to test.beforeEach, test or test.describe", () => {
      for (const host of [
        "test.beforeEach(installFixture);",
        'test("x", installFixture);',
        'test.describe("g", installFixture);',
      ]) {
        const spec = `${IMPORT}\n${host}`;
        assert.equal(check(spec).length, 1, host);
        assert.deepEqual(check(`${HOOK}\n${spec}`), [], host);
      }
    });

    it("sees a local registrar passed as a callback", () => {
      const local = [
        "async function installLocal({ context }) {",
        '  await context.route("**/x", async (r) => { await r.fetch(); });',
        "}",
        "test.beforeAll(installLocal);",
      ].join("\n");
      assert.equal(
        findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: local }]).length,
        1,
      );
      const fixed = `${HOOK.replace("page.unrouteAll", "context.unrouteAll")}\n${local}`;
      assert.deepEqual(
        findUncleanedFetchInterceptors([{ path: "a/b.spec.ts", content: fixed }]),
        [],
      );
    });
  });

  it("ignores a spec that never calls route.fetch", () => {
    assert.deepEqual(
      findUncleanedFetchInterceptors([
        { path: "a/b.spec.ts", content: 'await page.route("**/x", (r) => r.fulfill({}));' },
      ]),
      [],
    );
  });

  it("ignores files that are not specs", () => {
    assert.deepEqual(
      findUncleanedFetchInterceptors([{ path: "shared/helper.ts", content: INTERCEPTOR }]),
      [],
    );
  });
});

describe("the e2e package as it is", () => {
  const files = listE2eFiles(E2E_ROOT);
  const contents = readE2eFiles(E2E_ROOT, files);

  it("has at least one spec, so the checks below are not vacuous", () => {
    assert.ok(files.some((file) => file.endsWith(".spec.ts")));
  });

  it("holds no host or port outside the config file", () => {
    assert.deepEqual(findHostsAndPorts(contents), []);
  });

  it("uses no fixed-time wait in any spec or shared file", () => {
    assert.deepEqual(findFixedWaits(contents), []);
  });

  it("cleans up every route.fetch interceptor in a file-level afterEach", () => {
    assert.deepEqual(findUncleanedFetchInterceptors(contents), []);
  });

  it("keeps only TypeScript files under shared/fixtures/", () => {
    assert.deepEqual(findFixtureDataFiles(files), []);
  });

  it("places every spec at e2e/<module>/<page>.spec.ts", () => {
    assert.deepEqual(findMisplacedSpecs(files), []);
  });
});

/**
 * Resolves the Playwright config in a fresh Node process, so each call reads
 * its own environment (the config reads it once, at import time).
 *
 * @param {Record<string, string>} env Variables to set on top of the current environment.
 * @param {string[]} unset Variables to remove from the current environment.
 * @returns {{ webServer?: { name: string, env?: Record<string, string> }[] }}
 */
function resolveConfig(env, unset = []) {
  const childEnv = { ...process.env, ...env };
  for (const name of unset) {
    delete childEnv[name];
  }
  const script =
    'const m = await import("./playwright.config.ts"); console.log(JSON.stringify(m.default));';
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: E2E_ROOT,
    env: childEnv,
    encoding: "utf8",
  });
  return JSON.parse(out);
}

describe("the background-work setting in the resolved config", () => {
  const backendEnv = (/** @type {ReturnType<typeof resolveConfig>} */ config) =>
    config.webServer?.find((server) => server.name === "backend")?.env;

  it("starts the backend with eager background work", () => {
    const config = resolveConfig({}, ["E2E_TARGET", "CELERY_TASK_ALWAYS_EAGER"]);
    assert.equal(backendEnv(config)?.CELERY_TASK_ALWAYS_EAGER, "true");
  });

  it("does not let the surrounding environment override it", () => {
    const config = resolveConfig({ CELERY_TASK_ALWAYS_EAGER: "false" }, ["E2E_TARGET"]);
    assert.equal(backendEnv(config)?.CELERY_TASK_ALWAYS_EAGER, "true");
  });

  it("starts no server, so passes no eager value, when targeting compose", () => {
    const config = resolveConfig({
      E2E_TARGET: "compose",
      E2E_BASE_URL: "http://example.test",
    });
    assert.equal(config.webServer, undefined);
    assert.ok(!JSON.stringify(config).includes("CELERY_TASK_ALWAYS_EAGER"));
  });
});

describe("the IAA stand-in setting in the resolved config", () => {
  const backendEnv = (/** @type {ReturnType<typeof resolveConfig>} */ config) =>
    config.webServer?.find((server) => server.name === "backend")?.env;

  it("starts the backend with the stand-in on", () => {
    const config = resolveConfig({}, ["E2E_TARGET", "IAA_STAND_IN_ENABLED"]);
    assert.equal(backendEnv(config)?.IAA_STAND_IN_ENABLED, "true");
  });

  it("does not let the surrounding environment override it", () => {
    const config = resolveConfig({ IAA_STAND_IN_ENABLED: "false" }, ["E2E_TARGET"]);
    assert.equal(backendEnv(config)?.IAA_STAND_IN_ENABLED, "true");
  });

  it("starts no server, so passes no stand-in value, when targeting compose", () => {
    const config = resolveConfig({
      E2E_TARGET: "compose",
      E2E_BASE_URL: "http://example.test",
    });
    assert.equal(config.webServer, undefined);
    assert.ok(!JSON.stringify(config).includes("IAA_STAND_IN_ENABLED"));
  });
});

describe("the dataset stand-in setting in the resolved config", () => {
  const backendEnv = (/** @type {ReturnType<typeof resolveConfig>} */ config) =>
    config.webServer?.find((server) => server.name === "backend")?.env;

  it("e2e 自起的後端打開資料集替身: on, whatever the surrounding environment says", () => {
    const unset = resolveConfig({}, ["E2E_TARGET", "DATASET_SOURCE_STAND_IN_ENABLED"]);
    assert.equal(backendEnv(unset)?.DATASET_SOURCE_STAND_IN_ENABLED, "true");
    const off = resolveConfig({ DATASET_SOURCE_STAND_IN_ENABLED: "false" }, ["E2E_TARGET"]);
    assert.equal(backendEnv(off)?.DATASET_SOURCE_STAND_IN_ENABLED, "true");
  });

  it("對準容器入口時不帶資料集替身的設定", () => {
    const config = resolveConfig({
      E2E_TARGET: "compose",
      E2E_BASE_URL: "http://example.test",
    });
    assert.equal(config.webServer, undefined);
    assert.ok(!JSON.stringify(config).includes("DATASET_SOURCE_STAND_IN_ENABLED"));
  });
});

describe("the Redis setting in the resolved config", () => {
  // Built from pieces: this file is scanned for hosts and ports outside the config.
  const CLOSED_PORT_REDIS = `redis://${LOOPBACK}${[":", "1"].join("")}`;
  const backendEnv = (/** @type {ReturnType<typeof resolveConfig>} */ config) =>
    config.webServer?.find((server) => server.name === "backend")?.env;

  it("starts the backend with a closed-port Redis address", () => {
    const config = resolveConfig({}, ["E2E_TARGET", "REDIS_URL"]);
    assert.equal(backendEnv(config)?.REDIS_URL, CLOSED_PORT_REDIS);
  });

  it("does not let the surrounding environment or the root .env override it", () => {
    const elsewhere = `redis://redis.example.test${[":", "6379"].join("")}`;
    const config = resolveConfig({ REDIS_URL: elsewhere }, ["E2E_TARGET"]);
    assert.equal(backendEnv(config)?.REDIS_URL, CLOSED_PORT_REDIS);
  });

  it("starts no server, so passes no Redis address, when targeting compose", () => {
    const config = resolveConfig({
      E2E_TARGET: "compose",
      E2E_BASE_URL: "http://example.test",
    });
    assert.equal(config.webServer, undefined);
    assert.ok(!JSON.stringify(config).includes("REDIS_URL"));
  });
});

describe("the mail and Google settings in the resolved config", () => {
  /** @param {ReturnType<typeof resolveConfig>} config */
  const server = (config, /** @type {string} */ name) =>
    config.webServer?.find((entry) => entry.name === name);
  const SETTINGS = [
    "RESEND_API_KEY",
    "MAIL_FROM",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_REDIRECT_URI",
  ];

  it("starts the backend with a mail service, Google and the mail stub's address", () => {
    const config = resolveConfig({}, ["E2E_TARGET", "E2E_BASE_URL", ...SETTINGS]);
    const env = server(config, "backend")?.env ?? {};
    for (const name of SETTINGS) {
      assert.ok((env[name] ?? "") !== "", `${name} is set`);
    }
    const stub = server(config, "mail-stub");
    assert.ok(stub, "a mail stub server is started");
    const stubOrigin = new URL(/** @type {string} */ (stub.url)).origin;
    assert.equal(env.RESEND_API_BASE_URL, stubOrigin);
    assert.equal(config.use?.mailStubUrl, stubOrigin);
    assert.equal(env.PUBLIC_BASE_URL, config.use?.baseURL);
  });

  it("derives PUBLIC_BASE_URL from E2E_BASE_URL, not from the surrounding environment", () => {
    const origin = `http://example.test${[":", "61", "73"].join("")}`;
    const config = resolveConfig(
      {
        E2E_BASE_URL: `${origin}/`,
        PUBLIC_BASE_URL: "http://elsewhere.test",
        RESEND_API_BASE_URL: "http://elsewhere.test",
      },
      ["E2E_TARGET"],
    );
    const env = server(config, "backend")?.env ?? {};
    assert.equal(env.PUBLIC_BASE_URL, origin);
    assert.equal(env.RESEND_API_BASE_URL, config.use?.mailStubUrl);
  });

  it("starts no mail stub and passes none of these settings when targeting compose", () => {
    const config = resolveConfig({ E2E_TARGET: "compose", E2E_BASE_URL: "http://example.test" });
    const text = JSON.stringify(config);
    assert.equal(config.webServer, undefined);
    for (const name of ["RESEND_API_BASE_URL", "mailStubUrl", "PUBLIC_BASE_URL", ...SETTINGS]) {
      assert.ok(!text.includes(name), `${name} is absent`);
    }
  });

  it("keeps the mail stub under shared/mail-stub/, covered by the host and port check", () => {
    const files = listE2eFiles(E2E_ROOT);
    const stubFiles = files.filter((file) => file.startsWith("shared/mail-stub/"));
    assert.ok(stubFiles.length > 0);
    assert.deepEqual(findHostsAndPorts(readE2eFiles(E2E_ROOT, stubFiles)), []);
  });
});

describe("the one-time link commands of shared/account_db.py (reset-password design D14)", () => {
  const source = readE2eFiles(E2E_ROOT, ["shared/account_db.py"])[0]?.content ?? "";

  /** The body of the Python function `name`, up to the next top-level definition. */
  const functionBody = (/** @type {string} */ name) => {
    const start = source.indexOf(`async def ${name}(`);
    assert.ok(start >= 0, `${name} exists`);
    const rest = source.slice(start + 1);
    const next = rest.search(/\n(?:async def |def |if __name__)/);
    return next < 0 ? rest : rest.slice(0, next);
  };

  it("registers the invite and expire-link commands", () => {
    assert.match(source, /add_parser\(\s*"invite"/);
    assert.match(source, /add_parser\(\s*"expire-link"/);
    assert.match(source, /"--purpose", choices=sorted\(_LIFETIMES\)/);
    assert.match(source, /_LIFETIMES = \{"reset": [^}]+, "invite": [^}]+\}/);
  });

  it("prints only the Email and the raw link value, never a cookie", () => {
    for (const name of ["_invite", "_expire_link"]) {
      const body = functionBody(name);
      assert.match(body, /return \{"email": user\.email, "token": raw\}/, `${name} answers`);
      assert.doesNotMatch(body, /cookie|AccountSession|encode_access|set_cookie/i, name);
    }
    assert.doesNotMatch(source, /set_cookie|access_cookie|refresh_cookie/i);
  });

  it("inserts a new expired row and never updates expires_at on an existing one", () => {
    const body = functionBody("_expire_link");
    assert.match(body, /_new_link_holder\(/, "a new account each time");
    assert.match(body, /db\.add\(/, "a new row");
    assert.doesNotMatch(body, /update\(/);
    assert.doesNotMatch(source, /update\(AccountPasswordToken/);
    assert.doesNotMatch(source, /\.expires_at\s*=/);
  });
});

describe("the commands of shared/task_db.py write only this run's database (task-lifecycle)", () => {
  const HELPER = path.join(E2E_ROOT, "shared", "task_db.py");
  const REPO_ROOT = path.resolve(E2E_ROOT, "..");
  const RUN_FILE = path.join(E2E_ROOT, "test-results", "static-check", "never-created.db");
  const SOME_TASK = "00000000-0000-4000-8000-000000000000";
  const REFUSED = /^task_db\.py writes only/m;

  /**
   * Runs one command with a Python that has none of the backend's packages, so an answer
   * other than an import error shows that the check comes before any database code.
   *
   * @param {string[]} args
   * @param {Record<string, string>} env
   */
  function run(args, env) {
    const childEnv = { ...process.env, ...env };
    for (const name of ["DATABASE_URL", "SQLITE_PATH"]) {
      if (!(name in env)) delete childEnv[name];
    }
    return spawnSync("python3", ["-I", HELPER, ...args], { env: childEnv, encoding: "utf8" });
  }

  it("指到別的資料庫時拒絕: DATABASE_URL is set", () => {
    const answer = run(["submit-work", "--task", SOME_TASK, "--count", "1"], {
      DATABASE_URL: "postgresql://made-up@db.example.test/label_suite",
      SQLITE_PATH: RUN_FILE,
    });
    assert.notEqual(answer.status, 0);
    assert.match(answer.stderr, REFUSED);
    assert.match(answer.stderr, /DATABASE_URL/);
    assert.equal(existsSync(RUN_FILE), false);
  });

  it("指到別的資料庫時拒絕: the SQLite file is elsewhere, or none is named", () => {
    const elsewhere = mkdtempSync(path.join(tmpdir(), "task-db-"));
    try {
      const file = path.join(elsewhere, "label_suite.db");
      writeFileSync(file, "made-up content");
      const outside = path.join(E2E_ROOT, "test-results", "..", "outside.db");
      for (const env of [{ SQLITE_PATH: file }, { SQLITE_PATH: outside }, {}]) {
        const answer = run(["exclude-work", "--task", SOME_TASK], env);
        assert.notEqual(answer.status, 0);
        assert.match(answer.stderr, REFUSED);
      }
      assert.equal(readFileSync(file, "utf8"), "made-up content");
      assert.deepEqual(readdirSync(elsewhere), ["label_suite.db"]);
      assert.equal(existsSync(outside), false);
    } finally {
      rmSync(elsewhere, { recursive: true });
    }
  });

  it("lets a file under test-results/ through, so the refusals above are not vacuous", () => {
    const answer = run(["exclude-work", "--task", SOME_TASK], { SQLITE_PATH: RUN_FILE });
    assert.doesNotMatch(answer.stderr, REFUSED);
  });

  it("產品程式沒有準備資料的指令: neither backend/app nor the API description names one", () => {
    const command = /task_db|finish[-_]round|submit[-_]work|exclude[-_]work/i;
    const appRoot = path.join(REPO_ROOT, "backend", "app");
    const sources = readdirSync(appRoot, { recursive: true, encoding: "utf8" }).filter((file) =>
      file.endsWith(".py"),
    );
    assert.ok(sources.length > 0);
    assert.deepEqual(
      sources.filter((file) => command.test(readFileSync(path.join(appRoot, file), "utf8"))),
      [],
    );
    const description = readFileSync(path.join(REPO_ROOT, "backend", "openapi.json"), "utf8");
    assert.doesNotMatch(description, command);
    const paths = Object.keys(JSON.parse(description).paths);
    assert.ok(paths.length > 0);
    assert.deepEqual(
      paths.filter((each) => /\/(e2e|test|testing|fixtures?|stand-in)(\/|-|$)/.test(each)),
      [],
    );
  });
});

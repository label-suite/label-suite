/**
 * The only place that reads E2E_BASE_URL, E2E_API_URL, E2E_TARGET and
 * E2E_WITHOUT_CHROMIUM and holds their local defaults (testing-agent-rules T8;
 * system-design D8, D8a; #568 system-design D5). Only shared/run-paths.ts reads
 * E2E_TARGET too, to give a step replay a directory of its own.
 *
 * Three ways to run:
 *
 * - Default (E2E_TARGET unset or any other value): Playwright starts the
 *   backend and the Vite dev server itself and runs every spec except
 *   public-entry/**, which only holds on a build served through nginx.
 * - E2E_TARGET=compose: targets an already running public entry point, such as
 *   `E2E_TARGET=compose E2E_BASE_URL=http://localhost:8080 pnpm --filter e2e test`
 *   against either Compose tier. No web server is started, E2E_API_URL is not
 *   read, only public-entry/**\/*.spec.ts runs, and E2E_BASE_URL is required:
 *   unset or empty fails here instead of falling back to the dev server.
 * - E2E_TARGET=replay: records the step replay of one issue
 *   (replay/issues/<issue>.replay.ts, #1549). `pnpm replay <issue>` sets it. The
 *   servers are the default mode's, on ports and a database of their own, and a
 *   server that already answers there is refused, never used. No other mode
 *   collects a *.replay.ts file.
 *
 * In the default mode:
 *
 * - The browser context is fixed to zh-TW: `locale` sets both
 *   `navigator.language` and the Accept-Language header (D8a point 1).
 * - Specs navigate with relative paths against `baseURL` (D8a point 2).
 * - The backend's allowed origin is derived from E2E_BASE_URL and the
 *   frontend's API base URL from E2E_API_URL, both passed explicitly through
 *   `webServer.env`; the root `.env` is never read (D8a point 3).
 * - The backend runs background work in its own process
 *   (CELERY_TASK_ALWAYS_EAGER=true), so no Redis or worker is needed (REDIS_URL
 *   points at a closed port so no counter reaches a real Redis); compose
 *   mode starts no backend and passes no such value (email-celery-worker D12).
 *   The three web servers are described in shared/app-servers.ts, which the QA
 *   environment (scripts/qa/) starts too, on addresses of its own.
 * - The backend computes trial-round IAA with the real measures
 *   (IAA_STAND_IN_ENABLED=false, whatever the surrounding environment says), from
 *   the answers the journeys really submitted; compose mode passes no such value
 *   (annotation-arbitration clarification Q11).
 * - A task gets its dataset through the real import, with the create request
 *   that carries it; the backend has no dataset stand-in to switch on.
 * - The backend runs on a SQLite file under the Playwright output directory,
 *   which Playwright clears before it starts the web servers, so every run
 *   migrates a fresh database.
 * - A `setup` project runs first and creates the Seeder admin with the
 *   initialisation command; the chromium project depends on it (login-auth-guard
 *   design D11). In compose mode the avatar journey signs in with a disposable
 *   member provisioned in the running tier and supplied through the environment.
 * - Three groups of journeys change the matrix in a way another journey would
 *   notice, so each runs in its own project, chained after the chromium
 *   project in this order (task-list design decision 13; role-ceiling-fixed-cells
 *   design decision 7): task-management/task-list-matrix.spec.ts,
 *   task-new-matrix.spec.ts, task-detail-access.spec.ts and
 *   task-settings-access.spec.ts close the task list's viewing cell, the
 *   create cell, the task detail cells and the settings edit cell for a whole
 *   role, and task-settings-sections-access.spec.ts and
 *   task-members-access.spec.ts the settings edit and member management cells,
 *   one spec at a time (matrix-exclusive; task-detail-overview design D11;
 *   task-settings-edit design D16; task-members-settings design D19);
 *   admin/role-settings-ceiling-save.spec.ts saves the whole matrix, which
 *   would hand a version conflict to any save running beside it
 *   (matrix-ceiling); admin/role-settings-stored-ceiling.spec.ts writes a
 *   task cell outside the PRD ceiling on, so the stored matrix is refused
 *   whole until it puts the cell back, and it runs last (matrix-corrupt).
 * - E2E_WITHOUT_CHROMIUM=true lets those three groups follow the setup project
 *   instead of the chromium project, in the same order. Only CI sets it, for
 *   the part that runs them alone on a database of its own while other parts
 *   run the chromium project (ci.yml, e2e-parts).
 * - The backend has a mail service and Google sign-in configured, with
 *   placeholder credentials, so the sign-in page shows both entrances
 *   (self-register design D14). Its mail goes to a third web server, the mail
 *   stub under shared/mail-stub/, through RESEND_API_BASE_URL; the stub's
 *   address is decided only here and reaches the journeys through the
 *   `mailStubUrl` option. No journey reaches the real mail provider or Google.
 *   Compose mode starts no stub and passes none of these values: the backend
 *   accepts RESEND_API_BASE_URL only outside production, so compose files
 *   never carry it.
 */
import path from "node:path";

import { defineConfig, devices, type PlaywrightTestConfig } from "@playwright/test";

import { appServers, type AppServerOptions } from "./shared/app-servers.ts";
import type { MailStubOptions } from "./shared/fixtures/index.ts";
import { OUTPUT_DIR, SQLITE_PATH } from "./shared/run-paths.ts";

const DEFAULT_BASE_URL = "http://localhost:5173";
const DEFAULT_API_URL = "http://localhost:8000";
/** The mail stub's address in the default run; not configurable, used nowhere else. */
const MAIL_STUB_URL = new URL("http://127.0.0.1:4319");
/** Where a step replay runs: not the development servers, the journeys or QA. */
const REPLAY_BASE_URL = new URL("http://localhost:5273");
const REPLAY_API_URL = new URL("http://localhost:8273");
const REPLAY_MAIL_STUB_URL = new URL("http://127.0.0.1:4273");

/**
 * The value of every credential the backend needs only to count as configured:
 * no journey reaches the mail provider or Google with it.
 */
const PLACEHOLDER = "e2e-placeholder";

const isCI = Boolean(process.env.CI);

/** What the default run never collects as specs. */
const DEV_IGNORE = ["shared/**", "node_modules/**", "public-entry/**"];

/**
 * The specs whose journeys close permission cells for a whole system or task
 * role. They run one at a time (the project's `workers: 1`): each closes cells
 * the other's journeys need open. task-detail-access.spec.ts also stores the
 * annotator's task detail cell on for a moment, which refuses the whole stored
 * matrix to role settings until it is put back.
 */
const MATRIX_EXCLUSIVE = [
  "task-management/task-list-matrix.spec.ts",
  "task-management/task-new-matrix.spec.ts",
  "task-management/task-detail-access.spec.ts",
  "task-management/task-settings-access.spec.ts",
  "task-management/task-settings-sections-access.spec.ts",
  "task-management/task-members-access.spec.ts",
];
/** The spec whose journeys save the whole matrix around the PRD ceiling. */
const MATRIX_CEILING = ["admin/role-settings-ceiling-save.spec.ts"];
/** The spec whose journey stores a task cell outside the ceiling on: the matrix is refused meanwhile. */
const MATRIX_CORRUPT = ["admin/role-settings-stored-ceiling.spec.ts"];

/**
 * Reads an http(s) URL from the environment, falling back when unset or empty.
 *
 * @param name The environment variable to read.
 * @param fallback The local default; when omitted the variable is required.
 * @returns The parsed URL.
 * @throws Error naming the variable when it is required but unset or empty, or
 *   when the value is not an http(s) URL.
 */
function readUrl(name: string, fallback?: string): URL {
  const raw = process.env[name];
  let value: string;
  if (raw !== undefined && raw !== "") {
    value = raw;
  } else if (fallback !== undefined) {
    value = fallback;
  } else {
    throw new Error(
      `${name} must be set to the public entry point (for example the Compose tier's URL) when E2E_TARGET=compose.`,
    );
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute http:// or https:// URL.`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${name} must be an absolute http:// or https:// URL.`);
  }
  return url;
}

/** Whether the matrix projects run without the chromium project before them (one CI part). */
const withoutChromium = process.env.E2E_WITHOUT_CHROMIUM === "true";

/** Settings shared by every way to run. */
const shared = {
  testDir: ".",
  outputDir: OUTPUT_DIR,
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
} satisfies PlaywrightTestConfig<MailStubOptions>;

/** The config type, carrying this project's own `use` option. */
type Config = PlaywrightTestConfig<MailStubOptions>;

/** The browser options shared by every way to run, for a given base URL. */
function useFor(baseUrl: URL): Config["use"] {
  return {
    baseURL: baseUrl.origin,
    locale: "zh-TW",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  };
}

/**
 * E2E_TARGET=compose: the public entry point is already up, so nothing is
 * started and only the journeys that need nginx in front run.
 */
function composeConfig(): Config {
  const baseUrl = readUrl("E2E_BASE_URL");
  return {
    ...shared,
    testMatch: "public-entry/**/*.spec.ts",
    testIgnore: ["shared/**", "node_modules/**"],
    use: useFor(baseUrl),
  };
}

/** The three web servers; `reuse` lets a server that already answers stand in for one. */
function webServers(
  where: Pick<AppServerOptions, "baseUrl" | "apiUrl" | "mailStubUrl" | "uploadRoot">,
  reuse: boolean,
) {
  return appServers({
    ...where,
    // A closed port: without it the backend falls back to this machine's real
    // Redis, and reuseExistingServer makes that certain locally. It sends the
    // login lockout, current-password and email-change counters down their
    // fail-open path.
    redisUrl: "redis://127.0.0.1:1",
    sqlitePath: SQLITE_PATH,
    // A journey that needs a certain result stores it with `setRoundIaa`.
    iaaStandIn: false,
    placeholder: PLACEHOLDER,
    googleSignIn: true,
  }).map((server) => ({
    ...server,
    reuseExistingServer: reuse,
    timeout: server.name === "mail-stub" ? 30_000 : 120_000,
    gracefulShutdown: { signal: "SIGTERM" as const, timeout: 5_000 },
  }));
}

/** The default: start the backend and the Vite dev server, skip public-entry/. */
function devServerConfig(): Config {
  const baseUrl = readUrl("E2E_BASE_URL", DEFAULT_BASE_URL);
  const apiUrl = readUrl("E2E_API_URL", DEFAULT_API_URL);
  return {
    ...shared,
    testMatch: "**/*.spec.ts",
    testIgnore: DEV_IGNORE,
    use: { ...useFor(baseUrl), mailStubUrl: MAIL_STUB_URL.origin },
    projects: [
      { name: "setup", testMatch: "**/*.setup.ts" },
      {
        name: "chromium",
        use: { ...devices["Desktop Chrome"] },
        dependencies: ["setup"],
        // A project's testIgnore replaces the config's, so it repeats it.
        testIgnore: [...DEV_IGNORE, ...MATRIX_EXCLUSIVE, ...MATRIX_CEILING, ...MATRIX_CORRUPT],
      },
      // Journeys that close a permission cell every other journey relies on run
      // only after the chromium project has finished, so no journey sees the
      // matrix while it is narrowed (task-list design decision 13).
      {
        name: "matrix-exclusive",
        testMatch: MATRIX_EXCLUSIVE,
        workers: 1,
        testIgnore: [...DEV_IGNORE, ...MATRIX_CEILING, ...MATRIX_CORRUPT],
        use: { ...devices["Desktop Chrome"] },
        dependencies: [withoutChromium ? "setup" : "chromium"],
      },
      // Journeys that save the whole matrix: not beside matrix-exclusive, whose
      // saves would move the version under them (role-ceiling-fixed-cells
      // design decision 7).
      {
        name: "matrix-ceiling",
        testMatch: MATRIX_CEILING,
        testIgnore: [...DEV_IGNORE, ...MATRIX_CORRUPT],
        use: { ...devices["Desktop Chrome"] },
        dependencies: ["matrix-exclusive"],
      },
      // The journey that leaves the stored matrix refused until it puts the
      // cell back: anything that opens role settings or saves the matrix beside
      // it would meet that error, so it runs alone and last.
      {
        name: "matrix-corrupt",
        testMatch: MATRIX_CORRUPT,
        testIgnore: DEV_IGNORE,
        use: { ...devices["Desktop Chrome"] },
        dependencies: ["matrix-ceiling"],
      },
    ],
    webServer: webServers({ baseUrl, apiUrl, mailStubUrl: MAIL_STUB_URL }, !isCI),
  };
}

/**
 * Refuses variables of the caller's shell that would take a recording to
 * somebody else's service. DATABASE_URL wins over SQLITE_PATH, and the
 * migrations run before the backend refuses it. The backend reads names in any
 * case, so `redis_url` could win over the REDIS_URL given here. Only names are
 * printed: a value may hold a password.
 *
 * @param given What the backend is started with.
 */
function refuseInherited(given: Readonly<Record<string, string>>): void {
  const names = Object.keys(process.env).filter((name) => {
    const upper = name.toUpperCase();
    return upper === "DATABASE_URL" || (name !== upper && upper in given);
  });
  if (names.length > 0)
    throw new Error(`Unset ${names.join(", ")}: a step replay uses only its own services.`);
}

/** E2E_TARGET=replay: record the steps of one issue, for pnpm replay. */
function replayConfig(): Config {
  const servers = webServers(
    {
      baseUrl: REPLAY_BASE_URL,
      apiUrl: REPLAY_API_URL,
      mailStubUrl: REPLAY_MAIL_STUB_URL,
      uploadRoot: path.join(OUTPUT_DIR, "uploads"),
    },
    false,
  );
  for (const { env } of servers) refuseInherited(env);
  return {
    ...shared,
    reporter: [["list"]],
    retries: 0,
    timeout: 300_000,
    use: {
      ...useFor(REPLAY_BASE_URL),
      mailStubUrl: REPLAY_MAIL_STUB_URL.origin,
      trace: "off",
    },
    projects: [
      { name: "setup", testMatch: "**/*.setup.ts" },
      {
        name: "replay",
        testMatch: "replay/issues/*.replay.ts",
        // Sharp enough to read when the page is zoomed in.
        use: { ...devices["Desktop Chrome"], deviceScaleFactor: 1.5 },
        dependencies: ["setup"],
      },
    ],
    // Mail goes to the stub itself, never through a proxy of the caller's shell.
    webServer: servers.map((server) => ({
      ...server,
      env: { ...server.env, NO_PROXY: "*", no_proxy: "*" },
    })),
  };
}

/** The config of the way to run that E2E_TARGET names. */
function configOf(target: string | undefined): Config {
  if (target === "compose") return composeConfig();
  return target === "replay" ? replayConfig() : devServerConfig();
}

// Built before defineConfig, so a missing E2E_BASE_URL in compose mode fails
// before any test is collected or any server is started.
const config = configOf(process.env.E2E_TARGET);

export default defineConfig<MailStubOptions>(config);

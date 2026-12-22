#!/usr/bin/env node
// seed.mjs — `pnpm run sample-tasks`: creates the 16 sample tasks through the real New Task page (#1104).
//
// 1. Transforms docs/product/task-configs/ and example-data/ (transform.mjs) and writes the results,
//    with a manifest, to the gitignored scripts/sample-tasks/out/. The snapshots are never changed.
// 2. Checks every positioned span of the transformed data against its record's text, and every
//    configuration with the backend's check_first_step and validate_task_config (validate_configs.py).
// 3. Signs in and, for each sample, walks New Task with Playwright: upload the dataset, set the
//    column roles, upload the configuration, check the preview, the startup settings, the guideline,
//    then 建立任務. A sample whose task name already exists is skipped; nothing is ever deleted.
//
// Only a local stack is accepted. local-guard.mjs keeps the browser on loopback hosts from before
// the first page loads: anything else, including a redirect or an API on another host, is refused
// before credentials are typed or sent. The credentials come from SAMPLE_TASKS_EMAIL and
// SAMPLE_TASKS_PASSWORD.
//
// Hard Rule 6: the example data carries answers. Creating a task sends only the record count and
// the column roles (#762 clarification Q1), and no answer column is given the output role, but the
// data must still never become a test set. Playwright is resolved from the e2e workspace, so this
// script adds no dependency.
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

import {
  GuardError,
  assertLocalUrl,
  assertStillLocal,
  guardContext,
  guardedLaunchOptions,
  startRefusingProxy,
} from "./local-guard.mjs";
import { ROOT, buildSampleTasks, checkPositions } from "./transform.mjs";

export const OUT_DIR = join(ROOT, "scripts/sample-tasks/out");
const DEFAULT_BASE_URL = "http://localhost:5173";
const NEW_PATH = "/task-management/task-new";
const SIGN_IN_PATH = "/account/login";
const STEP_TIMEOUT_MS = 30_000;
const GUIDELINE = "範例測試任務，由 scripts/sample-tasks 建立；資料帶標準答案，不可當成測試集。";

/** Every column of `records`, in first-seen order. */
export function columnsOf(records) {
  const columns = [];
  for (const record of records) {
    for (const key of Object.keys(record)) if (!columns.includes(key)) columns.push(key);
  }
  return columns;
}

/**
 * Writes each sample's configuration and data, and manifest.json, to `outDir`, replacing it.
 *
 * @param {ReturnType<typeof buildSampleTasks>} samples
 * @param {string} outDir
 */
export function writeOutput(samples, outDir = OUT_DIR) {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const manifest = samples.map((sample) => {
    const config = `${sample.name}.config.json`;
    const data = `${sample.name}.data.json`;
    writeFileSync(join(outDir, config), `${JSON.stringify(sample.config, null, 2)}\n`);
    writeFileSync(join(outDir, data), `${JSON.stringify(sample.records, null, 2)}\n`);
    return {
      name: sample.name,
      taskName: sample.taskName,
      config,
      data,
      categories: sample.selection.categories.map((category) => category.key),
      inputType: sample.selection.inputType.key,
      outputTypes: sample.config.outputs.map((output) => output.type),
      roles: sample.roles,
    };
  });
  writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Runs validate_configs.py over `outDir` in the backend project; returns its exit code. */
function validateConfigs(outDir) {
  const result = spawnSync(
    "uv",
    [
      "run",
      "--directory",
      join(ROOT, "backend"),
      "python",
      join(ROOT, "scripts/sample-tasks/validate_configs.py"),
      outDir,
    ],
    { stdio: "inherit" },
  );
  return result.status ?? 1;
}

/** Playwright's chromium, resolved from the e2e workspace. */
export async function loadChromium() {
  const require = createRequire(join(ROOT, "e2e/package.json"));
  const playwright = await import(pathToFileURL(require.resolve("@playwright/test")).href);
  // @playwright/test is CommonJS: its exports arrive on the default export.
  return playwright.chromium ?? playwright.default.chromium;
}

/** One run's browser session: the page origin, the refused targets and the step timeout. */
export class Session {
  constructor(base, refused, timeoutMs) {
    this.origin = base.origin;
    this.base = base;
    this.refused = refused;
    this.timeoutMs = timeoutMs;
  }

  /** Opens `path` on the base origin and checks the page stayed there. */
  async open(page, path) {
    try {
      await page.goto(new URL(path, this.base).href);
    } catch (error) {
      assertStillLocal(page, this.origin, this.refused);
      throw error;
    }
    assertStillLocal(page, this.origin, this.refused);
  }

  /** Waits until the page is at `pathname`, stopping at once if a request was refused. */
  async reach(page, pathname) {
    const deadline = Date.now() + this.timeoutMs;
    for (;;) {
      if (this.refused.length > 0 || new URL(page.url()).pathname === pathname) break;
      if (Date.now() > deadline) throw new Error(`the page did not reach ${pathname}`);
      await page.waitForTimeout(100);
    }
    await page.waitForLoadState("load");
    assertStillLocal(page, this.origin, this.refused);
  }
}

/** Signs in and returns the API origin the page talks to. */
export async function signIn(session, page, credentials) {
  let apiOrigin = null;
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (apiOrigin === null && url.pathname.startsWith("/api/")) apiOrigin = url.origin;
  });
  await session.open(page, SIGN_IN_PATH);
  // Whatever the sign-in page calls while it loads has to stay local before anything is typed.
  await page.waitForLoadState("networkidle");
  assertStillLocal(page, session.origin, session.refused);
  await page.getByLabel("電子郵件").fill(credentials.email);
  await page.getByLabel("密碼", { exact: true }).fill(credentials.password);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await session.reach(page, "/dashboard/dashboard");
  if (apiOrigin === null) throw new Error("the page sent no API request while signing in");
  assertLocalUrl(apiOrigin, "the API the page calls");
  return apiOrigin;
}

/** True when a task named exactly `name` is listed for the signed-in account. */
async function taskExists(page, apiOrigin, name) {
  const found = await page.evaluate(
    async ({ origin, keyword }) => {
      const url = new URL("/api/v1/tasks", origin);
      url.searchParams.set("keyword", keyword);
      url.searchParams.set("limit", "100");
      const response = await fetch(url, { credentials: "include" });
      if (!response.ok) return { error: response.status };
      const body = await response.json();
      return { names: (body.data?.items ?? []).map((item) => item.name) };
    },
    { origin: apiOrigin, keyword: name },
  );
  if ("error" in found) throw new Error(`listing tasks failed with HTTP ${String(found.error)}`);
  return found.names.includes(name);
}

/** Walks New Task for one sample, from a blank step one to the created task's detail page. */
async function createTask(session, page, sample) {
  const timeout = session.timeoutMs;
  const onStep = (title) =>
    page.getByRole("heading", { level: 2, name: title }).waitFor({ timeout });
  const press = async (name) => {
    const button = page.getByRole("button", { name, exact: true });
    await button.and(page.locator(":enabled")).waitFor({ timeout });
    await button.click();
  };

  await session.open(page, NEW_PATH);
  const name = page.getByRole("textbox", { name: "任務名稱" });
  await name.waitFor({ timeout });

  // Step one: name, dataset, column roles, categories, output types, input type.
  await name.fill(sample.taskName);
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: `${sample.name}.json`,
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(sample.records, null, 2)),
    });
  await page
    .getByTestId("dataset-file-row")
    .and(page.locator("[data-status='ready']"))
    .first()
    .waitFor({ timeout });
  for (const column of columnsOf(sample.records)) {
    const role = page.getByRole("combobox", { name: `角色：${column}`, exact: true });
    await role.selectOption(sample.roles[column] ?? "unused");
  }
  for (const category of sample.selection.categories) {
    await page.getByRole("checkbox", { name: category.name, exact: true }).click();
    for (const output of category.outputs) {
      await page.getByRole(category.control, { name: output.name, exact: true }).click();
    }
  }
  await page.getByRole("radio", { name: sample.selection.inputType.name, exact: true }).click();
  await press("下一步");

  // Step two: upload the configuration, apply it, and let the preview render it.
  await onStep("標記設定檔");
  await page.locator('input[type="file"][accept*=".yaml"]').setInputFiles({
    name: `${sample.name}.config.json`,
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(sample.config, null, 2)),
  });
  await page.getByText("設定檔已載入，請按「儲存」套用", { exact: true }).waitFor({ timeout });
  await page.getByRole("button", { name: "儲存", exact: true }).click();
  await page.getByRole("heading", { name: "標記預覽", exact: true }).waitFor({ timeout });
  await press("下一步");

  // Step three: the startup settings; the prefilled sample count is kept when it is valid.
  await onStep("啟動設定");
  if (await page.getByRole("button", { name: "下一步", exact: true }).isDisabled()) {
    await page.getByRole("spinbutton", { name: "每回合抽樣筆數" }).fill("1");
  }
  await press("下一步");

  // Step four: the guideline, then create.
  await onStep("標記說明");
  await page.getByRole("textbox", { name: "標記說明內容" }).fill(GUIDELINE);
  await press("建立任務");
  await session.reach(page, "/task-management/task-detail");
  return new URL(page.url()).searchParams.get("task_id");
}

/**
 * Signs in and creates each sample whose task name does not exist yet; never deletes anything.
 * A GuardError (a request or navigation off this machine) stops the whole run.
 *
 * @param {object} options
 * @param {URL} options.base the frontend's base URL; must be local
 * @param {{ email: string, password: string }} options.credentials
 * @param {ReturnType<typeof buildSampleTasks>} options.samples
 * @param {object} options.chromium Playwright's chromium
 * @param {boolean} [options.headed]
 * @param {string[]} [options.launchArgs] extra Chromium switches (tests map host names with them)
 * @param {number} [options.timeoutMs] how long one step may take
 * @param {(line: string) => void} [options.log]
 * @returns {Promise<{ created: number, skipped: number, failed: number }>}
 */
export async function seedTasks({
  base,
  credentials,
  samples,
  chromium,
  headed = false,
  launchArgs = [],
  timeoutMs = STEP_TIMEOUT_MS,
  log = console.log,
}) {
  assertLocalUrl(base.href);
  const refused = [];
  const proxy = await startRefusingProxy(refused);
  const session = new Session(base, refused, timeoutMs);
  const tally = { created: 0, skipped: 0, failed: 0 };
  let browser = null;
  try {
    browser = await chromium.launch({
      headless: !headed,
      args: launchArgs,
      ...guardedLaunchOptions(proxy.url),
    });
    const context = await browser.newContext({ locale: "zh-TW", serviceWorkers: "block" });
    await guardContext(context, refused);
    const home = await context.newPage();
    const apiOrigin = await signIn(session, home, credentials);
    for (const sample of samples) {
      if (await taskExists(home, apiOrigin, sample.taskName)) {
        tally.skipped += 1;
        log(`SKIP: ${sample.taskName} already exists`);
        continue;
      }
      // A new page is a new browser tab, so New Task starts blank instead of restoring a draft.
      const page = await context.newPage();
      try {
        const id = await createTask(session, page, sample);
        tally.created += 1;
        log(`CREATED: ${sample.taskName} (${String(id)})`);
      } catch (error) {
        if (error instanceof GuardError || refused.length > 0) {
          assertStillLocal(page, session.origin, refused);
          throw error;
        }
        tally.failed += 1;
        log(`FAIL: ${sample.taskName}: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        await page.close({ runBeforeUnload: false });
      }
    }
  } finally {
    await browser?.close();
    await proxy.close();
  }
  return tally;
}

/** Reads the options, failing on anything unknown. */
function readOptions(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      check: { type: "boolean", default: false },
      only: { type: "string" },
      headed: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  return values;
}

const USAGE = `usage: pnpm run sample-tasks [--check] [--only <name,...>] [--headed]

  --check     transform and validate only; open no browser
  --only      create only these samples, e.g. --only single-label,nli
  --headed    show the browser

environment:
  SAMPLE_TASKS_BASE_URL   the frontend on this machine (default ${DEFAULT_BASE_URL})
  SAMPLE_TASKS_EMAIL      the account that creates the tasks (needs task.create)
  SAMPLE_TASKS_PASSWORD   its password`;

/** The command; returns the exit code. */
export async function main(argv = process.argv.slice(2), env = process.env) {
  const options = readOptions(argv);
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  const base = assertLocalUrl(env.SAMPLE_TASKS_BASE_URL || DEFAULT_BASE_URL);

  const samples = buildSampleTasks();
  let positionProblems = 0;
  for (const sample of samples) {
    const { checked, problems } = checkPositions(sample.records);
    if (checked === 0) continue;
    positionProblems += problems.length;
    console.log(
      `${problems.length === 0 ? "PASS" : "FAIL"}: ${sample.name}: ${String(checked)} positioned spans`,
    );
    for (const problem of problems) console.log(`  ${problem}`);
  }
  writeOutput(samples);
  console.log(`wrote ${String(samples.length)} samples to ${OUT_DIR}`);
  if (positionProblems > 0) return 1;
  if (validateConfigs(OUT_DIR) !== 0) return 1;
  if (options.check) return 0;

  const email = env.SAMPLE_TASKS_EMAIL;
  const password = env.SAMPLE_TASKS_PASSWORD;
  if (!email || !password) {
    console.error("SAMPLE_TASKS_EMAIL and SAMPLE_TASKS_PASSWORD must be set");
    return 2;
  }
  const only = options.only?.split(",").map((name) => name.trim());
  const chosen = only === undefined ? samples : samples.filter((s) => only.includes(s.name));
  if (only !== undefined && chosen.length !== only.length) {
    console.error(`unknown sample in --only: ${only.join(", ")}`);
    return 2;
  }

  const tally = await seedTasks({
    base,
    credentials: { email, password },
    samples: chosen,
    chromium: await loadChromium(),
    headed: options.headed,
  });
  console.log(
    `created ${String(tally.created)}, skipped ${String(tally.skipped)}, failed ${String(tally.failed)}`,
  );
  return tally.failed === 0 ? 0 : 1;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

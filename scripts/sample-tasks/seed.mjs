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
// Only a local stack is accepted: the page and the API it calls must be on localhost, 127.0.0.1
// or ::1. The credentials come from SAMPLE_TASKS_EMAIL and SAMPLE_TASKS_PASSWORD.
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

import { ROOT, buildSampleTasks, checkPositions } from "./transform.mjs";

export const OUT_DIR = join(ROOT, "scripts/sample-tasks/out");
const DEFAULT_BASE_URL = "http://localhost:5173";
const NEW_PATH = "/task-management/task-new";
const SIGN_IN_PATH = "/account/login";
const STEP_TIMEOUT_MS = 30_000;
const GUIDELINE = "範例測試任務，由 scripts/sample-tasks 建立；資料帶標準答案，不可當成測試集。";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The URL when it is an http(s) address on this machine; throws otherwise.
 *
 * @param {string} value the address to check
 * @param {string} what what the address is, for the message
 * @returns {URL}
 */
export function assertLocalUrl(value, what = "the base URL") {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${what} is not an absolute URL: ${value}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${what} must be http:// or https://: ${value}`);
  }
  if (!LOCAL_HOSTS.has(url.hostname)) {
    throw new Error(
      `${what} must be on this machine (localhost, 127.0.0.1 or ::1); refusing ${url.origin}`,
    );
  }
  return url;
}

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
async function loadChromium() {
  const require = createRequire(join(ROOT, "e2e/package.json"));
  const playwright = await import(pathToFileURL(require.resolve("@playwright/test")).href);
  // @playwright/test is CommonJS: its exports arrive on the default export.
  return playwright.chromium ?? playwright.default.chromium;
}

/** Signs in and returns the API origin the page talks to. */
async function signIn(page, base, credentials) {
  let apiOrigin = null;
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (apiOrigin === null && url.pathname.startsWith("/api/")) apiOrigin = url.origin;
  });
  await page.goto(new URL(SIGN_IN_PATH, base).href);
  await page.getByLabel("電子郵件").fill(credentials.email);
  await page.getByLabel("密碼", { exact: true }).fill(credentials.password);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/dashboard/dashboard", {
    timeout: STEP_TIMEOUT_MS,
  });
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

/** Waits for a step's level-2 heading. */
async function onStep(page, title) {
  await page.getByRole("heading", { level: 2, name: title }).waitFor({ timeout: STEP_TIMEOUT_MS });
}

/** Clicks an action-bar button once it is enabled. */
async function press(page, name) {
  const button = page.getByRole("button", { name, exact: true });
  await button.and(page.locator(":enabled")).waitFor({ timeout: STEP_TIMEOUT_MS });
  await button.click();
}

/** Walks New Task for one sample, from a blank step one to the created task's detail page. */
async function createTask(page, base, sample) {
  await page.goto(new URL(NEW_PATH, base).href);
  const name = page.getByRole("textbox", { name: "任務名稱" });
  await name.waitFor({ timeout: STEP_TIMEOUT_MS });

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
  const rows = page.getByTestId("dataset-file-row");
  await rows.first().waitFor({ timeout: STEP_TIMEOUT_MS });
  await page
    .getByTestId("dataset-file-row")
    .and(page.locator("[data-status='ready']"))
    .first()
    .waitFor({ timeout: STEP_TIMEOUT_MS });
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
  await press(page, "下一步");

  // Step two: upload the configuration, apply it, and let the preview render it.
  await onStep(page, "標記設定檔");
  await page.locator('input[type="file"][accept*=".yaml"]').setInputFiles({
    name: `${sample.name}.config.json`,
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(sample.config, null, 2)),
  });
  await page
    .getByText("設定檔已載入，請按「儲存」套用", { exact: true })
    .waitFor({ timeout: STEP_TIMEOUT_MS });
  await page.getByRole("button", { name: "儲存", exact: true }).click();
  await page
    .getByRole("heading", { name: "標記預覽", exact: true })
    .waitFor({ timeout: STEP_TIMEOUT_MS });
  await press(page, "下一步");

  // Step three: the startup settings; the prefilled sample count is kept when it is valid.
  await onStep(page, "啟動設定");
  const next = page.getByRole("button", { name: "下一步", exact: true });
  if (await next.isDisabled()) {
    await page.getByRole("spinbutton", { name: "每回合抽樣筆數" }).fill("1");
  }
  await press(page, "下一步");

  // Step four: the guideline, then create.
  await onStep(page, "標記說明");
  await page.getByRole("textbox", { name: "標記說明內容" }).fill(GUIDELINE);
  await press(page, "建立任務");
  await page.waitForURL((url) => url.pathname === "/task-management/task-detail", {
    timeout: STEP_TIMEOUT_MS,
  });
  return new URL(page.url()).searchParams.get("task_id");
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

  const chromium = await loadChromium();
  const browser = await chromium.launch({ headless: !options.headed });
  const tally = { created: 0, skipped: 0, failed: 0 };
  try {
    const context = await browser.newContext({ locale: "zh-TW" });
    const home = await context.newPage();
    const apiOrigin = await signIn(home, base, { email, password });
    for (const sample of chosen) {
      if (await taskExists(home, apiOrigin, sample.taskName)) {
        tally.skipped += 1;
        console.log(`SKIP: ${sample.taskName} already exists`);
        continue;
      }
      // A new page is a new browser tab, so New Task starts blank instead of restoring a draft.
      const page = await context.newPage();
      try {
        const id = await createTask(page, base, sample);
        tally.created += 1;
        console.log(`CREATED: ${sample.taskName} (${String(id)})`);
      } catch (error) {
        tally.failed += 1;
        console.log(
          `FAIL: ${sample.taskName}: ${error instanceof Error ? error.message : String(error)}`,
        );
      } finally {
        await page.close({ runBeforeUnload: false });
      }
    }
  } finally {
    await browser.close();
  }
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

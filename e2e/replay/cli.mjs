#!/usr/bin/env node
// pnpm replay <issue> — records the steps of issues/<issue>.replay.ts on a system
// of its own (playwright.config.ts, E2E_TARGET=replay) and builds the page in
// e2e/replay-output/<issue>/, ready to upload. `--build` builds it again from the
// recording that is there, after a change to player.html.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

import { E2E_DIR, RECORDING_DIR } from "../shared/run-paths.ts";
import { buildFolder } from "./page.mjs";

/** How many files the upload tool takes at once. */
const FILES_AT_ONCE = 255;

const args = process.argv.slice(2);
const [issue] = args.filter((arg) => arg !== "--build");
const file = `replay/issues/${issue}.replay.ts`;
if (!/^\d+$/.test(issue ?? "") || !existsSync(path.join(E2E_DIR, file))) {
  console.error(
    `用法：pnpm replay <issue 編號> [--build]\n情境寫在 e2e/replay/issues/<issue 編號>.replay.ts`,
  );
  process.exit(2);
}

const began = Date.now();
if (!args.includes("--build")) {
  // A database named in the shell is somebody's own; the backend's log is left out unless asked for.
  const { DATABASE_URL: _, ...env } = process.env;
  const run = spawnSync("pnpm", ["exec", "playwright", "test", file, "--workers=2"], {
    cwd: E2E_DIR,
    env: { LOG_LEVEL: "WARNING", ...env, E2E_TARGET: "replay" },
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (run.status !== 0) {
    console.error("錄製沒有完成，沒有產生頁面");
    process.exit(1);
  }
}

const folder = path.join(E2E_DIR, "replay-output", /** @type {string} */ (issue));
try {
  const { scenes, files, bytes } = buildFolder(RECORDING_DIR, folder);
  console.log("\n每一步的最後一張圖，逐張對照它的說明：");
  scenes.forEach(({ title, steps }, i) => {
    console.log(`${i + 1} ${title}`);
    steps.forEach(({ who, say, check, frames }, j) =>
      console.log(
        `  ${i + 1}.${j + 1} ${frames.at(-1)?.shot}.webp｜${who}｜${say}｜要看到：${check}`,
      ),
    );
  });
  const steps = scenes.reduce((sum, scene) => sum + scene.steps.length, 0);
  console.log(
    `\n${scenes.length} 個情境、${steps} 步，${((Date.now() - began) / 1000).toFixed(0)} 秒`,
  );
  console.log(`${files} 個檔案，${(bytes / 1024 / 1024).toFixed(1)} MB：${folder}`);
  if (files > FILES_AT_ONCE)
    console.log(`超過 ${FILES_AT_ONCE} 個檔案，圖要分幾次上傳到同一個連結`);
} catch (error) {
  console.error(`頁面沒有產生：\n${/** @type {Error} */ (error).message}`);
  process.exit(1);
}

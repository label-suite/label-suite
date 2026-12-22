// Browser tests for scripts/compare-prototype-styles.mjs: they open real pages
// in Playwright's Chromium, so they need `pnpm install` and
// `pnpm --filter e2e exec playwright install chromium`. CI runs this file in
// the e2e-checks job, right after it installs Chromium; the scripts-tests jobs
// install no browser and leave it out. pnpm test:scripts runs it through its
// glob. Locally, without a browser every test is skipped with the reason;
// under CI=true a missing browser fails instead, so a broken install shows.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { compareTrees, loadChromium } from "../compare-prototype-styles.mjs";

const REPO = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const fixtures = mkdtempSync(join(tmpdir(), "compare-styles-test-"));
let chromium = null;
let skip = false;

before(async () => {
  try {
    chromium = loadChromium();
    const probe = await chromium.launch();
    await probe.close();
  } catch (error) {
    if (process.env.CI) throw error;
    skip = `no Playwright Chromium: ${error.message.split("\n")[0]}`;
  }
});

after(() => rmSync(fixtures, { recursive: true, force: true }));

// A one-page prototype tree whose tokens.css declares `tokens` on :root.
function tree(name, tokens, css) {
  const root = join(fixtures, name);
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const decl = Object.entries(tokens)
    .map(([k, v]) => `${k}: ${v};`)
    .join(" ");
  write("design/prototype/assets/tokens.css", `:root { ${decl} }\n`);
  write(
    "design/prototype/pages/p.html",
    `<!doctype html><html><head><link rel="stylesheet" href="../assets/tokens.css"><style>${css}</style></head>` +
      `<body><span class="t">x</span><div class="tab">tab</div></body></html>`,
  );
  return root;
}

async function run(t, baseTokens, headTokens, css) {
  if (skip) return t.skip(skip);
  const id = t.name.replace(/\W+/g, "-");
  return compareTrees(tree(`${id}-base`, baseTokens, css), tree(`${id}-head`, headTokens, css), {
    chromium,
  });
}

test("a changed token no page uses is one declaration difference and no page difference", async (t) => {
  const results = await run(
    t,
    { "--used": "#111111", "--unused": "#222222" },
    { "--used": "#111111", "--unused": "#333333" },
    ".t { color: var(--used); }",
  );
  if (!results) return;
  assert.deepEqual(
    results.map((r) => [r.theme, r.diffs.length, r.declarations]),
    [
      ["light", 0, ["--unused: #222222 -> #333333"]],
      ["dark", 0, ["--unused: #222222 -> #333333"]],
    ],
  );
});

test("a token used only in ::before makes the page differ", async (t) => {
  const results = await run(
    t,
    { "--thumb": "#ffffff" },
    { "--thumb": "#000000" },
    '.t::before { content: ""; display: inline-block; background-color: var(--thumb); }',
  );
  if (!results) return;
  for (const r of results) {
    assert.deepEqual(
      r.diffs.map((d) => d.replace(/^.*?\] /, "")),
      ["#5 span.t::before background-color: rgb(255, 255, 255) -> rgb(0, 0, 0)"],
    );
  }
});

test("a token used only in min-width makes the page differ", async (t) => {
  const results = await run(
    t,
    { "--tab-min": "104px" },
    { "--tab-min": "120px" },
    ".tab { min-width: var(--tab-min); }",
  );
  if (!results) return;
  for (const r of results) {
    assert.deepEqual(
      r.diffs.map((d) => d.replace(/^.*?\] /, "")),
      ["#6 div.tab min-width: 104px -> 120px"],
    );
  }
});

test("a token used only in accent-color makes the page differ", async (t) => {
  const results = await run(
    t,
    { "--accent": "#4f46e5" },
    { "--accent": "#dc2626" },
    ".tab { accent-color: var(--accent); }",
  );
  if (!results) return;
  for (const r of results) {
    assert.deepEqual(
      r.diffs.map((d) => d.replace(/^.*?\] /, "")),
      ["#6 div.tab accent-color: rgb(79, 70, 229) -> rgb(220, 38, 38)"],
    );
  }
});

test("a token used only in transition-delay makes the page differ", async (t) => {
  const results = await run(
    t,
    { "--delay": "150ms" },
    { "--delay": "300ms" },
    ".tab { transition: opacity 0s var(--delay); }",
  );
  if (!results) return;
  for (const r of results) {
    assert.deepEqual(
      r.diffs.map((d) => d.replace(/^.*?\] /, "")),
      ["#6 div.tab transition-delay: 0.15s -> 0.3s"],
    );
  }
});

const worktrees = () =>
  execFileSync("git", ["-C", REPO, "worktree", "list", "--porcelain"], { encoding: "utf8" })
    .split("\n")
    .filter((l) => l.startsWith("worktree ") && l.includes("prototype-compare-"))
    .map((l) => l.slice("worktree ".length));

test("SIGINT removes the base worktree before the CLI exits", async (t) => {
  if (skip) return t.skip(skip);
  const before = worktrees();
  const child = spawn(
    process.execPath,
    [
      join(REPO, "scripts/compare-prototype-styles.mjs"),
      "--base",
      "HEAD",
      "--pages",
      "components-showcase.html",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  const exited = new Promise((r) => child.on("exit", (code, signal) => r({ code, signal })));
  let created = [];
  for (let i = 0; i < 200 && created.length === 0; i++) {
    await new Promise((r) => setTimeout(r, 100));
    created = worktrees().filter((w) => !before.includes(w));
  }
  assert.equal(created.length, 1, "the CLI never created its worktree");
  child.kill("SIGINT");
  const { code } = await exited;
  assert.equal(code, 130);
  assert.deepEqual(worktrees(), before);
  assert.equal(existsSync(created[0]), false);
  assert.equal(existsSync(dirname(created[0])), false);
});

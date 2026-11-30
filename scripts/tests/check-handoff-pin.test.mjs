// Regression tests for scripts/check-handoff-pin.mjs. Run: node --test scripts/tests/*.test.mjs
//
// Drift only ever warns (exit 0): the maintainer chose "rerun after merge".
// Each test builds a throwaway git repository with a design/prototype/ tree and
// a handoff manifest, so the verdicts are checked against real tree hashes
// (issue #854).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { MANIFEST_PATH, checkHandoffPin } from "../check-handoff-pin.mjs";

const SCRIPT = fileURLToPath(new URL("../check-handoff-pin.mjs", import.meta.url));
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const git = (root, ...args) =>
  execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();

function write(root, path, text) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

function commit(root, message) {
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", message);
  return git(root, "rev-parse", "HEAD");
}

/** Pin the manifest to the prototype tree currently committed at HEAD. */
function pinManifest(root, tree = git(root, "rev-parse", "HEAD:design/prototype")) {
  write(
    root,
    MANIFEST_PATH,
    JSON.stringify({ source: { commit: git(root, "rev-parse", "HEAD"), prototypeTree: tree } }),
  );
}

/** A repository whose manifest pins its own prototype; returns {root, base}. */
function pinnedRepo() {
  const root = mkdtempSync(join(tmpdir(), "handoff-pin-"));
  made.push(root);
  git(root, "init", "-q");
  git(root, "config", "user.email", "test@example.com");
  git(root, "config", "user.name", "test");
  git(root, "config", "commit.gpgsign", "false");
  write(root, "design/prototype/pages/a.html", "<p>a</p>\n");
  commit(root, "prototype");
  pinManifest(root);
  const base = commit(root, "pin");
  return { root, base };
}

describe("check-handoff-pin", () => {
  test("a manifest that pins the current prototype tree passes", () => {
    const { root, base } = pinnedRepo();
    const result = checkHandoffPin({ root, base });
    assert.equal(result.status, "PASS");
    assert.equal(result.exitCode, 0);
  });

  test("a change to the prototype without a rerun only warns, naming this change", () => {
    const { root, base } = pinnedRepo();
    write(root, "design/prototype/pages/a.html", "<p>changed</p>\n");
    commit(root, "change the prototype");
    const result = checkHandoffPin({ root, base });
    assert.equal(result.status, "WARN");
    assert.equal(result.exitCode, 0);
    assert.match(result.message, /This change touches design\/prototype\/ or the manifest/);
    assert.match(result.message, /design-handoff/);
  });

  test("the same change passes once the manifest pins the new tree", () => {
    const { root, base } = pinnedRepo();
    write(root, "design/prototype/pages/a.html", "<p>changed</p>\n");
    commit(root, "change the prototype");
    pinManifest(root);
    commit(root, "rerun the handoff");
    assert.equal(checkHandoffPin({ root, base }).status, "PASS");
  });

  test("a manifest edit that pins the wrong tree warns", () => {
    const { root, base } = pinnedRepo();
    pinManifest(root, "0".repeat(40));
    commit(root, "pin a wrong tree");
    const result = checkHandoffPin({ root, base });
    assert.equal(result.status, "WARN");
    assert.match(result.message, /This change touches/);
  });

  test("drift from an earlier merge warns and says so", () => {
    const { root } = pinnedRepo();
    write(root, "design/prototype/pages/a.html", "<p>changed</p>\n");
    const drifted = commit(root, "earlier merge without a rerun");
    write(root, "docs/unrelated.md", "x\n");
    commit(root, "unrelated change");
    const result = checkHandoffPin({ root, base: drifted });
    assert.equal(result.status, "WARN");
    assert.equal(result.exitCode, 0);
    assert.match(result.message, /earlier merge/);
  });

  test("a branch behind its base does not count the base's later commits as its own", () => {
    const { root } = pinnedRepo();
    git(root, "branch", "-M", "main");
    write(root, "design/prototype/pages/a.html", "<p>drift on main</p>\n");
    commit(root, "earlier drift on main");
    git(root, "switch", "-q", "-c", "feature");
    write(root, "docs/unrelated.md", "x\n");
    commit(root, "feature work");
    git(root, "switch", "-q", "main");
    write(root, "design/prototype/pages/b.html", "<p>later main change</p>\n");
    commit(root, "later prototype change on main");
    git(root, "switch", "-q", "feature");
    const result = checkHandoffPin({ root, base: "main" });
    assert.equal(result.status, "WARN");
    assert.match(result.message, /earlier merge/);
  });

  test("without --base drift warns without naming a change", () => {
    const { root } = pinnedRepo();
    write(root, "design/prototype/pages/a.html", "<p>changed</p>\n");
    commit(root, "change the prototype");
    const result = checkHandoffPin({ root });
    assert.equal(result.status, "WARN");
    assert.doesNotMatch(result.message, /This change/);
  });

  test("a base git cannot resolve still warns, saying it could not tell", () => {
    const { root } = pinnedRepo();
    write(root, "design/prototype/pages/a.html", "<p>changed</p>\n");
    commit(root, "change the prototype");
    const result = checkHandoffPin({ root, base: "no-such-ref" });
    assert.equal(result.status, "WARN");
    assert.match(result.message, /Could not tell/);
  });

  test("a missing manifest is an error, exit 2", () => {
    const { root, base } = pinnedRepo();
    rmSync(join(root, MANIFEST_PATH));
    commit(root, "drop the manifest");
    const result = checkHandoffPin({ root, base });
    assert.equal(result.status, "FAIL");
    assert.equal(result.exitCode, 2);
  });

  test("the command line prints the verdict and exits with its code", () => {
    const { root, base } = pinnedRepo();
    const ok = spawnSync(process.execPath, [SCRIPT, "--root", root, "--base", base], {
      encoding: "utf8",
    });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /^PASS: check-handoff-pin:/);

    write(root, "design/prototype/pages/a.html", "<p>changed</p>\n");
    commit(root, "change the prototype");
    const drift = spawnSync(process.execPath, [SCRIPT, "--root", root, "--base", base], {
      encoding: "utf8",
      env: { ...process.env, GITHUB_ACTIONS: "true" },
    });
    assert.equal(drift.status, 0, drift.stderr);
    assert.match(drift.stderr, /^WARN: check-handoff-pin:/);
    assert.match(drift.stdout, /^::warning title=/m);
  });

  test("an unknown argument is rejected with exit 2", () => {
    const r = spawnSync(process.execPath, [SCRIPT, "--nope"], { encoding: "utf8" });
    assert.equal(r.status, 2);
  });
});

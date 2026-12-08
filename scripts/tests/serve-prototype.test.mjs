// Regression tests for scripts/serve-prototype.mjs. Run: node --test scripts/tests/
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  createHandler,
  DEFAULT_PORT,
  MOUNTS,
  ROOT,
  resolvePort,
  resolveRequestPath,
} from "../serve-prototype.mjs";

const root = "/srv/prototype";

test("maps a page URL to a file under root", () => {
  assert.equal(
    resolveRequestPath(root, "/pages/admin/user-management.html?lang=en#top"),
    join(root, "pages/admin/user-management.html"),
  );
});

test("decodes percent-encoded paths", () => {
  assert.equal(resolveRequestPath(root, "/assets/a%20b.svg"), join(root, "assets/a b.svg"));
});

test("maps the bare root to root itself", () => {
  assert.equal(resolveRequestPath(root, "/"), root);
});

test("keeps dot segments that the URL parser folds inside root", () => {
  assert.equal(resolveRequestPath(root, "/%2e%2e/secret.txt"), join(root, "secret.txt"));
});

test("rejects encoded slashes that escape root", () => {
  assert.equal(resolveRequestPath(root, "/..%2f..%2fetc/passwd"), null);
});

test("rejects a sibling directory that shares the root prefix", () => {
  assert.equal(resolveRequestPath(root, "/..%2fprototype-private/x.html"), null);
});

test("rejects malformed percent-encoding", () => {
  assert.equal(resolveRequestPath(root, "/%E0%A4%A"), null);
});

test("reads PROTOTYPE_PORT and falls back on invalid values", () => {
  assert.equal(resolvePort({ PROTOTYPE_PORT: "5000" }), 5000);
  assert.equal(resolvePort({}), DEFAULT_PORT);
  assert.equal(resolvePort({ PROTOTYPE_PORT: "abc" }), DEFAULT_PORT);
  assert.equal(resolvePort({ PROTOTYPE_PORT: "70000" }), DEFAULT_PORT);
  assert.equal(resolvePort({ PROTOTYPE_PORT: "0" }), DEFAULT_PORT);
});

// Mounts: the prototype's entry stylesheets @import the token source from
// design/system/tokens/, so the server maps /system/tokens/ onto that directory.
const mountedRoot = "/srv/design/prototype";
const tokenDir = "/srv/design/system/tokens";
const mounts = [{ prefix: "/system/tokens/", dir: tokenDir }];

test("maps a mounted prefix to the mount directory", () => {
  assert.equal(
    resolveRequestPath(mountedRoot, "/system/tokens/tokens.css", mounts),
    join(tokenDir, "tokens.css"),
  );
});

test("ignores the query and hash of a mounted path", () => {
  assert.equal(
    resolveRequestPath(mountedRoot, "/system/tokens/data-palette.css?v=1#x", mounts),
    join(tokenDir, "data-palette.css"),
  );
});

test("rejects encoded slashes that escape the mount directory", () => {
  assert.equal(
    resolveRequestPath(mountedRoot, "/system/tokens/..%2f..%2fprototype/index.html", mounts),
    null,
  );
});

test("folds encoded dot segments before matching a mount", () => {
  assert.equal(
    resolveRequestPath(mountedRoot, "/system/tokens/%2e%2e/x", mounts),
    join(mountedRoot, "system/x"),
  );
});

test("does not match a sibling that shares the mount prefix", () => {
  assert.equal(
    resolveRequestPath(mountedRoot, "/system/tokens-private/x", mounts),
    join(mountedRoot, "system/tokens-private/x"),
  );
});

test("keeps the root mapping when no mounts are given", () => {
  assert.equal(
    resolveRequestPath(mountedRoot, "/system/tokens/tokens.css"),
    join(mountedRoot, "system/tokens/tokens.css"),
  );
});

// The real entry stylesheets and the mount must agree: the relative @import an
// entry file writes has to land on the token source both through the server and
// when a page is opened straight from disk.
const ENTRY_FILES = ["tokens.css", "data-palette.css"];
const TOKEN_SOURCE_DIR = resolve(ROOT, "..", "system", "tokens");

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function sourceImport(entryPath) {
  const css = stripComments(readFileSync(entryPath, "utf8"));
  const hrefs = [...css.matchAll(/@import\s+url\(\s*['"]?([^'")]+)['"]?\s*\)/g)]
    .map((match) => match[1])
    .filter((href) => href.includes("system/tokens/"));
  assert.equal(hrefs.length, 1, `${entryPath} imports the token source exactly once`);
  return hrefs[0];
}

for (const name of ENTRY_FILES) {
  const entryPath = join(ROOT, "assets", name);
  const expected = join(TOKEN_SOURCE_DIR, name);

  test(`assets/${name} imports the token source the server mounts`, () => {
    const { pathname } = new URL(sourceImport(entryPath), `http://127.0.0.1/assets/${name}`);
    assert.equal(resolveRequestPath(ROOT, pathname, MOUNTS), expected);
    assert.ok(existsSync(expected), `${expected} exists`);
  });

  test(`assets/${name} imports the token source when opened from disk`, () => {
    const url = new URL(sourceImport(entryPath), pathToFileURL(entryPath));
    assert.equal(fileURLToPath(url), expected);
  });

  test(`assets/${name} declares no custom property`, () => {
    const css = stripComments(readFileSync(entryPath, "utf8"));
    assert.doesNotMatch(css, /--[\w-]+\s*:/);
  });
}

// Symlinks: a link inside a served directory must not reach a file outside it.
// The links live in a temporary directory, never in the repository.
async function withServer(run) {
  const base = mkdtempSync(join(tmpdir(), "serve-prototype-"));
  const root = join(base, "prototype");
  const tokens = join(base, "tokens");
  mkdirSync(join(root, "assets"), { recursive: true });
  mkdirSync(tokens);
  writeFileSync(join(base, "outside.txt"), "secret");
  writeFileSync(join(root, "assets", "a.css"), "a {}");
  writeFileSync(join(tokens, "tokens.css"), ":root {}");
  symlinkSync(join("..", "outside.txt"), join(tokens, "leak.css"));
  symlinkSync("tokens.css", join(tokens, "alias.css"));
  symlinkSync(join("..", "outside.txt"), join(root, "leak.html"));
  symlinkSync(join("..", "..", "outside.txt"), join(root, "assets", "leak.css"));
  symlinkSync(join("..", "tokens"), join(root, "linked-tokens"));
  symlinkSync(join(base, "outside-dir-missing"), join(tokens, "dangling.css"));
  const server = createServer(createHandler(root, [{ prefix: "/system/tokens/", dir: tokens }]));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address();
  const get = async (path) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    return { status: res.status, body: await res.text() };
  };
  try {
    await run(get);
  } finally {
    await new Promise((done) => server.close(done));
    rmSync(base, { recursive: true, force: true });
  }
}

test("a symlink in the mount that points outside it is refused with 400", async () => {
  await withServer(async (get) => {
    const res = await get("/system/tokens/leak.css");
    assert.equal(res.status, 400);
    assert.notEqual(res.body, "secret");
  });
});

test("a symlink in the root that points outside it is refused with 400", async () => {
  await withServer(async (get) => {
    assert.equal((await get("/leak.html")).status, 400);
    assert.equal((await get("/assets/leak.css")).status, 400);
    assert.equal((await get("/linked-tokens/tokens.css")).status, 400);
  });
});

test("a symlink to a file inside the same mount is served", async () => {
  await withServer(async (get) => {
    assert.deepEqual(await get("/system/tokens/alias.css"), { status: 200, body: ":root {}" });
  });
});

test("regular files are served and missing or dangling ones are 404", async () => {
  await withServer(async (get) => {
    assert.deepEqual(await get("/system/tokens/tokens.css"), { status: 200, body: ":root {}" });
    assert.deepEqual(await get("/assets/a.css"), { status: 200, body: "a {}" });
    assert.equal((await get("/system/tokens/missing.css")).status, 404);
    assert.equal((await get("/system/tokens/dangling.css")).status, 404);
    assert.equal((await get("/system/tokens/..%2f..%2fprototype/index.html")).status, 400);
  });
});

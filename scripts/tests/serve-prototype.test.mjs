// Regression tests for scripts/serve-prototype.mjs. Run: node --test scripts/tests/
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { DEFAULT_PORT, resolvePort, resolveRequestPath } from "../serve-prototype.mjs";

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

#!/usr/bin/env node
// Static server for design/prototype/, so docs/specs/*.mdx can embed its pages
// as wireframes with <iframe>. NoteCraft cannot serve the prototype itself: its
// /notes-assets/ route only covers files under docs/, and it sends .html, .js and
// .css as application/octet-stream.
//
// It also serves design/system/tokens/ under /system/tokens/: the prototype's
// entry stylesheets in assets/ @import the token source from there, and only
// that directory is mounted, so no other design document is exposed.
//
// Usage: node scripts/serve-prototype.mjs   (PROTOTYPE_PORT overrides 4331)
// Binds to 127.0.0.1 only; the prototype is a local design reference.

import { createServer } from "node:http";
import { readFile, realpath, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_PORT = 4331;
export const ROOT = resolve(fileURLToPath(new URL("../design/prototype", import.meta.url)));

// Extra directories served under a URL prefix. A prefix must end with "/".
export const MOUNTS = [
  {
    prefix: "/system/tokens/",
    dir: resolve(fileURLToPath(new URL("../design/system/tokens", import.meta.url))),
  },
];

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".pdf": "application/pdf",
};

// Resolve a path below base, or null when the result escapes base.
function within(base, relative) {
  const target = resolve(join(base, relative));
  if (target !== base && !target.startsWith(base + sep)) return null;
  return target;
}

// The served directory a request URL falls in (root, or the first mount whose
// prefix it starts with) and the lexical target below it; null when the URL is
// malformed or the target escapes that directory.
function locate(root, url, mounts) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(url, "http://localhost").pathname);
  } catch {
    return null;
  }
  const mount = mounts.find(({ prefix }) => pathname.startsWith(prefix));
  const base = mount ? mount.dir : root;
  const target = within(base, mount ? pathname.slice(mount.prefix.length) : pathname);
  return target ? { base, target } : null;
}

// Map a request URL to a file under root, or under the directory of the first
// mount whose prefix it starts with; null when it escapes that directory.
export function resolveRequestPath(root, url, mounts = []) {
  return locate(root, url, mounts)?.target ?? null;
}

// True when the real path `target` is `base` itself or below it.
function inside(base, target) {
  return target === base || target.startsWith(base + sep);
}

// Follows symlinks and returns the file to read: "missing" when it does not
// exist, "escape" when its real path leaves the real served directory.
async function servedFile(base, target) {
  let realBase, real;
  try {
    realBase = await realpath(base);
    real = await realpath(target);
  } catch {
    return "missing";
  }
  if (!inside(realBase, real)) return "escape";
  if (!(await stat(real)).isDirectory()) return real;
  return servedFile(realBase, join(real, "index.html"));
}

export function resolvePort(env = process.env) {
  const parsed = Number(env.PROTOTYPE_PORT);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : DEFAULT_PORT;
}

// Request handler serving root and mounts; the server below uses ROOT and MOUNTS.
export function createHandler(root, mounts = []) {
  return (req, res) => handle(root, mounts, req, res);
}

async function handle(root, mounts, req, res) {
  const located = locate(root, req.url ?? "/", mounts);
  if (!located) {
    res.writeHead(400).end("bad path");
    return;
  }
  try {
    // The lexical check above cannot see symlinks; the real paths must agree too.
    const file = await servedFile(located.base, located.target);
    if (file === "escape") {
      res.writeHead(400).end("bad path");
      return;
    }
    if (file === "missing") throw new Error("not found");
    const body = await readFile(file);
    res.writeHead(200, {
      "content-type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream",
      "cache-control": "no-cache",
    });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = resolvePort();
  createServer(createHandler(ROOT, MOUNTS)).listen(port, "127.0.0.1", () => {
    console.log(`prototype: http://127.0.0.1:${port}/`);
  });
}

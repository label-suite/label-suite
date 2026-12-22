// Browser tests for scripts/compare-prototype-impl.mjs: a small design/ tree and
// a small frontend, opened in Playwright's Chromium, so they need `pnpm install`
// and `pnpm --filter e2e exec playwright install chromium`. pnpm test:scripts
// runs this file through its glob. Locally, without a browser every test is
// skipped with the reason; under CI=true a missing browser fails instead.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";

import {
  compareMapping,
  exitCode,
  formatReport,
  parseMapping,
} from "../compare-prototype-impl.mjs";
import { createCleanup, listen, loadChromium } from "../compare-prototype-styles.mjs";

const fixtures = mkdtempSync(join(tmpdir(), "compare-impl-test-"));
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

const TOKENS = `:root { --color-surface: #f5f3ff; --color-error: #b91c1c; --color-error-bg: #fef2f2; }
html[data-theme="dark"] { --color-surface: #0b0b12; --color-error: #f87171; --color-error-bg: #2a1414; }`;
const html = (head, body) =>
  `<!doctype html><html><head><meta charset="utf-8">${head}</head><body style="font-family:Inter,sans-serif">${body}</body></html>`;

/** A design/ directory with one prototype page, linked to its tokens as the real pages are. */
function design(name, body, { tokens = true } = {}) {
  const root = join(fixtures, name);
  const write = (path, content) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  if (tokens) write("system/tokens/tokens.css", TOKENS);
  write("prototype/assets/tokens.css", '@import url("../../system/tokens/tokens.css");');
  write(
    "prototype/pages/p.html",
    html('<link rel="stylesheet" href="../assets/tokens.css">', body),
  );
  return root;
}

const page = (body, tokens = TOKENS) => html(`<style>${tokens}</style>`, body);

/** Compares `elements` of a prototype body and a frontend body; the frontend may be a handler. */
async function run(
  t,
  { prototype, frontend, elements, steps, options = {}, tokens = {}, url = "/" },
) {
  if (skip) return t.skip(skip);
  const release = createCleanup();
  t.after(release);
  const handler =
    typeof frontend === "function"
      ? frontend
      : (request, response) =>
          response
            .writeHead(200, { "content-type": "text/html" })
            .end(page(frontend, tokens.frontend));
  const app = await listen(handler);
  release.add(app.close);
  const mapping = parseMapping(
    JSON.stringify({
      views: [
        {
          name: "v",
          prototype: { url: "pages/p.html", steps },
          frontend: { url, steps },
          elements: elements ?? [{ name: "x", prototype: "#x", frontend: "#x" }],
        },
      ],
    }),
  );
  return compareMapping(mapping, {
    chromium,
    designRoot: design(t.name.replace(/\W+/g, "-"), prototype, { tokens: tokens.prototype }),
    frontend: `http://localhost:${app.port}`,
    track: release.add,
    ...options,
  });
}

const found = (outcome, theme = "light") =>
  outcome.results
    .filter((r) => r.theme === theme)
    .flatMap((r) =>
      r.diffs.map((d) => `${r.element} ${d.property}: ${d.prototype} -> ${d.frontend}`),
    );
const same = (outcome) => {
  assert.deepEqual(outcome.errors, []);
  assert.deepEqual([...found(outcome), ...found(outcome, "dark")], []);
  assert.equal(exitCode(outcome), 0);
};

// The four differences of issue #1162, reduced to the elements they are on.
const CHIP = "padding:4px 10px;font-size:12px;font-weight:700;background:transparent";
const list = ({ chip, badge, position, remove }) => `
<button id="chip" style="${CHIP};border:2px solid #6366f1;color:#6366f1;${chip}">BODY</button>
<ul><li><span id="badge" style="display:inline-block;padding:1px 6px;font-size:11px;background:#6366f1;${badge}">BODY</span>
<span id="position" style="font-size:12px;${position}">(1, 3)</span>
<button id="delete" style="font-size:11px;padding:2px 6px;border:1.5px solid var(--color-error);color:var(--color-error);${remove}">刪除</button></li></ul>`;
const PROTOTYPE = list({
  chip: "border-radius:6px",
  badge: "border-radius:4px",
  position: "font-family:monospace",
  remove: "background:transparent",
});
const LIST_ELEMENTS = [
  {
    name: "chip",
    prototype: "#chip",
    frontend: "#chip",
    dataColors: ["border-color", "color"],
  },
  { name: "badge", prototype: "#badge", frontend: "#badge", dataColors: ["background-color"] },
  { name: "position", prototype: "#position", frontend: "#position" },
  { name: "delete", prototype: "#delete", frontend: "#delete" },
];

test("the four differences of the entity preview are found in both themes, and only those", async (t) => {
  const outcome = await run(t, {
    prototype: PROTOTYPE,
    frontend: list({
      chip: "border-radius:calc(infinity * 1px);border-color:#4a90d9;color:#4a90d9",
      badge: "border-radius:calc(infinity * 1px);background:#e74c3c",
      position: "",
      remove: "background:var(--color-error-bg)",
    }),
    elements: LIST_ELEMENTS,
  });
  if (!outcome) return;
  assert.deepEqual(outcome.errors, []);
  const lines = formatReport(outcome)
    .split("\n")
    .filter((line) => line.startsWith("DIFF"));
  assert.deepEqual(lines, [
    "DIFF v › chip [light, dark] border-radius: 6px -> full",
    "DIFF v › badge [light, dark] border-radius: 4px -> full",
    "DIFF v › position [light, dark] font-family: monospace -> Inter",
    "DIFF v › delete [light] background-color: transparent -> rgb(254 242 242)",
    "DIFF v › delete [dark] background-color: transparent -> rgb(42 20 20)",
  ]);
  assert.equal(exitCode(outcome), 1);
});

test("the same preview after the fix has no difference", async (t) => {
  const outcome = await run(t, {
    prototype: PROTOTYPE,
    frontend: list({
      chip: "border-radius:6px 6px 6px 6px;border-color:#4a90d9;color:#4a90d9",
      badge: "border-radius:4px;background:#e74c3c",
      position: "font-family:'JetBrains Mono',ui-monospace,Menlo,monospace",
      remove: "background:none",
    }),
    elements: LIST_ELEMENTS,
  });
  if (!outcome) return;
  assert.deepEqual(outcome.errors, []);
  assert.equal(exitCode(outcome), 0);
  assert.doesNotMatch(formatReport(outcome), /DIFF/);
  assert.match(formatReport(outcome), /DATA v › chip \[light, dark\] color: rgb/);
});

test("one colour in another notation is no difference, a slightly different one is", async (t) => {
  const box = (color) => `<div id="x" style="background:${color}">x</div>`;
  const mixed = "color-mix(in srgb, rgb(99 102 241) 20%, transparent)";
  const outcome = await run(t, {
    prototype: `${box("rgb(99 102 241 / 0.2)")}<p id="y" style="color:${mixed}">y</p><p id="z" style="color:rgb(255 0 0)">z</p>`,
    frontend: `${box(mixed)}<p id="y" style="color:oklab(from rgb(99 102 241) l a b / 0.2)">y</p><p id="z" style="color:oklch(from rgb(250 0 0) l c h)">z</p>`,
    elements: ["x", "y", "z"].map((n) => ({ name: n, prototype: `#${n}`, frontend: `#${n}` })),
  });
  if (!outcome) return;
  assert.deepEqual(outcome.errors, []);
  assert.deepEqual(found(outcome), ["z color: rgb(255 0 0) -> rgb(250 0 0)"]);
});

test("a 1.5px border differs from a 1px one", async (t) => {
  const box = (width) => `<div id="x" style="border:${width} solid red">x</div>`;
  const outcome = await run(t, { prototype: box("1.5px"), frontend: box("1px") });
  if (!outcome) return;
  assert.deepEqual(found(outcome), ["x border-width: 1.5px -> 1px"]);
});

const toggle = (css, script) =>
  `<style>#x { background: rgb(255 0 0); ${css} } #x.on { background: rgb(0 0 255); }</style>
   <button id="x" onclick="${script}">x</button>`;
const CLICK = [{ click: "#x" }];
const on = "this.classList.add('on')";

test("after a step the end of a transition is measured, on either side", async (t) => {
  const outcome = await run(t, {
    prototype: toggle("", on),
    frontend: toggle("transition: background-color 30s;", on),
    steps: CLICK,
  });
  if (!outcome) return;
  same(outcome);
});

test("a style applied some time after the step is waited for", async (t) => {
  const outcome = await run(t, {
    prototype: toggle("", on),
    frontend: toggle("", `setTimeout(() => ${on}, 120)`),
    steps: CLICK,
  });
  if (!outcome) return;
  same(outcome);
});

test("the pointer a step leaves behind does not read as a hover style", async (t) => {
  const hover = "<style>#x:hover { background: rgb(0 255 0) !important; }</style>";
  const outcome = await run(t, {
    prototype: toggle("", on),
    frontend: hover + toggle("", on),
    steps: CLICK,
  });
  if (!outcome) return;
  same(outcome);
});

test("a double click selects a word for the page to react to", async (t) => {
  const pick = `<p id="x">word</p><script>document.querySelector("#x").onmouseup = (e) => {
    if (String(getSelection()).trim() === "word") e.target.style.color = "rgb(1 2 3)"; };</script>`;
  const outcome = await run(t, {
    prototype: '<p id="x" style="color:rgb(1 2 3)">word</p>',
    frontend: pick,
    steps: [{ dblclick: "#x" }],
  });
  if (!outcome) return;
  same(outcome);
});

test("tokens that did not load are an error on either side, never a comparison", async (t) => {
  const box = '<p id="x">x</p>';
  const outcome = await run(t, {
    prototype: box,
    frontend: box,
    tokens: { prototype: false, frontend: "" },
  });
  if (!outcome) return;
  assert.deepEqual(outcome.errors, [
    "v [light] prototype: the design tokens did not load (--color-surface is empty)",
    "v [light] frontend: the design tokens did not load (--color-surface is empty)",
    "v [dark] prototype: the design tokens did not load (--color-surface is empty)",
    "v [dark] frontend: the design tokens did not load (--color-surface is empty)",
  ]);
  assert.equal(exitCode(outcome), 2);
});

test("a selector without exactly one visible match, a failed step and a missing page are errors", async (t) => {
  const body = '<p id="x">x</p><p class="two">a</p><p class="two">b</p><p id="off" hidden>c</p>';
  const map = (n, selector) => ({ name: n, prototype: "#x", frontend: selector });
  const quick = { timeoutMs: 600 };
  const outcome = await run(t, {
    prototype: body,
    frontend: body,
    elements: [map("none", "#gone"), map("many", ".two"), map("hidden", "#off"), map("ok", "#x")],
    options: quick,
  });
  if (!outcome) return;
  assert.deepEqual(outcome.errors.slice(0, 3), [
    'v [light] frontend: none: "#gone" matches nothing (page: /)',
    'v [light] frontend: many: ".two" matches 2 elements, add ">> nth=0" or a narrower selector (page: /)',
    'v [light] frontend: hidden: "#off" matches an element that is not visible (page: /)',
  ]);
  assert.equal(exitCode(outcome), 2);
  assert.deepEqual(
    outcome.results.map((r) => r.element),
    ["ok", "ok"],
  );

  const stuck = await run(t, {
    prototype: body,
    frontend: (request, response) => response.writeHead(404).end("no"),
    steps: [{ click: "#gone" }],
    options: quick,
  });
  assert.match(stuck.errors[0], /prototype: step click "#gone" matches nothing/);
  assert.match(stuck.errors[1], /frontend: \/ answered HTTP 404/);
  assert.equal(exitCode(stuck), 2);
});

test("a protected page is measured signed in, and says where it ended up without that", async (t) => {
  const app = (request, response) => {
    const send = (body, headers = {}) =>
      response.writeHead(200, { "content-type": "text/html", ...headers }).end(page(body));
    if (request.url.startsWith("/api/")) {
      response.writeHead(204, { "set-cookie": "session=1; HttpOnly; Path=/" }).end();
    } else if (request.url === "/account/login") {
      send(`<label>電子郵件<input></label><label>密碼<input type="password"></label>
        <button onclick="fetch('/api/v1/session', { method: 'POST' }).then(() => { location.href = '/dashboard/dashboard'; })">登入</button>`);
    } else if (/session=1/.test(request.headers.cookie ?? "")) {
      send('<p id="x">x</p>');
    } else {
      response.writeHead(302, { location: "/account/login" }).end();
    }
  };
  const given = { prototype: '<p id="x">x</p>', frontend: app, url: "/private" };
  const credentials = { email: "a@example.com", password: "Aa1-not-a-real-secret" };
  const outcome = await run(t, { ...given, options: { credentials } });
  if (!outcome) return;
  same(outcome);

  const outside = await run(t, { ...given, options: { timeoutMs: 600 } });
  assert.match(outside.errors[0], /"#x" matches nothing \(page: \/account\/login\)/);
});

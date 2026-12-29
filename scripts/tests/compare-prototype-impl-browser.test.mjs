// Browser tests for scripts/compare-prototype-impl.mjs: a small design/ tree and
// a small frontend, opened in Playwright's Chromium, so they need `pnpm install`
// and `pnpm --filter e2e exec playwright install chromium`. CI runs this file in
// the e2e-checks job; pnpm test:scripts runs it through its glob. Locally, without a browser every test is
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
  main,
  parseMapping,
} from "../compare-prototype-impl.mjs";
import { createCleanup, listen, loadChromium } from "../compare-prototype-styles.mjs";
import { startObserver } from "./fixtures/sample-tasks/fake-app.mjs";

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

/**
 * For what never comes: how long to look for it before the comparison says so.
 * What does come, and every page load, has the script's own limit, so that a
 * slow machine is not taken for a missing element.
 */
const NEVER_COMES = { timeoutMs: 1500 };

/** Compares `elements` of a prototype body and a frontend body; the frontend may be a handler. */
async function run(
  t,
  { prototype, frontend, elements, steps, options = {}, tokens = {}, url = "/", path },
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
          frontend: { url, steps, path },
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
    "DIFF v › position [light, dark] font-family: monospace -> Inter, sans-serif",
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
  const outcome = await run(t, {
    prototype: body,
    frontend: body,
    elements: [map("none", "#gone"), map("many", ".two"), map("hidden", "#off"), map("ok", "#x")],
    options: NEVER_COMES,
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
    options: NEVER_COMES,
  });
  assert.match(stuck.errors[0], /prototype: step click "#gone" matches nothing/);
  assert.match(stuck.errors[1], /frontend: \/ answered HTTP 404/);
  assert.equal(exitCode(stuck), 2);
});

test("a step on a disabled button says that it is disabled", async (t) => {
  const outcome = await run(t, {
    prototype: '<p id="x">x</p>',
    frontend: '<button id="x" disabled>x</button>',
    steps: CLICK,
    options: NEVER_COMES,
  });
  if (!outcome) return;
  assert.equal(
    outcome.errors[0],
    'v [light] frontend: step click "#x" matches a disabled element (page: /)',
  );
});

test("an exception passes with the approved value and fails with any other", async (t) => {
  const box = (radius) =>
    `<div id="x" style="width:80px;height:26px;border-radius:${radius};background:var(--color-error-bg)">x</div>`;
  const elements = [
    {
      name: "x",
      prototype: "#x",
      frontend: "#x",
      exceptions: [
        {
          id: "E-1",
          properties: {
            "border-radius": "8px",
            "background-color": { light: "rgb(254 242 242)", dark: "rgb(42 20 20)" },
          },
        },
      ],
    },
  ];
  const prototype = '<div id="x" style="width:80px;height:26px;border-radius:6px">x</div>';
  const approved = await run(t, { prototype, frontend: box("8px"), elements });
  if (!approved) return;
  assert.deepEqual(approved.errors, []);
  assert.equal(exitCode(approved), 0);
  const pill = await run(t, { prototype, frontend: box("9999px"), elements });
  assert.equal(exitCode(pill), 1);
  assert.match(formatReport(pill), /^DIFF .*border-radius: 6px -> full \(E-1 approves 8px\)$/m);
});

test("an icon of another size is a difference where the mapping asks for the size", async (t) => {
  const icon = (size) => `<svg id="x" width="${size}" height="${size}"></svg>`;
  const compare = (size, more) =>
    run(t, {
      prototype: icon(18),
      frontend: icon(size),
      elements: [{ name: "x", prototype: "#x", frontend: "#x", size: true, ...more }],
    });
  const approved = { exceptions: [{ id: "E-1", properties: { size: "16px 16px" } }] };
  const smaller = await compare(16);
  if (!smaller) return;
  assert.deepEqual(found(smaller), ["x size: 18px 18px -> 16px 16px"]);
  assert.equal(exitCode(await compare(16, approved)), 0);
  assert.equal(exitCode(await compare(20, approved)), 1);
});

test("a radius with two axes is not the pill its first value looks like", async (t) => {
  const box = (radius) =>
    `<div id="x" style="width:80px;height:26px;border-radius:${radius}">x</div>`;
  const outcome = await run(t, { prototype: box("40px / 4px"), frontend: box("9999px") });
  if (!outcome) return;
  assert.deepEqual(found(outcome), ["x border-radius: 40px 4px -> full"]);
});

test("a fixed token colour cannot be declared as data, a task colour can", async (t) => {
  const box = (n, css) => `<p id="${n}" style="${css}">x</p>`;
  const element = (n, property) => ({
    name: n,
    prototype: `#${n}`,
    frontend: `#${n}`,
    dataColors: [property],
  });
  const outcome = await run(t, {
    prototype: box("delete", "") + box("chip", "color:#6366f1"),
    frontend: box("delete", "background:var(--color-error-bg)") + box("chip", "color:#e74c3c"),
    elements: [element("delete", "background-color"), element("chip", "color")],
  });
  if (!outcome) return;
  assert.deepEqual(outcome.errors, [
    "v › delete: dataColors: background-color is the design token --color-error-bg; use a task whose colours are no design tokens, or register an exception with the approved value",
  ]);
  assert.equal(exitCode(outcome), 2);
});

const send = (response, body, headers = {}) =>
  response.writeHead(200, { "content-type": "text/html", ...headers }).end(page(body));

/** Answers the sign-in page and its API; false when the request is for another page. */
function signInPage(request, response) {
  if (request.url.startsWith("/api/")) {
    response.writeHead(204, { "set-cookie": "session=1; HttpOnly; Path=/" }).end();
  } else if (request.url === "/account/login") {
    send(
      response,
      `<p id="x">x</p><label>電子郵件<input></label><label>密碼<input type="password"></label>
       <button onclick="fetch('/api/v1/session', { method: 'POST' }).then(() => { location.href = '/dashboard/dashboard'; })">登入</button>`,
    );
  } else {
    return false;
  }
  return true;
}

test("a protected page is measured signed in, and the sign-in page never instead", async (t) => {
  const app = (request, response) => {
    if (signInPage(request, response)) return;
    if (/session=1/.test(request.headers.cookie ?? "")) send(response, '<p id="x">x</p>');
    else response.writeHead(302, { location: "/account/login" }).end();
  };
  const given = { prototype: '<p id="x">x</p>', frontend: app, url: "/private" };
  const credentials = { email: "a@example.com", password: "Aa1-not-a-real-secret" };
  const outcome = await run(t, { ...given, options: { credentials } });
  if (!outcome) return;
  same(outcome);

  // The sign-in page has an #x too, so only the path tells the two apart.
  const outside = await run(t, { ...given, options: NEVER_COMES });
  assert.deepEqual(outside.results, []);
  assert.equal(outside.errors.length, 2);
  assert.match(outside.errors[0], /ended on \/account\/login instead of \/private/);
  assert.equal(exitCode(outside), 2);
});

test("steps that navigate need the path they end on, and leaving it later is an error", async (t) => {
  const pages = {
    "/": '<a id="x" href="/next">x</a>',
    "/next": '<p id="x">x</p>',
    "/late":
      '<p id="x">x</p><script>onload = () => setTimeout(() => history.pushState(null, "", "/away"), 700)</script>',
  };
  const given = {
    prototype: '<p id="x">x</p>',
    frontend: (request, response) => send(response, pages[request.url]),
  };
  const elements = [{ name: "x", prototype: "#x", frontend: "p#x" }];
  const named = await run(t, { ...given, elements, steps: CLICK, path: "/next" });
  if (!named) return;
  same(named);
  const unnamed = await run(t, { ...given, elements, steps: CLICK, options: NEVER_COMES });
  assert.match(unnamed.errors[0], /ended on \/next instead of \/ .*"path"/);
  assert.equal(exitCode(unnamed), 2);
  const late = await run(t, { ...given, elements, url: "/late" });
  assert.match(late.errors[0], /ended on \/away instead of \/late/);
  assert.deepEqual(late.results, []);
});

test("a page reaches no other host, directly or by a redirect, and is still compared", async (t) => {
  if (skip) return t.skip(skip);
  const observer = await startObserver();
  t.after(() => observer.close());
  const direct = `http://direct.test:${observer.port}`;
  const hop = `http://hop.test:${observer.port}`;
  const outcome = await run(t, {
    prototype: `<p id="x">x</p><img src="${direct}/prototype">`,
    frontend: (request, response) => {
      if (request.url === "/hop") response.writeHead(302, { location: `${hop}/secret` }).end();
      else send(response, `<p id="x">x</p><img src="${direct}/frontend"><img src="/hop">`);
    },
    // Without the guard these names lead to the observer, which records every hit.
    options: { launchArgs: ["--host-resolver-rules=MAP *.test 127.0.0.1"] },
  });
  same(outcome);
  assert.deepEqual(observer.hits, []);
  // The context's guard records a bare origin, the proxy behind it a whole URL.
  assert.ok(outcome.refused.includes(direct), "the context guard saw the direct request");
  assert.ok(outcome.refused.includes(`${hop}/secret`), "the proxy saw the redirect");
  assert.match(formatReport(outcome), /^refused, not on this machine: .*direct\.test/m);
});

test("the command never prints the credentials, whether it works or fails", async (t) => {
  if (skip) return t.skip(skip);
  const [email, password] = ["who@example.com", "Aa1-not-a-real-secret"];
  const printed = [];
  t.mock.method(console, "log", (line) => printed.push(line));
  t.mock.method(console, "error", (line) => printed.push(line));
  const mapping = join(fixtures, "style-map.json");
  const view = {
    name: "v",
    prototype: { url: "pages/p.html" },
    frontend: { url: "/private" },
    elements: [{ name: "x", prototype: "#x", frontend: "#x" }],
  };
  writeFileSync(mapping, JSON.stringify({ views: [view] }));
  const designRoot = design("credentials", '<p id="x">x</p>');
  /** Runs the command against `handler`; resolves to its exit code and all it printed. */
  const command = async (handler, options = {}) => {
    const app = await listen(handler);
    try {
      const code = await main(
        [mapping, "--frontend", `http://localhost:${app.port}`],
        { COMPARE_EMAIL: email, COMPARE_PASSWORD: password },
        { designRoot, ...options },
      );
      const output = printed.splice(0).join("\n");
      for (const secret of [email, encodeURIComponent(email), password])
        assert.ok(!output.includes(secret), `it printed ${secret}`);
      return { code, output };
    } finally {
      await app.close();
    }
  };

  const works = await command(
    (request, response) => signInPage(request, response) || send(response, '<p id="x">x</p>'),
  );
  assert.equal(works.code, 0);
  assert.match(works.output, /0 difference/);

  const stuck = await command(
    (request, response) =>
      send(response, "<label>電子郵件<input></label><label>密碼<input disabled></label>"),
    NEVER_COMES,
  );
  assert.equal(stuck.code, 2);
  assert.match(stuck.output, /sign-in failed/);

  // The error names the address, and this page put what was typed into it.
  const leaky = await command((request, response) => {
    if (signInPage(request, response)) return;
    const location = `/of/${encodeURIComponent(email)}/${email}/${password}`;
    if (request.url === "/private") response.writeHead(302, { location }).end();
    else send(response, "");
  });
  assert.equal(leaky.code, 2);
  assert.match(leaky.output, /ended on \/of\/\[redacted\]/);
});

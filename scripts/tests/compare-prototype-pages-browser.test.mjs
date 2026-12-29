// Browser tests for scripts/compare-prototype-pages.mjs: a small design/ tree and a
// small product, opened in Playwright's Chromium. No backend is started; what the
// real one adds (scripts/prototype-pages/stack.mjs) is tried by running a batch.
// Locally, without a browser every test is skipped with the reason; under CI=true
// a missing browser fails instead.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";

import { openStage } from "../compare-prototype-impl.mjs";
import { comparePagesOf, parseBatch } from "../compare-prototype-pages.mjs";
import { createCleanup, listen, loadChromium } from "../compare-prototype-styles.mjs";

const fixtures = mkdtempSync(join(tmpdir(), "compare-pages-test-"));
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

const html = (body) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body>${body}</body></html>`;

/** Compares one state of two bodies; resolves to the lines found, the errors and the folder. */
async function run(t, { prototype, product, view = {}, rest = {}, stack = {} }) {
  const release = createCleanup();
  t.after(release);
  const root = join(fixtures, t.name.replace(/\W+/g, "-"));
  const file = join(root, "design/prototype/pages/p.html");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html(prototype));
  const app = await listen((request, response) =>
    response.writeHead(200, { "content-type": "text/html" }).end(html(product)),
  );
  release.add(app.close);
  const batch = parseBatch({
    views: [
      {
        name: "v",
        prototype: { url: "pages/p.html" },
        frontend: { url: "/" },
        width: 600,
        ...view,
      },
    ],
    ...rest,
  });
  const origin = `http://localhost:${app.port}`;
  const stage = await openStage({
    chromium,
    designRoot: join(root, "design"),
    frontend: origin,
    timeoutMs: 3000,
    track: release.add,
  });
  const out = join(root, "out");
  const { sorted, errors } = await comparePagesOf(batch, {
    views: batch.views,
    out,
    stage: { ...stage, signInAs: async () => undefined },
    stack: { origin, ...stack },
    accounts: { main: {} },
    log: () => {},
  });
  return { found: sorted.map(({ part, line }) => `${part} ${line}`), errors, out };
}

test("the same page has no difference, and both pictures are joined", async (t) => {
  if (skip) return t.skip(skip);
  const body = '<h1>Tasks</h1><button>New</button><input aria-label="Name" value="a">';
  const { found, errors, out } = await run(t, { prototype: body, product: body });
  assert.deepEqual(errors, []);
  assert.deepEqual(found, []);
  assert.ok(existsSync(join(out, "v.png")));
});

test("only what a person can see is compared", async (t) => {
  if (skip) return t.skip(skip);
  const { found } = await run(t, {
    prototype:
      '<p>Seen</p><p hidden>a</p><p style="opacity:0">b</p><span style="position:absolute;width:1px;height:1px;overflow:hidden">c</span><button style="display:none">d</button><input type="file" style="display:none">',
    product: '<p>Seen</p><div style="visibility:hidden"><button>e</button></div>',
  });
  assert.deepEqual(found, []);
});

test("a switch drawn by its label counts, and a star is no part of a name", async (t) => {
  if (skip) return t.skip(skip);
  const { found } = await run(t, {
    prototype:
      '<label>Isolation<input type="checkbox" checked style="opacity:0;width:0;height:0"></label><label for="n">Name <b>*</b></label><input id="n">',
    product:
      '<div>Isolation</div><button role="switch" aria-checked="true" aria-label="Isolation" style="width:20px;height:20px"></button><label for="n">Name <b aria-hidden="true">*</b></label><input id="n">',
  });
  assert.deepEqual(found, [
    'control differs: checkbox "Isolation" (on) -> switch "Isolation" (on)',
  ]);
});

test("the same steps are done on both sides, and where they lead is compared", async (t) => {
  if (skip) return t.skip(skip);
  const form = (extra) =>
    `<input id="n"><select id="s"><option>One</option><option>Two</option></select>
<input type="file" id="f"><p id="t">mark this word</p><p id="o"></p>
<div role="dialog" aria-label="Sure?" id="d" hidden><button>Yes</button></div>
<script>
const o = document.getElementById("o");
document.getElementById("f").addEventListener("change", async (e) => {
  o.textContent = e.target.files[0].name + " " + (await e.target.files[0].text());
});
document.getElementById("t").addEventListener("mouseup", () => {
  document.getElementById("d").hidden = false;
  document.getElementById("d").firstChild.textContent = String(getSelection());
  ${extra}
});
</script>`;
  const steps = [
    { fill: ["#n", "typed"] },
    { select: ["#s", "Two"] },
    { upload: ["#f", { name: "a.txt", mimeType: "text/plain", text: "inside" }] },
    { see: "text=a.txt inside" },
    { mark: ["#t", "word"] },
    { see: 'role=button[name="word"]' },
  ];
  const side = (url) => ({ url, steps });
  const { found, errors } = await run(t, {
    prototype: form(""),
    product: form(
      'history.replaceState(null, "", "?sure=1&demo=1"); document.querySelector("#d button").focus();',
    ),
    view: { prototype: side("pages/p.html?demo=1"), frontend: side("/") },
    rest: { scaffold: ["demo"] },
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(found, [
    "result address: none -> sure=1&demo=1",
    // Dragging over the text took the focus from the field on both sides.
    'result focus: none -> button "word"',
  ]);
});

test("a control's text of several lines is compared line by line", async (t) => {
  if (skip) return t.skip(skip);
  const code = (...lines) => `<textarea aria-label="Code">${lines.join("\n")}</textarea>`;
  const { found } = await run(t, {
    prototype: code("a:", "  b: 1", "  c: 2"),
    product: code("a:", "  b: 1", "  color: null", "  c: 2"),
  });
  assert.deepEqual(found, ['text "Code" only in the product:   color: null']);
});

test("what is hidden or ignored is left out, and only the asked parts are compared", async (t) => {
  if (skip) return t.skip(skip);
  const given = {
    prototype: '<nav>menu</nav><div class="demo">states</div><p>x</p><button>A</button>',
    product: "<header>other</header><p>y</p><button>B</button>",
    rest: {
      ignore: { prototype: ["nav"], frontend: ["header"] },
      hide: { prototype: [".demo"] },
    },
  };
  const { found } = await run(t, { ...given, view: { parts: ["words"] } });
  assert.deepEqual(found, ["words only in the prototype: x", "words only in the product: y"]);
});

test("the styles of the named elements are compared", async (t) => {
  if (skip) return t.skip(skip);
  const { found } = await run(t, {
    prototype: '<h1 style="font-size:28px">T</h1>',
    product: '<h1 style="font-size:24px">T</h1>',
    view: { elements: [{ name: "title", prototype: "h1", frontend: "h1" }] },
  });
  assert.deepEqual(found, ["style title font-size: 28px -> 24px"]);
});

test("a permission is taken away after loading and always given back", async (t) => {
  if (skip) return t.skip(skip);
  const calls = [];
  const { errors, out } = await run(t, {
    prototype: "<p>x</p>",
    product: "<p>x</p>",
    view: {
      without: [["user", "task.create"]],
      frontend: { url: "/", steps: [{ click: "#gone" }] },
    },
    stack: { taskDb: async (...args) => calls.push(args.join(" ")) },
  });
  assert.deepEqual(calls, [
    "drop-cell --role user --key task.create",
    "restore-cell --role user --key task.create",
  ]);
  assert.match(errors[0], /v frontend: step click "#gone" matches nothing/);
  assert.ok(existsSync(join(out, "v.png")), "a step that did not work is still pictured");
});

test("a state only the product has is pictured and not compared", async (t) => {
  if (skip) return t.skip(skip);
  const { found, errors, out } = await run(t, {
    prototype: "<p>x</p>",
    product: "<p>y</p>",
    view: { prototype: undefined },
  });
  assert.deepEqual([found, errors], [[], []]);
  assert.ok(existsSync(join(out, "v.png")));
});

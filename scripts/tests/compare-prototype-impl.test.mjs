// Tests for the pure parts of scripts/compare-prototype-impl.mjs. The browser
// run is covered by compare-prototype-impl-browser.test.mjs, which needs a
// Playwright Chromium. Run: node --test scripts/tests/
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  compareStyles,
  describeStyles,
  exitCode,
  formatReport,
  formatValues,
  main,
  parseArgs,
  notData,
  parseMapping,
  PROPERTIES,
  registeredElements,
} from "../compare-prototype-impl.mjs";

const SIDES = ["top", "right", "bottom", "left"];
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];
const BLACK = [0, 0, 0, 1];
const each = (names, name, value) =>
  Object.fromEntries(names.map((n, i) => [name(n), Array.isArray(value) ? value[i] : value]));

/** What the browser hands over for one element; `over` changes single parts. */
function raw({ radius = "0px", padding = "0px", width = "0px", style = "none", ...over } = {}) {
  return {
    box: [80, 26],
    styles: {
      ...each(CORNERS, (c) => `border-${c}-radius`, radius),
      ...each(SIDES, (s) => `padding-${s}`, padding),
      ...each(SIDES, (s) => `border-${s}-width`, width),
      ...each(SIDES, (s) => `border-${s}-style`, style),
      "font-family": "Inter, sans-serif",
      "font-size": "12px",
      "font-weight": "400",
      ...over.styles,
    },
    colors: {
      ...each(SIDES, (s) => `border-${s}-color`, [BLACK, BLACK, BLACK, BLACK]),
      "background-color": [0, 0, 0, 0],
      color: BLACK,
      ...over.colors,
    },
    ...(over.box ? { box: over.box } : {}),
  };
}
const differing = (a, b) => compareStyles(a, b).map((d) => d.property);

const element = (extra = {}) => ({
  name: "chip",
  prototype: ".chip",
  frontend: "button",
  ...extra,
});
const mapping = (extra = {}, view = {}) =>
  JSON.stringify({
    views: [
      {
        name: "preview",
        prototype: { url: "pages/p.html" },
        frontend: { url: "/p" },
        elements: [element(extra)],
        ...view,
      },
    ],
  });

test("the property set is fixed: radius, font, border, padding, background and text colour", () => {
  assert.deepEqual(PROPERTIES, [
    "border-radius",
    "font-family",
    "font-size",
    "font-weight",
    "border-width",
    "border-style",
    "border-color",
    "padding",
    "background-color",
    "color",
  ]);
});

test("equal styles have no difference, each changed property is named once with both values", () => {
  assert.deepEqual(compareStyles(raw(), raw()), []);
  const a = raw({ radius: "4px", padding: ["4px", "10px", "4px", "10px"] });
  const b = raw({ radius: "8px", padding: ["4px", "12px", "4px", "12px"] });
  assert.deepEqual(compareStyles(a, b), [
    { property: "border-radius", prototype: "4px", frontend: "8px" },
    { property: "padding", prototype: "4px 10px", frontend: "4px 12px" },
  ]);
  assert.deepEqual(differing(raw(), raw({ styles: { "font-size": "11.2px" } })), ["font-size"]);
  assert.deepEqual(differing(raw(), raw({ styles: { "font-weight": "700" } })), ["font-weight"]);
});

test("one differing corner or side is enough, printed in the shortest shorthand", () => {
  const b = raw({ radius: ["4px", "4px", "0px", "4px"] });
  assert.deepEqual(compareStyles(raw({ radius: "4px" }), b), [
    { property: "border-radius", prototype: "4px", frontend: "4px 4px 0px" },
  ]);
});

test("every way to write a pill is one shape, and a smaller radius is not that shape", () => {
  const pill = raw({ radius: "9999px" });
  assert.deepEqual(differing(pill, raw({ radius: "3.35544e+07px", box: [90, 30] })), []);
  assert.deepEqual(compareStyles(raw({ radius: "6px" }), pill), [
    { property: "border-radius", prototype: "6px", frontend: "full" },
  ]);
  // 50% of a square is a circle; 50% of anything else is an ellipse, not a pill.
  const dot = { box: [12, 12] };
  assert.deepEqual(
    differing(raw({ radius: "50%", ...dot }), raw({ radius: "9999px", ...dot })),
    [],
  );
  assert.deepEqual(differing(raw({ radius: "50%" }), pill), ["border-radius"]);
});

test("both axes of a corner count, in pixels and in percentages", () => {
  const pill = raw({ radius: "9999px" });
  assert.deepEqual(compareStyles(raw({ radius: "40px 4px" }), pill), [
    { property: "border-radius", prototype: "40px 4px", frontend: "full" },
  ]);
  const both = (a, b) => differing(raw({ radius: a }), raw({ radius: b }));
  assert.deepEqual(both("4px 40px", "40px 4px"), ["border-radius"]);
  assert.deepEqual(both("8px 4px", "8px"), ["border-radius"]);
  assert.deepEqual(both("8px 8px", "8px"), []);
  // On the 80x26 box 10% is 8px by 2.6px, and 50% is the ellipse 40px by 13px.
  assert.deepEqual(both("10%", "8px 2.6px"), []);
  assert.deepEqual(both("10%", "8px"), ["border-radius"]);
  assert.deepEqual(both("50%", "40px 13px"), []);
  assert.deepEqual(both("50% 13px", "50%"), []);
  assert.deepEqual(both("50% 4px", "9999px"), ["border-radius"]);
  // Two rounded corners of a tab draw half a pill; the same written value on
  // boxes of another size stays the same value.
  const tab = (value) => [value, "0px", "0px", value];
  assert.deepEqual(both(tab("9999px"), tab("13px")), []);
  assert.deepEqual(differing(raw({ radius: "8px" }), raw({ radius: "8px", box: [40, 16] })), []);
  assert.deepEqual(differing(raw({ radius: "50%" }), raw({ radius: "50%", box: [40, 16] })), []);
});

test("fonts are compared as whole lists, without case and quotes", () => {
  const font = (value) => raw({ styles: { "font-family": value } });
  assert.deepEqual(differing(font('"Inter", "Noto Sans TC"'), font("inter,noto sans tc")), []);
  assert.deepEqual(compareStyles(font("Inter, sans-serif"), font("Inter, monospace")), [
    { property: "font-family", prototype: "Inter, sans-serif", frontend: "Inter, monospace" },
  ]);
  const cjk = font('Inter, "Noto Sans TC", sans-serif');
  assert.deepEqual(differing(cjk, font("Inter, sans-serif")), ["font-family"]);
  // A prototype that only asks for a generic family takes any font of that kind ...
  const mono = '"JetBrains Mono", ui-monospace, Menlo, monospace';
  assert.deepEqual(differing(font("monospace"), font(mono)), []);
  assert.deepEqual(differing(font("monospace"), font("Inter, sans-serif")), ["font-family"]);
  // ... but a named prototype font is not met by a generic one.
  assert.deepEqual(differing(font(mono), font("ui-monospace, monospace")), ["font-family"]);
});

test("a short prototype font list matches the token list that continues it, not the reverse", () => {
  const font = (value) => raw({ styles: { "font-family": value } });
  const same = (a, b) => assert.deepEqual(differing(font(a), font(b)), []);
  const differ = (a, b) => assert.deepEqual(differing(font(a), font(b)), ["font-family"]);
  const sans = 'Inter, "Noto Sans TC", "PingFang TC", -apple-system, sans-serif';
  const serif = '"Crimson Pro", "Noto Serif TC", "Source Han Serif TC", Georgia, serif';
  same("Inter, sans-serif", sans);
  same('"Crimson Pro", serif', serif);
  differ(sans, "Inter, sans-serif");
  differ(serif, '"Crimson Pro", serif');
  differ("Inter, sans-serif", "Inter, monospace");
  differ("Inter, sans-serif", 'Inter, "JetBrains Mono", monospace');
  // The named families have to come first and in order, and both lists need a kind.
  differ('"Noto Sans TC", sans-serif', sans);
  differ('Inter, "PingFang TC", sans-serif', sans);
  differ("Inter", 'Inter, "Noto Sans TC"');
});

test("colours differ by what is painted: rounding and a fully transparent colour do not count", () => {
  const bg = (value) => raw({ colors: { "background-color": value } });
  assert.deepEqual(differing(bg([1, 0.5, 0, 1]), bg([0.9999, 0.5012, 0, 1])), []);
  assert.deepEqual(differing(bg([0, 0, 0, 0]), bg([1, 1, 1, 0])), []);
  assert.deepEqual(compareStyles(bg([0, 0, 0, 0]), bg([1, 0, 0, 0.5])), [
    { property: "background-color", prototype: "transparent", frontend: "rgb(255 0 0 / 0.5)" },
  ]);
  assert.deepEqual(differing(bg([1, 0, 0, 1]), bg([1, 0, 0, 0.9])), ["background-color"]);
});

test("a side without a border has no style or colour to compare", () => {
  const red = {
    colors: each(
      SIDES,
      (s) => `border-${s}-color`,
      [1, 2, 3, 4].map(() => [1, 0, 0, 1]),
    ),
  };
  assert.deepEqual(differing(raw(), raw(red)), []);
  assert.deepEqual(differing(raw(), raw({ width: "2px", style: "solid", ...red })), [
    "border-width",
  ]);
  const solid = raw({ width: "2px", style: "solid" });
  assert.deepEqual(differing(solid, raw({ width: "2px", style: "dashed", ...red })), [
    "border-style",
    "border-color",
  ]);
});

test("describeStyles gives every property a value for the ui-design table", () => {
  const values = describeStyles(raw({ radius: "6px", width: "2px", style: "solid" }));
  assert.deepEqual(Object.keys(values), PROPERTIES);
  assert.equal(values["border-radius"], "6px");
  assert.equal(values["border-color"], "rgb(0 0 0)");
  assert.equal(values["font-family"], "Inter, sans-serif");
  assert.equal(describeStyles(raw())["border-color"], "none");
});

test("parseMapping fills the defaults", () => {
  const [view] = parseMapping(mapping()).views;
  assert.equal(view.width, 1470);
  assert.deepEqual(view.prototype.steps, []);
  assert.deepEqual(view.frontend.steps, []);
  assert.deepEqual(view.elements[0].dataColors, []);
  assert.deepEqual(view.elements[0].exceptions, []);
});

test("parseMapping refuses what it cannot compare instead of skipping it", () => {
  const refuses = (text, pattern) => assert.throws(() => parseMapping(text), pattern);
  refuses("{", /not JSON/);
  refuses("{}", /views/);
  refuses('{"views":[]}', /views/);
  refuses(mapping({}, { elements: [] }), /elements/);
  refuses(mapping({ exception: [] }), /unknown key exception/);
  refuses(mapping({ frontend: "" }), /frontend/);
  refuses(mapping({}, { width: "390" }), /width/);
  refuses(mapping({}, { frontend: { url: "http://example.com/" } }), /url/);
  refuses(mapping({}, { frontend: { url: "//example.com/" } }), /url/);
  refuses(mapping({}, { prototype: { url: "../system/MASTER.md" } }), /url/);
  refuses(mapping({}, { prototype: { url: "pages/p.html", steps: [{ eval: "x" }] } }), /step/);
  refuses(
    mapping({}, { prototype: { url: "pages/p.html", steps: [{ click: "a", dblclick: "b" }] } }),
    /step/,
  );
});

test("each step takes its own arguments", () => {
  const file = { name: "a.json", mimeType: "application/json", text: "[]" };
  const parsed = (steps) =>
    parseMapping(mapping({}, { prototype: { url: "pages/p.html", steps } })).views[0].prototype
      .steps;
  assert.deepEqual(parsed([{ click: "#a" }, { fill: ["#b", ""] }, { upload: ["#c", file] }]), [
    { action: "click", selector: "#a", args: [] },
    { action: "fill", selector: "#b", args: [""] },
    { action: "upload", selector: "#c", args: [file] },
  ]);
  const wrong = [{ fill: "#b" }, { fill: ["#b"] }, { press: ["#b", "a", "b"] }, { click: ["#a"] }];
  wrong.push({ upload: ["#c", "a.json"] }, { upload: ["#c", { ...file, path: "/etc/hosts" }] });
  for (const step of wrong) assert.throws(() => parsed([step]), /steps\[0\]/);
});

test("path names the page the steps end on, without a query", () => {
  const side = (over) => mapping({}, { frontend: { url: "/list", ...over } });
  assert.equal(parseMapping(side({})).views[0].frontend.path, "/list");
  assert.equal(parseMapping(side({ url: "/list?q=1#a" })).views[0].frontend.path, "/list");
  assert.equal(parseMapping(side({ path: "/detail" })).views[0].frontend.path, "/detail");
  assert.throws(() => parseMapping(side({ path: "/detail?id=1" })), /path/);
  assert.throws(() => parseMapping(side({ path: "//example.com" })), /path/);
  const prototype = { url: "pages/p.html?a=1", path: "pages/q.html" };
  assert.equal(parseMapping(mapping({}, { prototype })).views[0].prototype.path, "pages/q.html");
});

test("notData names what a fixed token painted in both themes", () => {
  const refusal =
    "color is the design token --color-error; use a task whose colours are no design tokens, or register an exception with the approved value";
  const RED = [1, 0, 0, 1];
  const BLUE = [0, 0, 1, 1];
  const side = (color, tokens) => ({ raw: raw({ colors: { color } }), tokens });
  const light = { "--color-error": RED, "--color-ink": BLACK };
  const dark = { "--color-error": BLUE, "--color-ink": RED };
  const judged = (a, b, more = [{}, {}]) =>
    notData(["color"], [side(a, { ...light, ...more[0] }), side(b, { ...dark, ...more[1] })]);
  assert.deepEqual(judged(RED, BLUE), [refusal]);
  // A task colour that meets one token in light and another in dark is still data.
  assert.deepEqual(judged(RED, RED), []);
  assert.deepEqual(judged([0, 1, 0, 1], [0, 1, 0, 1]), []);
  // The default palette shares values with some tokens (--data-entity-1 is
  // --color-primary): nothing tells the two apart, so that is refused as well.
  const shared = [{ "--data-entity-1": RED }, { "--data-entity-1": BLUE }];
  assert.deepEqual(judged(RED, BLUE, shared), [refusal]);
  // A palette colour that is no other token is data.
  const own = [{ "--data-entity-2": [0, 1, 0, 1] }, { "--data-entity-2": [0, 1, 1, 1] }];
  assert.deepEqual(judged([0, 1, 0, 1], [0, 1, 1, 1], own), []);
});

test("one border side in a token colour is enough to refuse border-color as data", () => {
  const [RED, BLUE, TASK] = [
    [1, 0, 0, 1],
    [0, 0, 1, 1],
    [0, 1, 0, 1],
  ];
  const side = (error, top) => ({
    raw: raw({
      width: "1px",
      style: "solid",
      colors: each(SIDES, (s) => `border-${s}-color`, [top, TASK, TASK, TASK]),
    }),
    tokens: { "--color-error": error },
  });
  const judged = (light, dark) => notData(["border-color"], [side(RED, light), side(BLUE, dark)]);
  assert.equal(judged(RED, BLUE).length, 1);
  assert.match(judged(RED, BLUE)[0], /^border-color is the design token --color-error;/);
  assert.deepEqual(judged(TASK, TASK), []);
  // The token in one theme only is a coincidence of the task's colour.
  assert.deepEqual(judged(RED, TASK), []);
});

test("only a colour can be data, and an exception names its row and the approved values", () => {
  const refuses = (extra, pattern) => assert.throws(() => parseMapping(mapping(extra)), pattern);
  refuses({ dataColors: ["border-radius"] }, /dataColors/);
  const excepted = (properties) => ({ exceptions: [{ id: "E-1", properties }] });
  refuses({ exceptions: [{ properties: { "border-radius": "8px" } }] }, /id/);
  refuses(excepted({}), /properties/);
  refuses(excepted(["border-radius"]), /properties/);
  refuses(excepted({ radius: "8px" }), /radius/);
  refuses(excepted({ "border-radius": 8 }), /border-radius/);
  refuses(excepted({ "border-radius": "" }), /border-radius/);
  refuses(excepted({ color: { light: "rgb(0 0 0)" } }), /dark/);
  refuses(excepted({ color: { light: "a", dark: "b", dim: "c" } }), /dim/);
  refuses({ dataColors: ["color"], ...excepted({ color: "rgb(0 0 0)" }) }, /color .*dataColors/);
  const [view] = parseMapping(mapping(excepted({ "border-radius": " 8px " }))).views;
  assert.deepEqual(view.elements[0].exceptions, [
    { id: "E-1", approved: { "border-radius": { light: "8px", dark: "8px" } } },
  ]);
});

test("registeredElements reads the 區塊 of the rows of the two exception tables only", () => {
  const markdown = [
    "| X-1 | a |",
    "### 已核可例外",
    "| 編號 | 區塊 | 差異 |",
    "| :--- | :--- | :--- |",
    "| E-1 | chip、`list badge` | radius |",
    "### 待維護者確認",
    "| `M5` | delete | x |",
    "## 元件與 design token",
    "| X-2 | c |",
  ].join("\n");
  assert.deepEqual(
    [...registeredElements(markdown)],
    [
      ["E-1", ["chip", "list badge"]],
      ["M5", ["delete"]],
    ],
  );
});

test("parseArgs reads the mapping and the frontend origin, on this machine only", () => {
  assert.deepEqual(parseArgs(["a.json"]), {
    mapping: "a.json",
    frontend: "http://localhost:5173",
    prototypeOnly: false,
  });
  assert.equal(
    parseArgs(["a.json", "--frontend", "http://127.0.0.1:9/"]).frontend,
    "http://127.0.0.1:9",
  );
  assert.equal(parseArgs(["--prototype-only", "a.json"]).prototypeOnly, true);
  assert.throws(() => parseArgs([]), /usage/);
  assert.throws(() => parseArgs(["a.json", "b.json"]), /usage/);
  assert.throws(() => parseArgs(["a.json", "--limit", "3"]), /usage/);
  assert.throws(() => parseArgs(["a.json", "--frontend", "https://example.com"]), /this machine/);
});

const radius = { property: "border-radius", prototype: "6px", frontend: "full" };
const color = { property: "color", prototype: "rgb(0 0 0)", frontend: "rgb(255 0 0)" };
const result = (theme, extra) => ({
  view: "preview",
  element: "chip",
  theme,
  dataColors: [],
  exceptions: [],
  diffs: [],
  ...extra,
});

test("the report counts unregistered differences and folds one seen in both themes", () => {
  const results = [result("light", { diffs: [radius] }), result("dark", { diffs: [radius] })];
  const text = formatReport({ results, errors: [] });
  assert.equal(text.match(/border-radius: 6px -> full/g).length, 1);
  assert.match(text, /DIFF preview › chip \[light, dark\] border-radius: 6px -> full/);
  assert.match(text, /TOTAL: 1 element\(s\), 1 difference\(s\)/);
  assert.equal(exitCode({ results, errors: [] }), 1);
});

test("data colours and exceptions do not fail, and both are printed", () => {
  const extra = {
    diffs: [radius, color],
    dataColors: ["color"],
    exceptions: [
      {
        id: "E-1",
        approved: {
          "border-radius": { light: "full", dark: "full" },
          padding: { light: "4px", dark: "4px" },
        },
      },
    ],
  };
  const results = [result("light", extra), result("dark", extra)];
  const text = formatReport({ results, errors: [] });
  assert.match(text, /not compared: text content/);
  assert.match(text, /DATA preview › chip \[light, dark\] color: rgb\(0 0 0\) -> rgb\(255 0 0\)/);
  assert.match(text, /EXCEPTION E-1 preview › chip \[light, dark\] border-radius: 6px -> full/);
  assert.match(text, /EXCEPTION E-1 preview › chip \[light, dark\] padding: no difference/);
  assert.match(text, /0 difference\(s\)/);
  assert.equal(exitCode({ results, errors: [] }), 0);
});

test("an exception covers only the value it approves, in the theme it approves it for", () => {
  const approving = (light, dark) => {
    const exceptions = [{ id: "E-1", approved: { "border-radius": { light, dark } } }];
    const results = ["light", "dark"].map((theme) =>
      result(theme, { diffs: [radius], exceptions }),
    );
    return { results, errors: [] };
  };
  const wrong = approving("8px", "8px");
  assert.equal(exitCode(wrong), 1);
  assert.match(
    formatReport(wrong),
    /^DIFF preview › chip \[light, dark\] border-radius: 6px -> full \(E-1 approves 8px\)$/m,
  );
  assert.doesNotMatch(formatReport(wrong), /^EXCEPTION/m);

  const half = approving("full", "8px");
  assert.equal(exitCode(half), 1);
  assert.match(formatReport(half), /^DIFF preview › chip \[dark\] border-radius/m);
  assert.match(formatReport(half), /^EXCEPTION E-1 preview › chip \[light\] border-radius/m);
  assert.equal(exitCode(approving("full", "full")), 0);
});

test("an error outweighs everything, and nothing compared is an error too", () => {
  const errors = ["preview › chip: matches nothing"];
  assert.equal(exitCode({ results: [result("light", { diffs: [radius] })], errors }), 2);
  assert.equal(exitCode({ results: [], errors: [] }), 2);
  assert.match(formatReport({ results: [], errors }), /ERROR preview › chip: matches nothing/);
});

test("refused requests are listed once per origin and do not fail the run", () => {
  const outcome = {
    results: [result("light"), result("dark")],
    errors: [],
    refused: ["https://fonts.example", "http://a.test:1/x?q=1", "http://a.test:1/y", "b.test:443"],
  };
  assert.equal(
    formatReport(outcome).match(/^refused.*$/m)[0],
    "refused, not on this machine: https://fonts.example, http://a.test:1, b.test:443",
  );
  assert.equal(exitCode(outcome), 0);
});

test("the size is compared where the mapping asks for it, as the box the browser draws", () => {
  const [small, large] = [raw({ box: [16, 16] }), raw({ box: [18, 18] })];
  assert.deepEqual(compareStyles(small, large), []);
  assert.deepEqual(compareStyles(small, large, { size: true }), [
    { property: "size", prototype: "16px 16px", frontend: "18px 18px" },
  ]);
  assert.deepEqual(compareStyles(small, raw({ box: [16.02, 16] }), { size: true }), []);
  assert.equal("size" in describeStyles(small), false);
  assert.equal(describeStyles(small, { size: true }).size, "16px 16px");
});

test("size is a switch, and only an element that has it takes an approved size", () => {
  const exceptions = [{ id: "E-1", properties: { size: "16px 16px" } }];
  const [view] = parseMapping(mapping({ size: true, exceptions })).views;
  assert.equal(view.elements[0].size, true);
  assert.equal(parseMapping(mapping()).views[0].elements[0].size, false);
  assert.throws(() => parseMapping(mapping({ size: "16px" })), /size must be true or false/);
  assert.throws(() => parseMapping(mapping({ exceptions })), /size: true/);
});

test("formatValues prints one row per element, and a second one where dark differs", () => {
  const light = Object.fromEntries(PROPERTIES.map((p) => [p, "1px"]));
  const text = formatValues([
    { view: "v", element: "same", theme: "light", values: light },
    { view: "v", element: "same", theme: "dark", values: light },
    { view: "v", element: "two", theme: "light", values: light },
    { view: "v", element: "two", theme: "dark", values: { ...light, color: "rgb(1 1 1)" } },
  ]);
  assert.match(text, /v › same \[light, dark\]: border-radius 1px; font-family 1px/);
  assert.match(text, /v › two \[dark\]: color rgb\(1 1 1\)$/m);
});

test("the command exits 2, with the reason, before it opens a browser", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "compare-impl-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const said = [];
  t.mock.method(console, "error", (line) => said.push(line));
  const run = async (content, env = {}) => {
    const path = join(dir, "style-map.json");
    writeFileSync(path, content);
    assert.equal(await main([path], env), 2);
    return said.pop();
  };
  assert.equal(await main([], {}), 2);
  assert.match(said.pop(), /usage/);
  assert.equal(await main([join(dir, "missing.json")], {}), 2);
  assert.match(said.pop(), /missing\.json/);
  assert.match(await run("[]"), /must be an object/);
  assert.match(await run(mapping(), { COMPARE_EMAIL: "a@example.com" }), /COMPARE_PASSWORD/);

  const excepted = mapping({ exceptions: [{ id: "E-9", properties: { padding: "4px" } }] });
  assert.match(await run(excepted), /ui-design\.md/);
  const table = (row) =>
    writeFileSync(join(dir, "ui-design.md"), `### 已核可例外\n| 編號 | 區塊 |\n${row}\n`);
  table("| E-1 | chip |");
  assert.match(await run(excepted), /E-9 is in no exception table/);
  // The row exists, but it is about something else than this element.
  table("| E-9 | delete、bypass chip |");
  assert.match(await run(excepted), /E-9 .*區塊.* does not name "chip"/);
});

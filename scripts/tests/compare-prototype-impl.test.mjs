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
  parseMapping,
  PROPERTIES,
  registeredIds,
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

test("fonts are compared by the first family, not by the fallbacks behind it", () => {
  const font = (value) => raw({ styles: { "font-family": value } });
  assert.deepEqual(differing(font('"Inter", system-ui'), font("inter, Arial, sans-serif")), []);
  assert.deepEqual(differing(font("Inter, sans-serif"), font("Lora, sans-serif")), ["font-family"]);
  // A prototype that only asks for a generic family takes any font of that kind ...
  const mono = '"JetBrains Mono", ui-monospace, Menlo, monospace';
  assert.deepEqual(differing(font("monospace"), font(mono)), []);
  assert.deepEqual(differing(font("monospace"), font("Inter, sans-serif")), ["font-family"]);
  // ... but a named prototype font is not met by a generic one.
  assert.deepEqual(differing(font(mono), font("ui-monospace, monospace")), ["font-family"]);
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
  assert.equal(values["font-family"], "Inter");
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

test("only a colour can be data, and an exception names its row and known properties", () => {
  const refuses = (extra, pattern) => assert.throws(() => parseMapping(mapping(extra)), pattern);
  refuses({ dataColors: ["border-radius"] }, /dataColors/);
  refuses({ exceptions: [{ properties: ["border-radius"] }] }, /id/);
  refuses({ exceptions: [{ id: "E-1", properties: [] }] }, /properties/);
  refuses({ exceptions: [{ id: "E-1", properties: ["radius"] }] }, /radius/);
});

test("registeredIds reads the rows of the two exception tables only", () => {
  const markdown = [
    "| X-1 | a |",
    "### 已核可例外",
    "| 編號 | 區塊 |",
    "| :--- | :--- |",
    "| E-1 | a |",
    "### 待維護者確認",
    "| `M5` | b |",
    "## 元件與 design token",
    "| X-2 | c |",
  ].join("\n");
  assert.deepEqual([...registeredIds(markdown)], ["E-1", "M5"]);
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
    exceptions: [{ id: "E-1", properties: ["border-radius", "padding"] }],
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

test("an error outweighs everything, and nothing compared is an error too", () => {
  const errors = ["preview › chip: matches nothing"];
  assert.equal(exitCode({ results: [result("light", { diffs: [radius] })], errors }), 2);
  assert.equal(exitCode({ results: [], errors: [] }), 2);
  assert.match(formatReport({ results: [], errors }), /ERROR preview › chip: matches nothing/);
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
  assert.equal(await main([join(dir, "missing.json")], {}), 2);
  assert.match(said.pop(), /missing\.json/);
  assert.match(await run("[]"), /must be an object/);
  assert.match(await run(mapping(), { COMPARE_EMAIL: "a@example.com" }), /COMPARE_PASSWORD/);

  const excepted = mapping({ exceptions: [{ id: "E-9", properties: ["padding"] }] });
  assert.match(await run(excepted), /ui-design\.md/);
  writeFileSync(join(dir, "ui-design.md"), "### 已核可例外\n| E-1 | a |\n");
  assert.match(await run(excepted), /not in the exception tables .*: E-9/);
});

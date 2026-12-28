/**
 * The whole configuration and its two text formats (design D1, D2; spec
 * task-label-config 「兩種格式來回不失真」「設定內容與設定欄位共用同一份設定」
 * 「讀進帶舊設定的設定會清掉它」).
 */
import { describe, expect, it } from "vitest";

import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import {
  type ConfigDraft,
  type ConfigFormat,
  fromConfigDocument,
  keptOnTypes,
  normalizeConfigDocument,
  parseConfigText,
  serializeConfig,
  toConfigDocument,
} from "./config-document";
import { taskConfigCatalog, validateTaskConfig } from "./validate-task-config";

const CATALOG = taskConfigCatalog(OPTIONS_ZH);

/** A three-level tree with ids that look like a number and a boolean. */
const TREE = [
  {
    id: "emotion",
    name: "情緒",
    color: null,
    children: [
      {
        id: "001",
        name: "正向",
        color: null,
        children: [{ id: "yes", name: "開心", color: "#10B981", children: [] }],
      },
      { id: "negative", name: "負向", color: "#EF4444", children: [] },
    ],
  },
  { id: "other", name: "其他", color: "#F59E0B", children: [] },
];

const MULTI_LABEL: ConfigDraft = {
  inputTypeKey: "single_item",
  outputTypeKeys: ["multi_label"],
  outputSettings: { multi_label: { label_options: TREE, max_selections: 2, allow_bypass: true } },
  itemNames: [],
};

const NO_LIMIT: ConfigDraft = {
  ...MULTI_LABEL,
  outputSettings: { multi_label: { label_options: TREE, max_selections: 0, allow_bypass: false } },
};

const INTEGRATED: ConfigDraft = {
  inputTypeKey: "item_pair",
  outputTypeKeys: ["entity_recognition", "relation_identification"],
  outputSettings: {
    entity_recognition: {
      entities: [{ name: "PER", color: "#6366F1" }],
      snap_unit: "word",
      allow_overlapping: true,
      allow_bypass: true,
    },
    relation_identification: { relation_types: ["works_for"], allow_bypass: true },
  },
  itemNames: ["前提", ""],
};

const TABLE: [string, ConfigDraft][] = [
  ["a three-level tree with max_selections 2", MULTI_LABEL],
  ["a tree with max_selections 0", NO_LIMIT],
  ["item names and the integrated entity source", INTEGRATED],
];

const FORMATS: ConfigFormat[] = ["yaml", "json"];

/** Serializes the draft, parses it back and reads it into store values. */
function roundTrip(draft: ConfigDraft, format: ConfigFormat) {
  const parsed = parseConfigText(serializeConfig(toConfigDocument(draft, CATALOG), format), format);
  if (!("value" in parsed)) throw new Error(`syntax error ${JSON.stringify(parsed)}`);
  return parsed.value;
}

describe("toConfigDocument", () => {
  it("lists the outputs in the chosen order with input_type, without item_names for a single item", () => {
    expect(toConfigDocument(MULTI_LABEL, CATALOG)).toEqual({
      input_type: "single_item",
      outputs: [
        {
          type: "multi_label",
          config: { label_options: TREE, max_selections: 2, allow_bypass: true },
        },
      ],
    });
  });

  it("writes item_names as typed for an item pair, and source_output only when integrated", () => {
    const document = toConfigDocument(INTEGRATED, CATALOG);

    expect(document.item_names).toEqual(["前提", ""]);
    expect(document.outputs[1]?.config).toEqual({
      relation_types: ["works_for"],
      allow_bypass: true,
      source_output: "entity_recognition",
    });
    expect(document.outputs[0]?.config).not.toHaveProperty("source_output");
  });

  it("does not record source_output when the relation is chosen alone", () => {
    const alone: ConfigDraft = {
      ...INTEGRATED,
      outputTypeKeys: ["relation_identification"],
      outputSettings: { relation_identification: { relation_types: [], allow_bypass: true } },
    };

    expect(toConfigDocument(alone, CATALOG).outputs[0]?.config).not.toHaveProperty("source_output");
  });

  it("does not change the draft", () => {
    const before = structuredClone(INTEGRATED);

    toConfigDocument(INTEGRATED, CATALOG);

    expect(INTEGRATED).toEqual(before);
  });
});

describe("[03-02-S171] the two formats round-trip", () => {
  it.each(TABLE.flatMap(([name, draft]) => FORMATS.map((f) => [name, f, draft] as const)))(
    "%s in %s",
    (_name, format, draft) => {
      const value = roundTrip(draft, format);
      const selection = { inputType: draft.inputTypeKey ?? "", outputTypes: draft.outputTypeKeys };

      expect(validateTaskConfig(value, selection, CATALOG)).toEqual([]);
      expect(fromConfigDocument(value, CATALOG)).toEqual({
        outputSettings: draft.outputSettings,
        itemNames: draft.itemNames,
      });
    },
  );

  it.each(TABLE)("%s survives YAML → JSON → YAML", (_name, draft) => {
    const yamlOnce = roundTrip(draft, "yaml");
    const json = parseConfigText(serializeConfig(yamlOnce, "json"), "json");
    if (!("value" in json)) throw new Error("JSON did not parse");
    const yamlAgain = parseConfigText(serializeConfig(json.value, "yaml"), "yaml");
    if (!("value" in yamlAgain)) throw new Error("YAML did not parse");

    expect(fromConfigDocument(yamlAgain.value, CATALOG)).toEqual({
      outputSettings: draft.outputSettings,
      itemNames: draft.itemNames,
    });
  });

  it("keeps ids that look like a number or a boolean as strings", () => {
    const text = serializeConfig(toConfigDocument(MULTI_LABEL, CATALOG), "yaml");

    expect(text).toContain('id: "001"');
    const parsed = parseConfigText(text, "yaml");
    if (!("value" in parsed)) throw new Error("YAML did not parse");
    const tree = fromConfigDocument(parsed.value, CATALOG).outputSettings.multi_label
      ?.label_options;
    expect(JSON.stringify(tree)).toContain('"id":"001"');
    expect(JSON.stringify(tree)).toContain('"id":"yes"');
  });
});

describe("[03-02-S153] reading in a free-text config with a retired key", () => {
  it("removes the retired key and fills the two instructions in the current language", () => {
    const text = [
      "input_type: single_item",
      "outputs:",
      "  - type: free_text",
      "    config:",
      "      show_reference_to_annotator: true",
      "      max_length: 300",
      "      allow_bypass: true",
    ].join("\n");
    const parsed = parseConfigText(text, "yaml");
    if (!("value" in parsed)) throw new Error("YAML did not parse");

    const document = normalizeConfigDocument(parsed.value, CATALOG);

    expect(
      validateTaskConfig(
        document,
        { inputType: "single_item", outputTypes: ["free_text"] },
        CATALOG,
      ),
    ).toEqual([]);
    expect(fromConfigDocument(document, CATALOG).outputSettings).toEqual({
      free_text: {
        input_instruction: "請閱讀以下內容",
        output_instruction: "請輸入回答",
        max_length: 300,
        allow_bypass: true,
      },
    });
  });

  it("does not fill a blank instruction, which the checker still stops", () => {
    const document = normalizeConfigDocument(
      {
        input_type: "single_item",
        outputs: [
          { type: "free_text", config: { input_instruction: "   ", show_reference: true } },
        ],
      },
      CATALOG,
    );

    expect(
      validateTaskConfig(
        document,
        { inputType: "single_item", outputTypes: ["free_text"] },
        CATALOG,
      ),
    ).toEqual([
      {
        path: ["outputs", 0, "config", "input_instruction"],
        code: "blank_text",
        outputType: "free_text",
      },
    ]);
  });

  it("leaves outputs it cannot read for the checker and does not change its input", () => {
    const raw = { input_type: "single_item", outputs: [1, { type: "nope", config: { a: 1 } }] };
    const before = structuredClone(raw);

    expect(normalizeConfigDocument(raw, CATALOG)).toEqual(before);
    expect(raw).toEqual(before);
  });
});

describe("parseConfigText: YAML errors", () => {
  it.each([
    ["a repeated key", "input_type: a\noutputs: []\ninput_type: b\n", 3, 1, "duplicate_key"],
    [
      "an unclosed quote, at the quote",
      'input_type: a\noutputs: []\nx: "oops\ny: 1\n',
      3,
      4,
      "syntax",
    ],
    ["a custom tag", "input_type: !shout a\n", 1, 13, "tag"],
    ["a YAML 1.1 tag the core schema does not take", "input_type: !!binary aGk=\n", 1, 13, "tag"],
  ])("reports %s with its line and column", (_name, text, line, col, kind) => {
    expect(parseConfigText(text, "yaml")).toEqual({ syntaxError: { line, col, kind } });
  });

  it("reports more aliases than the limit at the first alias", () => {
    let text = "a: &a [x, x, x, x, x, x, x, x, x, x]\n";
    let previous = "a";
    for (const name of ["b", "c", "d", "e", "f", "g"]) {
      text += `${name}: &${name} [${Array(10).fill(`*${previous}`).join(", ")}]\n`;
      previous = name;
    }

    expect(parseConfigText(text, "yaml")).toEqual({
      syntaxError: { line: 2, col: 8, kind: "alias" },
    });
  });

  it("reads YAML 1.2 core values: yes stays text, 001 is a number unless quoted", () => {
    expect(parseConfigText("a: yes\nb: 001\nc: '001'\n", "yaml")).toEqual({
      value: { a: "yes", b: 1, c: "001" },
    });
  });
});

describe("parseConfigText: JSON errors", () => {
  it.each([
    ["a trailing comma", '{\n  "input_type": "a",\n  "outputs": [],\n}', 3, 16],
    ["a trailing comma in a list", '{\n  "outputs": [1, 2,]\n}', 2, 19],
    ["a key without quotes", '{\n  "input_type": "a",\n  outputs: []\n}', 3, 3],
    ["single quotes", "{\n  'input_type': \"a\"\n}", 2, 3],
    ["YAML block style", "input_type: a\n", 1, 1],
  ])("reports %s with its line and column", (_name, text, line, col) => {
    expect(parseConfigText(text, "json")).toEqual({ syntaxError: { line, col, kind: "syntax" } });
  });

  it("reports a repeated key, which JSON.parse would let through", () => {
    expect(parseConfigText('{"a": 1,\n "a": 2}', "json")).toEqual({
      syntaxError: { line: 2, col: 2, kind: "duplicate_key" },
    });
  });

  it("reads valid JSON", () => {
    expect(parseConfigText('{"a": [1, "001", true, null]}', "json")).toEqual({
      value: { a: [1, "001", true, null] },
    });
  });
});

describe("serializeConfig", () => {
  it("writes JSON with two-space indentation", () => {
    expect(serializeConfig({ a: [1] }, "json")).toBe('{\n  "a": [\n    1\n  ]\n}');
  });

  it("does not turn a repeated object into a YAML alias", () => {
    const shared = { name: "x", color: "#10B981" };

    expect(serializeConfig({ a: shared, b: shared }, "yaml")).not.toMatch(/[&*]/);
  });
});

describe("parseConfigText: more syntax errors", () => {
  it.each([
    ["an unclosed double quote", '{"a": "b', "json"],
    ["an unclosed single quote", "a: 'b", "yaml"],
    ["an escaped closing quote", '{"a": "b\\"', "json"],
    ["a trailing comma", '{"a": [1, 2,]}', "json"],
    ["a trailing comma in an object", '{"a": 1,}', "json"],
    ["a comment", '{"a": 1} # note', "json"],
    ["an alias", "a: &x 1\nb: *x\nc: *y", "yaml"],
    ["an explicit tag", "a: !nope 1", "yaml"],
    ["a plain word", '{"a": nope}', "json"],
    ["a block scalar", "a: |\n  text", "json"],
  ] as const)("reports %s as a syntax error with a position", (_name, text, format) => {
    const parsed = parseConfigText(text, format);

    expect("syntaxError" in parsed).toBe(true);
  });

  it("reports an alias with its own kind and the others as syntax", () => {
    expect(parseConfigText("a: *y", "yaml")).toMatchObject({ syntaxError: { kind: "alias" } });
    expect(parseConfigText("a: !nope 1", "yaml")).toMatchObject({ syntaxError: { kind: "tag" } });
    expect(parseConfigText("a: [1", "yaml")).toMatchObject({ syntaxError: { kind: "syntax" } });
  });

  it("reads JSON that is also YAML", () => {
    expect(parseConfigText("[]", "json")).toEqual({ value: [] });
    expect(parseConfigText("", "yaml")).toEqual({ value: null });
  });
});

describe("keptOnTypes", () => {
  const documentOf = (values: Record<string, unknown>) => ({
    input_type: "single_item",
    outputs: Object.entries(values).map(([type, allow_bypass]) => ({
      type,
      config: allow_bypass === undefined ? {} : { allow_bypass },
    })),
  });
  const KEYS = ["sequence_tagging", "single_label", "relation_identification"];

  it("names the types whose switch was turned off and stays on, in the chosen order", () => {
    const document = documentOf({
      relation_identification: false,
      single_label: false,
      sequence_tagging: false,
    });

    expect(keptOnTypes(document, KEYS, CATALOG)).toEqual([
      "sequence_tagging",
      "relation_identification",
    ]);
  });

  it.each([
    ["on", true],
    ["not written", undefined],
    ["null", null],
    ["a text", "no"],
  ])("names none when it is %s", (_name, value) => {
    expect(keptOnTypes(documentOf({ sequence_tagging: value }), KEYS, CATALOG)).toEqual([]);
  });

  it("reads nothing out of a document that is not shaped as one", () => {
    for (const document of [null, "x", { outputs: 1 }, { outputs: [1, { type: 2 }] }])
      expect(keptOnTypes(document, KEYS, CATALOG)).toEqual([]);
  });
});

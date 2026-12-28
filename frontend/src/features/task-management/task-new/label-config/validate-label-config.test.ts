/**
 * The step-two settings checker (design D1; spec task-label-config 「第二步的設定檢查」
 * 「檢查結果有固定的代碼與位置」「序列標註不接受允許重疊」). The backend's
 * `validate_output_settings` answers the same shared case list, so the two
 * checkers cannot drift; NaN and Infinity, which JSON cannot carry, are tested
 * here only. A last group checks that the test stand-in declarations match
 * the shipped `output_settings.json`.
 */
import { describe, expect, it } from "vitest";

import type {
  TaskCreationOptionsData,
  TaskOutputSettings,
} from "@/api/generated/label-suite.schemas";

import caseList from "../../../../../../backend/tests/unit/task/output_settings_cases.json";
import shipped from "../../../../../../backend/app/modules/task/output_settings.json?raw";
import { OPTIONS_EN, OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { validateLabelConfig } from "./validate-label-config";
import { declarationFromCase, settingsCases } from "./validation-cases.test-helper";

const CASES = settingsCases(caseList);

/** Every output type's stand-in declaration in one language, by key. */
function standIns(options: TaskCreationOptionsData): Record<string, TaskOutputSettings> {
  return Object.fromEntries(
    options.categories.flatMap((category) =>
      category.outputTypes.map((type) => [type.key, type.settings] as const),
    ),
  );
}

function declarationOf(key: string): TaskOutputSettings {
  const declaration = standIns(OPTIONS_ZH)[key];
  if (declaration === undefined) throw new Error(`no stand-in declaration for ${key}`);
  return declaration;
}

describe("validateLabelConfig: the shared case list", () => {
  it("has cases to run", () => {
    expect(CASES.length).toBeGreaterThan(50);
  });

  it.each(CASES.map((item) => [item.name, item] as const))("%s", (_name, item) => {
    const declaration = declarationFromCase(item.declaration);
    const before = structuredClone(item.settings);

    const problems = validateLabelConfig(item.outputType, declaration, item.settings);

    expect(problems).toEqual(
      item.expected.map((problem) => ({ outputType: item.outputType, ...problem })),
    );
    expect(item.settings).toEqual(before);
  });
});

describe("validateLabelConfig: values JSON cannot carry", () => {
  const declaration = declarationOf("multi_label");
  const tree = [{ id: "a", name: "a", color: null, children: [] }];

  it.each([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
  ])("treats %s as wrong_type for a number field", (_name, value) => {
    expect(
      validateLabelConfig("multi_label", declaration, {
        label_options: tree,
        max_selections: value,
      }),
    ).toEqual([{ outputType: "multi_label", path: ["max_selections"], code: "wrong_type" }]);
  });

  it("treats NaN as wrong_type for a dimension bound", () => {
    const single = declarationOf("single_dimension");

    expect(
      validateLabelConfig("single_dimension", single, {
        dimension_name: "score",
        min: Number.NaN,
        max: 5,
        step: 1,
      }),
    ).toEqual([{ outputType: "single_dimension", path: ["min"], code: "wrong_type" }]);
  });

  it("returns wrong_type at the root when the settings are not an object", () => {
    expect(validateLabelConfig("multi_label", declaration, [])).toEqual([
      { outputType: "multi_label", path: [], code: "wrong_type" },
    ]);
  });
});

describe("validateLabelConfig: shapes the shared list leaves to each checker", () => {
  it("treats a label tree, a tag list and a dimension list that are not arrays as wrong_type", () => {
    expect(
      validateLabelConfig("multi_label", declarationOf("multi_label"), { label_options: {} }),
    ).toEqual([{ outputType: "multi_label", path: ["label_options"], code: "wrong_type" }]);
    expect(
      validateLabelConfig("relation_identification", declarationOf("relation_identification"), {
        relation_types: "causes",
      }),
    ).toEqual([
      { outputType: "relation_identification", path: ["relation_types"], code: "wrong_type" },
    ]);
  });

  it("treats a tree node that is not an object as wrong_type at that node", () => {
    expect(
      validateLabelConfig("multi_label", declarationOf("multi_label"), {
        label_options: [{ id: "a", name: "a", color: null, children: ["x"] }],
      }),
    ).toEqual([
      { outputType: "multi_label", path: ["label_options", 0, "children", 0], code: "wrong_type" },
    ]);
  });

  it("treats a dimension name that is not text as wrong_type", () => {
    expect(
      validateLabelConfig("single_dimension", declarationOf("single_dimension"), {
        dimension_name: 5,
        min: 1,
        max: 5,
        step: 1,
      }),
    ).toEqual([{ outputType: "single_dimension", path: ["dimension_name"], code: "wrong_type" }]);
  });

  it("does not check an optional dimension the settings leave out", () => {
    const single = declarationOf("single_dimension");
    const optional = {
      ...single,
      fields: single.fields.map((field) =>
        field.kind === "dimension" ? { ...field, required: false } : field,
      ),
    };

    expect(validateLabelConfig("single_dimension", optional, {})).toEqual([]);
  });
});

describe("validateLabelConfig: the shipped declarations", () => {
  it("[03-02-S150] rejects allow_overlapping on sequence tagging instead of turning it off", () => {
    const settings = {
      entities: [{ name: "PER", color: "#EC4899" }],
      snap_unit: "character",
      allow_overlapping: false,
      allow_bypass: true,
    };

    expect(
      validateLabelConfig("sequence_tagging", declarationOf("sequence_tagging"), settings),
    ).toEqual([
      { outputType: "sequence_tagging", path: ["allow_overlapping"], code: "rejected_key" },
    ]);
    expect(settings.allow_overlapping).toBe(false);
  });

  it("標籤名稱重複不擋: repeated label names are no problem", () => {
    const settings = {
      label_options: [
        { name: "positive", color: "#10B981" },
        { name: "positive", color: "#F59E0B" },
      ],
      allow_bypass: true,
    };

    expect(validateLabelConfig("single_label", declarationOf("single_label"), settings)).toEqual(
      [],
    );
  });

  it("finds no problem in any default, in either language", () => {
    for (const options of [OPTIONS_ZH, OPTIONS_EN]) {
      for (const [key, declaration] of Object.entries(standIns(options))) {
        const defaults: Record<string, unknown> = {};
        for (const field of declaration.fields) {
          if (field.kind === "dimension") {
            const keys = field.dimensionKeys;
            defaults[keys.name] = field.default.name;
            defaults[keys.min] = field.default.min;
            defaults[keys.max] = field.default.max;
            defaults[keys.step] = field.default.step;
          } else {
            defaults[field.key] = field.default;
          }
        }
        expect(validateLabelConfig(key, declaration, defaults)).toEqual([]);
      }
    }
  });
});

/** The shipped file's localized values, picked for one language. */
type Locale = "zh-TW" | "en";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pick(value: unknown, locale: Locale): unknown {
  return isRecord(value) ? value[locale] : value;
}

/** One shipped field as the backend sends it in `locale`. */
function localizedField(raw: unknown, locale: Locale, alwaysOnKeys: readonly unknown[]): unknown {
  if (!isRecord(raw)) throw new Error("shipped field is not an object");
  const field: Record<string, unknown> = { ...raw };
  field.label = pick(raw.label, locale);
  field.hint = raw.hint === undefined ? null : pick(raw.hint, locale);
  if ("addLabel" in raw) field.addLabel = pick(raw.addLabel, locale);
  if (raw.kind === "tag_list")
    field.placeholder = raw.placeholder === undefined ? null : pick(raw.placeholder, locale);
  if (raw.kind === "boolean") field.alwaysOn = alwaysOnKeys.includes(raw.key);
  if (raw.kind === "text") field.default = pick(raw.default, locale);
  if (Array.isArray(raw.options)) {
    field.options = raw.options.map((option: unknown) =>
      isRecord(option) ? { value: option.value, label: pick(option.label, locale) } : option,
    );
  }
  return field;
}

/** A shipped template with each `text` field's value picked for `locale`, as the backend sends it. */
function localizedTemplate(template: unknown, fields: unknown[], locale: Locale): unknown {
  if (!isRecord(template)) return template;
  const textKeys = new Set(
    fields.flatMap((field) => (isRecord(field) && field.kind === "text" ? [field.key] : [])),
  );
  return Object.fromEntries(
    Object.entries(template).map(([key, value]) => [
      key,
      textKeys.has(key) ? pick(value, locale) : value,
    ]),
  );
}

function shippedDeclarations(locale: Locale): Record<string, unknown> {
  const file: unknown = JSON.parse(shipped);
  if (!isRecord(file) || !Array.isArray(file.outputTypes) || !Array.isArray(file.commonFields)) {
    throw new Error("output_settings.json is not shaped as expected");
  }
  const common: unknown[] = file.commonFields;
  return Object.fromEntries(
    file.outputTypes.map((entry: unknown): [string, unknown] => {
      if (
        !isRecord(entry) ||
        !Array.isArray(entry.fields) ||
        !Array.isArray(entry.rejectedKeys) ||
        !Array.isArray(entry.alwaysOnKeys)
      ) {
        throw new Error("shipped output type is not shaped as expected");
      }
      const { key, alwaysOnKeys, ...rest } = entry;
      if (typeof key !== "string") throw new Error("shipped output type has no key");
      const own: unknown[] = entry.fields;
      return [
        key,
        {
          ...rest,
          template: localizedTemplate(entry.template, entry.fields, locale),
          fields: [...own, ...common].map((field) =>
            localizedField(field, locale, Array.isArray(alwaysOnKeys) ? alwaysOnKeys : []),
          ),
          rejectedKeys: entry.rejectedKeys.map((item: unknown) =>
            isRecord(item) ? { key: item.key, message: pick(item.message, locale) } : item,
          ),
        },
      ];
    }),
  );
}

describe("the test stand-in declarations", () => {
  it.each([
    ["zh-TW", OPTIONS_ZH],
    ["en", OPTIONS_EN],
  ] as const)("equal the shipped output_settings.json in %s", (locale, options) => {
    expect(standIns(options)).toEqual(shippedDeclarations(locale));
  });
});

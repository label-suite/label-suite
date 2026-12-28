/**
 * A settings value's defaults and the read-in clean-up (design D5, D6; spec
 * task-label-config 「讀進帶舊設定的設定會清掉它」「自由文字沒有顯示參考答案的設定」).
 */
import { describe, expect, it } from "vitest";

import type { TaskOutputSettings } from "@/api/generated/label-suite.schemas";

import { OPTIONS_EN, OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { defaultSettings, keepAlwaysOn, normalizeLoadedSettings } from "./output-config";
import { validateLabelConfig } from "./validate-label-config";

function declarationOf(key: string, options = OPTIONS_ZH): TaskOutputSettings {
  const found = options.categories
    .flatMap((category) => category.outputTypes)
    .find((type) => type.key === key);
  if (found === undefined) throw new Error(`no stand-in declaration for ${key}`);
  return found.settings;
}

describe("defaultSettings", () => {
  it("[03-02-S152] gives free text exactly four keys, none of them a reference-answer switch", () => {
    const settings = defaultSettings(declarationOf("free_text"));

    expect(Object.keys(settings)).toEqual([
      "input_instruction",
      "output_instruction",
      "max_length",
      "allow_bypass",
    ]);
    expect(settings).toEqual({
      input_instruction: "請閱讀以下內容",
      output_instruction: "請輸入回答",
      max_length: 512,
      allow_bypass: true,
    });
  });

  it("takes the texts in the declaration's language", () => {
    expect(defaultSettings(declarationOf("free_text", OPTIONS_EN))).toMatchObject({
      input_instruction: "Read the following content",
      output_instruction: "Enter your response",
    });
  });

  it("spreads a single dimension into its four flat keys", () => {
    expect(defaultSettings(declarationOf("single_dimension"))).toEqual({
      dimension_name: "score",
      min: 1,
      max: 5,
      step: 1,
      allow_bypass: true,
    });
  });

  it("copies the defaults deeply, so editing the value leaves the declaration alone", () => {
    const declaration = declarationOf("sequence_tagging");
    const settings = defaultSettings(declaration);
    const entities = settings.entities;
    if (!Array.isArray(entities)) throw new Error("entities should be a list");
    entities.push({ name: "MISC", color: "#000000" });

    const field = declaration.fields[0];
    expect(field?.kind === "label_list" ? field.default : null).toHaveLength(3);
  });

  it("passes the checker for every shipped output type", () => {
    for (const category of OPTIONS_ZH.categories) {
      for (const type of category.outputTypes) {
        expect(
          validateLabelConfig(type.key, type.settings, defaultSettings(type.settings)),
        ).toEqual([]);
      }
    }
  });
});

describe("normalizeLoadedSettings", () => {
  it("[03-02-S153] removes the retired reference-answer keys, fills the missing instructions and passes the checker", () => {
    const declaration = declarationOf("free_text");
    const loaded = { show_reference: true, show_reference_to_annotator: false, max_length: 300 };

    const normalized = normalizeLoadedSettings(declaration, loaded);

    expect(normalized).toEqual({
      input_instruction: "請閱讀以下內容",
      output_instruction: "請輸入回答",
      max_length: 300,
      allow_bypass: true,
    });
    expect(validateLabelConfig("free_text", declaration, normalized)).toEqual([]);
    expect(loaded).toEqual({
      show_reference: true,
      show_reference_to_annotator: false,
      max_length: 300,
    });
  });

  it("空白的說明不被補值: keeps a blank instruction, which the checker then stops", () => {
    const declaration = declarationOf("free_text");

    const normalized = normalizeLoadedSettings(declaration, {
      input_instruction: "  ",
      output_instruction: "請輸入回答",
    });

    expect(normalized.input_instruction).toBe("  ");
    expect(validateLabelConfig("free_text", declaration, normalized)).toEqual([
      { outputType: "free_text", path: ["input_instruction"], code: "blank_text" },
    ]);
  });

  it("leaves a rejected key for the checker to report", () => {
    const declaration = declarationOf("sequence_tagging");

    const normalized = normalizeLoadedSettings(declaration, { allow_overlapping: true });

    expect(normalized.allow_overlapping).toBe(true);
    expect(validateLabelConfig("sequence_tagging", declaration, normalized)).toEqual([
      { outputType: "sequence_tagging", path: ["allow_overlapping"], code: "rejected_key" },
    ]);
  });

  it("fills a missing single dimension, but not part of one that is present", () => {
    const declaration = declarationOf("single_dimension");

    expect(normalizeLoadedSettings(declaration, {})).toMatchObject({
      dimension_name: "score",
      min: 1,
      max: 5,
      step: 1,
    });
    expect(normalizeLoadedSettings(declaration, { dimension_name: "x", min: 0, max: 3 })).toEqual({
      dimension_name: "x",
      min: 0,
      max: 3,
      allow_bypass: true,
    });
  });
});

describe("keepAlwaysOn", () => {
  const ENTITIES = [{ name: "PER", color: "#6366F1" }];

  it("turns a switch the platform keeps on back on, and nothing else", () => {
    const settings = { entities: ENTITIES, allow_overlapping: false, allow_bypass: false };

    expect(keepAlwaysOn(declarationOf("entity_recognition"), settings)).toEqual({
      entities: ENTITIES,
      allow_overlapping: false,
      allow_bypass: true,
    });
    expect(settings.allow_bypass).toBe(false);
  });

  it.each([
    ["already on", "entity_recognition", { allow_bypass: true }],
    ["not written", "entity_recognition", { entities: ENTITIES }],
    ["null, which the checker refuses", "entity_recognition", { allow_bypass: null }],
    ["a text, which the checker refuses", "entity_recognition", { allow_bypass: "no" }],
    ["a type that may turn it off", "single_label", { allow_bypass: false }],
  ])("returns the same object when it is %s", (_name, key, settings) => {
    expect(keepAlwaysOn(declarationOf(key), settings)).toBe(settings);
  });

  it("cleans up settings read in from elsewhere too", () => {
    const loaded = { entities: ENTITIES, allow_bypass: false };

    expect(normalizeLoadedSettings(declarationOf("sequence_tagging"), loaded).allow_bypass).toBe(
      true,
    );
    expect(normalizeLoadedSettings(declarationOf("single_label"), loaded).allow_bypass).toBe(false);
  });
});

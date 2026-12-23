/**
 * When a basic-info save asks first and what the dialog lists (task-settings-edit
 * design D11; ui-design §影響確認; clarification Q4, Q65).
 */
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { storedDataset } from "./basic-info/basic-dataset";
import { settingsData } from "./settings-fixtures.test-helper";
import { impactDialog, impactRows, needsImpactCheck } from "./impact-plan";
import type { BasicInfoValues } from "./settings-edit-store";

function translator(lng: string) {
  const t = i18n.getFixedT(lng, "taskDetail");
  return (key: string, options?: Record<string, unknown>) => t(key, options ?? {});
}

const NAMES = new Map([
  ["a", "類型甲"],
  ["b", "類型乙"],
]);
const nameOf = (key: string) => NAMES.get(key) ?? key;

const BASE: BasicInfoValues = {
  name: "客服對話意圖標記",
  categoryKeys: ["classification", "generation"],
  inputTypeKey: "single_item",
  outputTypeKeys: ["single_label", "free_text"],
  data: storedDataset(settingsData()),
};

describe("needsImpactCheck", () => {
  it("is false for the name, the field roles and the thread alone", () => {
    expect(needsImpactCheck(BASE, { ...BASE, name: "新名稱" })).toBe(false);
    const other = settingsData({ fieldRoles: { message: "input" }, listTitle: "message" });
    expect(needsImpactCheck(BASE, { ...BASE, data: storedDataset(other) })).toBe(false);
  });

  it("is true once any of the three choices changes", () => {
    expect(needsImpactCheck(BASE, { ...BASE, categoryKeys: ["classification"] })).toBe(true);
    expect(needsImpactCheck(BASE, { ...BASE, inputTypeKey: "item_pair" })).toBe(true);
    expect(needsImpactCheck(BASE, { ...BASE, outputTypeKeys: ["multi_label", "free_text"] })).toBe(
      true,
    );
  });

  it("does not count the same choices in another order as a change", () => {
    expect(
      needsImpactCheck(BASE, {
        ...BASE,
        categoryKeys: ["generation", "classification"],
        outputTypeKeys: ["free_text", "single_label"],
      }),
    ).toBe(false);
  });
});

describe("impactDialog", () => {
  it("lists the resets when there are any, and asks plainly when there are none", () => {
    const resets = [{ setting: "samplingValue" as const, current: 30, after: 18 }];

    expect(impactDialog(resets)).toEqual({ kind: "reset", resets });
    expect(impactDialog([])).toEqual({ kind: "noReset" });
  });
});

describe("impactRows", () => {
  it("words each reset with the setting's name and both values", () => {
    const t = translator("zh-TW");

    expect(
      impactRows([{ setting: "samplingValue", current: 1200, after: 18 }], t, "zh-TW", nameOf),
    ).toEqual([
      {
        key: "samplingValue",
        setting: "每回合抽樣筆數",
        current: "每回合 1,200 筆",
        after: "每回合 18 筆",
      },
    ]);
  });

  it("follows the interface language", () => {
    const t = translator("en");

    expect(
      impactRows([{ setting: "samplingValue", current: 30, after: 18 }], t, "en", nameOf),
    ).toEqual([
      {
        key: "samplingValue",
        setting: "Per-round sample count",
        current: "30 items",
        after: "18 items",
      },
    ]);
  });

  it("names each target threshold by its output type and writes the whole values", () => {
    const t = translator("zh-TW");

    expect(
      impactRows(
        [
          { setting: "samplingValue", current: 15, after: 18 },
          { setting: "agreementThreshold", outputType: "a", current: 0.798, after: 0.8 },
          { setting: "agreementThreshold", outputType: "b", current: 0.9, after: 0.75 },
        ],
        t,
        "zh-TW",
        nameOf,
      ),
    ).toEqual([
      {
        key: "samplingValue",
        setting: "每回合抽樣筆數",
        current: "每回合 15 筆",
        after: "每回合 18 筆",
      },
      { key: "agreementThreshold.a", setting: "類型甲 目標門檻", current: "0.798", after: "0.80" },
      { key: "agreementThreshold.b", setting: "類型乙 目標門檻", current: "0.90", after: "0.75" },
    ]);
  });

  it("never writes a very small target threshold as 0", () => {
    expect(
      impactRows(
        [{ setting: "agreementThreshold", outputType: "a", current: 1e-101, after: 0.8 }],
        translator("zh-TW"),
        "zh-TW",
        nameOf,
      ),
    ).toMatchObject([{ current: `0.${"0".repeat(100)}1`, after: "0.80" }]);
  });

  it("names a target threshold in English", () => {
    expect(
      impactRows(
        [{ setting: "agreementThreshold", outputType: "a", current: 1e-7, after: 0.8 }],
        translator("en"),
        "en",
        () => "Entity Recognition",
      ),
    ).toMatchObject([
      { setting: "Entity Recognition Target threshold", current: "0.0000001", after: "0.80" },
    ]);
  });
});

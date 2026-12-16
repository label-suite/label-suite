/**
 * Step three's prefill and sample-count check (design D6; clarification Q3,
 * Q7, Q10; spec task-creation 「抽樣筆數依大分類預填」「抽樣筆數沒過時下一步不能點」).
 */
import { describe, expect, it } from "vitest";

import { checkSampling, prefillSampling } from "./startup-rules";

/** The ratios the creation options give: classification and generation. */
const CLASSIFICATION = 0.12;
const GENERATION = 0.18;

describe("prefillSampling", () => {
  it("[03-02-S176] (rule half) 100 records with classification only is 12", () => {
    expect(prefillSampling(100, [CLASSIFICATION])).toBe(12);
  });

  it("[03-02-S177] (rule half) takes the highest ratio of the chosen categories: 18, not 12", () => {
    expect(prefillSampling(100, [CLASSIFICATION, GENERATION])).toBe(18);
  });

  it("資料集剛好 2 筆時預填 0 (rule half)", () => {
    expect(prefillSampling(2, [CLASSIFICATION])).toBe(0);
  });

  it("沒手改過時依新的資料重算 (rule half): 200 records with classification and generation is 36", () => {
    expect(prefillSampling(200, [CLASSIFICATION, GENERATION])).toBe(36);
  });

  it("reads the ratio only from its argument", () => {
    expect(prefillSampling(100, [0.2])).toBe(20);
    expect(prefillSampling(100, [])).toBe(0);
  });
});

describe("checkSampling", () => {
  it.each([
    ["", "blank"],
    ["2.5", "blank"],
    ["1e2", "blank"],
    [" ", "blank"],
    ["0", "belowOne"],
    ["-2", "belowOne"],
    ["100", "notLess"],
    ["101", "notLess"],
    ["99", "ok"],
    ["1", "ok"],
  ] as const)("%j against 100 records is %s", (raw, expected) => {
    expect(checkSampling(raw, 100)).toBe(expected);
  });
});

/**
 * The one sentence for how far a task's reviews are (reviewer-list-summary
 * ui-design §摘要怎麼寫; spec 04-01 §每個數字都要寫出計數主體與分母): the list and
 * the dashboard both write it. The numbers and the kind of agreement are the
 * platform's; nothing here counts output types.
 */
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage, i18n } from "./i18n";
import { coverageText, reviewSummaryText, type ReviewFigures } from "./review-summary";

/** Four units: one waiting, one in dispute, two settled; no agreement applies. */
function figures(overrides: Partial<ReviewFigures> = {}): ReviewFigures {
  return { unitCount: 4, pendingCount: 1, disputedCount: 1, agreement: null, ...overrides };
}

const NO_FIGURE = { value: null, metCount: null, thresholdCount: null } as const;
const value = (n: number) => ({ ...NO_FIGURE, kind: "value", value: n }) as const;
const passed = (metCount: number, thresholdCount: number) =>
  ({ ...NO_FIGURE, kind: "passed", metCount, thresholdCount }) as const;
const UNAVAILABLE = { ...NO_FIGURE, kind: "unavailable" } as const;

/** The sentence in `language`. */
async function sentence(source: ReviewFigures, language: "zh-TW" | "en" = "zh-TW") {
  await changeInterfaceLanguage(language);
  return reviewSummaryText(source, i18n.getFixedT(language, "common"));
}

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

describe("審核員的任務摘要", () => {
  it.each([
    ["zh-TW", "任務覆蓋 3 / 4 個審核單位 · 待審 1 個 · 爭議中 1 個"],
    ["en", "Task coverage 3 / 4 review units · 1 pending · 1 disputed"],
  ] as const)("[04-01-S137] 任務摘要由狀態推導 (%s)", async (language, words) => {
    expect(await sentence(figures(), language)).toBe(words);
  });

  it("[04-01-S139] 沒有任何審核紀錄也要推導", async () => {
    expect(await sentence(figures({ unitCount: 15, pendingCount: 15, disputedCount: 0 }))).toBe(
      "任務覆蓋 0 / 15 個審核單位 · 待審 15 個",
    );
  });

  it("[04-01-S142] 任務層級數字帶分母: no percentage of its own, and the agreement last", async () => {
    const words = await sentence(figures({ agreement: value(0.81) }));

    expect(words).toBe("任務覆蓋 3 / 4 個審核單位 · 待審 1 個 · 爭議中 1 個 · IAA 0.81");
    expect(words).not.toContain("%");
  });

  it("[04-01-S143] 待審與爭議只在大於零時顯示", async () => {
    const source = figures({ pendingCount: 0, disputedCount: 0, agreement: UNAVAILABLE });

    expect(await sentence(source)).toBe("任務覆蓋 4 / 4 個審核單位 · IAA 無法計算");
  });

  it.each([
    ["two of three", passed(2, 3), " · IAA 2/3 達標", " · IAA 2/3 passed"],
    ["none finished", UNAVAILABLE, " · IAA 無法計算", " · IAA unavailable"],
    ["one type", value(0.81), " · IAA 0.81", " · IAA 0.81"],
    ["none applies", null, "", ""],
  ])(
    "[04-01-S229] 好幾種輸出類型的 IAA 寫達標數: %s",
    async (_what, agreement, chinese, english) => {
      const source = figures({ agreement });

      expect(await sentence(source)).toBe(
        `任務覆蓋 3 / 4 個審核單位 · 待審 1 個 · 爭議中 1 個${chinese}`,
      );
      expect(await sentence(source, "en")).toBe(
        `Task coverage 3 / 4 review units · 1 pending · 1 disputed${english}`,
      );
    },
  );

  it("一種有門檻加一種沒有: writes the platform's counts, 0/2 too", async () => {
    expect(await sentence(figures({ agreement: passed(1, 1) }))).toMatch(/IAA 1\/1 達標$/);
    expect(await sentence(figures({ agreement: passed(0, 2) }))).toMatch(/IAA 0\/2 達標$/);
  });

  it("puts a comma between thousands in both languages", async () => {
    const source = figures({ unitCount: 200000, pendingCount: 1112, disputedCount: 1036 });

    expect(await sentence(source)).toBe(
      "任務覆蓋 198,888 / 200,000 個審核單位 · 待審 1,112 個 · 爭議中 1,036 個",
    );
    expect(await sentence(source, "en")).toBe(
      "Task coverage 198,888 / 200,000 review units · 1,112 pending · 1,036 disputed",
    );
  });

  it("沒有單位時是 0 / 0", async () => {
    expect(await sentence(figures({ unitCount: 0, pendingCount: 0, disputedCount: 0 }))).toBe(
      "任務覆蓋 0 / 0 個審核單位",
    );
  });

  // The task detail page's formatThreshold gives the same: 0.745 is 0.75 there, not the 0.74 of toFixed.
  it.each([
    [0.745, "0.75"],
    [0.8, "0.80"],
    [1, "1.00"],
    [0, "0.00"],
    [-0.126, "-0.13"],
  ])("rounds an agreement of %d as the task detail page does", async (n, words) => {
    expect(await sentence(figures({ agreement: value(n) }))).toMatch(
      new RegExp(`IAA ${words.replace(".", "\\.")}$`),
    );
  });

  it("the first part alone names what is counted and its denominator, for the bar", () => {
    expect(coverageText(figures(), i18n.getFixedT("zh-TW", "common"))).toBe(
      "任務覆蓋 3 / 4 個審核單位",
    );
  });
});

/**
 * The words of the label distribution (reviewer-list-rows ui-design
 * §標記分布統計的寫法; spec 04-01 第 72 條), in both languages.
 */
import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";

import type { ReviewListStatisticsData } from "@/api/generated/label-suite.schemas";
import { i18n } from "@/lib/i18n";

import { distributionText, type DistributionText } from "./distribution-text";
import { statistics } from "./review-fixtures.test-helper";

const words = (language: "zh-TW" | "en"): TFunction<"annotationList"> =>
  i18n.getFixedT(language, "annotationList");

/** Everything a reader sees of one output type, in one line of text. */
function plain({ prefix, counts, hasMore, sentence }: DistributionText): string {
  const labels = counts.map(({ head, tail }) => head + tail).join(" ");
  return `${prefix ?? ""}${sentence ?? labels}${hasMore ? " …" : ""}`;
}

function written(
  stats: Partial<ReviewListStatisticsData>,
  { language = "zh-TW", type = null }: { language?: "zh-TW" | "en"; type?: string | null } = {},
): string {
  return plain(distributionText(statistics(stats), type, words(language)));
}

const THREE = {
  name: null,
  mean: 13 / 3,
  std: Math.sqrt(2) / 3,
  lower: 13 / 3 - Math.sqrt(2) / 2,
  upper: 13 / 3 + Math.sqrt(2) / 2,
};

describe("distributionText", () => {
  it("[04-01-S154] 分布統計依次數排序 (1): in the platform's order, joined by dots", () => {
    expect(written({})).toBe("正面×2 · 負面×1");
  });

  it("[04-01-S154] 分布統計依次數排序 (2): the ten given, then 「…」, and a cut name keeps its count", () => {
    const long = `${"長".repeat(40)}…`;
    const counts = Array.from({ length: 10 }, (_, index) => ({
      name: index === 0 ? long : `類型${String(index)}`,
      count: 1200 - index,
    }));
    const text = written({ presentation: "spans", counts, hasMore: true });

    expect(text.startsWith(`${long}×1200 · 類型1×1199 · `)).toBe(true);
    expect(text.endsWith("類型9×1191 · …")).toBe(true);
    expect(text.split(" · ")).toHaveLength(11);
  });

  it("ends without a dot when nothing is left out", () => {
    expect(written({ counts: [{ name: "正面", count: 3 }] })).toBe("正面×3");
  });

  it("binds ×N to the last two characters of the name, whole characters", () => {
    const { counts } = distributionText(
      statistics({
        counts: [
          { name: "非常正面", count: 2 },
          { name: "好👍🏽", count: 1 },
          { name: "A", count: 1 },
        ],
      }),
      null,
      words("zh-TW"),
    );
    expect(counts.map(({ head, tail }) => [head, tail])).toEqual([
      ["非常", "正面×2 ·"],
      ["", "好👍🏽×1 ·"],
      ["", "A×1"],
    ]);
  });

  it.each([
    ["zh-TW", "平均 4.33、標準差 0.47，±1.5 標準差範圍 3.626~5.040"],
    ["en", "mean 4.33, SD 0.47, ±1.5 SD range 3.626~5.040"],
  ] as const)("[04-01-S200] 單維度的分布統計 (%s)", (language, text) => {
    const stats = { presentation: "scores", counts: [], dimensions: [THREE] } as const;
    expect(written({ ...stats, dimensions: [THREE], counts: [] }, { language })).toBe(text);
  });

  it.each([
    ["zh-TW", ["效價：平均 4.33", "喚醒：平均 0.00"]],
    ["en", ["效價: mean 4.33", "喚醒: mean 0.00"]],
  ] as const)("[04-01-S201] 多維度的分布統計每個維度一行 (%s)", (language, starts) => {
    const text = written(
      {
        presentation: "scores",
        counts: [],
        dimensions: [
          { ...THREE, name: "效價" },
          { name: "喚醒", mean: -0.001, std: 0, lower: -0.0001, upper: 0 },
        ],
      },
      { language },
    );
    const lines = text.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines.map((line, index) => line.startsWith(starts[index] ?? "?"))).toEqual([true, true]);
    // A number that rounds to nothing has no sign.
    expect(text).not.toContain("-0.000");
  });

  it("[04-01-S202] 多種輸出類型的分布統計分段寫", () => {
    expect([
      written({}, { type: "單一標籤" }),
      written({ presentation: "text", counts: [] }, { type: "自由文字" }),
      written({ presentation: "text", counts: [] }, { type: "Free Text", language: "en" }),
    ]).toEqual([
      "單一標籤：正面×2 · 負面×1",
      "自由文字：自由文本任務——請並列比對各標記員結果",
      "Free Text: Free-text task — compare annotator answers side by side",
    ]);
  });

  it.each(["labels", "scores", "spans", "relations"] as const)(
    "writes 「（無）」 when nobody's answer counts (%s)",
    (presentation) => {
      const nothing = { presentation, counts: [], dimensions: [] };
      expect(written(nothing)).toBe("（無）");
      expect(written(nothing, { language: "en" })).toBe("(none)");
    },
  );
});

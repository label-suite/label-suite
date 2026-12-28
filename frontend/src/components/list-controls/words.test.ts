import { beforeAll, describe, expect, it } from "vitest";

import { i18n, initI18n } from "@/lib/i18n";
import type { SortKind } from "@/lib/list-sort";

import { directionKey, firstDirection, spacedLabel } from "./words";

const WORDS: readonly [SortKind, string, string, string, string][] = [
  ["date", "舊到新", "新到舊", "oldest first", "newest first"],
  ["name", "筆劃少到多", "筆劃多到少", "fewest strokes first", "most strokes first"],
  ["text", "A 到 Z", "Z 到 A", "A to Z", "Z to A"],
  ["number", "少到多", "多到少", "low to high", "high to low"],
  ["rate", "低到高", "高到低", "low to high", "high to low"],
  ["duration", "短到長", "長到短", "shortest first", "longest first"],
  ["id", "小到大", "大到小", "low to high", "high to low"],
  ["severity", "輕到重", "重到輕", "least severe first", "most severe first"],
];

describe("words of the list controls", () => {
  beforeAll(() => {
    initI18n();
  });

  it.each(WORDS)("八種方向的字: %s", (kind, zhAsc, zhDesc, enAsc, enDesc) => {
    const zh = i18n.getFixedT("zh-TW", "listControls");
    const en = i18n.getFixedT("en", "listControls");

    expect(zh(directionKey(kind, "asc"))).toBe(zhAsc);
    expect(zh(directionKey(kind, "desc"))).toBe(zhDesc);
    expect(en(directionKey(kind, "asc"))).toBe(enAsc);
    expect(en(directionKey(kind, "desc"))).toBe(enDesc);
  });

  it("starts a date from the newest, and every other kind from the lowest", () => {
    expect(WORDS.map(([kind]) => firstDirection(kind))).toEqual([
      "desc",
      "asc",
      "asc",
      "asc",
      "asc",
      "asc",
      "asc",
      "asc",
    ]);
  });

  it.each([
    ["狀態", "zh-TW", "狀態"],
    ["IAA 狀態", "zh-TW", " IAA 狀態"],
    ["樣本 ID", "zh-TW", "樣本 ID "],
    ["IAA", "zh-TW", " IAA "],
    ["Sample ID", "en", "Sample ID"],
  ])("欄位名稱是英數時留一格: %s in %s", (label, language, spaced) => {
    expect(spacedLabel(label, language)).toBe(spaced);
  });
});

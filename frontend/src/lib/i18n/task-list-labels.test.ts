/**
 * The task list's status and stage words are shared across pages and fixed
 * word for word (spec 03-01 Q31), and the output type names are the one
 * exception to "interface text comes from the locale files": they come from
 * the backend's output type catalog (frontend-i18n, 輸出類型的名稱不在前端語言檔;
 * Hard Rule 5).
 */
import { describe, expect, it } from "vitest";

import enTaskList from "./locales/en/taskList.json";
import zhTWTaskList from "./locales/zh-TW/taskList.json";

/** Every locale file as raw text, so the search covers keys and values alike. */
const localeSources = import.meta.glob<string>("./locales/*/*.json", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The eight output types' names in both languages and their keys (spec 03-01 Q31). */
const OUTPUT_TYPE_WORDS = [
  "單一標籤",
  "多標籤",
  "單維度",
  "多維度",
  "序列標註",
  "實體辨識",
  "關係識別",
  "自由文字",
  "Single Label",
  "Multi-Label",
  "Single Dimension",
  "Multi-Dimension",
  "Sequence Tagging",
  "Entity Recognition",
  "Relation Identification",
  "Free Text",
  "single_label",
  "multi_label",
  "single_dimension",
  "multi_dimension",
  "sequence_tagging",
  "entity_recognition",
  "relation_identification",
  "free_text",
];

describe("taskList status and stage words (spec 03-01 Q31)", () => {
  it("names the five statuses word for word in both languages", () => {
    expect(zhTWTaskList.statuses).toEqual({
      draft: "草稿",
      dry_run_in_progress: "試標中",
      waiting_iaa_confirmation: "等待 IAA 確認",
      official_run_in_progress: "正式標記中",
      completed: "已完成",
    });
    expect(enTaskList.statuses).toEqual({
      draft: "Draft",
      dry_run_in_progress: "Dry Run in Progress",
      waiting_iaa_confirmation: "Awaiting IAA Confirmation",
      official_run_in_progress: "Official Run in Progress",
      completed: "Completed",
    });
  });

  it("names the two stages and No List Yet word for word in both languages", () => {
    expect(zhTWTaskList.stages).toEqual({
      dry_run: "試標",
      official_run: "正式標記",
      none: "未建立清單",
    });
    expect(enTaskList.stages).toEqual({
      dry_run: "Dry Run",
      official_run: "Official Run",
      none: "No List Yet",
    });
  });
});

describe("輸出類型的名稱不在前端語言檔 (the locale files' half)", () => {
  it("searches every locale file, the task list's included", () => {
    expect(Object.keys(localeSources)).toContain("./locales/en/taskList.json");
    expect(Object.keys(localeSources)).toContain("./locales/zh-TW/taskList.json");
  });

  it.each(Object.entries(localeSources))("%s holds no output type name or key", (_path, source) => {
    const found = OUTPUT_TYPE_WORDS.filter((word) => source.includes(word));
    expect(found).toEqual([]);
  });
});

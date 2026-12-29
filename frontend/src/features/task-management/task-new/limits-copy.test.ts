/**
 * The upload hint, the size message and the too-few message spell the limits
 * out as fixed copy (ui-design §文案: 「僅支援 JSON · 最大 200 MB · UTF-8」 is
 * spec text, not built from `limits`). This test reads the backend's limits,
 * which `getTaskCreationOptions` returns as `limits`, and fails as soon as
 * either one stops matching the copy, so the two cannot drift apart.
 */
import { describe, expect, it } from "vitest";

import en from "@/lib/i18n/locales/en/taskNew.json";
import zhTW from "@/lib/i18n/locales/zh-TW/taskNew.json";

import source from "../../../../../backend/app/modules/task/creation_options.py?raw";

import { OPTIONS_EN, OPTIONS_ZH } from "./task-new-fixtures.test-helper";

/** The value of `NAME = a * b * …` (integers only) in the backend module. */
function backendConstant(source: string, name: string): number {
  const match = new RegExp(`^${name} = ([\\d\\s*]+)$`, "m").exec(source);
  if (match?.[1] === undefined) throw new Error(`${name} not found in creation_options.py`);
  return match[1]
    .split("*")
    .map((factor) => Number(factor.trim()))
    .reduce((product, factor) => product * factor, 1);
}

/** The dataset limits the copy takes from `limits` instead of spelling them out. */
const DATASET_LIMITS = [
  ["files", "datasetFilesMaxCount"],
  ["totalSize", "datasetTotalMaxBytes"],
  ["records", "datasetMaxRecords"],
  ["columnLimit", "datasetMaxColumns"],
  ["recordSize", "datasetRecordMaxBytes"],
] as const;

const maxBytes = backendConstant(source, "DATASET_FILE_MAX_BYTES");
const minRecords = backendConstant(source, "DATASET_MIN_RECORDS");
const maxMegabytes = maxBytes / (1024 * 1024);

describe("the fixed limit copy matches the backend's limits", () => {
  it("reads whole limits from the backend", () => {
    expect(Number.isInteger(maxMegabytes)).toBe(true);
    expect(Number.isInteger(minRecords)).toBe(true);
  });

  it("spells the file size limit as the backend's datasetFileMaxBytes", () => {
    expect(zhTW.dataset.hint).toContain(`最大 ${String(maxMegabytes)} MB`);
    expect(zhTW.dataset.blocked.size).toContain(`${String(maxMegabytes)} MB`);
    expect(en.dataset.hint).toContain(`max ${String(maxMegabytes)} MB`);
    expect(en.dataset.blocked.size).toContain(`${String(maxMegabytes)} MB`);
  });

  it("spells the minimum record count as the backend's datasetMinRecords", () => {
    expect(zhTW.conditions.tooFewRecords).toContain(`至少要 ${String(minRecords)} 筆`);
    expect(en.conditions.tooFewRecords).toContain(`at least ${String(minRecords)} records`);
  });

  it.each(DATASET_LIMITS)("takes the %s limit from the options, in both languages", (key) => {
    for (const copy of [zhTW.dataset.blocked, en.dataset.blocked]) {
      expect(copy[key]).toContain("{{max}}");
      expect(copy[key].replaceAll(/\{\{\w+\}\}/g, "")).not.toMatch(/\d/);
    }
  });

  it("uses the same limits in the test fixtures as the backend", () => {
    for (const options of [OPTIONS_ZH, OPTIONS_EN]) {
      expect(options.limits.datasetFileMaxBytes).toBe(maxBytes);
      expect(options.limits.datasetMinRecords).toBe(minRecords);
    }
  });
});

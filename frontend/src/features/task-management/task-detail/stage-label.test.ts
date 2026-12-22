/**
 * The stage the header names and the stepper stops at come from one table
 * (spec 03-03 §共用任務標頭 第 6 條; task-overview 「四節點依任務狀態停在對應的節點」).
 */
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { STAGE_STEPS, stageLabelKey, stageOf, stageRoundNo } from "./stage-label";

describe("stageOf", () => {
  it.each([
    ["draft", "draft"],
    ["dry_run_in_progress", "trial"],
    ["waiting_iaa_confirmation", "trial"],
    ["official_run_in_progress", "official"],
    ["completed", "completed"],
  ] as const)("puts %s on the %s step", (status, step) => {
    expect(stageOf(status)).toBe(step);
  });

  it("標頭的階段與概覽同源: the five statuses read 草稿, 試標階段, 試標階段, 正式標記中, 已完成", () => {
    const words = (
      [
        "draft",
        "dry_run_in_progress",
        "waiting_iaa_confirmation",
        "official_run_in_progress",
        "completed",
      ] as const
    ).map((status) => i18n.t(stageLabelKey(status), { ns: "taskDetail", lng: "zh-TW" }));

    expect(words).toEqual(["草稿", "試標階段", "試標階段", "正式標記中", "已完成"]);
    expect(STAGE_STEPS).toEqual(["draft", "trial", "official", "completed"]);
  });
});

describe("stageRoundNo", () => {
  it.each([
    ["draft", null],
    ["dry_run_in_progress", 2],
    ["waiting_iaa_confirmation", 2],
    ["official_run_in_progress", null],
    ["completed", null],
  ] as const)("標頭的階段與概覽同源: with a latest R2, %s names %s", (status, expected) => {
    expect(stageRoundNo(status, 2)).toBe(expected);
  });

  it("names none before the first round", () => {
    expect(stageRoundNo("dry_run_in_progress", null)).toBeNull();
  });
});

/**
 * The words of a task's progress (annotation-list-shell ui-design §任務資訊卡,
 * §字面). Pure: the numbers come from the backend and are only written out;
 * nothing is recomputed here (the completion rate is shown as it is, to one
 * decimal place).
 */
import type { TFunction } from "i18next";

import type { AnnotationWorkStatsData } from "@/api/generated/label-suite.schemas";

/** The separator between the parts of a summary. */
export const SUMMARY_SEPARATOR = " · ";

/** One decimal place, as the rate and the speed are written. */
function oneDecimal(value: number): string {
  return value.toFixed(1);
}

/**
 * 「完成率 40.0% · 今日完成 3 筆 · 平均速度 2.5 分/筆」; a speed the backend does
 * not know is 「平均速度 未知」, never 0.
 *
 * @param stats The annotator's own progress.
 * @param t The annotation list's translation function.
 */
export function workStatsText(
  stats: AnnotationWorkStatsData,
  t: TFunction<"annotationList">,
): string {
  return [
    t("summary.rate", { rate: oneDecimal(stats.completionRate) }),
    t("summary.today", { count: stats.submittedToday }),
    stats.averageMinutesPerItem === null
      ? t("summary.speedUnknown")
      : t("summary.speed", { value: oneDecimal(stats.averageMinutesPerItem) }),
  ].join(SUMMARY_SEPARATOR);
}

/** What the count part of a summary needs from a task. */
export interface CountSource {
  /** The stage. */
  runType: "dry_run" | "official_run";
  /** The dry run's cycle; null for the official run. */
  cycleNo: number | null;
  /** The latest dry-run round of that cycle; null for the official run. */
  roundNo: number | null;
  /** How many items the annotator has; null for a reviewer. */
  itemCount: number | null;
}

/**
 * The count part: 「第 1 輪 · 試標回合 R2 · 本回合清單 10 筆」 in a dry run, 「共
 * 80 筆資料」 in the official run, and nothing when the count is not known
 * (a reviewer before #1479 has no count, and it is never written as 0).
 *
 * @param task The task's stage, cycle, round and count.
 * @param t The annotation list's translation function.
 */
export function countText(task: CountSource, t: TFunction<"annotationList">): string | null {
  const { itemCount } = task;
  if (itemCount === null) {
    // A reviewer's dry run still says which cycle and round it is.
    if (task.runType === "dry_run" && task.cycleNo !== null && task.roundNo !== null) {
      return t("summary.trialPlace", { cycle: task.cycleNo, round: task.roundNo });
    }
    return null;
  }
  if (task.runType === "dry_run") {
    return t(itemCount === 1 ? "summary.trialOne" : "summary.trial", {
      cycle: task.cycleNo ?? 1,
      round: task.roundNo ?? 1,
      count: itemCount,
    });
  }
  return itemCount === 1
    ? t("summary.officialOne", { count: itemCount })
    : t("summary.official", { count: itemCount });
}

/** Joins the parts that exist with 「 · 」; nothing when none exists. */
export function joinSummary(parts: readonly (string | null)[]): string | null {
  const present = parts.filter((part): part is string => part !== null);
  return present.length === 0 ? null : present.join(SUMMARY_SEPARATOR);
}

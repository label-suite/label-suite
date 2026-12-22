/**
 * The sample pool of the overview (spec 03-03 §概覽 第 10–13 條; ui-design §各
 * 狀態的內容): how the dataset is divided between the current cycle's rounds
 * and the official run. Pure. A draft shows its total only, and without a
 * dataset there is no segment at all.
 */
import type { TaskOverviewData, TaskTrialRoundData } from "@/api/generated/label-suite.schemas";

import type { OverviewText } from "./overview-model";

/** One stretch of the sample pool's bar, and its legend entry. */
export interface PoolSegment {
  /** Which it is: `round-1`, `official` or `total`. */
  id: string;
  /** Its legend text. */
  label: OverviewText;
  /** How many items it holds. */
  count: number;
  /** Its width, in percent of the bar. */
  share: number;
  /** Its colour, a data-palette variable. */
  color: string;
}

/** The sample pool: the summary's parts and the bar's segments, left to right. */
export interface SamplePool {
  /** The summary line's parts. */
  summary: OverviewText[];
  /** The segments; none without a dataset. */
  segments: PoolSegment[];
}

/** How many round colours the data palette has; R6 starts them again (ui-design W11). */
const ROUND_COLORS = 5;

/** The current cycle's rounds, in order. */
export function currentRounds(overview: TaskOverviewData): TaskTrialRoundData[] {
  return overview.rounds.filter((round) => round.cycleNo === overview.currentCycleNo);
}

/** The current cycle's latest round, or null before its first. */
export function latestRound(overview: TaskOverviewData): TaskTrialRoundData | null {
  return currentRounds(overview).find((round) => round.roundNo === overview.currentRoundNo) ?? null;
}

/** The items the current cycle's trials used and left, or null while either is unknown. */
export interface PoolCounts {
  /** Every item of the dataset. */
  total: number;
  /** Used by the current cycle's rounds. */
  used: number;
  /** Left for the official run. */
  official: number;
}

/** The counts of `overview`, or null while they are not known. */
export function poolCounts(overview: TaskOverviewData): PoolCounts | null {
  const {
    status,
    totalItemCount: total,
    usedTrialItemCount,
    officialPoolItemCount: left,
  } = overview;
  if (total === null) return null;
  // A draft has no cycle yet, so nothing is used and the whole dataset is left.
  if (status === "draft") return { total, used: 0, official: total };
  if (usedTrialItemCount === null || left === null) return null;
  return { total, used: usedTrialItemCount, official: left };
}

/** The summary and the segments of `overview`. */
export function samplePoolOf(overview: TaskOverviewData): SamplePool {
  const counts = poolCounts(overview);
  if (counts === null) {
    return { summary: [{ key: "overview.samplePool.totalUnknown" }], segments: [] };
  }
  const { total, used, official } = counts;
  const text = (key: string, values: OverviewText["values"]): OverviewText => ({
    key: `overview.samplePool.${key}`,
    values,
  });
  const share = (count: number) => (total === 0 ? 0 : (count / total) * 100);
  const summaryTotal = text("summaryTotal", { count: total });
  if (overview.status === "draft") {
    return {
      summary: [summaryTotal],
      segments: [
        {
          id: "total",
          label: text("legendTotal", { count: total }),
          count: total,
          share: share(total),
          color: "var(--data-split-total)",
        },
      ],
    };
  }
  const segments = currentRounds(overview).map((round): PoolSegment => ({
    id: `round-${String(round.roundNo)}`,
    label: text("legendRound", { n: round.roundNo, count: round.itemCount }),
    count: round.itemCount,
    share: share(round.itemCount),
    color: `var(--data-round-${String(((round.roundNo - 1) % ROUND_COLORS) + 1)})`,
  }));
  if (official > 0) {
    segments.push({
      id: "official",
      label: text("legendOfficial", { count: official }),
      count: official,
      share: share(official),
      color: "var(--data-split-official)",
    });
  }
  return {
    summary: [
      summaryTotal,
      text("summaryUsed", { count: used }),
      text("summaryOfficial", { count: official }),
    ],
    segments,
  };
}

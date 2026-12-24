/**
 * What a trial round and an official run still need, as rows (ui-design
 * §試標中, §正式標記中; spec 03-03 §試標完成條件, §結案條件). Pure. The backend
 * counts and decides; this only words it. A count nobody can give is not met
 * and says so, never a zero, and the counts are never added up: they are
 * pieces of work, review units and exceptions.
 */
import type {
  TaskOverviewData,
  TaskProgressConditionData,
  TaskProgressConditionDataKey,
} from "@/api/generated/label-suite.schemas";

import type { ConditionGroup } from "./condition-list";
import { conditionItem, gap, type Translate } from "./condition-rows";
import type { OverviewText } from "./overview-model";
import { latestRound } from "./sample-pool";

/** The two statuses that have such conditions. */
type RunStatus = Extract<
  TaskOverviewData["status"],
  "dry_run_in_progress" | "official_run_in_progress"
>;

/** The rows of each status, in order. */
const ROWS: Record<RunStatus, readonly TaskProgressConditionDataKey[]> = {
  dry_run_in_progress: [
    "assignedWork",
    "submittedWork",
    "reviewsFinalized",
    "disputesResolved",
    "exceptionsResolved",
  ],
  official_run_in_progress: [
    "submittedWork",
    "reviewsFinalized",
    "disputesResolved",
    "exceptionsResolved",
    "qualityReady",
  ],
};

/** Why the quality metrics are not ready: the latest round's computation runs, or failed. */
function qualityGap(overview: TaskOverviewData): OverviewText {
  const status = latestRound(overview)?.iaaStatus;
  if (status === "pending") return gap("qualityPending");
  return status === "failed" ? gap("qualityFailed") : gap("noCount");
}

/** The text of a count that is missing. */
function noCount(key: TaskProgressConditionDataKey, trial: boolean): OverviewText {
  if (key === "reviewsFinalized") return gap(trial ? "noReviewsTrial" : "noReviews");
  if (key === "disputesResolved") return gap(trial ? "noDisputesTrial" : "noDisputes");
  return gap("noCount");
}

function gapOf(
  { key, met, actual }: TaskProgressConditionData,
  overview: TaskOverviewData,
): OverviewText | null {
  if (met) return null;
  if (key === "qualityReady") return qualityGap(overview);
  const trial = overview.status === "dry_run_in_progress";
  if (actual === null) return noCount(key, trial);
  const name = key === "disputesResolved" && trial ? "disputesResolvedTrial" : key;
  return gap(name, { count: actual });
}

/**
 * The one group of a running round or official run; none in the other
 * statuses and for a caller who gets no progress.
 *
 * @param progressOpen Whether 「標記進度」 has its content: what is left of the
 *   work is dealt with there, and the rows link to it. A notice has no links
 *   and leaves it out.
 */
export function completionConditions(
  overview: TaskOverviewData,
  t: Translate,
  progressOpen = false,
): ConditionGroup[] {
  const { status, progress } = overview;
  if (status !== "dry_run_in_progress" && status !== "official_run_in_progress") return [];
  if (progress === null) return [];
  const items = ROWS[status].flatMap((key) => {
    const condition = progress.conditions.find((each) => each.key === key);
    if (condition === undefined) return [];
    return [
      conditionItem(t, {
        name: key,
        label: { key: `overview.conditions.labels.${key}` },
        unmet: gapOf(condition, overview),
        met: { key: "overview.conditions.values.done" },
        // The quality metrics are computed; nobody can work on them.
        place: progressOpen && key !== "qualityReady" ? "progress" : null,
      }),
    ];
  });
  return [{ key: "thisAction", title: t("overview.conditions.groups.thisAction"), items }];
}

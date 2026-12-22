/**
 * The next-step card's conditions as rows (trial-rounds design D3; ui-design
 * §元件樹, §「下一步」卡片（專案負責人）; spec 03-03 §概覽 第 14–20 條). The
 * backend decides what is met; this only words it. Each status has its own
 * function returning ordered groups. While waiting for the IAA confirmation
 * the full order is 「兩個動作都需要」, 「開始正式標記」, 「新增試標回合」,
 * 「提醒」; the first and the last come with the rest of that card (#1147).
 */
import type {
  TaskOverviewData,
  TaskPublicationConditionData,
  TaskPublicationConditionDataKey,
  TaskPublicationOptionData,
} from "@/api/generated/label-suite.schemas";

import type { ConditionGroup, ConditionItem } from "./condition-list";
import type { OverviewText } from "./overview-model";

/** The `taskDetail` translate function. */
export type Translate = (key: string, options?: Record<string, unknown>) => string;

/** The publication of `kind` the overview offers, or null. */
export function publicationOption(
  overview: TaskOverviewData,
  kind: TaskPublicationOptionData["kind"],
): TaskPublicationOptionData | null {
  return overview.publications?.find((each) => each.kind === kind) ?? null;
}

function conditionOf(
  option: TaskPublicationOptionData,
  key: TaskPublicationConditionDataKey,
): TaskPublicationConditionData | undefined {
  return option.conditions.find((each) => each.key === key);
}

/** The option's own pool condition: what is left, or what is left after sampling. */
function poolCondition(option: TaskPublicationOptionData) {
  return conditionOf(
    option,
    option.kind === "official_run" ? "officialPool" : "officialPoolAfterSampling",
  );
}

function gap(name: string, values?: OverviewText["values"]): OverviewText {
  return { key: `overview.conditions.gaps.${name}`, ...(values === undefined ? {} : { values }) };
}

/**
 * Why the dataset does not allow the publication, or null when it does. A
 * dataset that is not ready says only that, never which item (Hard Rule 6).
 *
 * @param draft Whether the task is a draft, which can still lower its sample count.
 */
export function poolGap(option: TaskPublicationOptionData, draft: boolean): OverviewText | null {
  if (conditionOf(option, "datasetReady")?.met === false) return gap("datasetNotReady");
  const pool = poolCondition(option);
  if (pool === undefined || pool.met) return null;
  if (pool.actual === null) return gap("noDataset");
  if (option.kind === "official_run") return gap("officialPool");
  if (draft) return gap("draftPool");
  return gap("trialPool", { n: pool.required ?? 0, max: pool.actual });
}

/** How many people a condition is short of. */
function missing(condition: TaskPublicationConditionData): number {
  return (condition.required ?? 0) - (condition.actual ?? 0);
}

/** How many annotators are missing, or null when there are enough. */
export function annotatorGap(option: TaskPublicationOptionData): OverviewText | null {
  const annotators = conditionOf(option, "annotators");
  if (annotators === undefined || annotators.met) return null;
  return gap("annotators", { count: missing(annotators) });
}

/**
 * What the reviewers lack, or null: first how many are missing, and only once
 * there are enough, that one of them must not be an arbiter (ui-design P1).
 */
export function reviewerGap(option: TaskPublicationOptionData): OverviewText | null {
  const reviewers = conditionOf(option, "reviewers");
  if (reviewers?.met === false) return gap("reviewers", { count: missing(reviewers) });
  if (conditionOf(option, "nonArbiterReviewers")?.met === false) return gap("nonArbiterReviewers");
  return null;
}

/** The rows a disabled button can be described by. */
export type ConditionRowName = "pool" | "annotators" | "reviewers" | "official-pool" | "round-pool";

/** A row's id in the page. */
export function conditionRowId(name: ConditionRowName): string {
  return `next-step-condition-${name}`;
}

/** One row: unmet with its gap, or met with its current value. */
function row(
  t: Translate,
  name: ConditionRowName,
  label: OverviewText,
  unmet: OverviewText | null,
  met: OverviewText,
): ConditionItem {
  const value = unmet ?? met;
  return {
    id: conditionRowId(name),
    status: unmet === null ? "met" : "unmet",
    label: t(label.key, { ...label.values }),
    value: t(value.key, { ...value.values }),
  };
}

/** The row of the option's pool, saying how many items stay for the official run. */
function poolRow(
  t: Translate,
  name: ConditionRowName,
  labelKey: string,
  option: TaskPublicationOptionData,
  draft: boolean,
): ConditionItem {
  const pool = poolCondition(option);
  const actual = pool?.actual ?? 0;
  // A round can take at most `actual` items, which already keeps one back.
  const count = option.kind === "official_run" ? actual : actual + 1 - (pool?.required ?? 0);
  return row(t, name, { key: `overview.conditions.labels.${labelKey}` }, poolGap(option, draft), {
    key: "overview.conditions.values.itemsLeft",
    values: { count },
  });
}

function draftGroups(overview: TaskOverviewData, t: Translate): ConditionGroup[] {
  const option = publicationOption(overview, "dry_run");
  if (option === null) return [];
  const members = (key: "annotators" | "reviewers"): OverviewText => ({
    key: "overview.conditions.values.members",
    values: { count: conditionOf(option, key)?.actual ?? 0 },
  });
  const minimum = conditionOf(option, "annotators")?.required ?? 0;
  return [
    {
      title: t("overview.conditions.groups.thisAction"),
      items: [
        poolRow(t, "pool", "officialPool", option, true),
        row(
          t,
          "annotators",
          { key: "overview.conditions.labels.annotators", values: { count: minimum } },
          annotatorGap(option),
          members("annotators"),
        ),
        row(
          t,
          "reviewers",
          { key: "overview.conditions.labels.reviewers" },
          reviewerGap(option),
          members("reviewers"),
        ),
      ],
    },
    {
      title: t("overview.conditions.groups.reminder"),
      items: [
        {
          id: "next-step-condition-iaa-reminder",
          status: "reminder",
          label: t("overview.conditions.labels.iaaReminder"),
          value: t("overview.conditions.values.iaaReminder"),
        },
      ],
    },
  ];
}

function waitingGroups(overview: TaskOverviewData, t: Translate): ConditionGroup[] {
  const official = publicationOption(overview, "official_run");
  const round = publicationOption(overview, "dry_run");
  const groups: ConditionGroup[] = [];
  if (official !== null) {
    groups.push({
      title: t("overview.conditions.groups.startOfficial"),
      items: [poolRow(t, "official-pool", "officialPool", official, false)],
    });
  }
  if (round !== null) {
    groups.push({
      title: t("overview.conditions.groups.addRound", { n: overview.nextRoundNo }),
      items: [poolRow(t, "round-pool", "poolAfterSampling", round, false)],
    });
  }
  return groups;
}

/**
 * The condition groups for the overview's status, in order; none for a caller
 * who cannot publish and for the statuses that show no conditions yet.
 */
export function nextStepConditions(overview: TaskOverviewData, t: Translate): ConditionGroup[] {
  if (overview.status === "draft") return draftGroups(overview, t);
  if (overview.status === "waiting_iaa_confirmation") return waitingGroups(overview, t);
  return [];
}

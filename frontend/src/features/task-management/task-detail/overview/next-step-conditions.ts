/**
 * The next-step card's conditions as rows (trial-rounds design D3; ui-design
 * §「下一步」卡片; spec 03-03 §概覽 第 14–20 條). The backend decides what is
 * met; this only words it. Each status has its own function returning ordered
 * groups: a draft's here, a running round's and official run's in
 * {@link completionConditions}, and while waiting for the IAA confirmation
 * 「兩個動作都需要」, 「開始正式標記」, 「新增試標回合」, 「提醒」.
 */
import type {
  TaskOverviewData,
  TaskProgressConditionDataKey,
  TaskPublicationConditionData,
  TaskPublicationConditionDataKey,
  TaskPublicationOptionData,
} from "@/api/generated/label-suite.schemas";

import { SINGLE_ANNOTATOR_NOTE, reminderTexts } from "./agreement-text";
import { completionConditions } from "./completion-conditions";
import type { ConditionGroup, ConditionItem, ConditionPlace } from "./condition-list";
import { conditionItem, gap, type Translate } from "./condition-rows";
import { actionButtonId, conditionRowId } from "./next-step-ids";
import type { OverviewText } from "./overview-model";
import { latestRound } from "./sample-pool";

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

/** Where a draft's pool is dealt with: the dataset in the basics, the sample count in the sampling. */
function draftPoolPlace(option: TaskPublicationOptionData): ConditionPlace {
  const { key } = poolGap(option, true) ?? {};
  return key === gap("draftPool").key ? "sampling" : "basic";
}

/** The row of the option's pool, saying how many items stay for the official run. */
function poolRow(
  t: Translate,
  name: string,
  labelKey: string,
  option: TaskPublicationOptionData,
  draft: boolean,
): ConditionItem {
  const pool = poolCondition(option);
  const actual = pool?.actual ?? 0;
  // A round can take at most `actual` items, which already keeps one back.
  const count = option.kind === "official_run" ? actual : actual + 1 - (pool?.required ?? 0);
  return conditionItem(t, {
    name,
    label: { key: `overview.conditions.labels.${labelKey}` },
    unmet: poolGap(option, draft),
    met: { key: "overview.conditions.values.itemsLeft", values: { count } },
    place: draft ? draftPoolPlace(option) : null,
  });
}

/**
 * What the card says of the reviewers and where to go (next-step-links design
 * D6). With nobody on the roster it also tells of the people who could review
 * and are not selected; {@link reviewerGap} stays what a refusal's notice says.
 * After the draft the roster cannot be edited, so it is the members' then.
 */
function reviewerAdvice(
  t: Translate,
  option: TaskPublicationOptionData,
  draft: boolean,
): { unmet: OverviewText | null; place: ConditionPlace } {
  const unmet = reviewerGap(option);
  const nobody = conditionOf(option, "reviewers")?.met === false;
  const { unselectedReviewerCount: count } = option;
  if (unmet === null || !nobody) return { unmet, place: draft ? "review" : "members" };
  // Written so that an older platform, which does not say how many, adds nothing.
  if (!(count > 0)) return { unmet, place: "members" };
  if (draft) return { unmet: gap("reviewersUnselected", { count }), place: "review" };
  const missed = t(unmet.key, { ...unmet.values });
  return { unmet: gap("reviewersNotOnRoster", { gap: missed }), place: "members" };
}

/** The two rows of the people every publication needs. */
function peopleRows(
  t: Translate,
  option: TaskPublicationOptionData,
  draft: boolean,
): ConditionItem[] {
  const members = (key: "annotators" | "reviewers"): OverviewText => ({
    key: "overview.conditions.values.members",
    values: { count: conditionOf(option, key)?.actual ?? 0 },
  });
  const minimum = conditionOf(option, "annotators")?.required ?? 0;
  return [
    conditionItem(t, {
      name: "annotators",
      label: { key: "overview.conditions.labels.annotators", values: { count: minimum } },
      unmet: annotatorGap(option),
      met: members("annotators"),
      place: "members",
    }),
    conditionItem(t, {
      name: "reviewers",
      label: { key: "overview.conditions.labels.reviewers" },
      ...reviewerAdvice(t, option, draft),
      met: members("reviewers"),
    }),
  ];
}

/**
 * Whether the platform says that really one person annotates (single-annotator
 * design D4); an older one does not say, which counts as no.
 */
function saysSingleAnnotator({ publications }: TaskOverviewData): boolean {
  return publications?.some((each) => each.singleAnnotator) ?? false;
}

function draftGroups(overview: TaskOverviewData, t: Translate): ConditionGroup[] {
  const option = publicationOption(overview, "dry_run");
  if (option === null) return [];
  return [
    {
      key: "thisAction",
      title: t("overview.conditions.groups.thisAction"),
      items: [poolRow(t, "pool", "officialPool", option, true), ...peopleRows(t, option, true)],
    },
    {
      key: "reminder",
      title: t("overview.conditions.groups.reminder"),
      items: [
        {
          id: conditionRowId("iaa-reminder"),
          status: "reminder",
          label: t("overview.conditions.labels.iaaReminder"),
          value: t(
            saysSingleAnnotator(overview)
              ? SINGLE_ANNOTATOR_NOTE.key
              : "overview.conditions.values.iaaReminder",
          ),
        },
      ],
    },
  ];
}

/** The row of a computation not finished yet, with a retry once it failed; none when it is done. */
function iaaRows(
  t: Translate,
  option: TaskPublicationOptionData,
  overview: TaskOverviewData,
): ConditionItem[] {
  if (conditionOf(option, "iaaComputed")?.met !== false) return [];
  const failed = latestRound(overview)?.iaaStatus === "failed";
  const row = conditionItem(t, {
    name: "iaa",
    label: { key: "overview.conditions.labels.iaaComputed" },
    unmet: gap(failed ? "iaaFailed" : "iaaPending"),
  });
  if (!failed) return [row];
  const action = { id: actionButtonId("iaa_retry"), label: t("overview.actions.retryIaa") };
  return [{ ...row, action }];
}

function reminderGroup(overview: TaskOverviewData, t: Translate): ConditionGroup[] {
  const latest = latestRound(overview);
  const texts = latest === null ? [] : reminderTexts(latest, saysSingleAnnotator(overview));
  if (texts.length === 0) return [];
  const items = texts.map(({ id, label, value }): ConditionItem => ({
    id: conditionRowId(`reminder-${id}`),
    status: "reminder",
    label: t(label.key, { ...label.values }),
    value: t(value.key, { ...value.values }),
  }));
  return [{ key: "reminder", title: t("overview.conditions.groups.reminder"), items }];
}

function waitingGroups(overview: TaskOverviewData, t: Translate): ConditionGroup[] {
  const official = publicationOption(overview, "official_run");
  const round = publicationOption(overview, "dry_run");
  const either = official ?? round;
  if (either === null) return [];
  const groups: ConditionGroup[] = [
    {
      key: "both",
      title: t("overview.conditions.groups.both"),
      items: [...iaaRows(t, either, overview), ...peopleRows(t, either, false)],
    },
  ];
  if (official !== null) {
    groups.push({
      key: "startOfficial",
      title: t("overview.conditions.groups.startOfficial"),
      items: [poolRow(t, "official-pool", "officialPool", official, false)],
    });
  }
  if (round !== null) {
    groups.push({
      key: "addRound",
      title: t("overview.conditions.groups.addRound", { n: overview.nextRoundNo }),
      items: [poolRow(t, "round-pool", "poolAfterSampling", round, false)],
    });
  }
  return [...groups, ...reminderGroup(overview, t)];
}

/**
 * The condition groups for the overview's status, in order; none for a caller
 * who may only read.
 *
 * @param places As in {@link completionConditions}.
 */
export function nextStepConditions(
  overview: TaskOverviewData,
  t: Translate,
  places: readonly TaskProgressConditionDataKey[] = [],
): ConditionGroup[] {
  if (overview.status === "draft") return draftGroups(overview, t);
  if (overview.status === "waiting_iaa_confirmation") return waitingGroups(overview, t);
  return completionConditions(overview, t, places);
}

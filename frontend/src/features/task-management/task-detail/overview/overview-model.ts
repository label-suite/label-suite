/**
 * What the overview shows, from one read of the overview alone, who may publish
 * included (trial-rounds design D3, D8; spec task-overview; ui-design
 * §各狀態的內容). Pure: every text is a `taskDetail` key with its values. A figure that
 * has no value is `—`, never a zero, and the sample pool draws the current
 * cycle's rounds only.
 */
import type {
  TaskDetailDataStatus,
  TaskOverviewData,
  TaskPublicationConditionData,
  TaskPublicationOptionData,
  TaskTrialRoundData,
} from "@/api/generated/label-suite.schemas";

import { stageOf, type StageStep } from "../stage-label";
import {
  annotatorGap,
  conditionRowId,
  poolGap,
  publicationOption,
  reviewerGap,
} from "./next-step-conditions";
import { currentRounds, poolCounts, samplePoolOf, type SamplePool } from "./sample-pool";

/** The ids of the visible sentences a disabled button can be described by. */
export const DECISION_TITLE_ID = "overview-decision-title";
export const NEXT_STEP_DESCRIPTION_ID = "next-step-description";
export const NEXT_STEP_HINT_ID = "next-step-hint";

/** The next-step card's title, which takes focus after a publication. */
export const NEXT_STEP_TITLE_ID = "next-step-title";

/** A publishing button's id, so focus can go back to it. */
export function publishButtonId(kind: TaskPublicationOptionData["kind"]): string {
  return `next-step-publish-${kind}`;
}

/** One text: its `taskDetail` key and the values it takes. */
export interface OverviewText {
  /** The key. */
  key: string;
  /** The key's interpolation values. */
  values?: Record<string, string | number>;
}

/** One of the next-step card's buttons. */
export interface OverviewAction {
  /** The button's `taskDetail` key. */
  labelKey: string;
  /** Values of the key's interpolation (the draft's `R1`). */
  labelValues?: Record<string, string>;
  /** The Button variant: the main action `cta`, the others `outline`. */
  variant: "cta" | "outline";
  /** Whether it is disabled. */
  disabled: boolean;
  /** The ids of the visible reasons it is disabled; empty when it is not. */
  reasonIds: string[];
  /** What it publishes, or null for a button that does not publish. */
  option: TaskPublicationOptionData | null;
}

/** The next-step card: the state's actions, or the completed sentence alone. */
export type OverviewNextStep =
  | { kind: "completed" }
  | {
      kind: "actions";
      /** The status sentence's key. */
      titleKey: string;
      /** The description's key. */
      descriptionKey: string;
      /** The buttons, in their row order. */
      actions: OverviewAction[];
      /** True for a caller without the project leader role: names get 「（唯讀）」. */
      readOnly: boolean;
      /** The visible sentence under the buttons, or null. */
      hintKey: string | null;
      /** The sentence for conditions still to come (#1147), or null when they are listed or not shown. */
      conditionsKey: string | null;
    };

/** One figure tile. */
export interface OverviewMetric {
  /** The label's key. */
  labelKey: string;
  /** The figure as shown in every language, or the words for having none. */
  value: string | OverviewText;
}

/** Everything the overview draws. */
export interface OverviewModel {
  /** The step the four-step indicator stops at (the header's stage, design D8). */
  step: StageStep;
  /** The decision box's sentence and description. */
  decision: { title: OverviewText; description: OverviewText };
  /** The four figure tiles, in order. */
  metrics: OverviewMetric[];
  /** The sample pool split. */
  samplePool: SamplePool;
  /** The next-step card. */
  nextStep: OverviewNextStep;
  /** The round history's sentence when it has no rows. */
  roundsEmptyKey: string;
}

/** The decision and next-step key group of each status. */
const STATE_KEY = {
  draft: "draft",
  dry_run_in_progress: "dryRun",
  waiting_iaa_confirmation: "waitingIaa",
  official_run_in_progress: "official",
  completed: "completed",
} as const satisfies Record<TaskDetailDataStatus, string>;

/** The current cycle's latest round, or null before its first. */
export function latestRound(overview: TaskOverviewData): TaskTrialRoundData | null {
  return currentRounds(overview).find((round) => round.roundNo === overview.currentRoundNo) ?? null;
}

/** The waiting decision's group for the latest round's IAA; none has a verdict (ui-design W6). */
const WAITING_DECISION = {
  pending: "iaaComputing",
  failed: "iaaFailed",
  uncomputable: "undetermined",
  computed: "waitingIaa",
} as const satisfies Record<NonNullable<TaskTrialRoundData["iaaStatus"]>, string>;

function decisionOf(overview: TaskOverviewData): OverviewModel["decision"] {
  const latest = latestRound(overview);
  const text = (group: string, part: string, values?: OverviewText["values"]): OverviewText => ({
    key: `overview.decision.${group}.${part}`,
    ...(values === undefined ? {} : { values }),
  });
  const { status, officialPoolItemCount: count } = overview;
  const state = STATE_KEY[status];
  const plain = { title: text(state, "title"), description: text(state, "description") };

  if (status === "dry_run_in_progress" && latest !== null) {
    return { ...plain, title: text("dryRunRound", "title", { round: latest.roundNo }) };
  }
  if (status === "waiting_iaa_confirmation" && latest !== null && latest.iaaStatus !== null) {
    const group = WAITING_DECISION[latest.iaaStatus];
    const values = group === "undetermined" ? { round: latest.roundNo } : undefined;
    return { title: text(group, "title", values), description: text(group, "description") };
  }
  if ((status === "official_run_in_progress" || status === "completed") && count !== null) {
    return { ...plain, title: text(`${state}Count`, "title", { count }) };
  }
  return plain;
}

function metricsOf(overview: TaskOverviewData): OverviewMetric[] {
  const empty: OverviewText = { key: "overview.metrics.empty" };
  const latest = latestRound(overview);
  const counts = poolCounts(overview);
  return [
    {
      labelKey: "overview.metrics.currentRound",
      value: latest === null ? empty : `R${String(latest.roundNo)}`,
    },
    {
      labelKey: "overview.metrics.latestIaa",
      value:
        latest?.iaaStatus === "uncomputable" ? { key: "overview.metrics.notComputable" } : empty,
    },
    {
      labelKey: "overview.metrics.trialUsed",
      value: counts === null ? empty : `${String(counts.used)} / ${String(counts.total)}`,
    },
    {
      labelKey: "overview.metrics.officialPool",
      value: counts === null ? empty : String(counts.official),
    },
  ];
}

/** Why `option` cannot be published now, as the ids of the visible reasons. */
function reasonIdsOf(option: TaskPublicationOptionData, overview: TaskOverviewData): string[] {
  if (overview.status === "draft") {
    return [
      ...(poolGap(option, true) === null ? [] : [conditionRowId("pool")]),
      ...(annotatorGap(option) === null ? [] : [conditionRowId("annotators")]),
      ...(reviewerGap(option) === null ? [] : [conditionRowId("reviewers")]),
    ];
  }
  const row = option.kind === "official_run" ? "official-pool" : "round-pool";
  const iaaDone = option.conditions.find((each) => each.key === "iaaComputed")?.met ?? true;
  return [
    ...(iaaDone ? [] : [DECISION_TITLE_ID]),
    ...(poolGap(option, false) === null ? [] : [conditionRowId(row)]),
  ];
}

/** Whether a condition is unmet only because there is no dataset, or it is not ready. */
function isDatasetGap({ key, actual }: TaskPublicationConditionData): boolean {
  if (key === "datasetReady") return true;
  // Without a dataset the pool cannot be counted, which is no gap of its own.
  return (key === "officialPool" || key === "officialPoolAfterSampling") && actual === null;
}

/**
 * True when the dataset is all that stops `option`: the button can then be
 * pressed, since only the refusal may say why, and which records lack an
 * answer (spec 03-03 §概覽 第 18 條, Q123).
 */
function onlyDatasetStops({ conditions }: TaskPublicationOptionData): boolean {
  const unmet = conditions.filter((condition) => !condition.met);
  return unmet.length > 0 && unmet.every(isDatasetGap);
}

/**
 * A publishing button. A draft follows `canPublish`, but for a dataset that is
 * the only thing in the way (see {@link onlyDatasetStops}). While waiting for the
 * IAA confirmation it looks at the dataset and the IAA only: missing people
 * have no row there before #1147, so the button stays usable and the backend
 * says who is missing, instead of a disabled button with no reason.
 */
function publishAction(
  overview: TaskOverviewData,
  kind: TaskPublicationOptionData["kind"],
  variant: OverviewAction["variant"],
): OverviewAction {
  const option = publicationOption(overview, kind);
  const reasonIds = option === null ? [] : reasonIdsOf(option, overview);
  const blocked = overview.status === "draft" ? option?.canPublish !== true : reasonIds.length > 0;
  const usable = option !== null && (!blocked || onlyDatasetStops(option));
  return {
    ...(kind === "official_run"
      ? { labelKey: "overview.actions.startOfficial" }
      : roundLabel(overview.nextRoundNo)),
    variant,
    disabled: !usable,
    reasonIds,
    option,
  };
}

/** 「新增試標回合 R{n}」, without the number when there is no next round. */
function roundLabel(round: number | null): Pick<OverviewAction, "labelKey" | "labelValues"> {
  return round === null
    ? { labelKey: "overview.actions.addRound" }
    : { labelKey: "overview.actions.addRoundNumbered", labelValues: { n: String(round) } };
}

/** A button that is always disabled for the visible reason `reasonId`. */
function closedAction(
  label: Pick<OverviewAction, "labelKey" | "labelValues">,
  variant: OverviewAction["variant"],
  reasonId: string,
): OverviewAction {
  return { ...label, variant, disabled: true, reasonIds: [reasonId], option: null };
}

/** The status's buttons, in their row order, as a project leader has them. */
function leaderActions(overview: TaskOverviewData): OverviewAction[] {
  switch (overview.status) {
    case "draft":
      return [publishAction(overview, "dry_run", "cta")];
    case "dry_run_in_progress":
      return [closedAction(roundLabel(overview.nextRoundNo), "cta", NEXT_STEP_DESCRIPTION_ID)];
    case "waiting_iaa_confirmation":
      return [
        publishAction(overview, "official_run", "cta"),
        publishAction(overview, "dry_run", "outline"),
        closedAction({ labelKey: "overview.actions.backToDraft" }, "outline", NEXT_STEP_HINT_ID),
      ];
    case "official_run_in_progress":
      return [
        closedAction({ labelKey: "overview.actions.markComplete" }, "cta", NEXT_STEP_HINT_ID),
      ];
    case "completed":
      return [];
  }
}

/** The sentence under a leader's buttons, by status. */
const LEADER_HINTS: Partial<Record<TaskDetailDataStatus, string>> = {
  waiting_iaa_confirmation: "overview.nextStep.backToDraftHint",
  official_run_in_progress: "overview.nextStep.leaderHint",
};

/**
 * The next-step card. Who may publish is the overview's own answer
 * (`publications` is null for everyone else), never the roles of the task
 * read, which can be older or newer; someone who may not gets the same
 * buttons, all closed.
 */
function nextStepOf(overview: TaskOverviewData): OverviewNextStep {
  const { status } = overview;
  if (status === "completed") return { kind: "completed" };
  const group = `overview.nextStep.${STATE_KEY[status]}`;
  const leader = overview.publications !== null;
  const actions = leaderActions(overview);
  const listed = status === "draft" || status === "waiting_iaa_confirmation";
  return {
    kind: "actions",
    titleKey: `${group}.title`,
    descriptionKey: `${group}.description`,
    actions: leader
      ? actions
      : actions.map((action) => closedAction(action, action.variant, NEXT_STEP_HINT_ID)),
    readOnly: !leader,
    hintKey: leader ? (LEADER_HINTS[status] ?? null) : "overview.nextStep.reviewerHint",
    conditionsKey: leader && !listed ? "overview.nextStep.conditionsUnavailable" : null,
  };
}

/**
 * The overview as its reader sees it.
 *
 * @param overview The one answer of `getTaskOverview` every block is drawn from.
 */
export function overviewModel(overview: TaskOverviewData): OverviewModel {
  const { status } = overview;
  return {
    step: stageOf(status),
    decision: decisionOf(overview),
    metrics: metricsOf(overview),
    samplePool: samplePoolOf(overview),
    nextStep: nextStepOf(overview),
    roundsEmptyKey: status === "draft" ? "overview.rounds.emptyDraft" : "overview.rounds.empty",
  };
}

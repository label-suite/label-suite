/**
 * What the overview shows, from the task's status and the caller's own roles
 * and permissions only (task-detail-overview design D8; spec task-overview;
 * ui-design §誠實的空值). Pure: every text is a `taskDetail` key. Round, IAA
 * and count data have no source yet (system-design SD-1), so every figure is
 * `—`, the sample pool has no segments, the decision and button names carry
 * no round number, and the round history has no rows.
 */
import type { TaskDetailDataStatus, TaskViewerData } from "@/api/generated/label-suite.schemas";

import { stageOf, type StageStep } from "../stage-label";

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
      /** The visible sentence the disabled buttons are described by, or null. */
      hintKey: string | null;
      /** The card body's key where the conditions go, or null when none are shown. */
      conditionsKey: string | null;
    };

/** One figure tile. */
export interface OverviewMetric {
  /** The label's key. */
  labelKey: string;
  /** The value's key. */
  valueKey: string;
}

/** Everything the overview draws. */
export interface OverviewModel {
  /** The step the four-step indicator stops at (the header's stage, design D8). */
  step: StageStep;
  /** The decision box's sentence and description keys. */
  decision: { titleKey: string; descriptionKey: string };
  /** The four figure tiles, in order. */
  metrics: OverviewMetric[];
  /** The sample pool: its summary key and its segments (none without data). */
  samplePool: { summaryKey: string; segments: never[] };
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

/** Each status's buttons: label key, interpolation and variant (spec 03-03 §概覽 第 14 條, Q59). */
const ACTIONS: Record<TaskDetailDataStatus, readonly Omit<OverviewAction, "disabled">[]> = {
  draft: [
    { labelKey: "overview.actions.addRoundNumbered", labelValues: { n: "1" }, variant: "cta" },
  ],
  dry_run_in_progress: [{ labelKey: "overview.actions.addRound", variant: "cta" }],
  waiting_iaa_confirmation: [
    { labelKey: "overview.actions.startOfficial", variant: "cta" },
    { labelKey: "overview.actions.addRound", variant: "outline" },
    { labelKey: "overview.actions.backToDraft", variant: "outline" },
  ],
  official_run_in_progress: [{ labelKey: "overview.actions.markComplete", variant: "cta" }],
  completed: [],
};

const METRIC_KEYS = ["currentRound", "latestIaa", "trialUsed", "officialPool"] as const;

function nextStepOf(status: TaskDetailDataStatus, viewer: TaskViewerData): OverviewNextStep {
  if (status === "completed") return { kind: "completed" };
  const group = `overview.nextStep.${STATE_KEY[status]}`;
  const leader = viewer.roles.includes("project_leader");
  const disabled = !leader || !viewer.canManageLifecycle;
  let hintKey: string | null = "overview.nextStep.reviewerHint";
  if (leader) hintKey = viewer.canManageLifecycle ? null : "overview.nextStep.leaderHint";
  return {
    kind: "actions",
    titleKey: `${group}.title`,
    descriptionKey: `${group}.description`,
    actions: ACTIONS[status].map((action) => ({ ...action, disabled })),
    readOnly: !leader,
    hintKey,
    conditionsKey: leader ? "overview.nextStep.conditionsUnavailable" : null,
  };
}

/**
 * The overview for a task in `status`, seen by `viewer`.
 *
 * @param status The task's status.
 * @param viewer The caller's own roles and permissions from `getTask`.
 */
export function overviewModel(status: TaskDetailDataStatus, viewer: TaskViewerData): OverviewModel {
  const decision = `overview.decision.${STATE_KEY[status]}`;
  return {
    step: stageOf(status),
    decision: { titleKey: `${decision}.title`, descriptionKey: `${decision}.description` },
    metrics: METRIC_KEYS.map((key) => ({
      labelKey: `overview.metrics.${key}`,
      valueKey: "overview.metrics.empty",
    })),
    samplePool: { summaryKey: "overview.samplePool.totalUnknown", segments: [] },
    nextStep: nextStepOf(status, viewer),
    roundsEmptyKey:
      status === "draft" ? "overview.rounds.emptyDraft" : "overview.rounds.unavailable",
  };
}

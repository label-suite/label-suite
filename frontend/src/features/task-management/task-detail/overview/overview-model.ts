/**
 * What the overview shows, from one read of the overview and the caller's own
 * roles (trial-rounds design D3, D8; spec task-overview; ui-design §各狀態的
 * 內容). Pure: every text is a `taskDetail` key with its values. A figure that
 * has no value is `—`, never a zero, and the sample pool draws the current
 * cycle's rounds only.
 */
import type {
  TaskDetailDataStatus,
  TaskOverviewData,
  TaskPublicationOptionData,
  TaskTrialRoundData,
  TaskViewerData,
} from "@/api/generated/label-suite.schemas";

import { stageOf, type StageStep } from "../stage-label";
import {
  annotatorGap,
  conditionRowId,
  poolGap,
  publicationOption,
  reviewerGap,
} from "./next-step-conditions";

/** The ids of the visible sentences a disabled button can be described by. */
export const DECISION_TITLE_ID = "overview-decision-title";
export const NEXT_STEP_DESCRIPTION_ID = "next-step-description";
export const NEXT_STEP_HINT_ID = "next-step-hint";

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

/** How many round colours the data palette has; R6 starts them again (ui-design W11). */
const ROUND_COLORS = 5;

/** The current cycle's rounds, in order. */
function currentRounds(overview: TaskOverviewData): TaskTrialRoundData[] {
  return overview.rounds.filter((round) => round.cycleNo === overview.currentCycleNo);
}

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

/** The items the current cycle's trials used and left, or null while either is unknown. */
interface PoolCounts {
  /** Every item of the dataset. */
  total: number;
  /** Used by the current cycle's rounds. */
  used: number;
  /** Left for the official run. */
  official: number;
}

function poolCounts(overview: TaskOverviewData): PoolCounts | null {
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

function samplePoolOf(overview: TaskOverviewData): SamplePool {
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

/**
 * A publishing button. A draft follows `canPublish`. While waiting for the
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
  return {
    ...(kind === "official_run"
      ? { labelKey: "overview.actions.startOfficial" }
      : roundLabel(overview.nextRoundNo)),
    variant,
    disabled: option === null || blocked,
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

/** The next-step card; someone who is not a project leader gets the same buttons, all closed. */
function nextStepOf(overview: TaskOverviewData, viewer: TaskViewerData): OverviewNextStep {
  const { status } = overview;
  if (status === "completed") return { kind: "completed" };
  const group = `overview.nextStep.${STATE_KEY[status]}`;
  const leader = viewer.roles.includes("project_leader");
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
 * The overview as `viewer` sees it.
 *
 * @param overview The task's status, rounds and counts from `getTaskOverview`.
 * @param viewer The caller's own roles and permissions from `getTask`.
 */
export function overviewModel(overview: TaskOverviewData, viewer: TaskViewerData): OverviewModel {
  const { status } = overview;
  return {
    step: stageOf(status),
    decision: decisionOf(overview),
    metrics: metricsOf(overview),
    samplePool: samplePoolOf(overview),
    nextStep: nextStepOf(overview, viewer),
    roundsEmptyKey: status === "draft" ? "overview.rounds.emptyDraft" : "overview.rounds.empty",
  };
}

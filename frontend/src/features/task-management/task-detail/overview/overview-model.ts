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
  TaskTrialRoundData,
  TaskViewerData,
} from "@/api/generated/label-suite.schemas";

import { stageOf, type StageStep } from "../stage-label";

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

/**
 * The next-step card. The buttons do nothing yet, so a leader's stay disabled
 * with the sentence that says so, whatever `viewer.canManageLifecycle` is:
 * that flag names the project leader, not what can be published now.
 */
function nextStepOf(status: TaskDetailDataStatus, viewer: TaskViewerData): OverviewNextStep {
  if (status === "completed") return { kind: "completed" };
  const group = `overview.nextStep.${STATE_KEY[status]}`;
  const leader = viewer.roles.includes("project_leader");
  return {
    kind: "actions",
    titleKey: `${group}.title`,
    descriptionKey: `${group}.description`,
    actions: ACTIONS[status].map((action) => ({ ...action, disabled: true })),
    readOnly: !leader,
    hintKey: leader ? "overview.nextStep.leaderHint" : "overview.nextStep.reviewerHint",
    conditionsKey: leader ? "overview.nextStep.conditionsUnavailable" : null,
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
    nextStep: nextStepOf(status, viewer),
    roundsEmptyKey:
      status === "draft" ? "overview.rounds.emptyDraft" : "overview.rounds.unavailable",
  };
}

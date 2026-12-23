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
  TaskPublicationCreate,
  TaskPublicationOptionData,
  TaskTrialRoundData,
} from "@/api/generated/label-suite.schemas";

import { stageOf, type StageStep } from "../stage-label";
import { latestIaaText, roundResult, type FigureText, type RoundResult } from "./agreement-text";
import type { ConditionGroupKey } from "./condition-list";
import { publicationOption } from "./next-step-conditions";
import { NEXT_STEP_DESCRIPTION_ID, NEXT_STEP_HINT_ID } from "./next-step-ids";
import type { LifecycleAction } from "./publish-store";
import { latestRound, poolCounts, samplePoolOf, type SamplePool } from "./sample-pool";

/**
 * One text: its `taskDetail` key and the values it takes. Counts are given as
 * numbers; the locale files write them, with `{{count, number}}`, so every
 * count of the overview has its thousands separated in one way.
 */
export interface OverviewText {
  /** The key. */
  key: string;
  /** The key's interpolation values. */
  values?: Record<string, string | number>;
}

/** What pressing a button does. */
export type OverviewPress =
  | { kind: "publish"; option: TaskPublicationOptionData }
  | { kind: "lifecycle"; action: LifecycleAction };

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
  /** The condition groups it needs; their rows that are not met say why it is disabled. */
  needs: readonly ConditionGroupKey[];
  /** The id of another visible sentence that says so, or null. */
  reasonId: string | null;
  /** What it does, or null for a button that never does anything here. */
  press: OverviewPress | null;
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
      /** True for a caller without the project leader role: names get 「（唯讀）」, with a sentence why. */
      readOnly: boolean;
    };

/** One figure tile. */
export interface OverviewMetric {
  /** The label's key. */
  labelKey: string;
  /** The figure, or the words for having none. */
  value: FigureText;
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

/** The round a request was made from, as the overview showed it. */
export type SeenRound = Pick<TaskPublicationCreate, "cycleNo" | "latestRoundNo">;

/** The round the overview shows now, to send with a request. */
export function seenRound(overview: TaskOverviewData): SeenRound {
  return { cycleNo: overview.currentCycleNo, latestRoundNo: overview.currentRoundNo };
}

/**
 * Whether the task is still in the round `seen` names. Every cycle starts from
 * R1 again, so the round number alone would take R1 of the next cycle for it.
 */
export function isAtRound(overview: TaskOverviewData, seen: SeenRound): boolean {
  return overview.currentCycleNo === seen.cycleNo && overview.currentRoundNo === seen.latestRoundNo;
}

/** The decision's key group for each result a finished round can have; the round table says the same. */
const RESULT_DECISION = {
  computing: "iaaComputing",
  computationFailed: "iaaFailed",
  passed: "passed",
  failed: "belowTarget",
  undetermined: "undetermined",
} as const satisfies Record<Exclude<RoundResult, "inProgress">, string>;

/** The results whose sentence names the round. */
const VERDICTS: readonly RoundResult[] = ["passed", "failed", "undetermined"];

function decisionText(
  group: string,
  part: "title" | "description",
  values?: OverviewText["values"],
): OverviewText {
  return {
    key: `overview.decision.${group}.${part}`,
    ...(values === undefined ? {} : { values }),
  };
}

/** What the latest round's IAA says about going on. */
function waitingDecision(
  overview: TaskOverviewData,
  latest: TaskTrialRoundData,
  result: Exclude<RoundResult, "inProgress">,
): OverviewModel["decision"] {
  const group = RESULT_DECISION[result];
  const { officialPoolItemCount, usedTrialItemCount, nextRoundNo } = overview;
  const title = decisionText(
    group,
    "title",
    VERDICTS.includes(result) ? { round: latest.roundNo } : undefined,
  );
  // A sentence whose number is not known gives way to the one without any.
  const described = (values: Record<string, number | null>) => {
    const known = Object.entries(values).flatMap(([name, value]) =>
      value === null ? [] : [[name, value] as const],
    );
    return known.length === Object.keys(values).length
      ? decisionText(group, "description", Object.fromEntries(known))
      : decisionText("waitingIaa", "description");
  };
  if (result === "passed") {
    return { title, description: described({ count: officialPoolItemCount }) };
  }
  if (result === "failed") {
    return { title, description: described({ used: usedTrialItemCount, next: nextRoundNo }) };
  }
  const noTarget = result === "undetermined" && latest.agreement?.thresholdCount === 0;
  return { title, description: decisionText(noTarget ? "noTarget" : group, "description") };
}

function decisionOf(overview: TaskOverviewData): OverviewModel["decision"] {
  const latest = latestRound(overview);
  const { status, officialPoolItemCount: count } = overview;
  const state = STATE_KEY[status];
  const plain = {
    title: decisionText(state, "title"),
    description: decisionText(state, "description"),
  };

  if (status === "dry_run_in_progress" && latest !== null) {
    return { ...plain, title: decisionText("dryRunRound", "title", { round: latest.roundNo }) };
  }
  if (status === "waiting_iaa_confirmation" && latest !== null) {
    const result = roundResult(latest);
    return result === "inProgress" ? plain : waitingDecision(overview, latest, result);
  }
  if ((status === "official_run_in_progress" || status === "completed") && count !== null) {
    return { ...plain, title: decisionText(`${state}Count`, "title", { count }) };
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
      value: latestIaaText(latest),
    },
    {
      labelKey: "overview.metrics.trialUsed",
      value:
        counts === null
          ? empty
          : {
              key: "overview.metrics.trialUsedCount",
              values: { used: counts.used, total: counts.total },
            },
    },
    {
      labelKey: "overview.metrics.officialPool",
      value:
        counts === null ? empty : { key: "overview.figure", values: { count: counts.official } },
    },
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
 * A publishing button. It follows `canPublish`, but for a dataset that is the
 * only thing in the way (see {@link onlyDatasetStops}); the rows it needs say
 * what is not met.
 */
function publishAction(
  overview: TaskOverviewData,
  kind: TaskPublicationOptionData["kind"],
  variant: OverviewAction["variant"],
  needs: readonly ConditionGroupKey[],
): OverviewAction {
  const option = publicationOption(overview, kind);
  const usable = option !== null && (option.canPublish || onlyDatasetStops(option));
  return {
    ...(kind === "official_run"
      ? { labelKey: "overview.actions.startOfficial" }
      : roundLabel(overview.nextRoundNo)),
    variant,
    disabled: !usable,
    needs,
    reasonId: null,
    press: option === null ? null : { kind: "publish", option },
  };
}

/** 「新增試標回合 R{n}」, without the number when there is no next round. */
function roundLabel(round: number | null): Pick<OverviewAction, "labelKey" | "labelValues"> {
  return round === null
    ? { labelKey: "overview.actions.addRound" }
    : { labelKey: "overview.actions.addRoundNumbered", labelValues: { n: String(round) } };
}

/** 「退回草稿」, open whatever the IAA and the conditions say, as long as there is a round to close. */
function backToDraft({ currentRoundNo }: TaskOverviewData): OverviewAction {
  return {
    labelKey: "overview.actions.backToDraft",
    variant: "outline",
    disabled: currentRoundNo === null,
    needs: [],
    reasonId: null,
    press: { kind: "lifecycle", action: "returned_to_draft" },
  };
}

/** The status's buttons, in their row order, as a project leader has them. */
function leaderActions(overview: TaskOverviewData): OverviewAction[] {
  switch (overview.status) {
    case "draft":
      return [publishAction(overview, "dry_run", "cta", ["thisAction"])];
    case "dry_run_in_progress":
      return [
        {
          ...roundLabel(overview.nextRoundNo),
          variant: "cta",
          disabled: true,
          needs: ["thisAction"],
          reasonId: NEXT_STEP_DESCRIPTION_ID,
          press: null,
        },
      ];
    case "waiting_iaa_confirmation":
      return [
        publishAction(overview, "official_run", "cta", ["both", "startOfficial"]),
        publishAction(overview, "dry_run", "outline", ["both", "addRound"]),
        backToDraft(overview),
      ];
    case "official_run_in_progress":
      return [
        {
          labelKey: "overview.actions.markComplete",
          variant: "cta",
          disabled: overview.progress?.canComplete !== true,
          needs: ["thisAction"],
          reasonId: null,
          press: { kind: "lifecycle", action: "completed" },
        },
      ];
    case "completed":
      return [];
  }
}

/** The same button for someone who may only read. */
function readOnlyAction(action: OverviewAction): OverviewAction {
  return { ...action, disabled: true, needs: [], reasonId: NEXT_STEP_HINT_ID, press: null };
}

/**
 * The next-step card. Who may act is the overview's own answer
 * (`publications` is null for everyone else), never the roles of the task
 * read, which can be older or newer; someone who may not gets the same
 * buttons, all closed.
 */
function nextStepOf(overview: TaskOverviewData): OverviewNextStep {
  const { status } = overview;
  if (status === "completed") return { kind: "completed" };
  const group = `overview.nextStep.${STATE_KEY[status]}`;
  const readOnly = overview.publications === null;
  const actions = leaderActions(overview);
  return {
    kind: "actions",
    titleKey: `${group}.title`,
    descriptionKey: `${group}.description`,
    actions: readOnly ? actions.map(readOnlyAction) : actions,
    readOnly,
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

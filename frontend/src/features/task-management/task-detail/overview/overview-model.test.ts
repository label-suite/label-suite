/**
 * What the overview shows for each status and role (trial-rounds design D3,
 * D8; spec task-overview; ui-design §各狀態的內容): five statuses, each for a
 * project leader and for a reviewer, then the round and count data.
 */
import { describe, expect, it } from "vitest";

import type {
  TaskDetailDataStatus,
  TaskOverviewData,
  TaskTrialRoundData,
} from "@/api/generated/label-suite.schemas";

import { stageOf } from "../stage-label";
import {
  OUTPUTS,
  computedRound,
  draftOverview,
  emptyOverview,
  outputData,
  roundData,
  runningOverview,
  waitingOverview,
} from "./overview-fixtures.test-helper";
import { overviewModel } from "./overview-model";

const CASES = [
  {
    status: "draft",
    step: "draft",
    decision: "overview.decision.draft",
    nextStep: "overview.nextStep.draft",
    actions: [["overview.actions.addRoundNumbered", "cta"]],
    rounds: "overview.rounds.emptyDraft",
  },
  {
    status: "dry_run_in_progress",
    step: "trial",
    decision: "overview.decision.dryRun",
    nextStep: "overview.nextStep.dryRun",
    actions: [["overview.actions.addRoundNumbered", "cta"]],
    rounds: "overview.rounds.empty",
  },
  {
    status: "waiting_iaa_confirmation",
    step: "trial",
    decision: "overview.decision.waitingIaa",
    nextStep: "overview.nextStep.waitingIaa",
    actions: [
      ["overview.actions.startOfficial", "cta"],
      ["overview.actions.addRoundNumbered", "outline"],
      ["overview.actions.backToDraft", "outline"],
    ],
    rounds: "overview.rounds.empty",
  },
  {
    status: "official_run_in_progress",
    step: "official",
    decision: "overview.decision.official",
    nextStep: "overview.nextStep.official",
    actions: [["overview.actions.markComplete", "cta"]],
    rounds: "overview.rounds.empty",
  },
  {
    status: "completed",
    step: "completed",
    decision: "overview.decision.completed",
    nextStep: null,
    actions: [],
    rounds: "overview.rounds.empty",
  },
] as const satisfies readonly {
  status: TaskDetailDataStatus;
  step: string;
  decision: string;
  nextStep: string | null;
  actions: readonly (readonly [string, "cta" | "outline"])[];
  rounds: string;
}[];

describe.each(CASES)("overviewModel for $status without round or dataset", (expected) => {
  it.each([
    ["someone who can publish", true],
    ["someone who only reads, whose publications are null", false],
  ])("for %s", (_who, leader) => {
    const overview = emptyOverview(expected.status);
    const model = overviewModel(leader ? overview : { ...overview, publications: null });

    expect(model.step).toBe(expected.step);
    expect(model.step).toBe(stageOf(expected.status));
    expect(model.decision).toEqual({
      title: { key: `${expected.decision}.title` },
      description: { key: `${expected.decision}.description` },
    });
    expect(model.metrics.map((metric) => metric.labelKey)).toEqual([
      "overview.metrics.currentRound",
      "overview.metrics.latestIaa",
      "overview.metrics.trialUsed",
      "overview.metrics.officialPool",
    ]);
    expect(model.metrics.map((metric) => metric.value)).toEqual([
      { key: "overview.metrics.empty" },
      { key: "overview.metrics.empty" },
      { key: "overview.metrics.empty" },
      { key: "overview.metrics.empty" },
    ]);
    expect(model.samplePool).toEqual({
      summary: [{ key: "overview.samplePool.totalUnknown" }],
      segments: [],
    });
    expect(model.roundsEmptyKey).toBe(expected.rounds);

    if (expected.nextStep === null) {
      expect(model.nextStep).toEqual({ kind: "completed" });
      return;
    }
    expect(model.nextStep).toMatchObject({
      kind: "actions",
      titleKey: `${expected.nextStep}.title`,
      descriptionKey: `${expected.nextStep}.description`,
      readOnly: !leader,
    });
    const actions = model.nextStep.kind === "actions" ? model.nextStep.actions : [];
    expect(actions.map((action) => [action.labelKey, action.variant])).toEqual(expected.actions);
    expect(actions.every((action) => action.disabled)).toBe(true);
  });
});

describe("overviewModel details", () => {
  it("names R1 on the draft's button", () => {
    const model = overviewModel(draftOverview());
    const [first] = model.nextStep.kind === "actions" ? model.nextStep.actions : [];

    expect(first?.labelValues).toEqual({ n: "1" });
  });
});

/** A waiting task whose latest round is R2, as given. */
function waitingAtR2(latest: Partial<TaskTrialRoundData>) {
  return waitingOverview({
    currentRoundNo: 2,
    nextRoundNo: 3,
    rounds: [computedRound([OUTPUTS.passed]), roundData({ ...latest, roundNo: 2 })],
  });
}

const PASSED = computedRound([OUTPUTS.passed]);
const BELOW = computedRound([OUTPUTS.passed, OUTPUTS.below]);
const NO_TARGET = computedRound([OUTPUTS.noTarget, OUTPUTS.notMeasured]);

const AT_R2 = { currentRoundNo: 2, rounds: [roundData(), roundData({ roundNo: 2 })] };

describe("overviewModel's decision with rounds", () => {
  it.each<[string, TaskOverviewData, string, object | undefined, string]>([
    ["running", runningOverview(AT_R2), "dryRunRound", { round: 2 }, "dryRun"],
    ["computing", waitingAtR2({ iaaStatus: "pending" }), "iaaComputing", undefined, "iaaComputing"],
    ["failed", waitingAtR2({ iaaStatus: "failed" }), "iaaFailed", undefined, "iaaFailed"],
    ["passed", waitingAtR2(PASSED), "passed", { round: 2 }, "passed"],
    ["below its target", waitingAtR2(BELOW), "belowTarget", { round: 2 }, "belowTarget"],
    ["without a value", waitingAtR2({}), "undetermined", { round: 2 }, "undetermined"],
    ["without a target", waitingAtR2(NO_TARGET), "undetermined", { round: 2 }, "noTarget"],
    [
      "official run",
      waitingOverview({ ...AT_R2, status: "official_run_in_progress" }),
      "officialCount",
      { count: 80 },
      "official",
    ],
    [
      "completed",
      waitingOverview({ ...AT_R2, status: "completed" }),
      "completedCount",
      { count: 80 },
      "completed",
    ],
  ])("判定框依最新回合說明現況: %s", (_name, overview, title, values, description) => {
    expect(overviewModel(overview).decision).toMatchObject({
      title: { key: `overview.decision.${title}.title`, ...(values && { values }) },
      description: { key: `overview.decision.${description}.description` },
    });
  });

  it("leaves a number it does not know out of the sentence, instead of a dash or a zero", () => {
    const unknown = { officialPoolItemCount: null, usedTrialItemCount: null };

    for (const latest of [PASSED, BELOW]) {
      const overview = { ...waitingAtR2(latest), ...unknown };
      expect(overviewModel(overview).decision.description).toEqual({
        key: "overview.decision.waitingIaa.description",
      });
    }
  });

  it("says what is left and what was used beside the verdict", () => {
    expect(overviewModel(waitingAtR2(PASSED)).decision.description.values).toEqual({ count: 80 });
    expect(overviewModel(waitingAtR2(BELOW)).decision.description.values).toEqual({
      used: 20,
      next: 3,
    });
  });
});

/** The four tiles' values. */
function values(overview: TaskOverviewData) {
  return overviewModel(overview).metrics.map((metric) => metric.value);
}

const EMPTY = { key: "overview.metrics.empty" };
const used = (count: number, total: number) => ({
  key: "overview.metrics.trialUsedCount",
  values: { used: count, total },
});
const left = (count: number) => ({ key: "overview.figure", values: { count } });

describe("overviewModel's figures", () => {
  it("已用試標顯示成分數: R1, 20 / 100 and 80, unchanged once the official run started", () => {
    expect(values(runningOverview())).toEqual(["R1", EMPTY, used(20, 100), left(80)]);
    expect(values(waitingOverview({ status: "official_run_in_progress" })).slice(2)).toEqual([
      used(20, 100),
      left(80),
    ]);
  });

  it("a draft has used nothing yet and keeps the whole pool", () => {
    expect(values(draftOverview())).toEqual([EMPTY, EMPTY, used(0, 100), left(100)]);
  });

  it("最新 IAA 沒有數值時的寫法: 無法計算 for R1, a dash again once R2 runs", () => {
    expect(values(waitingOverview())[1]).toEqual({ key: "overview.metrics.notComputable" });
    const second = runningOverview({
      currentRoundNo: 2,
      rounds: [roundData(), roundData({ roundNo: 2, completedAt: null, iaaStatus: null })],
    });
    expect(values(second)[1]).toEqual(EMPTY);
  });

  it.each([
    ["one output type", computedRound([outputData()]), "0.81"],
    [
      "several",
      computedRound([OUTPUTS.passed, OUTPUTS.below, OUTPUTS.uncomputable, OUTPUTS.noTarget]),
      { key: "overview.metrics.passedCount", values: { passed: 1, total: 3 } },
    ],
    ["no target at all", NO_TARGET, { key: "overview.metrics.notApplicable" }],
  ])("最新 IAA follows the latest round: %s", (_name, latest, expected) => {
    expect(values(waitingAtR2(latest))[1]).toEqual(expected);
  });

  it.each(["pending", "failed"] as const)("shows a dash for an IAA that is %s", (iaaStatus) => {
    expect(values(waitingAtR2({ iaaStatus }))[1]).toEqual(EMPTY);
  });
});

/** The segments as id, count, share and colour. */
function segments(overview: TaskOverviewData) {
  return overviewModel(overview).samplePool.segments.map((segment) => [
    segment.id,
    segment.count,
    segment.share,
    segment.color,
  ]);
}

/** One of the card's buttons. */
function action(overview: TaskOverviewData, labelKey: string) {
  const { nextStep } = overviewModel(overview);
  if (nextStep.kind !== "actions") return undefined;
  return nextStep.actions.find((each) => each.labelKey === `overview.actions.${labelKey}`);
}

it("[03-03-S320] 無法計算也算算完: neither publication is off for it", () => {
  const overview = waitingAtR2(computedRound([OUTPUTS.passed, OUTPUTS.uncomputable]));

  expect(action(overview, "startOfficial")?.disabled).toBe(false);
  expect(action(overview, "addRoundNumbered")?.disabled).toBe(false);
});

describe("overviewModel's sample pool", () => {
  it("draws one round after another, then the official pool", () => {
    const two = waitingOverview({
      currentRoundNo: 2,
      rounds: [roundData({ itemCount: 10 }), roundData({ roundNo: 2, itemCount: 10 })],
    });

    expect(segments(two)).toEqual([
      ["round-1", 10, 10, "var(--data-round-1)"],
      ["round-2", 10, 10, "var(--data-round-2)"],
      ["official", 80, 80, "var(--data-split-official)"],
    ]);
    expect(overviewModel(two).samplePool.summary).toEqual([
      { key: "overview.samplePool.summaryTotal", values: { count: 100 } },
      { key: "overview.samplePool.summaryUsed", values: { count: 20 } },
      { key: "overview.samplePool.summaryOfficial", values: { count: 80 } },
    ]);
  });

  it("a draft has one segment, the total, even after an earlier cycle", () => {
    const again = draftOverview({ rounds: [roundData()] });

    expect(segments(again)).toEqual([["total", 100, 100, "var(--data-split-total)"]]);
    expect(overviewModel(again).samplePool.summary).toEqual([
      { key: "overview.samplePool.summaryTotal", values: { count: 100 } },
    ]);
  });

  it("正式標記池用完: no official segment, and the summary still says 0", () => {
    const used = waitingOverview({
      usedTrialItemCount: 100,
      officialPoolItemCount: 0,
      rounds: [roundData({ itemCount: 100 })],
    });

    expect(segments(used).map(([id]) => id)).toEqual(["round-1"]);
    expect(overviewModel(used).samplePool.summary[2]).toEqual({
      key: "overview.samplePool.summaryOfficial",
      values: { count: 0 },
    });
  });

  it("超過五個回合: R6 starts the round colours again, never the official one", () => {
    const six = waitingOverview({
      currentRoundNo: 6,
      rounds: [1, 2, 3, 4, 5, 6].map((roundNo) => roundData({ roundNo, itemCount: 5 })),
    });

    const colors = segments(six).map(([, , , color]) => color);
    expect(colors[5]).toBe("var(--data-round-1)");
    expect(colors[5]).not.toBe(colors[4]);
    expect(colors.filter((color) => color === "var(--data-split-official)")).toHaveLength(1);
  });

  it("樣本池只畫目前這一輪", () => {
    const second = runningOverview({
      currentCycleNo: 2,
      usedTrialItemCount: 10,
      officialPoolItemCount: 90,
      rounds: [
        roundData(),
        roundData({ cycleNo: 2, itemCount: 10, completedAt: null, iaaStatus: null }),
      ],
    });

    expect(segments(second).map(([id, count]) => [id, count])).toEqual([
      ["round-1", 10],
      ["official", 90],
    ]);
    expect(values(second)[2]).toEqual(used(10, 100));
  });
});

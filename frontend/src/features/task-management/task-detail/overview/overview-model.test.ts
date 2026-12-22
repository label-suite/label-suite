/**
 * What the overview shows for each status and role (trial-rounds design D3,
 * D8; spec task-overview; ui-design §各狀態的內容): five statuses, each for a
 * project leader and for a reviewer, then the round and count data.
 */
import { describe, expect, it } from "vitest";

import type {
  TaskDetailDataStatus,
  TaskOverviewData,
  TaskViewerData,
} from "@/api/generated/label-suite.schemas";

import { stageOf } from "../stage-label";
import {
  draftOverview,
  emptyOverview,
  roundData,
  runningOverview,
  waitingOverview,
} from "./overview-fixtures.test-helper";
import { overviewModel } from "./overview-model";

const LEADER: TaskViewerData = {
  roles: ["project_leader"],
  canEditSettings: true,
  canManageMembers: true,
  canManageLifecycle: true,
};
const REVIEWER: TaskViewerData = {
  roles: ["reviewer"],
  canEditSettings: false,
  canManageMembers: false,
  canManageLifecycle: false,
};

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
    actions: [["overview.actions.addRound", "cta"]],
    rounds: "overview.rounds.unavailable",
  },
  {
    status: "waiting_iaa_confirmation",
    step: "trial",
    decision: "overview.decision.waitingIaa",
    nextStep: "overview.nextStep.waitingIaa",
    actions: [
      ["overview.actions.startOfficial", "cta"],
      ["overview.actions.addRound", "outline"],
      ["overview.actions.backToDraft", "outline"],
    ],
    rounds: "overview.rounds.unavailable",
  },
  {
    status: "official_run_in_progress",
    step: "official",
    decision: "overview.decision.official",
    nextStep: "overview.nextStep.official",
    actions: [["overview.actions.markComplete", "cta"]],
    rounds: "overview.rounds.unavailable",
  },
  {
    status: "completed",
    step: "completed",
    decision: "overview.decision.completed",
    nextStep: null,
    actions: [],
    rounds: "overview.rounds.unavailable",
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
    ["a project leader", LEADER],
    ["a reviewer", REVIEWER],
  ] as const)("for %s", (_who, viewer) => {
    const model = overviewModel(emptyOverview(expected.status), viewer);
    const leader = viewer === LEADER;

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
      hintKey: leader ? "overview.nextStep.leaderHint" : "overview.nextStep.reviewerHint",
      conditionsKey: leader ? "overview.nextStep.conditionsUnavailable" : null,
    });
    const actions = model.nextStep.kind === "actions" ? model.nextStep.actions : [];
    expect(actions.map((action) => [action.labelKey, action.variant])).toEqual(expected.actions);
    expect(actions.every((action) => action.disabled)).toBe(true);
  });
});

describe("overviewModel details", () => {
  it("names R1 on the draft's button", () => {
    const model = overviewModel(draftOverview(), LEADER);
    const [first] = model.nextStep.kind === "actions" ? model.nextStep.actions : [];

    expect(first?.labelValues).toEqual({ n: "1" });
  });

  it("treats a project leader who is also a reviewer as the project leader", () => {
    const model = overviewModel(waitingOverview(), {
      ...LEADER,
      roles: ["project_leader", "reviewer"],
    });

    expect(model.nextStep).toMatchObject({
      readOnly: false,
      hintKey: "overview.nextStep.leaderHint",
    });
  });

  it("keeps a leader's buttons disabled until they are wired to publishing", () => {
    const model = overviewModel(draftOverview(), { ...LEADER, canManageLifecycle: true });

    expect(model.nextStep).toMatchObject({ hintKey: "overview.nextStep.leaderHint" });
    const actions = model.nextStep.kind === "actions" ? model.nextStep.actions : [];
    expect(actions.map((action) => action.disabled)).toEqual([true]);
  });
});

/** A waiting task whose latest round is R2, with the given IAA status. */
function waitingAtR2(iaaStatus: "pending" | "failed" | "uncomputable" | "computed") {
  return waitingOverview({
    currentRoundNo: 2,
    rounds: [roundData(), roundData({ roundNo: 2, iaaStatus })],
  });
}

const AT_R2 = { currentRoundNo: 2, rounds: [roundData(), roundData({ roundNo: 2 })] };

describe("overviewModel's decision with rounds", () => {
  it.each<[string, TaskOverviewData, string, object | undefined, string]>([
    ["running", runningOverview(AT_R2), "dryRunRound", { round: 2 }, "dryRun"],
    ["computing", waitingAtR2("pending"), "iaaComputing", undefined, "iaaComputing"],
    ["failed", waitingAtR2("failed"), "iaaFailed", undefined, "iaaFailed"],
    ["without a value", waitingAtR2("uncomputable"), "undetermined", { round: 2 }, "undetermined"],
    ["with a value", waitingAtR2("computed"), "waitingIaa", undefined, "waitingIaa"],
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
    expect(overviewModel(overview, LEADER).decision).toEqual({
      title: { key: `overview.decision.${title}.title`, ...(values && { values }) },
      description: { key: `overview.decision.${description}.description` },
    });
  });
});

/** The four tiles' values. */
function values(overview: TaskOverviewData) {
  return overviewModel(overview, LEADER).metrics.map((metric) => metric.value);
}

const EMPTY = { key: "overview.metrics.empty" };

describe("overviewModel's figures", () => {
  it("已用試標顯示成分數: R1, 20 / 100 and 80, unchanged once the official run started", () => {
    expect(values(runningOverview())).toEqual(["R1", EMPTY, "20 / 100", "80"]);
    expect(values(waitingOverview({ status: "official_run_in_progress" })).slice(2)).toEqual([
      "20 / 100",
      "80",
    ]);
  });

  it("a draft has used nothing yet and keeps the whole pool", () => {
    expect(values(draftOverview())).toEqual([EMPTY, EMPTY, "0 / 100", "100"]);
  });

  it("最新 IAA 沒有數值時的寫法: 無法計算 for R1, a dash again once R2 runs", () => {
    expect(values(waitingOverview())[1]).toEqual({ key: "overview.metrics.notComputable" });
    const second = runningOverview({
      currentRoundNo: 2,
      rounds: [roundData(), roundData({ roundNo: 2, completedAt: null, iaaStatus: null })],
    });
    expect(values(second)[1]).toEqual(EMPTY);
  });

  it.each(["pending", "failed", "computed"] as const)(
    "shows a dash for an IAA that is %s",
    (status) => {
      expect(values(waitingAtR2(status))[1]).toEqual(EMPTY);
    },
  );
});

/** The segments as id, count, share and colour. */
function segments(overview: TaskOverviewData) {
  return overviewModel(overview, LEADER).samplePool.segments.map((segment) => [
    segment.id,
    segment.count,
    segment.share,
    segment.color,
  ]);
}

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
    expect(overviewModel(two, LEADER).samplePool.summary).toEqual([
      { key: "overview.samplePool.summaryTotal", values: { count: 100 } },
      { key: "overview.samplePool.summaryUsed", values: { count: 20 } },
      { key: "overview.samplePool.summaryOfficial", values: { count: 80 } },
    ]);
  });

  it("a draft has one segment, the total, even after an earlier cycle", () => {
    const again = draftOverview({ rounds: [roundData()] });

    expect(segments(again)).toEqual([["total", 100, 100, "var(--data-split-total)"]]);
    expect(overviewModel(again, LEADER).samplePool.summary).toEqual([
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
    expect(overviewModel(used, LEADER).samplePool.summary[2]).toEqual({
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
    expect(values(second)[2]).toBe("10 / 100");
  });
});

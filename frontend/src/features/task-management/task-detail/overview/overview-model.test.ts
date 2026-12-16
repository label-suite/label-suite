/**
 * What the overview shows for each status and role (task-detail-overview
 * design D8; spec task-overview; ui-design §誠實的空值, §文案 概覽): five
 * statuses, each for a project leader and for a reviewer.
 */
import { describe, expect, it } from "vitest";

import type { TaskDetailDataStatus, TaskViewerData } from "@/api/generated/label-suite.schemas";

import { stageOf } from "../stage-label";
import { overviewModel } from "./overview-model";

const LEADER: TaskViewerData = {
  roles: ["project_leader"],
  canEditSettings: true,
  canManageMembers: true,
  canManageLifecycle: false,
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

describe.each(CASES)("overviewModel for $status", (expected) => {
  it.each([
    ["a project leader", LEADER],
    ["a reviewer", REVIEWER],
  ] as const)("for %s", (_who, viewer) => {
    const model = overviewModel(expected.status, viewer);
    const leader = viewer === LEADER;

    expect(model.step).toBe(expected.step);
    expect(model.step).toBe(stageOf(expected.status));
    expect(model.decision).toEqual({
      titleKey: `${expected.decision}.title`,
      descriptionKey: `${expected.decision}.description`,
    });
    expect(model.metrics.map((metric) => metric.labelKey)).toEqual([
      "overview.metrics.currentRound",
      "overview.metrics.latestIaa",
      "overview.metrics.trialUsed",
      "overview.metrics.officialPool",
    ]);
    expect(model.metrics.every((metric) => metric.valueKey === "overview.metrics.empty")).toBe(
      true,
    );
    expect(model.samplePool).toEqual({
      summaryKey: "overview.samplePool.totalUnknown",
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
    const model = overviewModel("draft", LEADER);
    const [first] = model.nextStep.kind === "actions" ? model.nextStep.actions : [];

    expect(first?.labelValues).toEqual({ n: "1" });
  });

  it("treats a project leader who is also a reviewer as the project leader", () => {
    const model = overviewModel("waiting_iaa_confirmation", {
      ...LEADER,
      roles: ["project_leader", "reviewer"],
    });

    expect(model.nextStep).toMatchObject({
      readOnly: false,
      hintKey: "overview.nextStep.leaderHint",
    });
  });

  it("leaves the buttons enabled and the hint out once progression is open to a leader", () => {
    const model = overviewModel("draft", { ...LEADER, canManageLifecycle: true });

    expect(model.nextStep).toMatchObject({ hintKey: null });
    const actions = model.nextStep.kind === "actions" ? model.nextStep.actions : [];
    expect(actions.every((action) => !action.disabled)).toBe(true);
  });
});

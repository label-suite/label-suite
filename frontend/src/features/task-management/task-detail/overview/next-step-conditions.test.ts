/**
 * The rows of the next-step card's conditions (spec task-overview 「草稿的條件
 * 清單逐列說明能不能發布」, 「等待 IAA 確認時兩個動作各自說明資料池」; ui-design
 * §「下一步」卡片（專案負責人）).
 */
import { describe, expect, it } from "vitest";

import {
  TaskPublicationConditionDataKey,
  type TaskOverviewData,
} from "@/api/generated/label-suite.schemas";

import {
  draftOption,
  draftOverview,
  nextRoundOption,
  officialOption,
  runningOverview,
  waitingOverview,
  zhText,
  type ConditionChanges,
} from "./overview-fixtures.test-helper";
import { nextStepConditions } from "./next-step-conditions";

/** The groups as [title, [status, label, value][]]. */
function groups(overview: TaskOverviewData): [string, string[][]][] {
  return nextStepConditions(overview, zhText).map((group) => [
    group.title,
    group.items.map((item) => [item.status, item.label, item.value]),
  ]);
}

function draftWith(changes: ConditionChanges) {
  return draftOverview({ publications: [draftOption(changes)] });
}

/** The draft's first group: what the action needs. */
function draftRows(changes: ConditionChanges) {
  return groups(draftWith(changes))[0]?.[1];
}

const NO_POOL: ConditionChanges = { officialPoolAfterSampling: { met: false, actual: null } };

describe("nextStepConditions for a draft", () => {
  it("草稿的條件都成立: three met rows in order, then the reminder", () => {
    expect(groups(draftOverview())).toEqual([
      [
        "這個動作需要",
        [
          ["met", "正式標記池有剩餘", "剩餘 80 筆"],
          ["met", "啟用中標記者 ≥ 3", "目前 4 位"],
          ["met", "啟用中審核員 ≥ 1", "目前 2 位"],
        ],
      ],
      ["提醒", [["reminder", "IAA 提醒", "第一回合結束後才會計算，不阻擋發布"]]],
    ]);
  });

  it("草稿就提前揭露池不足: the pool row says to lower the sample count, people stay met", () => {
    expect(
      draftRows({ officialPoolAfterSampling: { met: false, required: 5, actual: 4 } }),
    ).toEqual([
      ["unmet", "正式標記池有剩餘", "依目前抽樣數，發布後正式標記池將剩 0 筆，請調降抽樣數"],
      ["met", "啟用中標記者 ≥ 3", "目前 4 位"],
      ["met", "啟用中審核員 ≥ 1", "目前 2 位"],
    ]);
  });

  it("沒有資料集的草稿: the pool row says so and the people rows stay", () => {
    expect(draftRows(NO_POOL)?.map((row) => row.slice(0, 1).concat(row.slice(2)))).toEqual([
      ["unmet", "這個任務還沒有資料集"],
      ["met", "目前 4 位"],
      ["met", "目前 2 位"],
    ]);
  });

  it("a dataset that is not ready makes the pool row unmet, whatever its count", () => {
    expect(draftRows({ datasetReady: { met: false } })?.[0]).toEqual([
      "unmet",
      "正式標記池有剩餘",
      "資料集還沒有準備好，暫時不能發布",
    ]);
  });

  it("says how many annotators are missing", () => {
    expect(draftRows({ annotators: { met: false, actual: 2 } })?.[1]).toEqual([
      "unmet",
      "啟用中標記者 ≥ 3",
      "標記員還差 1 位",
    ]);
  });

  it.each<[string, ConditionChanges, string]>([
    [
      "only arbiters",
      {
        reviewers: { actual: 1 },
        nonArbiterReviewers: { met: false, actual: 0 },
      },
      "至少需 1 位未被指定為仲裁者的啟用中審核員",
    ],
    [
      "nobody, which also fails the other condition",
      {
        reviewers: { met: false, actual: 0 },
        nonArbiterReviewers: { met: false, actual: 0 },
      },
      "審核員還差 1 位",
    ],
  ])("審核員全都是仲裁者: one reviewer row for %s", (_name, changes, value) => {
    const rows = draftRows(changes);
    expect(rows).toHaveLength(3);
    expect(rows?.[2]).toEqual(["unmet", "啟用中審核員 ≥ 1", value]);
  });
});

describe("nextStepConditions while waiting for the IAA confirmation", () => {
  it("兩組資料池條件都成立", () => {
    expect(groups(waitingOverview())).toEqual([
      ["「開始正式標記」需要", [["met", "正式標記池有剩餘", "剩餘 80 筆"]]],
      ["「新增試標回合 R2」需要", [["met", "抽樣後正式標記池仍有剩餘", "剩餘 60 筆"]]],
    ]);
  });

  it("兩組資料池條件都不成立: neither mentions the IAA", () => {
    const overview = waitingOverview({
      publications: [
        officialOption({ officialPool: { met: false, actual: 0 } }),
        nextRoundOption({ officialPoolAfterSampling: { met: false, required: 1, actual: 0 } }),
      ],
    });

    expect(groups(overview).map(([, rows]) => rows)).toEqual([
      [["unmet", "正式標記池有剩餘", "正式標記池剩餘 0 筆，無法開始正式標記"]],
      [
        [
          "unmet",
          "抽樣後正式標記池仍有剩餘",
          "每回合抽樣 1 筆，超過目前可用的 0 筆，至少要留 1 筆給正式標記。要再試標，請先退回草稿。",
        ],
      ],
    ]);
  });

  it.each<[string, ConditionChanges, ConditionChanges, string]>([
    ["no dataset", { officialPool: { met: false, actual: null } }, NO_POOL, "這個任務還沒有資料集"],
    [
      "a dataset that is not ready",
      { datasetReady: { met: false } },
      { datasetReady: { met: false } },
      "資料集還沒有準備好，暫時不能發布",
    ],
  ])("both rows say so with %s", (_name, official, round, value) => {
    const overview = waitingOverview({
      publications: [officialOption(official), nextRoundOption(round)],
    });

    const rows = nextStepConditions(overview, zhText).flatMap((group) => group.items);
    expect(rows.map((row) => [row.status, row.value])).toEqual([
      ["unmet", value],
      ["unmet", value],
    ]);
    expect(new Set(rows.map((row) => row.id)).size).toBe(2);
  });
});

describe("nextStepConditions elsewhere", () => {
  it.each<[string, TaskOverviewData]>([
    ["a reviewer", draftOverview({ publications: null })],
    ["a running round", runningOverview()],
    ["an official run", waitingOverview({ status: "official_run_in_progress", publications: [] })],
  ])("has no group for %s", (_name, overview) => {
    expect(groups(overview)).toEqual([]);
  });
});

/**
 * Every condition the contract knows, when unmet, has to leave an unmet row:
 * otherwise a button would be disabled with no reason in sight. The ones
 * explained elsewhere are listed here on purpose; a new key fails.
 */
describe("every unmet condition is explained", () => {
  const KEYS = Object.values(TaskPublicationConditionDataKey);
  const unmetRows = (overview: TaskOverviewData) =>
    groups(overview)
      .flatMap(([, rows]) => rows)
      .filter(([status]) => status === "unmet");

  // The official run's pool and a finished computation are never a draft's conditions.
  const NOT_OF_A_DRAFT: readonly string[] = ["officialPool", "iaaComputed"];
  it.each(KEYS.filter((key) => !NOT_OF_A_DRAFT.includes(key)))("%s in a draft", (key) => {
    const overview = draftWith({ [key]: { met: false, required: 1, actual: 0 } });

    expect(unmetRows(overview)).toHaveLength(1);
  });

  // People do not disable the buttons here (#1147 adds their rows); the decision box says the IAA's.
  const ELSEWHERE: readonly string[] = [
    "annotators",
    "reviewers",
    "nonArbiterReviewers",
    "iaaComputed",
  ];
  it.each(KEYS.filter((key) => !ELSEWHERE.includes(key)))("%s while waiting", (key) => {
    const change = { [key]: { met: false, required: 1, actual: 0 } };
    const overview = waitingOverview({
      publications: [
        officialOption(key === "officialPoolAfterSampling" ? {} : change),
        nextRoundOption(key === "officialPool" ? {} : change),
      ],
    });

    expect(unmetRows(overview).length).toBeGreaterThan(0);
  });
});

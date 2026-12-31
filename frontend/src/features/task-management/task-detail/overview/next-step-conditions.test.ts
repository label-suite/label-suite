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
  computedRound,
  enText,
  nextRoundOption,
  officialOption,
  officialOverview,
  officialProgress,
  outputData,
  OUTPUTS,
  roundData,
  runningOverview,
  waitingOverview,
  zhText,
  type ConditionChanges,
} from "./overview-fixtures.test-helper";
import { WHOLE_TAB } from "./completion-conditions";
import { nextStepConditions } from "./next-step-conditions";
import { overviewModel } from "./overview-model";

/** The groups as [title, [status, label, value][]]. */
function groups(overview: TaskOverviewData): [string, (string | undefined)[][]][] {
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
  it("[03-03-S60] 下一步卡片列出條件: three met rows in order, then the reminder", () => {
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

const PEOPLE_MET = [
  ["met", "啟用中標記者 ≥ 3", "目前 4 位"],
  ["met", "啟用中審核員 ≥ 1", "目前 2 位"],
];

/** The rows of the pool groups alone. */
function poolRows(overview: TaskOverviewData) {
  return groups(overview)
    .filter(([title]) => title.endsWith("需要") && title.startsWith("「"))
    .map(([, rows]) => rows);
}

/** A waiting task both of whose publications have `changes`. */
function bothWith(changes: ConditionChanges, overrides: Partial<TaskOverviewData> = {}) {
  return waitingOverview({
    publications: [officialOption(changes), nextRoundOption(changes)],
    ...overrides,
  });
}

const reminders = (overview: TaskOverviewData) =>
  groups(overview).find(([title]) => title === "提醒")?.[1];

describe("nextStepConditions while waiting for the IAA confirmation", () => {
  it("兩組資料池條件都成立, after what both actions need and before the reminder", () => {
    expect(groups(waitingOverview())).toEqual([
      ["兩個動作都需要", PEOPLE_MET],
      ["「開始正式標記」需要", [["met", "正式標記池有剩餘", "剩餘 80 筆"]]],
      ["「新增試標回合 R2」需要", [["met", "抽樣後正式標記池仍有剩餘", "剩餘 60 筆"]]],
      [
        "提醒",
        [
          [
            "reminder",
            "IAA 無法判定",
            "R1 的 IAA 無法判定是否達標，可直接開始正式標記，或再試標一回合",
          ],
        ],
      ],
    ]);
  });

  it("兩組資料池條件都不成立: neither mentions the IAA", () => {
    const overview = waitingOverview({
      publications: [
        officialOption({ officialPool: { met: false, actual: 0 } }),
        nextRoundOption({ officialPoolAfterSampling: { met: false, required: 1, actual: 0 } }),
      ],
    });

    expect(poolRows(overview)).toEqual([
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

    expect(
      poolRows(overview)
        .flat()
        .map(([status, , text]) => [status, text]),
    ).toEqual([
      ["unmet", value],
      ["unmet", value],
    ]);
    const ids = nextStepConditions(overview, zhText).flatMap((group) =>
      group.items.map((item) => item.id),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("人數的兩列: one annotator missing and only arbiters as reviewers", () => {
    const [first] = groups(
      bothWith({
        annotators: { met: false, actual: 2 },
        reviewers: { actual: 1 },
        nonArbiterReviewers: { met: false, actual: 0 },
      }),
    );

    expect(first).toEqual([
      "兩個動作都需要",
      [
        ["unmet", "啟用中標記者 ≥ 3", "標記員還差 1 位"],
        ["unmet", "啟用中審核員 ≥ 1", "至少需 1 位未被指定為仲裁者的啟用中審核員"],
      ],
    ]);
  });

  it.each([
    ["pending", "IAA 計算中，完成後才能繼續", undefined],
    ["failed", "IAA 計算失敗，請重試計算", "重試計算"],
  ] as const)(
    "an IAA that is %s is the first row, with a retry only after a failure, and no reminder",
    (iaaStatus, value, retry) => {
      const overview = bothWith(
        { iaaComputed: { met: false } },
        { rounds: [roundData({ iaaStatus })] },
      );

      expect(groups(overview)[0]).toEqual([
        "兩個動作都需要",
        [["unmet", "IAA 計算完成", value], ...PEOPLE_MET],
      ]);
      expect(nextStepConditions(overview, zhText)[0]?.items[0]?.action?.label).toBe(retry);
      expect(reminders(overview)).toBeUndefined();
    },
  );

  it("好幾種未達標時逐一提醒, one row per output type below its target", () => {
    const overview = waitingOverview({
      rounds: [
        computedRound([
          OUTPUTS.below,
          OUTPUTS.passed,
          outputData({ outputType: "sample_type_6", name: "關係識別", value: 0.5, met: false }),
        ]),
      ],
    });

    expect(reminders(overview)).toEqual([
      ["reminder", "IAA 未達目標", "實體辨識：IAA 0.71，低於目標 0.80；只是提醒，不阻擋任何動作"],
      ["reminder", "IAA 未達目標", "關係識別：IAA 0.50，低於目標 0.80；只是提醒，不阻擋任何動作"],
    ]);
  });

  it("has no reminder once the latest round passed, whatever an earlier one did", () => {
    const overview = waitingOverview({
      currentRoundNo: 2,
      rounds: [computedRound([OUTPUTS.below]), computedRound([OUTPUTS.passed], { roundNo: 2 })],
    });

    expect(reminders(overview)).toBeUndefined();
  });
});

describe("the reminder of a single annotator", () => {
  const ALONE: ConditionChanges = { annotators: { required: 1, actual: 1 } };
  const SEVERAL: ConditionChanges = { annotators: { required: 1, actual: 3 } };
  const NOTE = {
    zh: "只有 1 位標記員時，無法計算標記員之間的一致性（IAA）。",
    en: "With only 1 annotator, agreement between annotators (IAA) can't be computed.",
  };
  const LATER = {
    zh: "第一回合結束後才會計算，不阻擋發布",
    en: "Computed after the first round ends; does not block publishing",
  };
  const UNDECIDED = {
    zh: "R1 的 IAA 無法判定是否達標，可直接開始正式標記，或再試標一回合",
    en: "R1 IAA cannot determine whether the target is met. You can start the official run directly, or add another trial round",
  };

  /** The reminder rows as [name, value], in both languages. */
  function told(overview: TaskOverviewData) {
    const rows = (t: typeof zhText) =>
      nextStepConditions(overview, t)
        .flatMap((group) => group.items)
        .filter((item) => item.status === "reminder")
        .map((item) => [item.label, item.value]);
    return { zh: rows(zhText), en: rows(enText) };
  }

  function draftAs(changes: ConditionChanges, singleAnnotator: boolean) {
    return draftOverview({ publications: [draftOption(changes, { singleAnnotator })] });
  }

  function waitingAs(changes: ConditionChanges, singleAnnotator: boolean) {
    return waitingOverview({
      rounds: [computedRound([OUTPUTS.uncomputable], { annotatorsPerItem: 1 })],
      publications: [
        officialOption(changes, { singleAnnotator }),
        nextRoundOption(changes, { singleAnnotator }),
      ],
    });
  }

  it.each<[string, TaskOverviewData, typeof NOTE]>([
    ["one annotator and one is enough", draftAs(ALONE, true), NOTE],
    ["the same with free text alone", draftAs(ALONE, false), LATER],
    ["two annotators and two needed", draftAs({ annotators: { required: 2 } }, false), LATER],
  ])("[03-03-S451] 草稿的提醒說明只有一位標記員: %s", (_name, overview, expected) => {
    expect(told(overview)).toEqual({
      zh: [["IAA 提醒", expected.zh]],
      en: [["IAA reminder", expected.en]],
    });
  });

  it("[03-03-S452] 一位標記員的回合只提醒算不出來", () => {
    expect(told(waitingAs(ALONE, true))).toEqual({
      zh: [["IAA 無法判定", NOTE.zh]],
      en: [["IAA cannot be determined", NOTE.en]],
    });
  });

  it("[03-03-S458] 好幾位標記員時不說只有一位: a draft and a waiting task", () => {
    expect(told(draftAs(SEVERAL, false)).zh).toEqual([["IAA 提醒", LATER.zh]]);
    expect(told(waitingAs(SEVERAL, false))).toEqual({
      zh: [["IAA 無法判定", UNDECIDED.zh]],
      en: [["IAA cannot be determined", UNDECIDED.en]],
    });
  });

  it("keeps the usual sentences when an older platform does not tell", () => {
    const overviews = [draftAs(ALONE, true), waitingAs(ALONE, true)];
    for (const { publications } of overviews) {
      for (const each of publications ?? []) Reflect.deleteProperty(each, "singleAnnotator");
    }

    expect(overviews.map((each) => told(each).zh)).toEqual([
      [["IAA 提醒", LATER.zh]],
      [["IAA 無法判定", UNDECIDED.zh]],
    ]);
  });
});

describe("counts of a thousand and more", () => {
  it("have a separator in the rows met and unmet", () => {
    const overview = waitingOverview({
      publications: [
        officialOption({
          annotators: { required: 1248, actual: 2496 },
          reviewers: { met: false, required: 1249, actual: 1 },
          officialPool: { actual: 11232 },
        }),
        nextRoundOption({
          officialPoolAfterSampling: { met: false, required: 1248, actual: 1024 },
        }),
      ],
    });

    expect(groups(overview).flatMap(([, rows]) => rows.map((row) => row.slice(1)))).toEqual([
      ["啟用中標記者 ≥ 1,248", "目前 2,496 位"],
      ["啟用中審核員 ≥ 1", "審核員還差 1,248 位"],
      ["正式標記池有剩餘", "剩餘 11,232 筆"],
      [
        "抽樣後正式標記池仍有剩餘",
        "每回合抽樣 1,248 筆，超過目前可用的 1,024 筆，至少要留 1 筆給正式標記。要再試標，請先退回草稿。",
      ],
      expect.anything(),
    ]);
  });
});

describe("nextStepConditions elsewhere", () => {
  it.each<[string, TaskOverviewData]>([
    ["a reviewer", draftOverview({ publications: null })],
    ["a reviewer of a waiting task", waitingOverview({ publications: null })],
    ["a reviewer of a running round", runningOverview({ progress: null, publications: null })],
  ])("has no group for %s", (_name, overview) => {
    expect(groups(overview)).toEqual([]);
  });
});

/** The rows not met as [value, the link's name, where it goes], in one language. */
function linkedRows(overview: TaskOverviewData, t = zhText) {
  return nextStepConditions(overview, t)
    .flatMap((group) => group.items)
    .filter((item) => item.status === "unmet")
    .map((item) => [item.value, item.link?.label, item.link?.to]);
}

const NOBODY: ConditionChanges = {
  reviewers: { met: false, actual: 0 },
  nonArbiterReviewers: { met: false, actual: 0 },
};
const ONLY_ARBITERS: ConditionChanges = {
  reviewers: { actual: 1 },
  nonArbiterReviewers: { met: false, actual: 0 },
};
const ONE_ANNOTATOR_SHORT: ConditionChanges = { annotators: { met: false, actual: 2 } };

/** A draft with `changes` and people who could review but are not selected. */
function draftUnselected(changes: ConditionChanges, unselectedReviewerCount = 0) {
  return draftOverview({ publications: [draftOption(changes, { unselectedReviewerCount })] });
}

/** The same of a waiting task, in both of its publications. */
function waitingUnselected(changes: ConditionChanges, unselectedReviewerCount = 0) {
  const more = { unselectedReviewerCount };
  return waitingOverview({
    publications: [officialOption(changes, more), nextRoundOption(changes, more)],
  });
}

describe("where a condition that is not met can be dealt with", () => {
  it.each<[string, ConditionChanges, string, string, string]>([
    ["no dataset", NO_POOL, "前往基本資料", "Go to Task basics", "basic"],
    [
      "a dataset that is not ready",
      { datasetReady: { met: false } },
      "前往基本資料",
      "Go to Task basics",
      "basic",
    ],
    [
      "too many samples a round",
      { officialPoolAfterSampling: { met: false, required: 100, actual: 99 } },
      "前往抽樣設定",
      "Go to Sampling settings",
      "sampling",
    ],
  ])("[03-03-S459] 資料集與抽樣的條件連到設定: %s", (_name, changes, zh, en, to) => {
    const overview = draftWith(changes);

    expect(linkedRows(overview)).toEqual([[expect.any(String), zh, to]]);
    expect(linkedRows(overview, enText)).toEqual([[expect.any(String), en, to]]);
  });

  it.each<[string, TaskOverviewData, string[], string[]]>([
    [
      "one annotator is missing",
      draftWith(ONE_ANNOTATOR_SHORT),
      ["標記員還差 1 位", "前往成員管理", "members"],
      ["annotators need 1 more", "Go to Member Management", "members"],
    ],
    [
      "nobody can review",
      draftUnselected(NOBODY),
      ["審核員還差 1 位", "前往成員管理", "members"],
      ["reviewers need 1 more", "Go to Member Management", "members"],
    ],
    [
      "two could and are not selected",
      draftUnselected(NOBODY, 2),
      ["已有 2 位審核員，但還沒在審核設定勾選", "前往審核設定", "review"],
      [
        "2 reviewer(s) joined, but none selected in Review Settings yet",
        "Go to Review Settings",
        "review",
      ],
    ],
    [
      "the one selected is an arbiter, whoever else is there",
      draftUnselected(ONLY_ARBITERS, 1),
      ["至少需 1 位未被指定為仲裁者的啟用中審核員", "前往審核設定", "review"],
      [
        "at least 1 active reviewer must not be designated as an arbiter",
        "Go to Review Settings",
        "review",
      ],
    ],
  ])("[03-03-S460] 草稿缺人時連到能處理的地方: %s", (_name, overview, zh, en) => {
    expect(linkedRows(overview)).toEqual([zh]);
    expect(linkedRows(overview, enText)).toEqual([en]);
  });

  it.each<[string, TaskOverviewData, string, string]>([
    [
      "one annotator is missing",
      waitingUnselected(ONE_ANNOTATOR_SHORT),
      "標記員還差 1 位",
      "annotators need 1 more",
    ],
    ["nobody can review", waitingUnselected(NOBODY), "審核員還差 1 位", "reviewers need 1 more"],
    [
      "only arbiters are left, whoever else is there",
      waitingUnselected(ONLY_ARBITERS, 1),
      "至少需 1 位未被指定為仲裁者的啟用中審核員",
      "at least 1 active reviewer must not be designated as an arbiter",
    ],
    [
      "one who was never selected",
      waitingUnselected(NOBODY, 1),
      "審核員還差 1 位。任務裡的審核員當初沒有勾選，移除後重新加入才會排進名冊。",
      "reviewers need 1 more. The reviewers in this task weren't selected earlier. Remove them and add them again to put them on the review roster.",
    ],
  ])("[03-03-S462] 離開草稿之後缺人都連到成員管理: %s", (_name, overview, zh, en) => {
    expect(linkedRows(overview)).toEqual([[zh, "前往成員管理", "members"]]);
    expect(linkedRows(overview, enText)).toEqual([[en, "Go to Member Management", "members"]]);
  });

  it.each<[string, TaskOverviewData]>([
    [
      "the IAA is being computed",
      bothWith({ iaaComputed: { met: false } }, { rounds: [roundData({ iaaStatus: "pending" })] }),
    ],
    [
      "the IAA failed",
      bothWith({ iaaComputed: { met: false } }, { rounds: [roundData({ iaaStatus: "failed" })] }),
    ],
    [
      "too few items for another round",
      waitingOverview({
        publications: [
          officialOption(),
          nextRoundOption({ officialPoolAfterSampling: { met: false, required: 80, actual: 79 } }),
        ],
      }),
    ],
    [
      "nothing left for the official run",
      waitingOverview({
        publications: [
          officialOption({ officialPool: { met: false, actual: 0 } }),
          nextRoundOption(),
        ],
      }),
    ],
    [
      "the quality metrics are being computed",
      officialOverview({
        rounds: [roundData({ iaaStatus: "pending" })],
        progress: officialProgress({}, false),
      }),
    ],
  ])("[03-03-S464] 別頁處理不了的條件沒有連結: %s", (name, overview) => {
    // The page the running conditions link to is there, and still nothing links to it here.
    const unmet = nextStepConditions(overview, zhText, WHOLE_TAB)
      .flatMap((group) => group.items)
      .filter((item) => item.status === "unmet");

    expect(unmet).toHaveLength(1);
    expect(unmet[0]).not.toHaveProperty("link");
    expect(unmet[0]?.action?.label).toBe(name === "the IAA failed" ? "重試計算" : undefined);
    if (overview.status !== "waiting_iaa_confirmation") return;
    const { nextStep } = overviewModel(overview);
    const actions = nextStep.kind === "actions" ? nextStep.actions : [];
    expect(actions.map((action) => zhText(action.labelKey, action.labelValues))).toContain(
      "退回草稿",
    );
  });

  it.each([
    ["two annotators", 2, false],
    ["one annotator", 1, true],
  ])("[03-03-S465] 已滿足與提醒的列沒有連結: %s", (_name, count, singleAnnotator) => {
    const overview = draftOverview({
      publications: [
        draftOption(
          { annotators: { required: count, actual: count } },
          { unselectedReviewerCount: 1, singleAnnotator },
        ),
      ],
    });
    const items = nextStepConditions(overview, zhText).flatMap((group) => group.items);

    expect(items.map((item) => item.status)).toEqual(["met", "met", "met", "reminder"]);
    for (const item of items) expect(item).not.toHaveProperty("link");
  });

  it("says what it always said when an older platform does not tell how many", () => {
    const option = draftOption(NOBODY);
    Reflect.deleteProperty(option, "unselectedReviewerCount");

    expect(linkedRows(draftOverview({ publications: [option] }))).toEqual([
      ["審核員還差 1 位", "前往成員管理", "members"],
    ]);
  });

  it("does not link the dataset of a task that has left the draft", () => {
    const change = { datasetReady: { met: false } };

    expect(linkedRows(bothWith(change)).map(([, link]) => link)).toEqual([undefined, undefined]);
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

  it.each(KEYS)("%s while waiting", (key) => {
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

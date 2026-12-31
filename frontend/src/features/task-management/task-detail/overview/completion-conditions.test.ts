/**
 * What a trial round and an official run still need (spec task-overview 「試標中
 * 的條件清單列出五個條件」, 「正式標記中的條件清單列出結案條件」, 「還沒有人送出時
 * 審核與爭議不算完成」; ui-design §試標中, §正式標記中).
 */
import { describe, expect, it } from "vitest";

import {
  TaskProgressConditionDataKey,
  type TaskOverviewData,
} from "@/api/generated/label-suite.schemas";

import { LEADER_TAB, WHOLE_TAB, completionConditions } from "./completion-conditions";
import {
  enText,
  officialOverview,
  officialProgress,
  roundData,
  runningOverview,
  trialProgress,
  zhText,
  type ConditionsLeft,
} from "./overview-fixtures.test-helper";

/** The rows as [status, label, value]; a met one has no value. */
function rows(overview: TaskOverviewData): (string | undefined)[][] {
  const groups = completionConditions(overview, zhText);
  expect(groups.map((group) => group.title)).toEqual(["這個動作需要"]);
  return groups.flatMap((group) =>
    group.items.map((item) => [item.status, item.label, item.value]),
  );
}

const trial = (left: ConditionsLeft) => rows(runningOverview({ progress: trialProgress(left) }));
const official = (left: ConditionsLeft) =>
  rows(officialOverview({ progress: officialProgress(left) }));

describe("a running trial round", () => {
  it("五列各寫自己的剩餘數", () => {
    expect(
      trial({
        assignedWork: 1,
        submittedWork: 2,
        reviewsFinalized: 12,
        disputesResolved: 3,
        exceptionsResolved: 4,
      }),
    ).toEqual([
      ["unmet", "沒有未指派的作業", "尚有 1 筆作業未指派"],
      ["unmet", "標註全部送出", "尚有 2 筆標註未送出"],
      ["unmet", "審核單位全部定稿", "尚有 12 個審核單位未定稿"],
      ["unmet", "爭議都已仲裁", "尚有 3 個審核單位處於爭議中，須完成仲裁"],
      ["unmet", "最終例外池已處置", "最終例外池尚有 4 項待處置"],
    ]);
  });

  it("待審核與待仲裁分開列: each in its own row, with its own count", () => {
    expect(trial({ reviewsFinalized: 2, disputesResolved: 1 })).toEqual([
      ["met", "沒有未指派的作業", undefined],
      ["met", "標註全部送出", undefined],
      ["unmet", "審核單位全部定稿", "尚有 2 個審核單位未定稿"],
      ["unmet", "爭議都已仲裁", "尚有 1 個審核單位處於爭議中，須完成仲裁"],
      ["met", "最終例外池已處置", undefined],
    ]);
  });

  it("只剩審核時的清單", () => {
    expect(trial({ reviewsFinalized: 1 }).map(([status, , value]) => [status, value])).toEqual([
      ["met", undefined],
      ["met", undefined],
      ["unmet", "尚有 1 個審核單位未定稿"],
      ["met", undefined],
      ["met", undefined],
    ]);
  });

  it("剛發布還沒有人送出: the reviews and the disputes are not met and have no data", () => {
    expect(rows(runningOverview()).slice(1, 4)).toEqual([
      ["unmet", "標註全部送出", "尚有 60 筆標註未送出"],
      ["unmet", "審核單位全部定稿", "尚無審核資料，所有審核單位須定稿後才能完成本回合"],
      ["unmet", "爭議都已仲裁", "尚無審核資料，爭議須仲裁完畢後才能完成本回合"],
    ]);
  });

  it("第一筆送出之後: one review left, and no dispute", () => {
    expect(trial({ submittedWork: 59, reviewsFinalized: 1 }).slice(2, 4)).toEqual([
      ["unmet", "審核單位全部定稿", "尚有 1 個審核單位未定稿"],
      ["met", "爭議都已仲裁", undefined],
    ]);
  });

  it("個數讀不到: every row unmet and none with a zero", () => {
    const unread = trial({
      assignedWork: null,
      submittedWork: null,
      reviewsFinalized: null,
      disputesResolved: null,
      exceptionsResolved: null,
    });

    expect(unread.map(([status]) => status)).toEqual(Array(5).fill("unmet"));
    expect(unread[0]?.[2]).toBe("目前沒有資料可以計算");
    expect(unread[4]?.[2]).toBe("目前沒有資料可以計算");
    expect(JSON.stringify(unread)).not.toMatch(/0|IAA/);
  });
});

describe("counts of a thousand and more", () => {
  const LEFT = {
    assignedWork: 1248,
    submittedWork: 1248,
    reviewsFinalized: 1248,
    disputesResolved: 1248,
    exceptionsResolved: 1248,
  };

  it("have a separator in every row of both runs", () => {
    const all = [...trial(LEFT), ...official(LEFT).slice(0, 4)];

    expect(all).toHaveLength(9);
    for (const [, , value] of all) expect(value).toContain("尚有 1,248 ");
  });
});

describe("an official run", () => {
  it("結案條件的五列", () => {
    expect(
      official({
        submittedWork: 5,
        reviewsFinalized: 2,
        disputesResolved: 2,
        exceptionsResolved: 1,
      }),
    ).toEqual([
      ["unmet", "標註全部送出", "尚有 5 筆標註未送出"],
      ["unmet", "審核單位全部定稿", "尚有 2 個審核單位未定稿"],
      ["unmet", "爭議都已仲裁", "尚有 2 個審核單位處於爭議中"],
      ["unmet", "最終例外池已處置", "最終例外池尚有 1 項待處置"],
      ["met", "品質指標就緒", undefined],
    ]);
  });

  it("還沒有人送出時: says so in the words of the official run", () => {
    expect(
      official({ submittedWork: 80, reviewsFinalized: null, disputesResolved: null }).slice(1, 3),
    ).toEqual([
      ["unmet", "審核單位全部定稿", "尚無審核資料，所有審核單位須定稿後才能結案"],
      ["unmet", "爭議都已仲裁", "尚無審核資料，爭議須仲裁完畢後才能結案"],
    ]);
  });

  it.each([
    ["[03-03-S203] 品質指標還在算就擋下結案", "pending", "品質指標仍在計算中，完成後才能標記完成"],
    ["品質指標計算失敗", "failed", "品質指標計算失敗，無法標記完成"],
  ] as const)("%s", (_name, iaaStatus, value) => {
    const overview = officialOverview({
      progress: officialProgress({}, false),
      rounds: [roundData({ iaaStatus })],
    });

    expect(rows(overview).at(-1)).toEqual(["unmet", "品質指標就緒", value]);
    expect(rows(overview).filter(([status]) => status === "unmet")).toHaveLength(1);
  });
});

/** A condition the contract knows must never go missing: its button would be off with no reason. */
describe("every unmet condition is explained", () => {
  const ONLY_IN: Partial<Record<TaskProgressConditionDataKey, TaskOverviewData["status"]>> = {
    assignedWork: "dry_run_in_progress",
    qualityReady: "official_run_in_progress",
  };
  const cases = Object.values(TaskProgressConditionDataKey).flatMap((key) =>
    [runningOverview, officialOverview]
      .map((build) =>
        build({ progress: { canComplete: false, conditions: [{ key, met: false, actual: 1 }] } }),
      )
      .filter(({ status }) => (ONLY_IN[key] ?? status) === status)
      .map((overview) => [key, overview.status, overview] as const),
  );

  it.each(cases)("%s in %s", (_key, _status, overview) => {
    const [row, ...others] = rows(overview);

    expect(row?.[0]).toBe("unmet");
    // A missing text would come back as its key.
    expect(row?.[2]).not.toMatch(/^$|overview\./);
    expect(others).toEqual([]);
  });
});

it("has nothing for someone who gets no progress", () => {
  expect(completionConditions(runningOverview({ progress: null }), zhText)).toEqual([]);
});

describe("分頁裡有內容的條件才有連結", () => {
  const overview = runningOverview({
    progress: trialProgress({
      assignedWork: 1,
      submittedWork: 2,
      reviewsFinalized: 3,
      disputesResolved: 1,
      exceptionsResolved: 4,
    }),
  });

  it.each([
    ["zh-TW", zhText, "前往標記進度"],
    ["en", enText, "Go to Annotation progress"],
  ] as const)(
    "%s: only what is ruled on and settled there has a link, and the values stay",
    (_language, t, name) => {
      const items = (places: typeof LEADER_TAB) =>
        completionConditions(overview, t, places).flatMap((group) => group.items);

      expect(items(LEADER_TAB).map(({ link }) => link?.label)).toEqual([
        undefined,
        undefined,
        undefined,
        name,
        name,
      ]);
      expect(items(LEADER_TAB).map(({ value }) => value)).toEqual(
        items([]).map(({ value }) => value),
      );
    },
  );
});

describe("[03-03-S463] 進行中的條件連到標記進度", () => {
  const LEFT: ConditionsLeft = {
    assignedWork: 1,
    submittedWork: 2,
    reviewsFinalized: 3,
    disputesResolved: 1,
    exceptionsResolved: 4,
  };
  // The tab with the progress in it, too: opened by #1258.
  const placesOf = (open: boolean) => (open ? WHOLE_TAB : []);
  const links = (overview: TaskOverviewData, open: boolean, t = zhText) =>
    completionConditions(overview, t, placesOf(open)).flatMap((group) =>
      group.items.map((item) => item.link?.label),
    );
  const TRIAL = runningOverview({ progress: trialProgress(LEFT) });

  it.each<[string, TaskOverviewData, number]>([
    ["(1) a trial round", TRIAL, 5],
    [
      "a trial round nobody has submitted in, whose rows have no count",
      runningOverview({
        progress: trialProgress({ ...LEFT, reviewsFinalized: null, disputesResolved: null }),
      }),
      5,
    ],
    ["(2) an official run", officialOverview({ progress: officialProgress(LEFT) }), 4],
  ])("%s, the tab open: every row not met", (_name, overview, count) => {
    const linked = (t = zhText) => links(overview, true, t).filter((each) => each !== undefined);

    expect(linked()).toEqual(Array<string>(count).fill("前往標記進度"));
    expect(linked(enText)).toEqual(Array<string>(count).fill("Go to Annotation progress"));
  });

  it("(3) a trial round, the tab not open: the same values, and no link", () => {
    const values = (open: boolean, t = zhText) =>
      completionConditions(TRIAL, t, placesOf(open)).flatMap((group) =>
        group.items.map(({ value }) => value),
      );

    expect(links(TRIAL, false)).toEqual(Array<undefined>(5).fill(undefined));
    expect(values(false)).toEqual(values(true));
    expect(links(TRIAL, false, enText)).toEqual(Array<undefined>(5).fill(undefined));
    expect(values(false, enText)).toEqual(values(true, enText));
  });

  it("links no row that is met", () => {
    expect(links(runningOverview({ progress: trialProgress({ submittedWork: 2 }) }), true)).toEqual(
      [undefined, "前往標記進度", undefined, undefined, undefined],
    );
  });
});

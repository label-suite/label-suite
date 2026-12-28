/**
 * How a round's IAA is written (ui-design §IAA 怎麼寫; spec task-overview 「每種
 * 輸出類型的 IAA 照同一套規則寫出來」): the figure tile, the table's lines, the
 * result and the reminders, for every row of that table.
 */
import { describe, expect, it } from "vitest";

import type {
  TaskOutputAgreementData,
  TaskTrialRoundData,
} from "@/api/generated/label-suite.schemas";

import { agreementLines, latestIaaText, reminderTexts, roundResult } from "./agreement-text";
import {
  OUTPUTS,
  computedRound,
  enText,
  outputData,
  roundData,
  zhText,
} from "./overview-fixtures.test-helper";
import type { OverviewText } from "./overview-model";

function words(text: string | OverviewText): string {
  return typeof text === "string" ? text : zhText(text.key, { ...text.values });
}

/** Everything written about a round: the tile, 「name IAA｜Std」 lines, the result, the reminders. */
function written(round: TaskTrialRoundData) {
  return {
    tile: words(latestIaaText(round)),
    lines:
      agreementLines(round)?.map(
        (line) =>
          `${line.name === null ? "" : `${line.name} `}${words(line.iaa)}｜${words(line.std)}`,
      ) ?? null,
    result: roundResult(round),
    reminders: reminderTexts(round).map(({ label, value }) => `${words(label)}：${words(value)}`),
  };
}

const NOT_DECIDED = "IAA 無法判定：R1 的 IAA 無法判定是否達標，可直接開始正式標記，或再試標一回合";
const { passed, below, uncomputable, noTarget, notMeasured } = OUTPUTS;

const COMPUTED: [string, TaskOutputAgreementData[], ReturnType<typeof written>][] = [
  [
    "one, passed",
    [outputData()],
    { tile: "0.81", lines: ["0.81｜—"], result: "passed", reminders: [] },
  ],
  [
    "one, below its target",
    [outputData({ value: 0.62, met: false })],
    {
      tile: "0.62",
      lines: ["0.62｜—"],
      result: "failed",
      reminders: ["IAA 未達目標：IAA 0.62，低於目標 0.80；只是提醒，不阻擋任何動作"],
    },
  ],
  [
    "one, without a value",
    [uncomputable],
    {
      tile: "無法計算",
      lines: ["無法計算｜無法計算"],
      result: "undetermined",
      reminders: [NOT_DECIDED],
    },
  ],
  [
    "one, a value and no target",
    [outputData({ value: 0.72, threshold: null, met: null })],
    { tile: "不適用", lines: ["0.72｜—"], result: "undetermined", reminders: [NOT_DECIDED] },
  ],
  [
    "free text alone",
    [notMeasured],
    {
      tile: "不適用",
      lines: ["不適用—由審核員評估｜—"],
      result: "undetermined",
      reminders: [NOT_DECIDED],
    },
  ],
  [
    "two, both passed",
    [passed, outputData({ name: "實體辨識", value: 0.86 })],
    {
      tile: "2/2 達標",
      lines: ["單一標籤 0.84｜—", "實體辨識 0.86｜—"],
      result: "passed",
      reminders: [],
    },
  ],
  [
    "four: passed, below, without a value, no target",
    [passed, below, uncomputable, noTarget],
    {
      tile: "1/3 達標",
      lines: [
        "單一標籤 0.84｜—",
        "實體辨識 0.71｜—",
        "關係識別 無法計算｜無法計算",
        "序列標註 0.66｜—",
      ],
      result: "failed",
      reminders: ["IAA 未達目標：實體辨識：IAA 0.71，低於目標 0.80；只是提醒，不阻擋任何動作"],
    },
  ],
  [
    "two: passed, without a value",
    [passed, uncomputable],
    {
      tile: "1/2 達標",
      lines: ["單一標籤 0.84｜—", "關係識別 無法計算｜無法計算"],
      result: "undetermined",
      reminders: [NOT_DECIDED],
    },
  ],
  [
    "two without any target",
    [noTarget, notMeasured],
    {
      tile: "不適用",
      lines: ["序列標註 0.66｜—", "自由文字 不適用—由審核員評估｜—"],
      result: "undetermined",
      reminders: [NOT_DECIDED],
    },
  ],
];

describe("a computed round", () => {
  it.each(COMPUTED)("%s", (_name, outputs, expected) => {
    expect(written(computedRound(outputs))).toEqual(expected);
  });

  it("writes the standard deviation once the platform gives one, never 0.00 without", () => {
    const round = computedRound([
      outputData({ std: 0.0432 }),
      outputData({ std: null }),
      uncomputable,
    ]);

    expect(agreementLines(round)?.map((line) => words(line.std))).toEqual([
      "0.04",
      "—",
      "無法計算",
    ]);
  });

  it("好幾種未達標時逐一提醒, in the table's order", () => {
    const round = computedRound([
      below,
      passed,
      outputData({ name: "關係識別", value: 0.5, threshold: 0.7, met: false }),
    ]);

    expect(written(round).reminders).toEqual([
      "IAA 未達目標：實體辨識：IAA 0.71，低於目標 0.80；只是提醒，不阻擋任何動作",
      "IAA 未達目標：關係識別：IAA 0.50，低於目標 0.70；只是提醒，不阻擋任何動作",
    ]);
  });

  it.each([
    [0.798, "0.798", "0.800"],
    [0.79999, "0.79999", "0.80000"],
    [0.79, "0.79", "0.80"],
  ])("兩位小數看起來一樣時多寫位數: %f", (value, alpha, target) => {
    const [reminder] = written(computedRound([outputData({ value, met: false })])).reminders;

    expect(reminder).toBe(
      `IAA 未達目標：IAA ${alpha}，低於目標 ${target}；只是提醒，不阻擋任何動作`,
    );
  });

  it("follows the backend's answer, not the output type's name", () => {
    const named = (outputType: string) =>
      written(computedRound([outputData({ outputType }), { ...below, outputType }]));

    expect(named("free_text")).toEqual(named("a_type_from_the_future"));
  });

  it("takes the target of that round, whatever the settings say now", () => {
    const [reminder] = written(
      computedRound([outputData({ value: 0.76, threshold: 0.9, met: false })]),
    ).reminders;

    expect(reminder).toContain("低於目標 0.90");
  });
});

const ONLY_ONE = {
  zh: "IAA 無法判定：只有 1 位標記員時，無法計算標記員之間的一致性（IAA）。",
  en: "IAA cannot be determined: With only 1 annotator, agreement between annotators (IAA) can't be computed.",
};
const uncomputableNoTarget = { ...uncomputable, threshold: null };

/** The reminders of `round`, told whether one person did all of it, in both languages. */
function remindersOf(round: TaskTrialRoundData, single?: boolean) {
  const texts = reminderTexts(round, single);
  return {
    zh: texts.map(({ label, value }) => `${words(label)}：${words(value)}`),
    en: texts.map(
      ({ label, value }) =>
        `${enText(label.key, { ...label.values })}: ${enText(value.key, { ...value.values })}`,
    ),
  };
}

describe("a round one annotator did alone", () => {
  it.each<[string, TaskOutputAgreementData[], Partial<ReturnType<typeof written>>]>([
    [
      "one with a target",
      [uncomputable],
      { tile: "無法計算", lines: ["無法計算｜無法計算"], result: "undetermined" },
    ],
    [
      "two with a target",
      [uncomputable, { ...uncomputable, name: "多標籤" }],
      {
        tile: "0/2 達標",
        lines: ["關係識別 無法計算｜無法計算", "多標籤 無法計算｜無法計算"],
        result: "undetermined",
      },
    ],
    [
      "one without a target",
      [uncomputableNoTarget],
      { tile: "不適用", lines: ["無法計算｜無法計算"], result: "undetermined" },
    ],
  ])("[03-03-S452] 一位標記員的回合只提醒算不出來: %s", (_name, outputs, expected) => {
    const round = computedRound(outputs, { annotatorsPerItem: 1 });

    expect(written(round)).toMatchObject(expected);
    expect(remindersOf(round, true)).toEqual({ zh: [ONLY_ONE.zh], en: [ONLY_ONE.en] });
  });

  it("[03-03-S452] 一位標記員的回合只提醒算不出來: free text alone keeps its own sentence", () => {
    const round = computedRound([notMeasured], { annotatorsPerItem: 1 });

    expect(remindersOf(round, false).zh).toEqual([NOT_DECIDED]);
  });

  it("[03-03-S458] 好幾位標記員時不說只有一位", () => {
    const round = computedRound([uncomputable], { annotatorsPerItem: 1 });

    expect(written(round)).toEqual({
      tile: "無法計算",
      lines: ["無法計算｜無法計算"],
      result: "undetermined",
      reminders: [NOT_DECIDED],
    });
  });

  it.each([
    [2, null, "—"],
    [3, 0.0432, "0.04"],
  ])("[03-03-S457] 兩位以上的任務沒有變: %d annotators", (annotatorsPerItem, std, shown) => {
    const round = computedRound([outputData({ std })], { annotatorsPerItem });

    expect(written(round)).toEqual({
      tile: "0.81",
      lines: [`0.81｜${shown}`],
      result: "passed",
      reminders: [],
    });
  });
});

describe("a round without an IAA", () => {
  it.each([
    ["running", null, "inProgress"],
    ["computing", "pending", "computing"],
    ["failed", "failed", "computationFailed"],
  ] as const)("%s: one dash, no output type and no verdict", (_name, iaaStatus, result) => {
    expect(written(roundData({ iaaStatus, agreement: null }))).toEqual({
      tile: "—",
      lines: null,
      result,
      reminders: [],
    });
  });
});

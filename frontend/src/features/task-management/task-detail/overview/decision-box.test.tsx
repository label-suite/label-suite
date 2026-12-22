/** The decision box (spec task-overview 「判定框依任務狀態說明現況」). */
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { DecisionBox } from "./decision-box";
import {
  OUTPUTS,
  computedRound,
  runningOverview,
  trialProgress,
  waitingOverview,
} from "./overview-fixtures.test-helper";
import { overviewModel } from "./overview-model";

describe("DecisionBox", () => {
  it("草稿任務的判定框: the sentence and its line", () => {
    render(
      <DecisionBox
        title={{ key: "overview.decision.draft.title" }}
        description={{ key: "overview.decision.draft.description" }}
      />,
    );

    expect(screen.getByText("尚未建立試標回合")).toBeInTheDocument();
    expect(
      screen.getByText("先建立第一個試標回合，確認一致性門檻是否合理，再決定是否進入正式標記。"),
    ).toBeInTheDocument();
  });

  it.each([
    ["dryRun", "試標回合進行中，標註、審核、仲裁與例外處置都完成後進入等待 IAA 確認"],
    ["waitingIaa", "試標回合已結束，請決定下一步"],
    ["official", "正式標記進行中"],
    ["completed", "正式標記已完成"],
  ])("沒有回合資料時判定框不帶數字 (%s)", (key, title) => {
    const { container } = render(
      <DecisionBox
        title={{ key: `overview.decision.${key}.title` }}
        description={{ key: `overview.decision.${key}.description` }}
      />,
    );

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/R\d|\d+ 筆/);
  });

  it.each([
    ["dryRunRound", { round: 2 }, "R2 進行中，標註、審核、仲裁與例外處置都完成後進入等待 IAA 確認"],
    ["passed", { round: 2 }, "R2 已達標，可啟動正式標記"],
    ["belowTarget", { round: 2 }, "R2 未達標，可開始正式標記或新增試標回合"],
    ["iaaComputing", undefined, "IAA 計算中"],
    ["iaaFailed", undefined, "IAA 計算失敗"],
    ["undetermined", { round: 2 }, "R2 尚無法判定是否達標"],
    ["officialCount", { count: 80 }, "正式標記進行中，共 80 筆"],
    ["completedCount", { count: 80 }, "正式標記已完成，共 80 筆"],
  ])("判定框依最新回合說明現況 (%s)", (key, values, title) => {
    const { container } = render(
      <DecisionBox
        title={{ key: `overview.decision.${key}.title`, values }}
        description={{ key: "overview.decision.waitingIaa.description" }}
      />,
    );

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\{\{/);
  });

  const FOUR_THINGS = [
    [
      "zh-TW",
      "R1 進行中，標註、審核、仲裁與例外處置都完成後進入等待 IAA 確認",
      "本回合的標註、審核、仲裁與例外處置還沒有全部完成，暫不提供新增下一回合；都完成後任務會進入等待 IAA 確認，再決定下一步。",
    ],
    [
      "en",
      "R1 is in progress. It moves to Awaiting IAA Confirmation once annotation, review, arbitration and exceptions are complete",
      "Annotation, review, arbitration and exceptions for this round aren't all complete yet, so adding the next round is unavailable. Once they are, the task moves to Awaiting IAA Confirmation and you can decide the next step.",
    ],
  ] as const;

  it.each(
    FOUR_THINGS.flatMap(([language, title, description]) => [
      ["a review is left", language, { reviewsFinalized: 1 }, title, description] as const,
      [
        "only an exception is left",
        language,
        { exceptionsResolved: 1 },
        title,
        description,
      ] as const,
    ]),
  )(
    "[03-03-S375] 試標中的判定框寫出四件事都要完成: %s, in %s",
    async (_name, language, left, title, description) => {
      const overview = runningOverview({ progress: trialProgress(left) });
      await changeInterfaceLanguage(language);

      render(<DecisionBox {...overviewModel(overview).decision} />);

      const box = screen.getByTestId("overview-decision");
      expect([...box.children].map((each) => each.textContent)).toEqual([title, description]);
    },
  );

  afterEach(() => changeInterfaceLanguage("zh-TW"));

  it("separates the thousands of a count", () => {
    const passed = waitingOverview({
      officialPoolItemCount: 11232,
      rounds: [computedRound([OUTPUTS.passed])],
    });
    const below = waitingOverview({
      usedTrialItemCount: 1248,
      rounds: [computedRound([OUTPUTS.below])],
    });
    const completed = waitingOverview({ status: "completed", officialPoolItemCount: 11232 });

    for (const each of [passed, below, completed]) {
      render(<DecisionBox {...overviewModel(each).decision} />);
    }

    expect(screen.getByText(/剩餘 11,232 筆樣本/)).toBeInTheDocument();
    expect(screen.getByText(/僅使用了 1,248 筆試標樣本/)).toBeInTheDocument();
    expect(screen.getByText("正式標記已完成，共 11,232 筆")).toBeInTheDocument();
  });

  it.each([
    [
      "no value",
      [OUTPUTS.uncomputable],
      "這一回合的標記資料不足以計算一致性。可以直接開始正式標記，或再試標一回合。",
    ],
    [
      "no target",
      [OUTPUTS.noTarget],
      "這個任務的輸出類型沒有目標門檻，所以不判定是否達標。可以直接開始正式標記，或再試標一回合。",
    ],
  ])("無法判定的說明分得出原因: %s", (_name, outputs, description) => {
    const overview = waitingOverview({ rounds: [computedRound(outputs)] });

    render(<DecisionBox {...overviewModel(overview).decision} />);

    expect(screen.getByText("R1 尚無法判定是否達標")).toBeInTheDocument();
    expect(screen.getByText(description)).toBeInTheDocument();
    expect(screen.queryByText(/待標記員完成/)).toBeNull();
  });

  it("tells a screen reader once its words change", () => {
    render(<DecisionBox {...overviewModel(runningOverview()).decision} />);

    expect(screen.getByTestId("overview-decision")).toHaveAttribute("aria-live", "polite");
  });
});

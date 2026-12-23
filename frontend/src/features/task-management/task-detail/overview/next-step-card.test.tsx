/**
 * The next-step card (spec task-overview 「下一步卡片依狀態給出狀態句與按鈕」,
 * 「專案負責人的推進按鈕依條件可用，不能用時在原位停用」, 「審核員的下一步卡片唯讀且
 * 沒有條件清單」, 「草稿的條件清單逐列說明能不能發布」).
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type {
  TaskOverviewData,
  TaskPublicationOptionData,
} from "@/api/generated/label-suite.schemas";

import { DecisionBox } from "./decision-box";
import { NextStepCard, type NextStepCardProps } from "./next-step-card";
import { nextStepConditions } from "./next-step-conditions";
import {
  draftOption,
  draftOverview,
  nextRoundOption,
  officialOption,
  roundData,
  runningOverview,
  waitingOverview,
  zhText,
  type ConditionChanges,
} from "./overview-fixtures.test-helper";
import { overviewModel } from "./overview-model";

/** Draws the card under the decision box, which says some of the reasons. */
function renderCard(overview: TaskOverviewData, props: Partial<NextStepCardProps> = {}) {
  const model = overviewModel(overview);
  const onPublish = vi.fn<(option: TaskPublicationOptionData) => void>();
  render(
    <>
      <DecisionBox {...model.decision} />
      <NextStepCard
        nextStep={model.nextStep}
        conditions={nextStepConditions(overview, zhText)}
        publishing={null}
        onPublish={onPublish}
        {...props}
      />
    </>,
  );
  return onPublish;
}

/** The same overview as a reviewer reads it. */
function asReviewer(overview: TaskOverviewData): TaskOverviewData {
  return { ...overview, publications: null };
}

function card() {
  return within(screen.getByTestId("next-step-card"));
}

function button(name: string) {
  return card().getByRole("button", { name });
}

function buttonNames(): string[] {
  return card()
    .queryAllByRole("button")
    .map((each) => each.textContent);
}

/** A waiting task whose two publications have `official` and `round` changed. */
function waitingWith(
  official: ConditionChanges,
  round: ConditionChanges,
  iaa?: "pending" | "failed",
) {
  return waitingOverview({
    ...(iaa === undefined ? {} : { rounds: [roundData({ iaaStatus: iaa })] }),
    publications: [officialOption(official), nextRoundOption(round)],
  });
}

describe("NextStepCard for a project leader", () => {
  it("概覽顯示下一步該做什麼: the sentence, the line and three buttons, 退回草稿 secondary", () => {
    renderCard(waitingOverview());

    const title = card().getByRole("heading", {
      level: 3,
      name: "下一步：開始正式標記，或再試標一回合",
    });
    // Sans-serif in the prototype (`h3.next-step-title`), so neither shared heading class (#1176).
    expect(title).not.toHaveClass("heading-card");
    expect(title).not.toHaveClass("font-heading");
    expect(
      card().getByText("依最新回合的結果，選擇開始正式標記，或再新增一個試標回合。"),
    ).toBeInTheDocument();
    expect(buttonNames()).toEqual(["開始正式標記", "新增試標回合 R2", "退回草稿"]);
    const variants = card()
      .getAllByRole("button")
      .map((each) => each.dataset.variant);
    expect(variants).toEqual(["cta", "outline", "outline"]);
  });

  it("草稿任務的下一步卡片: one button, and the condition rows instead of 尚未開放", () => {
    renderCard(draftOverview());

    expect(card().getByRole("heading", { name: "下一步：新增試標回合 R1" })).toBeInTheDocument();
    expect(card().getByText("發布前請確認以下條件都已滿足。")).toBeInTheDocument();
    expect(buttonNames()).toEqual(["新增試標回合 R1"]);
    expect(card().getAllByRole("listitem")).toHaveLength(4);
    expect(card().queryByText(/尚未開放|（唯讀）|只有專案負責人能操作/)).toBeNull();
  });

  it("缺答案的說明在按鈕下方、條件清單上方, and the button can still be pressed", () => {
    renderCard(draftOverview(), {
      missingAnswers: { total: 60, files: [{ ordinal: 1, rows: [2] }] },
    });

    const alert = card().getByTestId("missing-answer-alert");
    const publish = button("新增試標回合 R1");
    const [condition] = card()
      .getAllByRole("listitem")
      .filter((item) => !alert.contains(item));
    expect(publish.compareDocumentPosition(alert)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(alert.compareDocumentPosition(condition ?? alert)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(publish).toBeEnabled();
  });

  it("已完成任務的下一步卡片: the one sentence, no button and no conditions", () => {
    renderCard(waitingOverview({ status: "completed", publications: [], nextRoundNo: null }));

    expect(screen.getByTestId("next-step-card")).toHaveTextContent(/^任務已完成，無待執行動作$/);
    expect(buttonNames()).toEqual([]);
  });

  it("專案負責人的推進按鈕停用並說明原因 while R1 runs", () => {
    renderCard(runningOverview());

    expect(button("新增試標回合 R2")).toBeDisabled();
    expect(button("新增試標回合 R2")).toHaveAccessibleDescription(
      "本回合的標註、必要審核與必要仲裁全部完成後才能新增下一回合",
    );
    expect(card().getByText("這個動作需要的條件尚未開放。")).toBeInTheDocument();
    expect(card().queryByText(/（唯讀）|只有專案負責人能操作/)).toBeNull();
  });

  it("專案負責人的推進按鈕停用並說明原因 in the official run", () => {
    renderCard(waitingOverview({ status: "official_run_in_progress", publications: [] }));

    expect(button("標記完成")).toBeDisabled();
    expect(button("標記完成")).toHaveAccessibleDescription("推進操作尚未開放");
    expect(card().getByText("這個動作需要的條件尚未開放。")).toBeInTheDocument();
  });

  it("條件都成立時可以發布: R1 of a draft", async () => {
    const onPublish = renderCard(draftOverview());

    await userEvent.setup().click(button("新增試標回合 R1"));

    expect(onPublish.mock.calls).toEqual([[draftOption()]]);
  });

  it("條件都成立時可以發布: both while waiting, and 退回草稿 says it is not open", async () => {
    const user = userEvent.setup();
    const onPublish = renderCard(waitingOverview());

    await user.click(button("開始正式標記"));
    await user.click(button("新增試標回合 R2"));

    expect(onPublish.mock.calls.map(([option]) => option.kind)).toEqual([
      "official_run",
      "dry_run",
    ]);
    expect(button("退回草稿")).toBeDisabled();
    expect(button("退回草稿")).toHaveAccessibleDescription("退回草稿尚未開放");
    expect(button("開始正式標記")).not.toHaveAccessibleDescription();
  });

  it("草稿就提前揭露池不足: disabled, described by every unmet row", () => {
    renderCard(
      draftOverview({
        publications: [
          draftOption({
            officialPoolAfterSampling: { met: false, required: 5, actual: 4 },
            annotators: { met: false, actual: 2 },
          }),
        ],
      }),
    );

    expect(button("新增試標回合 R1")).toBeDisabled();
    expect(button("新增試標回合 R1")).toHaveAccessibleDescription(/請調降抽樣數.*標記員還差 1 位$/);
    expect(button("新增試標回合 R1")).not.toHaveAccessibleDescription(/啟用中審核員/);
  });

  it("停用的按鈕按了沒有任何請求, and each pool explains its own button", async () => {
    const onPublish = renderCard(
      waitingWith(
        { officialPool: { met: false, actual: 0 } },
        { officialPoolAfterSampling: { met: false, required: 1, actual: 0 } },
      ),
    );

    await userEvent.setup().click(button("開始正式標記"));

    expect(onPublish).not.toHaveBeenCalled();
    expect(button("開始正式標記")).toHaveAccessibleDescription(
      /正式標記池剩餘 0 筆，無法開始正式標記$/,
    );
    expect(button("新增試標回合 R2")).toBeDisabled();
    expect(button("新增試標回合 R2")).toHaveAccessibleDescription(/要再試標，請先退回草稿。$/);
  });

  it.each([
    ["pending", "IAA 計算中"],
    ["failed", "IAA 計算失敗"],
  ] as const)("最新回合沒算完時兩顆都停用: %s points at the decision box", (iaa, reason) => {
    const change = { iaaComputed: { met: false } };
    renderCard(waitingWith(change, change, iaa));

    for (const name of ["開始正式標記", "新增試標回合 R2"]) {
      expect(button(name)).toBeDisabled();
      expect(button(name)).toHaveAccessibleDescription(reason);
    }
  });

  it("只有資料集還沒準備好時可以按: a draft's button and both while waiting, the row still unmet", async () => {
    const change = { datasetReady: { met: false } };
    const overviews: [TaskOverviewData, string[]][] = [
      [draftOverview({ publications: [draftOption(change)] }), ["新增試標回合 R1"]],
      [waitingWith(change, change), ["開始正式標記", "新增試標回合 R2"]],
    ];
    for (const [overview, names] of overviews) {
      const onPublish = renderCard(overview);
      expect(card().getAllByTestId("condition-status")[0]).toHaveTextContent("未滿足");
      for (const name of names) {
        expect(button(name)).toBeEnabled();
        expect(button(name)).toHaveAccessibleDescription(/資料集還沒有準備好，暫時不能發布/);
        await userEvent.setup().click(button(name));
      }
      expect(onPublish).toHaveBeenCalledTimes(names.length);
      cleanup();
    }
  });

  it("還沒有資料集時也可以按: the row says so, and the pool it cannot count is not another gap", async () => {
    const change = { officialPoolAfterSampling: { met: false, actual: null } };
    const onPublish = renderCard(draftOverview({ publications: [draftOption(change)] }));

    expect(button("新增試標回合 R1")).toHaveAccessibleDescription(/這個任務還沒有資料集/);
    await userEvent.setup().click(button("新增試標回合 R1"));
    expect(onPublish).toHaveBeenCalledOnce();
  });

  it.each<[string, ConditionChanges]>([
    ["an annotator", { annotators: { met: false, actual: 2 } }],
    ["a reviewer", { reviewers: { met: false, actual: 0 } }],
    ["a pool", { officialPoolAfterSampling: { met: false, actual: 0 } }],
  ])("資料集沒準備好又缺%s時停用", (_, other) => {
    renderCard(
      draftOverview({ publications: [draftOption({ datasetReady: { met: false }, ...other })] }),
    );

    expect(button("新增試標回合 R1")).toBeDisabled();
  });

  it("disables a round while waiting when the pool is short as well", () => {
    renderCard(
      waitingWith(
        { datasetReady: { met: false } },
        {
          datasetReady: { met: false },
          officialPoolAfterSampling: { met: false, required: 20, actual: 0 },
        },
      ),
    );

    expect(button("開始正式標記")).toBeEnabled();
    expect(button("新增試標回合 R2")).toBeDisabled();
  });

  it("等待確認時人數不足仍可按", async () => {
    const change = { annotators: { met: false, actual: 2 } };
    const onPublish = renderCard(waitingWith(change, change));

    await userEvent.setup().click(button("開始正式標記"));

    expect(onPublish).toHaveBeenCalledOnce();
  });

  it("while sending, the pressed button is busy and the others cannot be pressed", async () => {
    const onPublish = renderCard(waitingOverview(), {
      publishing: "official_run",
    });

    await userEvent.setup().click(button("開始正式標記"));

    expect(button("開始正式標記")).toHaveAttribute("aria-busy", "true");
    expect(button("新增試標回合 R2")).toBeDisabled();
    expect(onPublish).not.toHaveBeenCalled();
  });
});

describe("NextStepCard for a reviewer", () => {
  it("審核員的概覽是唯讀", () => {
    renderCard(asReviewer(draftOverview()));

    expect(button("新增試標回合 R1（唯讀）")).toBeDisabled();
    expect(button("新增試標回合 R1（唯讀）")).toHaveAccessibleDescription("只有專案負責人能操作");
  });

  it("審核員的下一步卡片沒有條件清單", () => {
    renderCard(asReviewer(waitingOverview()));

    expect(buttonNames()).toEqual([
      "開始正式標記（唯讀）",
      "新增試標回合 R2（唯讀）",
      "退回草稿（唯讀）",
    ]);
    for (const each of card().getAllByRole("button")) {
      expect(each).toBeDisabled();
      expect(each).toHaveAccessibleDescription("只有專案負責人能操作");
    }
    expect(card().getByText("只有專案負責人能操作")).toBeVisible();
    expect(card().queryByText(/尚未開放/)).toBeNull();
    expect(card().queryAllByRole("list")).toEqual([]);
  });

  it("leaves the round number out only when there is none to name", () => {
    renderCard(asReviewer(runningOverview({ nextRoundNo: null })));

    expect(buttonNames()).toEqual(["新增試標回合（唯讀）"]);
  });
});

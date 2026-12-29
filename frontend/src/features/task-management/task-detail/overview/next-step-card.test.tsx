/**
 * The next-step card (spec task-overview 「下一步卡片依狀態給出狀態句與按鈕」,
 * 「推進按鈕只在需要的條件都滿足時可按」, 「審核員的下一步卡片唯讀且
 * 沒有條件清單」, 「草稿的條件清單逐列說明能不能發布」).
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type {
  TaskOverviewData,
  TaskPublicationOptionData,
} from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import type { ConditionPlace } from "./condition-list";
import { NextStepCard, type NextStepCardProps } from "./next-step-card";
import { nextStepConditions } from "./next-step-conditions";
import {
  draftOption,
  draftOverview,
  enText,
  nextRoundOption,
  OUTPUTS,
  computedRound,
  officialOption,
  officialOverview,
  officialProgress,
  roundData,
  runningOverview,
  trialProgress,
  waitingOverview,
  zhText,
  type ConditionChanges,
} from "./overview-fixtures.test-helper";
import { overviewModel } from "./overview-model";
import type { LifecycleAction } from "./publish-store";

function renderCard(overview: TaskOverviewData, props: Partial<NextStepCardProps> = {}) {
  const onPublish = vi.fn<(option: TaskPublicationOptionData) => void>();
  const onLifecycle = vi.fn<(action: LifecycleAction) => void>();
  const onGo = vi.fn<(to: ConditionPlace) => void>();
  render(
    <NextStepCard
      nextStep={overviewModel(overview).nextStep}
      conditions={nextStepConditions(overview, zhText)}
      travel={{ hrefFor: (to) => `/${to}`, onGo }}
      sending={null}
      onPublish={onPublish}
      onLifecycle={onLifecycle}
      {...props}
    />,
  );
  return { onPublish, onLifecycle, onGo };
}

/** The same overview as a reviewer reads it. */
function asReviewer(overview: TaskOverviewData): TaskOverviewData {
  return { ...overview, progress: null, publications: null };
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

  it.each([
    ["every condition met", {}, []],
    [
      "two conditions left",
      { submittedWork: 2, exceptionsResolved: 1 },
      ["尚有 2 筆標註未送出", "最終例外池尚有 1 項待處置"],
    ],
  ])("試標中那顆按鈕停用且寫出原因: %s", async (_name, left, unmet) => {
    const { onPublish } = renderCard(runningOverview({ progress: trialProgress(left) }));
    const reason = "本回合的標註、必要審核、必要仲裁與例外處置全部完成後才能新增下一回合";

    await userEvent.setup().click(button("新增試標回合 R2"));

    expect(card().getByText(reason)).toBeVisible();
    expect(button("新增試標回合 R2")).toBeDisabled();
    const described = button("新增試標回合 R2");
    expect(described).toHaveAccessibleDescription(expect.stringContaining(reason) as string);
    for (const text of unmet) {
      expect(described).toHaveAccessibleDescription(expect.stringContaining(text) as string);
    }
    expect(described).not.toHaveAccessibleDescription(/已滿足/);
    expect(onPublish).not.toHaveBeenCalled();
    expect(card().getAllByRole("listitem")).toHaveLength(5);
    expect(card().queryByText(/尚未開放|（唯讀）|只有專案負責人能操作/)).toBeNull();
  });

  it("[03-03-S61] 條件沒滿足時按鈕停用: described by every unmet row and no met one", () => {
    renderCard(
      officialOverview({
        progress: officialProgress({ reviewsFinalized: 2, exceptionsResolved: 1 }),
      }),
    );

    expect(button("標記完成")).toBeDisabled();
    expect(button("標記完成")).toHaveAccessibleDescription(
      "未滿足 審核單位全部定稿 尚有 2 個審核單位未定稿 未滿足 最終例外池已處置 最終例外池尚有 1 項待處置",
    );
  });

  /** The rows as [status word, label, value]; the value is null where the row has none. */
  const rowTexts = () =>
    card()
      .getAllByRole("listitem")
      .map((row) => [
        within(row).getByTestId("condition-status").textContent,
        within(row).getByTestId("condition-label").textContent,
        within(row).queryByTestId("condition-value")?.textContent ?? null,
      ]);

  it.each([
    {
      language: "zh-TW",
      t: zhText,
      rows: [
        ["已滿足", "沒有未指派的作業", null],
        ["已滿足", "標註全部送出", null],
        ["未滿足", "審核單位全部定稿", "尚有 2 個審核單位未定稿"],
        ["已滿足", "爭議都已仲裁", null],
        ["已滿足", "最終例外池已處置", null],
      ],
    },
    {
      language: "en",
      t: enText,
      rows: [
        ["Met", "No unassigned assignments", null],
        ["Met", "All annotations submitted", null],
        ["Not met", "All review units finalized", "2 review unit(s) are not yet finalized"],
        ["Met", "All disputes arbitrated", null],
        ["Met", "Final exception pool handled", null],
      ],
    },
  ] as const)(
    "[03-03-S507] 試標中已滿足的條件不寫已完成: $language",
    async ({ language, t, rows }) => {
      await changeInterfaceLanguage(language);
      const overview = runningOverview({ progress: trialProgress({ reviewsFinalized: 2 }) });
      renderCard(overview, { conditions: nextStepConditions(overview, t) });

      expect(rowTexts()).toEqual(rows);
      expect(screen.getByTestId("next-step-card")).not.toHaveTextContent(/已完成|Done/);
    },
  );

  it.each([
    {
      language: "zh-TW",
      t: zhText,
      complete: "標記完成",
      met: "已滿足",
      labels: [
        "標註全部送出",
        "審核單位全部定稿",
        "爭議都已仲裁",
        "最終例外池已處置",
        "品質指標就緒",
      ],
    },
    {
      language: "en",
      t: enText,
      complete: "Mark complete",
      met: "Met",
      labels: [
        "All annotations submitted",
        "All review units finalized",
        "All disputes arbitrated",
        "Final exception pool handled",
        "Quality metrics ready",
      ],
    },
  ] as const)(
    "[03-03-S508] 正式標記中已滿足的條件不寫已完成: $language",
    async ({ language, t, complete, met, labels }) => {
      await changeInterfaceLanguage(language);
      renderCard(officialOverview(), { conditions: nextStepConditions(officialOverview(), t) });

      expect(rowTexts()).toEqual(labels.map((label) => [met, label, null]));
      expect(screen.getByTestId("next-step-card")).not.toHaveTextContent(/已完成|Done/);
      expect(button(complete)).toBeEnabled();
    },
  );

  it("標記完成 once every condition is met", async () => {
    const { onLifecycle } = renderCard(officialOverview());

    await userEvent.setup().click(button("標記完成"));

    expect(button("標記完成")).not.toHaveAccessibleDescription();
    expect(onLifecycle.mock.calls).toEqual([["completed"]]);
  });

  it("條件都成立時可以發布: R1 of a draft", async () => {
    const { onPublish } = renderCard(draftOverview());

    await userEvent.setup().click(button("新增試標回合 R1"));

    expect(onPublish.mock.calls).toEqual([[draftOption()]]);
  });

  it("條件都成立時可以發布: both while waiting, and 退回草稿", async () => {
    const user = userEvent.setup();
    const { onPublish, onLifecycle } = renderCard(waitingOverview());

    await user.click(button("開始正式標記"));
    await user.click(button("新增試標回合 R2"));
    await user.click(button("退回草稿"));

    expect(onPublish.mock.calls.map(([option]) => option.kind)).toEqual([
      "official_run",
      "dry_run",
    ]);
    expect(onLifecycle.mock.calls).toEqual([["returned_to_draft"]]);
    for (const each of card().getAllByRole("button")) {
      expect(each).not.toHaveAccessibleDescription();
    }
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
    const { onPublish } = renderCard(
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
    ["計算中兩顆都停用", "pending", "未滿足 IAA 計算完成 IAA 計算中，完成後才能繼續"],
    ["計算失敗兩顆都停用", "failed", "未滿足 IAA 計算完成 IAA 計算失敗，請重試計算"],
  ] as const)("%s, and 退回草稿的入口不被那兩顆的條件停用", (_name, iaa, reason) => {
    const change = { iaaComputed: { met: false } };
    renderCard(waitingWith(change, change, iaa));

    for (const name of ["開始正式標記", "新增試標回合 R2"]) {
      expect(button(name)).toBeDisabled();
      expect(button(name)).toHaveAccessibleDescription(reason);
    }
    expect(card().getByText(reason.replace("未滿足 IAA 計算完成 ", ""))).toBeVisible();
    expect(button("退回草稿")).toBeEnabled();
    expect(button("退回草稿")).not.toHaveAccessibleDescription();
  });

  it("算失敗不等於未達標: 重試計算 beside the failed computation", async () => {
    const change = { iaaComputed: { met: false } };
    const { onLifecycle } = renderCard(waitingWith(change, change, "failed"));

    await userEvent.setup().click(button("重試計算"));

    expect(onLifecycle.mock.calls).toEqual([["iaa_retry"]]);
  });

  it.each([
    ["running", runningOverview()],
    ["computing", waitingWith({ iaaComputed: { met: false } }, {}, "pending")],
    ["computed", waitingOverview()],
  ])("不是計算失敗就沒有重試: %s", (_name, overview) => {
    renderCard(overview);

    expect(card().queryByRole("button", { name: "重試計算" })).toBeNull();
  });

  it("只有資料集還沒準備好時可以按: a draft's button and both while waiting, the row still unmet", async () => {
    const change = { datasetReady: { met: false } };
    const overviews: [TaskOverviewData, string[]][] = [
      [draftOverview({ publications: [draftOption(change)] }), ["新增試標回合 R1"]],
      [waitingWith(change, change), ["開始正式標記", "新增試標回合 R2"]],
    ];
    for (const [overview, names] of overviews) {
      const { onPublish } = renderCard(overview);
      const statuses = card()
        .getAllByTestId("condition-status")
        .map((status) => status.textContent);
      expect(statuses).toContain("未滿足");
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
    const { onPublish } = renderCard(draftOverview({ publications: [draftOption(change)] }));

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

  it("人數不足時兩顆都停用, each described by the people's row", async () => {
    const change = { annotators: { met: false, actual: 2 } };
    const { onPublish } = renderCard(waitingWith(change, change));

    await userEvent.setup().click(button("開始正式標記"));

    expect(onPublish).not.toHaveBeenCalled();
    for (const name of ["開始正式標記", "新增試標回合 R2"]) {
      expect(button(name)).toBeDisabled();
      expect(button(name)).toHaveAccessibleDescription("未滿足 啟用中標記者 ≥ 3 標記員還差 1 位");
    }
  });

  it("提醒不會讓按鈕停用", () => {
    renderCard(waitingOverview({ rounds: [computedRound([OUTPUTS.below])] }));

    expect(button("開始正式標記")).toBeEnabled();
    expect(button("新增試標回合 R2")).toBeEnabled();
    expect(card().getByText(/只是提醒，不阻擋任何動作$/)).toBeVisible();
  });

  it.each([
    ["official_run", "開始正式標記", ["新增試標回合 R2", "退回草稿"]],
    ["returned_to_draft", "退回草稿", ["開始正式標記", "新增試標回合 R2"]],
  ] as const)(
    "while %s is sent its button is busy and the others cannot be pressed",
    async (sending, pressed, others) => {
      const { onPublish, onLifecycle } = renderCard(waitingOverview(), { sending });

      await userEvent.setup().click(button(pressed));

      expect(button(pressed)).toHaveAttribute("aria-busy", "true");
      for (const name of others) expect(button(name)).toBeDisabled();
      expect(onPublish).not.toHaveBeenCalled();
      expect(onLifecycle).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["iaa_retry", "true", true],
    ["returned_to_draft", null, false],
  ] as const)("重試計算 while %s is sent", (sending, busy, usable) => {
    const change = { iaaComputed: { met: false } };
    renderCard(waitingWith(change, change, "failed"), { sending });

    expect(button("重試計算").getAttribute("aria-busy")).toBe(busy);
    expect(button("重試計算").hasAttribute("disabled")).toBe(!usable);
  });
});

describe("NextStepCard of a single annotator", () => {
  const NOTE = "只有 1 位標記員時，無法計算標記員之間的一致性（IAA）。";
  const ALONE = { annotators: { required: 1, actual: 1 } };

  it("[03-03-S451] 草稿的提醒說明只有一位標記員, and R1 can be published", () => {
    renderCard(draftOverview({ publications: [draftOption(ALONE, { singleAnnotator: true })] }));

    expect(card().getByText(NOTE)).toBeInTheDocument();
    expect(button("新增試標回合 R1")).toBeEnabled();
  });

  it("[03-03-S452] 一位標記員的回合只提醒算不出來, and the official run can start", () => {
    renderCard(
      waitingOverview({
        publications: [
          officialOption(ALONE, { singleAnnotator: true }),
          nextRoundOption(ALONE, { singleAnnotator: true }),
        ],
      }),
    );

    expect(card().getByText(NOTE)).toBeInTheDocument();
    expect(card().queryByText(/未達/)).not.toBeInTheDocument();
    expect(button("開始正式標記")).toBeEnabled();
  });
});

describe("NextStepCard for a reviewer", () => {
  it("審核員的概覽是唯讀", () => {
    renderCard(asReviewer(draftOverview()));

    expect(button("新增試標回合 R1（唯讀）")).toBeDisabled();
    expect(button("新增試標回合 R1（唯讀）")).toHaveAccessibleDescription("只有專案負責人能操作");
  });

  it.each([
    ["審核員的下一步卡片沒有條件清單", waitingOverview()],
    [
      "審核員看不到重試計算",
      waitingWith({ iaaComputed: { met: false } }, { iaaComputed: { met: false } }, "failed"),
    ],
  ])("%s", (_name, overview) => {
    renderCard(asReviewer(overview));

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
    expect(card().queryAllByRole("list")).toEqual([]);
  });

  it("審核員在正式標記中的卡片: the one button, off, and no count", () => {
    renderCard(asReviewer(officialOverview()));

    expect(buttonNames()).toEqual(["標記完成（唯讀）"]);
    expect(button("標記完成（唯讀）")).toBeDisabled();
    expect(button("標記完成（唯讀）")).toHaveAccessibleDescription("只有專案負責人能操作");
    expect(card().queryAllByRole("list")).toEqual([]);
    expect(screen.getByTestId("next-step-card").textContent).not.toMatch(/\d/);
  });

  it("leaves the round number out only when there is none to name", () => {
    renderCard(asReviewer(runningOverview({ nextRoundNo: null })));

    expect(buttonNames()).toEqual(["新增試標回合（唯讀）"]);
  });
});

describe("the links of the conditions", () => {
  const NOBODY: ConditionChanges = {
    reviewers: { met: false, actual: 0 },
    nonArbiterReviewers: { met: false, actual: 0 },
  };
  const unselected = draftOverview({
    publications: [draftOption(NOBODY, { unselectedReviewerCount: 1 })],
  });

  it("[03-03-S468] 停用的原因不含連結名稱", () => {
    renderCard(unselected);

    expect(button("新增試標回合 R1")).toBeDisabled();
    expect(button("新增試標回合 R1")).toHaveAccessibleDescription(
      "未滿足 啟用中審核員 ≥ 1 已有 1 位審核員，但還沒在審核設定勾選",
    );
    expect(card().getByRole("link", { name: "前往審核設定" })).toBeInTheDocument();
  });

  it("follow the value in their rows, in the rows' order, and say where they go", async () => {
    const { onGo } = renderCard(
      draftOverview({
        publications: [
          draftOption({
            ...NOBODY,
            officialPoolAfterSampling: { met: false, actual: null },
            annotators: { met: false, actual: 2 },
          }),
        ],
      }),
    );
    const links = card().getAllByRole("link");

    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["前往基本資料", "/basic"],
      ["前往成員管理", "/members"],
      ["前往成員管理", "/members"],
    ]);
    expect(card().getAllByRole("listitem")[0]).toHaveTextContent(
      "未滿足 正式標記池有剩餘 這個任務還沒有資料集 前往基本資料",
    );

    await userEvent.setup().click(card().getByRole("link", { name: "前往基本資料" }));
    expect(onGo).toHaveBeenCalledExactlyOnceWith("basic");
  });

  it("還沒開放的分頁沒有連結, and a reviewer has none", () => {
    renderCard(runningOverview({ progress: trialProgress({ submittedWork: 2 }) }));
    expect(card().queryByRole("link")).toBeNull();
    cleanup();

    renderCard(asReviewer(unselected));
    expect(card().queryByRole("link")).toBeNull();
    expect(card().queryAllByRole("listitem")).toEqual([]);
  });
});

/**
 * The page frame of New Task (ui-design §元件樹, §操作列, §第三步骨架,
 * §任務名稱, §畫面狀態; spec task-creation 「四個步驟的操作列與第三步骨架」
 * 「任務名稱」「建立選項讀取失敗時顯示可重試的面板」). The whole page is
 * exercised in task-new-view.test.tsx.
 */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { server } from "@/test/msw-server";

import { BasicInfoCard } from "./basic-info-card";
import { StepIndicator } from "./step-indicator";
import { StepThreeCard } from "./startup/step-three-card";
import { TaskNameField } from "./task-name-field";
import { TaskNewHeader } from "./task-new-header";
import { TaskNewLoadError } from "./task-new-load-error";
import { TaskNewSkeleton } from "./task-new-skeleton";
import { setGuidelineText } from "./guidelines/task-new-guidelines-store";
import { setSamplingRaw } from "./startup/task-new-startup-store";
import { optionsHandler } from "./task-new-fixtures.test-helper";
import { reachStep, renderTaskNewHost } from "./task-new-host.test-helper";
import { WizardActionBar } from "./wizard-action-bar";

function steps(): HTMLElement[] {
  return within(screen.getByRole("list", { name: "建立步驟" })).getAllByRole("listitem");
}

function namedSteps(): HTMLElement[] {
  return steps().filter((item) => item.getAttribute("aria-hidden") !== "true");
}

function NameHarness() {
  const [value, setValue] = useState("");
  return <TaskNameField value={value} maxLength={100} onChange={setValue} />;
}

describe("header and step progress", () => {
  it("[03-02-S01] shows 新增任務 and the four steps in order, on step one", () => {
    render(
      <>
        <TaskNewHeader />
        <StepIndicator current={1} />
        <BasicInfoCard />
      </>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "新增任務" })).toBeInTheDocument();
    expect(screen.getByText("依序完成四個步驟以建立標記任務")).toBeInTheDocument();
    expect(namedSteps().map((step) => step.textContent.replace(/^\d/, ""))).toEqual([
      "基本資料",
      "標記設定檔",
      "啟動設定",
      "標記說明",
    ]);
    expect(namedSteps()[0]).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("heading", { level: 2, name: "基本資料" })).toBeInTheDocument();
  });

  it("第二步過關進第三步: two steps done, 啟動設定 current, and its card", () => {
    render(
      <>
        <StepIndicator current={3} />
        <StepThreeCard
          startup={{ samplingRaw: "12", edited: false, prefilled: 12, isolationEnabled: true }}
          condition={{ result: "ok", total: 100, max: 99 }}
          onSamplingChange={vi.fn()}
          onIsolationChange={vi.fn()}
        />
      </>,
    );

    const [first, second, third] = namedSteps();
    expect(first).toHaveTextContent("基本資料 已完成");
    expect(second).toHaveTextContent("標記設定檔 已完成");
    expect(third).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("heading", { level: 2, name: "啟動設定" })).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: "每回合抽樣筆數" })).toHaveValue(12);
  });
});

describe("WizardActionBar", () => {
  it("[03-02-S02] shows only Cancel and Next on step one", () => {
    render(
      <WizardActionBar step={1} canProceed onCancel={vi.fn()} onBack={vi.fn()} onNext={vi.fn()} />,
    );

    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "取消",
      "下一步",
    ]);
  });

  it("不能點的下一步用鍵盤也按不到", async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    render(
      <WizardActionBar
        step={1}
        canProceed={false}
        onCancel={vi.fn()}
        onBack={vi.fn()}
        onNext={onNext}
      />,
    );
    const next = screen.getByRole("button", { name: "下一步" });

    expect(next).toBeDisabled();
    await user.tab();
    await user.tab();
    expect(next).not.toHaveFocus();
    await user.keyboard("{Enter}");
    await user.click(next);
    expect(onNext).not.toHaveBeenCalled();
  });

  it("[03-02-S04][03-02-S05] has Cancel, Back and a disabled Next on step two; Back goes back", async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    render(
      <WizardActionBar
        step={2}
        canProceed={false}
        onCancel={vi.fn()}
        onBack={onBack}
        onNext={vi.fn()}
      />,
    );

    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "取消",
      "上一步",
      "下一步",
    ]);
    expect(screen.getByRole("button", { name: "下一步" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "上一步" }));
    expect(onBack).toHaveBeenCalledOnce();
  });
});

describe("loading and failure", () => {
  it("建立選項回來之前只有骨架: no step progress, field or button", () => {
    render(<TaskNewSkeleton />);

    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByTestId("task-new-skeleton")).toBeInTheDocument();
  });

  it("第一次到達時讀取失敗: a retry panel whose button is disabled while retrying", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const { rerender } = render(<TaskNewLoadError onRetry={onRetry} retrying={false} />);

    expect(screen.getByText("新增任務載入失敗")).toBeInTheDocument();
    expect(screen.getByText("請重試或稍後再開啟新增任務。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重試" }));
    expect(onRetry).toHaveBeenCalledOnce();

    rerender(<TaskNewLoadError onRetry={onRetry} retrying />);
    await user.click(screen.getByRole("button", { name: "重試" }));
    expect(screen.getByRole("button", { name: "重試" })).toHaveAttribute("aria-disabled", "true");
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe("TaskNameField", () => {
  it("任務名稱空白時不能前進: a blank name shows no red and no error state", () => {
    render(<NameHarness />);

    const input = screen.getByRole("textbox", { name: "任務名稱" });
    expect(input).toHaveAttribute("aria-required", "true");
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).toHaveAttribute("placeholder", "例：新聞標題情感分類");
    expect(input).toHaveAccessibleDescription("0 / 100");
  });

  it("任務名稱最多 100 字: keeps the first 100 characters of a 101-character paste", async () => {
    const user = userEvent.setup();
    render(<NameHarness />);
    const input = screen.getByRole("textbox", { name: "任務名稱" });

    await user.click(input);
    await user.paste("字".repeat(101));

    expect(input).toHaveValue("字".repeat(100));
    expect(screen.getByText("100 / 100")).toBeInTheDocument();
  });

  it("名稱和既有任務相同也能前進: takes any name without a duplicate notice", async () => {
    const user = userEvent.setup();
    render(<NameHarness />);

    await user.type(screen.getByRole("textbox", { name: "任務名稱" }), "情感分類");

    expect(screen.getByRole("textbox", { name: "任務名稱" })).toHaveValue("情感分類");
    expect(screen.getByText("4 / 100")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("moving between steps three and four", () => {
  beforeEach(() => {
    server.use(optionsHandler());
  });

  it("第三步過關進第四步: Next goes to 標記說明 with focus on its title", async () => {
    const host = await renderTaskNewHost();
    await reachStep(host, 3);

    await host.user.click(screen.getByRole("button", { name: "下一步" }));

    expect(screen.getByRole("heading", { level: 2, name: "標記說明" })).toHaveFocus();
    expect(namedSteps()[3]).toHaveAttribute("aria-current", "step");
  });

  it("從第三步回第二步設定還在: Back keeps the count and isolation", async () => {
    const host = await renderTaskNewHost();
    await reachStep(host, 3);
    act(() => {
      setSamplingRaw("30");
    });
    await host.user.click(screen.getByRole("switch", { name: "資料隔離" }));

    await host.user.click(screen.getByRole("button", { name: "上一步" }));
    expect(screen.getByRole("heading", { level: 2, name: "標記設定檔" })).toHaveFocus();
    await host.user.click(screen.getByRole("button", { name: "下一步" }));

    expect(screen.getByRole("spinbutton", { name: "每回合抽樣筆數" })).toHaveValue(30);
    expect(screen.getByRole("switch", { name: "資料隔離" })).not.toBeChecked();
  });

  it("[03-02-S198] 第四步的下一步變成建立任務: Create task can be pressed with both groups empty", async () => {
    const host = await renderTaskNewHost();
    await reachStep(host, 4);

    expect(screen.queryByRole("button", { name: "下一步" })).toBeNull();
    expect(screen.getByRole("button", { name: "建立任務" })).toBeEnabled();
  });

  it("從第四步回第三步內容還在: the guidelines stay after Back and Next", async () => {
    const host = await renderTaskNewHost();
    await reachStep(host, 4);
    act(() => {
      setGuidelineText("annotator", "先讀完整句");
    });
    await host.user.click(screen.getByRole("switch", { name: "開始標記前強制顯示" }));

    await host.user.click(screen.getByRole("button", { name: "上一步" }));
    expect(screen.getByRole("heading", { level: 2, name: "啟動設定" })).toHaveFocus();
    await host.user.click(screen.getByRole("button", { name: "下一步" }));

    expect(screen.getByRole("textbox", { name: "標記說明內容" })).toHaveValue("先讀完整句");
    expect(screen.getByRole("switch", { name: "開始標記前強制顯示" })).toBeChecked();
  });
});

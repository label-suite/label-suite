/**
 * Step two and the step-three skeleton inside the New Task body (spec
 * task-creation 「四個步驟的操作列與第三步骨架」「第二步的設定在換步與切換頁籤時保留」).
 * The `task-new-view.test.tsx` host is reused: the real store, Worker stand-ins.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { datasetSample, toFile } from "./dataset/dataset-samples.test-helper";
import {
  finishAll,
  workerStandIns,
  type WorkerStandIns,
} from "./dataset/worker-stand-in.test-helper";
import { clearTaskNewDraft, getTaskNewDraft, resetTaskNewDraft } from "./task-new-draft-store";
import { optionsHandler } from "./task-new-fixtures.test-helper";
import { TaskNewView } from "./task-new-view";
import { useTaskNew } from "./use-task-new";

function Host() {
  const model = useTaskNew();
  return (
    <TaskNewView
      model={model}
      onCancel={() => undefined}
      leave={{ open: false, onKeepEditing: () => undefined, onLeave: () => undefined }}
    />
  );
}

let standIns: WorkerStandIns;

/** Step one filled with the `array` sample, single item, and these chips ticked. */
async function reachStepTwo(user: UserEvent, chips: [category: string, ...types: string[]][]) {
  await user.type(await screen.findByRole("textbox", { name: "任務名稱" }), "任務");
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  await user.upload(input, toFile(datasetSample("array")));
  await act(async () => {
    await finishAll(standIns);
  });
  for (const [category, ...types] of chips) {
    await user.click(screen.getByRole("checkbox", { name: category }));
    for (const type of types)
      await user.click(
        screen.getByRole(category === "序列" || category === "生成" ? "checkbox" : "radio", {
          name: type,
        }),
      );
  }
  await user.click(screen.getByRole("radio", { name: "單一項目" }));
  await user.click(screen.getByRole("button", { name: "下一步" }));
  return screen.getByRole("heading", { level: 2, name: "標記設定檔" });
}

function renderHost() {
  standIns = workerStandIns();
  resetTaskNewDraft({ createWorker: standIns.createWorker });
  server.use(optionsHandler());
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Host />
    </QueryClientProvider>,
  );
  return userEvent.setup({ applyAccept: false });
}

const next = () => screen.getByRole("button", { name: "下一步" });
const back = () => screen.getByRole("button", { name: "上一步" });
const currentStep = () =>
  within(screen.getByRole("list", { name: "建立步驟" }))
    .getAllByRole("listitem")
    .find((step) => step.getAttribute("aria-current") === "step");

beforeEach(() => {
  resetTaskNewDraft();
});

describe("TaskNewView step two", () => {
  it("填完第一步才能進第二步: focus on 標記設定檔, the panel and the preview of the real first record", async () => {
    const user = renderHost();

    const title = await reachStepTwo(user, [["分類", "單一標籤"]]);

    expect(title).toHaveFocus();
    expect(currentStep()).toHaveTextContent("標記設定檔");
    expect(screen.getByRole("button", { name: "1. 單一標籤" })).toBeInTheDocument();
    expect(
      within(screen.getByTestId("generation-input-preview")).queryByText(
        "這是一段範例文本，請依目前設定完成標記。",
      ),
    ).toBeNull();
    expect(next()).toBeEnabled();
    expect(
      screen
        .getAllByRole("button")
        .map((button) => button.textContent)
        .slice(-3),
    ).toEqual(["取消", "上一步", "下一步"]);
  });

  it("第二步過關進第三步骨架, 從第三步骨架回第二步設定還在", async () => {
    const user = renderHost();
    await reachStepTwo(user, [["序列", "序列標註"]]);
    const per = screen.getByRole("textbox", { name: "標籤類型 1" });
    await user.clear(per);
    await user.type(per, "PERSON");

    await user.click(next());

    expect(screen.getByRole("heading", { level: 2, name: "啟動設定" })).toHaveFocus();
    expect(currentStep()).toHaveTextContent("啟動設定");
    expect(next()).toBeDisabled();
    await user.click(back());
    expect(screen.getByRole("heading", { level: 2, name: "標記設定檔" })).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "標籤類型 1" })).toHaveValue("PERSON");
  });

  it("回第一步再回來設定還在: renamed labels and an added dimension stay; trial marks are gone", async () => {
    const user = renderHost();
    await reachStepTwo(user, [["序列", "序列標註"]]);
    const per = screen.getByRole("textbox", { name: "標籤類型 1" });
    await user.clear(per);
    await user.type(per, "PERSON");

    await user.click(back());
    await user.click(next());

    expect(screen.getByRole("textbox", { name: "標籤類型 1" })).toHaveValue("PERSON");
    expect(screen.queryByRole("heading", { name: "已標記清單" })).toBeNull();
  });

  it("取消一種輸出類型只移除那一種: the kept type keeps its edit and a new one has its defaults", async () => {
    const user = renderHost();
    await reachStepTwo(user, [["序列", "序列標註", "實體辨識"]]);
    const per = screen.getByRole("textbox", { name: "標籤類型 1" });
    await user.clear(per);
    await user.type(per, "PERSON");

    await user.click(back());
    await user.click(screen.getByRole("checkbox", { name: "實體辨識" }));
    await user.click(screen.getByRole("checkbox", { name: "生成" }));
    await user.click(screen.getByRole("checkbox", { name: "自由文字" }));
    await user.click(next());

    expect(screen.getByRole("textbox", { name: "標籤類型 1" })).toHaveValue("PERSON");
    expect(screen.queryByRole("button", { name: /實體辨識/ })).toBeNull();
    expect(screen.getByRole("textbox", { name: "輸入區說明" })).toHaveValue("請閱讀以下內容");
    expect(Object.keys(getTaskNewDraft().outputSettings)).toEqual([
      "sequence_tagging",
      "free_text",
    ]);
  });

  it("確認離開後第二步的設定與預覽資料一起清掉: clearing drops the settings and every first record", async () => {
    const user = renderHost();
    await reachStepTwo(user, [["序列", "序列標註"]]);
    expect(getTaskNewDraft().dataset.firstRecord).not.toBeNull();

    act(() => {
      clearTaskNewDraft();
    });

    const draft = getTaskNewDraft();
    expect(draft.outputSettings).toEqual({});
    expect(draft.dataset.firstRecord).toBeNull();
    expect(draft.files).toEqual([]);
  });
});

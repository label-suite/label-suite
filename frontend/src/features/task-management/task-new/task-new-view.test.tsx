/**
 * The whole New Task body (ui-design §元件樹 TaskNewView, §離開確認視窗; spec
 * task-creation 「各步驟的操作列」「進入新增任務時先確認權限再顯示五個步驟」
 * 「建立選項讀取失敗時顯示可重試的面板」「取消與關閉頁籤共用離開確認」). The page
 * layer (tab marks, the blocked screen, leaving) is group 5's.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, HttpResponse } from "msw";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { datasetSample, toFile } from "./dataset/dataset-samples.test-helper";
import {
  finishAll,
  workerStandIns,
  type WorkerStandIns,
} from "./dataset/worker-stand-in.test-helper";
import { getTaskNewDraft, resetTaskNewDraft } from "./task-new-draft-store";
import {
  OPTIONS_ZH,
  optionsBody,
  optionsErrorResponse,
  optionsHandler,
} from "./task-new-fixtures.test-helper";
import { passClassification } from "./task-new-host.test-helper";
import { TaskNewView } from "./task-new-view";
import { useTaskNew } from "./use-task-new";

/** Props of {@link Host}. */
interface HostProps {
  /** Called when 離開 is chosen. */
  onLeave: () => void;
}

/** The view with the leave question opened by 取消, as the page wires it. */
function Host({ onLeave }: HostProps) {
  const model = useTaskNew();
  const [asking, setAsking] = useState(false);
  return (
    <TaskNewView
      model={model}
      onCancel={() => {
        setAsking(true);
      }}
      leave={{
        open: asking,
        onKeepEditing: () => {
          setAsking(false);
        },
        onLeave,
      }}
    />
  );
}

let standIns: WorkerStandIns;

function renderView(onLeave = vi.fn()) {
  standIns = workerStandIns();
  resetTaskNewDraft({ createWorker: standIns.createWorker });
  const user = userEvent.setup({ applyAccept: false });
  const view = render(
    <QueryClientProvider client={createQueryClient()}>
      <Host onLeave={onLeave} />
    </QueryClientProvider>,
  );
  const upload = async (file: File) => {
    const input = view.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    await user.upload(input, file);
    await act(async () => {
      await finishAll(standIns);
    });
  };
  return { user, upload, onLeave };
}

const currentStep = () =>
  within(screen.getByRole("list", { name: "建立步驟" }))
    .getAllByRole("listitem")
    .find((step) => step.getAttribute("aria-current") === "step");

beforeEach(() => {
  resetTaskNewDraft();
});

describe("TaskNewView", () => {
  it("建立選項回來之前只有骨架: no step progress, form or action bar", () => {
    server.use(
      optionsHandler(async () => {
        await delay("infinite");
        return HttpResponse.json(optionsBody(OPTIONS_ZH));
      }),
    );
    renderView();

    const skeleton = screen.getByTestId("task-new-skeleton");
    // The same frame without a shadow as the card that takes its place.
    expect(skeleton.querySelector("[data-slot=card]")).toHaveClass("shadow-none");
    expect(screen.queryByRole("list", { name: "建立步驟" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("第一次到達時讀取失敗: the header and the retry panel, then step one after a retry", async () => {
    server.use(
      optionsHandler((_request, n) =>
        n === 1
          ? optionsErrorResponse("DATABASE_UNAVAILABLE", 503)
          : HttpResponse.json(optionsBody(OPTIONS_ZH)),
      ),
    );
    const { user } = renderView();

    expect(await screen.findByText("新增任務載入失敗")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "新增任務" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "下一步" })).toBeNull();
    expect(screen.queryByText("backend message of DATABASE_UNAVAILABLE")).toBeNull();

    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByRole("textbox", { name: "任務名稱" })).toHaveValue("");
  });

  it("[03-02-S02] lands on a blank step one with Cancel and a disabled Next", async () => {
    server.use(optionsHandler());
    renderView();

    const title = await screen.findByRole("heading", { level: 2, name: "基本資料" });
    // 每一步的卡片都沒有陰影: the five steps share this card.
    expect(title.closest("[data-slot=card]")).toHaveClass("shadow-none");
    expect(screen.getByRole("button", { name: "下一步" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "上一步" })).toBeNull();
    expect(screen.getByTestId("step-one-banner")).toHaveTextContent("");
  });

  it("[03-02-S04] 第一步之後是欄位分類: on to the label settings and back with everything kept", async () => {
    server.use(optionsHandler());
    const { user, upload } = renderView();
    await user.type(await screen.findByRole("textbox", { name: "任務名稱" }), "情感分類");
    await upload(toFile(datasetSample("dialogue")));
    await user.selectOptions(screen.getByRole("combobox", { name: "角色：turns" }), "input");
    await user.selectOptions(screen.getByTestId("list-title-field-select"), "id");
    await user.selectOptions(screen.getByRole("combobox", { name: "回覆對象欄位" }), "reply_to");
    await user.click(screen.getByRole("checkbox", { name: "分類" }));
    await user.click(screen.getByRole("radio", { name: "單一標籤" }));
    await user.click(screen.getByRole("radio", { name: "單一項目" }));

    await user.click(screen.getByRole("button", { name: "下一步" }));

    expect(screen.getByRole("heading", { level: 2, name: "欄位分類" })).toHaveFocus();
    expect(currentStep()).toHaveTextContent("欄位分類");
    expect(screen.getByRole("button", { name: "下一步" })).toBeDisabled();

    await passClassification(user);

    expect(screen.getByRole("heading", { level: 2, name: "標記設定檔" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "下一步" })).toBeEnabled();
    expect(screen.queryByRole("textbox", { name: "任務名稱" })).toBeNull();
    expect(currentStep()).toHaveTextContent("標記設定檔");

    await user.click(screen.getByRole("button", { name: "上一步" }));
    expect(screen.getByRole("combobox", { name: "turns 的分類" })).toHaveValue("public");
    await user.click(screen.getByRole("button", { name: "上一步" }));

    expect(screen.getByRole("heading", { level: 2, name: "基本資料" })).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "任務名稱" })).toHaveValue("情感分類");
    expect(screen.getByTestId("dataset-file-row")).toHaveTextContent("dialogue.json");
    expect(screen.getByRole("combobox", { name: "角色：turns" })).toHaveValue("input");
    expect(screen.getByTestId("list-title-field-select")).toHaveValue("id");
    expect(screen.getByRole("combobox", { name: "回覆對象欄位" })).toHaveValue("reply_to");
    expect(screen.getByRole("checkbox", { name: "分類" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "單一標籤" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "單一項目" })).toHaveAttribute("aria-checked", "true");
    expect(getTaskNewDraft().step).toBe("basicInfo");
  });

  it("a file without records under the chosen source holds Next and is named", async () => {
    server.use(optionsHandler());
    const { user, upload } = renderView();
    await user.type(await screen.findByRole("textbox", { name: "任務名稱" }), "情感分類");
    const rows = [1, 2, 3].map((id) => ({ id, text: "t" }));
    await upload(new File([JSON.stringify({ train: rows, dev: rows })], "a.json"));
    await upload(new File([JSON.stringify({ train: rows })], "b.json"));
    await user.click(screen.getByRole("checkbox", { name: "分類" }));
    await user.click(screen.getByRole("radio", { name: "單一標籤" }));
    await user.click(screen.getByRole("radio", { name: "單一項目" }));
    expect(screen.getByRole("button", { name: "下一步" })).toBeEnabled();

    await user.selectOptions(screen.getByRole("combobox", { name: "資料列來源" }), "dev · 3 筆");
    await act(async () => {
      await finishAll(standIns);
    });

    expect(screen.getByTestId("step-one-banner")).toHaveTextContent(
      "「b.json」在目前的資料列來源下取不出紀錄，請移除它，或換一個資料列來源。",
    );
    expect(screen.getByRole("button", { name: "下一步" })).toBeDisabled();

    const row = screen
      .getAllByTestId("dataset-file-row")
      .find((entry) => entry.textContent.includes("b.json"));
    if (row === undefined) throw new Error("no row for b.json");
    await user.click(within(row).getByRole("button", { name: "移除檔案" }));

    expect(screen.getByRole("button", { name: "下一步" })).toBeEnabled();
  });

  it("選繼續編輯留在原處: focus on 繼續編輯, Esc and a click outside keep editing, focus returns", async () => {
    server.use(optionsHandler());
    const { user, onLeave } = renderView();
    const cancel = await screen.findByRole("button", { name: "取消" });

    await user.click(cancel);
    const dialog = screen.getByRole("dialog", { name: "離開此頁面？" });
    expect(
      within(dialog).getByText("你有尚未儲存的變更，離開將會遺失所有已填寫的內容。"),
    ).toBeInTheDocument();
    const keep = within(dialog).getByRole("button", { name: "繼續編輯" });
    expect(keep).toHaveFocus();
    expect(keep).toHaveAttribute("data-variant", "outline");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(cancel).toHaveFocus();

    await user.click(cancel);
    const overlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');
    if (overlay !== null) await user.click(overlay);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(cancel).toHaveFocus();

    await user.click(cancel);
    await user.click(screen.getByRole("button", { name: "繼續編輯" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onLeave).not.toHaveBeenCalled();

    await user.click(cancel);
    await user.click(screen.getByRole("button", { name: "離開" }));
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it("draws nothing when access is lost; the page draws the blocked screen", async () => {
    server.use(optionsHandler(() => optionsErrorResponse("PERMISSION_DENIED", 403)));
    const { container } = render(
      <QueryClientProvider client={createQueryClient()}>
        <Host onLeave={vi.fn()} />
      </QueryClientProvider>,
    );

    await vi.waitFor(() => {
      expect(screen.queryByTestId("task-new-skeleton")).toBeNull();
    });
    expect(container.textContent).toBe("");
  });
});

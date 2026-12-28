/**
 * The startup step 「啟動設定」 inside the New Task body (ui-design §第三步「啟動設定」;
 * spec task-creation 「第三步的提示與抽樣筆數欄位」「抽樣筆數依大分類預填」
 * 「抽樣筆數沒過時下一步不能點」「資料隔離開關」). The real store, the real
 * view and MSW's creation options; the dataset is read by Worker stand-ins and
 * the first steps are filled through the store, since they have their own tests.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  finishAll,
  workerStandIns,
  type WorkerStandIns,
} from "../dataset/worker-stand-in.test-helper";
import {
  addDatasetFiles,
  getTaskNewDraft,
  removeDatasetFile,
  resetTaskNewDraft,
  setCategoryKeys,
  setInputTypeKey,
  setOutputTypeKeys,
  setStep,
  setTaskName,
} from "../task-new-draft-store";
import { OPTIONS_ZH, optionsBody, optionsHandler } from "../task-new-fixtures.test-helper";
import { TaskNewView } from "../task-new-view";
import { useTaskNew } from "../use-task-new";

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

function rows(count: number): File {
  const records = Array.from({ length: count }, (_, index) => ({
    id: index,
    text: `t${String(index)}`,
  }));
  return new File([JSON.stringify(records)], `rows-${String(count)}.json`);
}

/** Opens the view and waits for step one. */
async function open(): Promise<UserEvent> {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Host />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 2, name: /基本資料|Basic info/ });
  return userEvent.setup();
}

/** Step one filled through the store: `count` records and these output types. */
async function fillStepOne(count: number, types: [category: string, ...outputs: string[]][]) {
  await act(async () => {
    setTaskName("任務");
    addDatasetFiles([rows(count)]);
    await finishAll(standIns);
    setCategoryKeys(types.map(([category]) => category));
    setOutputTypeKeys(types.flatMap(([, ...outputs]) => outputs));
    setInputTypeKey("single_item");
  });
}

/** Enters the startup settings through the store, as passing the label settings does. */
async function enterStepThree(): Promise<HTMLElement> {
  act(() => {
    setStep("labelConfig");
  });
  await act(async () => {
    await finishAll(standIns);
    setStep("startup");
  });
  return screen.getByRole("heading", { level: 2, name: /啟動設定|Startup settings/ });
}

async function reachStepThree(
  count = 100,
  types: [string, ...string[]][] = [["classification", "single_label"]],
) {
  const user = await open();
  await fillStepOne(count, types);
  await enterStepThree();
  return user;
}

const field = () => screen.getByRole("spinbutton", { name: "每回合抽樣筆數" });
const next = () => screen.getByRole("button", { name: "下一步" });
const banner = () => screen.getByTestId("step-one-banner");

async function typeCount(user: UserEvent, value: string): Promise<void> {
  await user.clear(field());
  if (value !== "") await user.type(field(), value);
}

/** The message under the field, read through the field's description. */
function fieldMessage(): string | null {
  const ids = field().getAttribute("aria-describedby")?.split(" ") ?? [];
  const message = ids
    .map((id) => document.getElementById(id))
    .find((element) => element?.dataset.testid === "sampling-error");
  return message?.textContent ?? null;
}

beforeEach(() => {
  standIns = workerStandIns();
  resetTaskNewDraft({ createWorker: standIns.createWorker });
  server.use(optionsHandler());
});

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

describe("第三步的提示與抽樣筆數欄位", () => {
  it("[03-02-S175] 第三步提示成員在建立後邀請: the notice is the first thing under the title", async () => {
    await reachStepThree();

    const title = screen.getByRole("heading", { level: 2, name: "啟動設定" });
    const first = title.nextElementSibling;
    expect(first).toHaveTextContent("完成任務建立後，再邀請標記員與審核員加入任務。");
    expect(first).toHaveAttribute("role", "note");
  });

  it("[03-02-S186] 第三步沒有進度條: one number field, no bar, percentage or legend", async () => {
    await reachStepThree();

    const section = screen.getByRole("region", { name: "抽樣設定" });
    expect(within(section).getAllByRole("spinbutton")).toHaveLength(1);
    expect(within(section).queryByRole("progressbar")).toBeNull();
    // The range sentence names the dataset's total; nothing shows a share or a split.
    expect(section.textContent).not.toContain("%");
    for (const legend of [/^總筆數/, /^試標/, /^正式/]) {
      expect(within(section).queryByText(legend)).toBeNull();
    }
  });

  it("說明泡泡寫出範圍: focusing 「?」 shows the range, Esc hides it", async () => {
    const user = await reachStepThree();

    await user.tab();
    while (document.activeElement !== screen.getByRole("button", { name: "抽樣筆數規則" })) {
      await user.tab();
    }

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "每回合抽樣筆數要是 1 到 99 之間的整數（資料集共 100 筆，試標只抽其中一部分）。",
    );
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});

describe("抽樣筆數依大分類預填", () => {
  it("[03-02-S176] 抽樣筆數自動預填: 100 records with classification only is 12", async () => {
    await reachStepThree(100, [["classification", "single_label"]]);

    expect(field()).toHaveValue(12);
    expect(next()).toBeEnabled();
  });

  it("[03-02-S177] 多個大分類取最高比例: classification and generation is 18, not 12", async () => {
    await reachStepThree(100, [
      ["classification", "single_label"],
      ["generation", "free_text"],
    ]);

    expect(field()).toHaveValue(18);
  });

  it("資料集剛好 2 筆時預填 0 並擋下", async () => {
    const user = await reachStepThree(2);

    expect(field()).toHaveValue(0);
    expect(fieldMessage()).toBe("每回合抽樣筆數至少要 1 筆。");
    expect(next()).toBeDisabled();

    await typeCount(user, "1");

    expect(next()).toBeEnabled();
  });

  it("沒手改過時依新的資料重算: 100 with classification, then 200 with generation too, is 36", async () => {
    await reachStepThree(100);
    expect(field()).toHaveValue(12);

    act(() => {
      setStep("basicInfo");
      const first = getTaskNewDraft().files[0];
      if (first !== undefined) removeDatasetFile(first.id);
    });
    await fillStepOne(200, [
      ["classification", "single_label"],
      ["generation", "free_text"],
    ]);
    await enterStepThree();

    expect(field()).toHaveValue(36);
  });

  it("手改過的筆數不被覆蓋: 30 stays with a 20-record dataset and is blocked", async () => {
    const user = await reachStepThree(100);
    await typeCount(user, "30");

    act(() => {
      setStep("basicInfo");
      const first = getTaskNewDraft().files[0];
      if (first !== undefined) removeDatasetFile(first.id);
    });
    await fillStepOne(20, [["classification", "single_label"]]);
    await enterStepThree();

    expect(field()).toHaveValue(30);
    expect(fieldMessage()).toBe("每回合抽樣筆數要小於資料集總筆數 20 筆，請改成 19 筆以下。");
    expect(next()).toBeDisabled();
  });

  it("試標比例隨設定改變而不改程式 (screen half): a ratio of 0.2 prefills 20", async () => {
    const changed: TaskCreationOptionsData = {
      ...OPTIONS_ZH,
      categories: OPTIONS_ZH.categories.map((category) =>
        category.key === "classification" ? { ...category, dryRunSampleRatio: 0.2 } : category,
      ),
    };
    server.use(optionsHandler(() => HttpResponse.json(optionsBody(changed))));

    await reachStepThree(100);

    expect(field()).toHaveValue(20);
  });
});

describe("抽樣筆數沒過時下一步不能點", () => {
  it("[03-02-S178] 抽樣筆數為零時擋下: 0 and -2 say the same in both places and mark the field", async () => {
    const user = await reachStepThree();

    for (const value of ["0", "-2"]) {
      await typeCount(user, value);

      expect(next()).toBeDisabled();
      expect(fieldMessage()).toBe("每回合抽樣筆數至少要 1 筆。");
      expect(banner()).toHaveTextContent("每回合抽樣筆數至少要 1 筆。");
      expect(field()).toHaveAttribute("aria-invalid", "true");
    }
  });

  it("[03-02-S185] 抽樣筆數不小於總筆數時擋下: 100 of 100 is blocked, 10 clears both messages", async () => {
    const user = await reachStepThree();

    await typeCount(user, "100");

    expect(next()).toBeDisabled();
    const sentence = "每回合抽樣筆數要小於資料集總筆數 100 筆，請改成 99 筆以下。";
    expect(fieldMessage()).toBe(sentence);
    expect(banner()).toHaveTextContent(sentence);

    await typeCount(user, "10");

    expect(next()).toBeEnabled();
    expect(fieldMessage()).toBeNull();
    expect(banner()).toBeEmptyDOMElement();
    expect(field()).not.toHaveAttribute("aria-invalid");
  });

  it("筆數空白或不是整數時擋下: empty and 2.5 are blocked and shown as typed", async () => {
    const user = await reachStepThree();

    await typeCount(user, "");
    expect(next()).toBeDisabled();
    expect(fieldMessage()).toBe("請輸入每回合抽樣筆數（整數）。");
    expect(banner()).toHaveTextContent("請輸入每回合抽樣筆數（整數）。");
    expect(field()).toHaveDisplayValue("");

    await typeCount(user, "2.5");
    expect(next()).toBeDisabled();
    expect(fieldMessage()).toBe("請輸入每回合抽樣筆數（整數）。");
    expect(field()).toHaveDisplayValue("2.5");
  });

  it("不能點的下一步用鍵盤也按不到: Tab to it and Enter keeps the startup settings", async () => {
    const user = await reachStepThree();
    await typeCount(user, "0");

    await user.tab();
    while (document.activeElement !== document.body && document.activeElement !== next()) {
      await user.tab();
      if (document.activeElement === field()) break;
    }
    await user.keyboard("{Enter}");

    expect(next()).not.toHaveFocus();
    expect(screen.getByRole("heading", { level: 2, name: "啟動設定" })).toBeInTheDocument();
    expect(getTaskNewDraft().step).toBe("startup");
    expect(field()).toHaveValue(0);
  });
});

describe("資料隔離開關", () => {
  it("[03-02-S187] 資料隔離預設開啟: on, with its description", async () => {
    await reachStepThree();

    const toggle = screen.getByRole("switch", { name: "資料隔離" });
    expect(toggle).toBeChecked();
    expect(toggle).toHaveAccessibleDescription("預設啟用，避免試標與正式標記資料混用");
  });

  it("關掉資料隔離不跳確認: off at once, still off after going back and on", async () => {
    const user = await reachStepThree();

    await user.click(screen.getByRole("switch", { name: "資料隔離" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("switch", { name: "資料隔離" })).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "上一步" }));
    await act(async () => {
      await finishAll(standIns);
      setStep("startup");
    });
    expect(screen.getByRole("switch", { name: "資料隔離" })).not.toBeChecked();
  });

  it("英文介面的資料隔離說明", async () => {
    await changeInterfaceLanguage("en");
    await reachStepThree();

    const toggle = screen.getByRole("switch", { name: "Data isolation" });
    expect(toggle).toHaveAccessibleDescription(
      "On by default so dry-run and official-run data don't get mixed.",
    );
  });
});

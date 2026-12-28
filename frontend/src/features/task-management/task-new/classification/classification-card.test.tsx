/**
 * New Task's second step over the real store (spec 03-02 §分類欄位; spec
 * dataset-classification; ui-design §元件樹 ClassificationCard): what holds
 * Next, the list title of a protected column, and the background checks. The
 * classification's own parts have their tests in dataset-classification/.
 */
import { act, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { server } from "@/test/msw-server";

import { finishAll } from "../dataset/worker-stand-in.test-helper";
import {
  addDatasetFiles,
  getTaskNewDraft,
  removeDatasetFile,
  setFieldRole,
  setRecordSource,
  setStep,
} from "../task-new-draft-store";
import { optionsHandler } from "../task-new-fixtures.test-helper";
import { reachStep, renderTaskNewHost, type TaskNewHost } from "../task-new-host.test-helper";

const RECORDS = Array.from({ length: 3 }, (_, index) => ({
  id: `CANARY-ID-${String(index + 1)}`,
  text: "",
  note: "n",
  split: index === 2 ? "holdout" : "train",
  turns: [{ speaker: "CANARY-SPEAKER" }],
}));

const file = (value: unknown = RECORDS, name = "a.json") => new File([JSON.stringify(value)], name);
const next = () => screen.getByRole("button", { name: "下一步" });
const kindOf = (column: string) => screen.getByRole("combobox", { name: `${column} 的分類` });
const banner = () => screen.getByTestId("step-one-banner");

async function onClassification(dataset: File = file()): Promise<TaskNewHost> {
  const host = await renderTaskNewHost();
  await reachStep(host, "classification", dataset);
  return host;
}

async function choose(host: TaskNewHost, kinds: Record<string, string>): Promise<void> {
  for (const [column, kind] of Object.entries(kinds)) {
    await host.user.selectOptions(kindOf(column), kind);
  }
}

async function review(host: TaskNewHost): Promise<void> {
  await host.user.click(screen.getByRole("radio", { name: "有，上傳前已經去識別化" }));
  await host.user.type(screen.getByRole("textbox", { name: "審查依據" }), "逐筆看過");
}

/** Lets the background program answer. */
async function answer(host: TaskNewHost): Promise<void> {
  await act(async () => {
    await finishAll(host.standIns);
  });
}

const CLEAN = [1, 2, 3].map((id) => ({ id, text: "t", note: "n" }));

beforeEach(() => {
  server.use(optionsHandler());
});

describe("ClassificationCard", () => {
  it("[03-02-S232] 有未分類欄位不能前進: the reason shows at once, once below the column and once in the banner", async () => {
    const host = await onClassification(file(CLEAN));
    await choose(host, { id: "public", text: "public" });
    await review(host);

    expect(next()).toBeDisabled();
    expect(kindOf("note")).toHaveAccessibleDescription("還沒有分類，請選擇可公開或受保護。");
    expect(banner()).toHaveTextContent("a.json 的「note」還沒有分類，請選擇可公開或受保護。");
    expect(screen.getAllByText(/還沒有分類，請選擇可公開或受保護。$/)).toHaveLength(2);
  });

  it("[03-02-S233] 都分類且審查完成才能前進: Next goes to 標記設定檔 with focus on its title", async () => {
    const host = await onClassification(file(CLEAN));
    await choose(host, { id: "public", text: "public", note: "other" });
    await review(host);

    expect(banner()).toBeEmptyDOMElement();
    await host.user.click(next());

    expect(screen.getByRole("heading", { level: 2, name: "標記設定檔" })).toHaveFocus();
  });

  it("[03-02-S245] 證明文件是選填: a document can be attached, and Next never asks for it", async () => {
    const host = await onClassification(file(CLEAN));
    await choose(host, { id: "public", text: "public", note: "other" });
    await review(host);
    expect(next()).toBeEnabled();

    await host.user.upload(
      screen.getByTestId("review-evidence-input"),
      new File(["%PDF-1"], "proof.pdf"),
    );

    expect(screen.getByText("proof.pdf")).toBeInTheDocument();
    expect(next()).toBeEnabled();
  });

  it("[03-02-S252] 受保護的 id 不當清單標題: back to auto here and on step one, with the row number", async () => {
    const host = await onClassification();
    act(() => {
      setStep("basicInfo");
    });
    await host.user.selectOptions(screen.getByTestId("list-title-field-select"), "id");
    expect(screen.getByTestId("list-title-preview")).toHaveTextContent("CANARY-ID-1");
    act(() => {
      setStep("classification");
    });

    await choose(host, { id: "other" });

    expect(
      screen.getByText("「id」標成受保護，清單標題已改回自動。", { selector: "span" }),
    ).toBeInTheDocument();
    await host.user.click(screen.getByRole("button", { name: "上一步" }));
    const select = screen.getByTestId("list-title-field-select");
    expect(select).toHaveDisplayValue("自動（依資料形狀）");
    expect(within(select).queryByRole("option", { name: "id" })).toBeNull();
    expect(screen.getByText("原本選定的欄位已不可用，清單標題已改回自動。")).toBeInTheDocument();
    const preview = screen.getByTestId("list-title-preview");
    expect(preview).not.toHaveTextContent("CANARY-ID-1");
    expect(within(preview).getAllByRole("listitem")[0]).toHaveTextContent("1");
  });

  it("[03-02-S238] 切分只能有一欄: a second split column holds Next and says that there may be only one", async () => {
    const records = [1, 2, 3].map((id) => ({ id, text: "t", split: "train", fold: "train" }));
    const host = await onClassification(file(records));
    await choose(host, { id: "public", text: "public", fold: "other", split: "split" });
    await review(host);
    await answer(host);
    expect(next()).toBeEnabled();

    await choose(host, { fold: "split" });
    await answer(host);

    const sentence = "一個檔案只能有一欄是資料切分。";
    expect(next()).toBeDisabled();
    expect(banner()).toHaveTextContent(sentence);
    for (const column of ["split", "fold"]) {
      expect(kindOf(column)).toHaveAccessibleDescription(sentence);
      expect(kindOf(column)).toBeInvalid();
    }

    await choose(host, { fold: "other" });
    expect(next()).toBeEnabled();
  });

  it("[03-02-S237] 欄名像答案也照宣告處理: gold_label made public is taken without a warning", async () => {
    const records = [1, 2, 3].map((id) => ({ id, text: "t", gold_label: "pos" }));
    const host = await onClassification(file(records));
    await choose(host, { id: "public", text: "public" });
    await review(host);

    await choose(host, { gold_label: "public" });

    expect(kindOf("gold_label")).toHaveDisplayValue("可公開");
    expect(kindOf("gold_label")).toHaveAccessibleDescription("");
    expect(kindOf("gold_label")).toBeValid();
    expect(screen.getByTestId("classification-counts")).toHaveTextContent("標準答案 0");
    expect(banner()).toBeEmptyDOMElement();
    // The column's name is on its row only: nothing on the page speaks about it.
    expect(screen.getAllByText(/gold_label/)).toHaveLength(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(next()).toBeEnabled();
  });

  it("切分值不合法就擋下: Next waits for the check, then the reason names the column", async () => {
    const host = await onClassification(file(RECORDS.map((record) => ({ ...record, text: "t" }))));
    await choose(host, { id: "public", text: "public", note: "other", turns: "other" });
    await review(host);

    await choose(host, { split: "split" });
    expect(screen.getByText("正在檢查這一欄的值…")).toBeInTheDocument();
    expect(next()).toBeDisabled();
    await answer(host);

    expect(banner()).toHaveTextContent("「split」有 1 筆的值不是訓練、驗證或測試");
    expect(next()).toBeDisabled();
  });

  it("巢狀欄位整欄一起分類: 看內容 reads only that column of the first record", async () => {
    const host = await onClassification();

    await host.user.click(screen.getByRole("button", { name: "看內容：turns" }));
    await answer(host);

    const dialog = screen.getByRole("dialog", { name: "「turns」第一筆的內容" });
    expect(dialog).toHaveTextContent("CANARY-SPEAKER");
    expect(dialog).not.toHaveTextContent("CANARY-ID-1");
    await host.user.keyboard("{Escape}");
    expect(getTaskNewDraft().preview).toBeNull();
  });

  it("回第一步改用途造成衝突: the kind stays, and the conflict holds Next", async () => {
    const host = await onClassification(file(CLEAN));
    await choose(host, { id: "public", text: "public", note: "other" });
    await review(host);

    act(() => {
      setFieldRole("note", "evidence");
    });

    expect(kindOf("note")).toHaveValue("other");
    expect(banner()).toHaveTextContent("「note」的用途是背景，不能受保護。");
    expect(next()).toBeDisabled();
  });

  it("換資料列來源會清空分類, and says so until a column is classified", async () => {
    const both = { train: CLEAN, dev: CLEAN };
    const host = await onClassification(file(both));
    await choose(host, { note: "other" });

    act(() => {
      const other = getTaskNewDraft().dataset.candidates[1];
      if (other === undefined) throw new Error("a second source expected");
      setRecordSource(other.path);
    });
    await answer(host);

    expect(kindOf("note")).toHaveDisplayValue("請選擇");
    expect(screen.getByText("已換資料列來源，請重新分類。")).toBeInTheDocument();
    await choose(host, { note: "other" });
    expect(screen.queryByText("已換資料列來源，請重新分類。")).toBeNull();
  });

  it("追加檔案不影響已完成的, 用途重設不影響分類, 重新上傳同一個檔案要重做", async () => {
    const host = await onClassification(file(CLEAN));
    await choose(host, { note: "other" });
    await act(async () => {
      addDatasetFiles([file(CLEAN, "b.json")]);
      await finishAll(host.standIns);
    });
    expect(kindOf("note")).toHaveValue("other");
    const [first, second] = getTaskNewDraft().files;

    await act(async () => {
      removeDatasetFile(second?.id ?? "");
      await finishAll(host.standIns);
    });
    expect(kindOf("note")).toHaveValue("other");

    await act(async () => {
      removeDatasetFile(first?.id ?? "");
      addDatasetFiles([file(CLEAN)]);
      await finishAll(host.standIns);
    });
    expect(kindOf("note")).toHaveDisplayValue("請選擇");
    expect(screen.queryByText("已換資料列來源，請重新分類。")).toBeNull();
  });
});

/**
 * The banner and the field messages of step one (ui-design §頁首說明與欄位下方的說明;
 * spec task-creation 「第一步的說明即時出現且頁首只列第一個」「輸入欄位數量與輸入類型必填」
 * 「資料集至少要 2 筆」; Q22, Q18). The harness puts the banner over the dataset
 * field, the field preview and the choices, all on the real draft store.
 */
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { DatasetField } from "./dataset/dataset-field";
import { datasetSample, toFile, type CaseName } from "./dataset/dataset-samples.test-helper";
import {
  finishAll,
  workerStandIns,
  type WorkerStandIns,
} from "./dataset/worker-stand-in.test-helper";
import { draftConditions } from "./draft-conditions";
import { DraftFieldPreview } from "./field-preview/draft-field-preview";
import { OutputSelection } from "./output-selection/output-selection";
import { StepOneBlockerBanner } from "./step-one-blocker-banner";
import {
  resetTaskNewDraft,
  setInputTypeKey,
  setOutputTypeKeys,
  setTaskName,
  setTaskNewOptions,
  useTaskNewDraft,
} from "./task-new-draft-store";
import { OPTIONS_ZH } from "./task-new-fixtures.test-helper";
import { useConditionText } from "./use-condition-text";

/** Props of {@link Harness}. */
interface HarnessProps {
  /** The creation options. */
  options: TaskCreationOptionsData;
}

/** Step one's messages over the real store, plus whether Next may be pressed. */
function Harness({ options }: HarnessProps) {
  const draft = useTaskNewDraft();
  const text = useConditionText();
  const conditions = draftConditions(draft, options);
  const inputType = conditions.fields.inputType;
  return (
    <>
      <StepOneBlockerBanner message={conditions.banner === null ? null : text(conditions.banner)} />
      <DatasetField />
      <DraftFieldPreview options={options} />
      <OutputSelection
        options={options}
        inputTypeMessage={inputType === null ? null : text(inputType)}
      />
      <button type="button" disabled={!conditions.canProceed}>
        下一步
      </button>
    </>
  );
}

let standIns: WorkerStandIns;

function setup() {
  standIns = workerStandIns();
  resetTaskNewDraft({ createWorker: standIns.createWorker });
  setTaskNewOptions(OPTIONS_ZH);
  const user = userEvent.setup({ applyAccept: false });
  const view = render(<Harness options={OPTIONS_ZH} />);
  const upload = async (...files: File[]) => {
    const input = view.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    await user.upload(input, files);
    await act(async () => {
      await finishAll(standIns);
    });
  };
  return { user, upload };
}

function sample(name: CaseName, fileName?: string): File {
  return toFile(datasetSample(name, fileName));
}

function banner(): string {
  return screen.getByTestId("step-one-banner").textContent;
}

function next(): HTMLElement {
  return screen.getByRole("button", { name: "下一步" });
}

/** Fills the name and an output type, the two conditions that never speak. */
function fillQuietConditions(): void {
  act(() => {
    setTaskName("情感分類");
    setOutputTypeKeys(["single_label"]);
  });
}

beforeEach(() => {
  resetTaskNewDraft();
});

describe("step one messages", () => {
  it("剛進頁時沒有任何說明: no banner and no red on arrival", () => {
    setup();

    expect(banner()).toBe("");
    expect(screen.queryAllByTestId("input-type-error")).toEqual([]);
    expect(next()).toBeDisabled();
  });

  it("[03-02-S179] asks for an input type in the banner and under the group", async () => {
    const { upload } = setup();
    fillQuietConditions();

    await upload(sample("array"));

    expect(banner()).toBe("請先選擇輸入類型");
    expect(screen.getByTestId("input-type-error")).toHaveTextContent("請先選擇輸入類型");
    expect(next()).toBeDisabled();
  });

  it("多個條件沒過時頁首只列第一個, then the next one once the first is met", async () => {
    const { upload } = setup();

    await upload(sample("oneRecord"));

    expect(banner()).toBe("請先選擇輸入類型");
    expect(screen.getByTestId("record-source-error")).toHaveTextContent(
      "資料集至少要 2 筆資料，目前只有 1 筆",
    );
    act(() => {
      setInputTypeKey("single_item");
    });
    expect(banner()).toBe("資料集至少要 2 筆資料，目前只有 1 筆");
  });

  it("[03-02-S180] blocks a one-record dataset in the source row and the banner", async () => {
    const { upload } = setup();
    fillQuietConditions();
    act(() => {
      setInputTypeKey("single_item");
    });

    await upload(sample("oneRecord"));

    expect(banner()).toBe("資料集至少要 2 筆資料，目前只有 1 筆");
    expect(next()).toBeDisabled();
  });

  it("[03-02-S24] reports two Inputs for 單一項目 in the banner and below the table", async () => {
    const { user, upload } = setup();
    fillQuietConditions();
    act(() => {
      setInputTypeKey("single_item");
    });
    await upload(sample("cues"));

    await user.selectOptions(screen.getByRole("combobox", { name: "角色：content" }), "input");

    const sentence = "輸入類型是「單一項目」，請恰好指定 1 個輸入欄位（目前 2 個）";
    expect(banner()).toBe(sentence);
    expect(screen.getByTestId("input-count-error")).toHaveTextContent(sentence);
    expect(next()).toBeDisabled();
  });

  it("[03-02-S25] reports one Input for 項目對 in the banner", async () => {
    const { upload } = setup();
    fillQuietConditions();
    await upload(sample("twoRecords"));

    act(() => {
      setInputTypeKey("item_pair");
    });

    expect(banner()).toBe("輸入類型是「項目對」，請恰好指定 2 個輸入欄位（目前 1 個）");
  });

  it("reports the first missing column in the banner, and Next comes back when it is not used", async () => {
    const { user, upload } = setup();
    fillQuietConditions();
    act(() => {
      setInputTypeKey("single_item");
    });
    await upload(new File([JSON.stringify([{ text: "a" }, {}, { text: "c" }])], "m.json"));

    expect(banner()).toBe("輸入欄位「text」有 1 筆缺值，請補齊資料或把它改成「不使用」");
    await user.selectOptions(screen.getByRole("combobox", { name: "角色：text" }), "unused");
    expect(banner()).toBe("輸入類型是「單一項目」，請恰好指定 1 個輸入欄位（目前 0 個）");
  });

  it("被擋下的檔案不進頁首: a non-UTF-8 file stays below the file rows only", async () => {
    const { upload } = setup();
    fillQuietConditions();
    act(() => {
      setInputTypeKey("single_item");
    });

    await upload(sample("array"), sample("big5"));

    expect(banner()).toBe("");
    expect(screen.getByTestId("dataset-rejection")).toHaveTextContent("big5.json");
    expect(next()).toBeEnabled();
  });

  it("沒選輸出類型時不能前進, with no red and no banner", async () => {
    const { upload } = setup();
    act(() => {
      setTaskName("情感分類");
      setInputTypeKey("single_item");
    });

    await upload(sample("array"));

    expect(next()).toBeDisabled();
    expect(banner()).toBe("");
  });

  it("任務名稱空白時不能前進, with no banner", async () => {
    const { upload } = setup();
    act(() => {
      setOutputTypeKeys(["single_label"]);
      setInputTypeKey("single_item");
    });

    await upload(sample("array"));

    expect(next()).toBeDisabled();
    expect(banner()).toBe("");
  });

  it("is a polite live region and shows the sentence as an error note", async () => {
    const { upload } = setup();

    await upload(sample("array"));

    const region = screen.getByTestId("step-one-banner");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("note")).toHaveAttribute("data-variant", "error");
  });
});

/**
 * The free text preview (spec task-label-config 「自由文字預覽」「預覽的文字只取輸入欄位」).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { plainClasses } from "@/test/plain-classes";

import {
  chosenOf,
  defaultValues,
  previewPrefillOf,
  previewRecord,
} from "../label-config.test-helper";
import type { PreviewPrefill } from "../draft-preview";
import type { OutputSettingsValue } from "../output-config";
import type { PreviewRecord } from "../preview-text";
import { LabelPreviewPanel } from "./label-preview-panel";
import { expectPreviewTitle, gapAround } from "./span-previews.test-helper";

function panel(
  keys: string[],
  record: PreviewRecord | null,
  values: Record<string, OutputSettingsValue> = defaultValues(keys),
  prefill?: PreviewPrefill,
) {
  return render(
    <LabelPreviewPanel
      chosen={chosenOf(keys, values)}
      record={record}
      inputFieldCount={1}
      locale="zh-TW"
      prefill={prefill}
    />,
  );
}

const answer = () => screen.getByTestId("generation-answer-input");

describe("FreeTextPreview", () => {
  it("自由文字依順序呈現三塊: instruction, input card, response instruction, answer box and count", () => {
    panel(["free_text"], previewRecord({ text: "文章內容" }, { text: "input" }));

    expect(screen.getByTestId("free-text-input-instruction")).toHaveTextContent("請閱讀以下內容");
    expect(
      within(screen.getByTestId("free-text-input-content")).getByText("文章內容"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("free-text-output-instruction")).toHaveTextContent("請輸入回答");
    expect(answer()).toHaveAttribute("placeholder", "在此輸入回答…");
    expect(answer()).not.toHaveAttribute("maxlength");
    expect(screen.getByText("0 / 512")).toBeInTheDocument();
    expect(screen.queryByText("回答")).toBeNull();
  });

  it("[03-02-S122] titles the blocks with the instructions, not the column names", () => {
    const values = defaultValues(["free_text"]);
    panel(
      ["free_text"],
      previewRecord({ article: "內容", summary: "摘要" }, { article: "input", summary: "output" }),
      {
        free_text: { ...values.free_text, input_instruction: "請讀文章" },
      },
    );

    expect(screen.getByTestId("free-text-input-instruction")).toHaveTextContent("請讀文章");
    expect(screen.queryByText("article")).toBeNull();
    expect(screen.queryByText("summary")).toBeNull();
  });

  it("[03-02-S155] shows an emptied instruction as empty, not the default", () => {
    const values = defaultValues(["free_text"]);
    panel(["free_text"], null, { free_text: { ...values.free_text, input_instruction: "" } });

    expect(screen.getByTestId("free-text-input-instruction")).toHaveTextContent(/^$/);
    expect(screen.queryByText("請閱讀以下內容")).toBeNull();
  });

  it("[03-02-S120] prefills the answer from the prefilled Output column", () => {
    render(
      <LabelPreviewPanel
        chosen={chosenOf(["free_text"])}
        record={previewRecord(
          { text: "輸入", context: "背景", answer: "標準回答" },
          { text: "input", context: "evidence", answer: "output" },
        )}
        inputFieldCount={1}
        locale="zh-TW"
        prefill={previewPrefillOf({ free_text: { value: { shape: "label", value: "標準回答" } } })}
      />,
    );

    expect(answer()).toHaveValue("標準回答");
    expect(screen.getByText("4 / 512")).toBeInTheDocument();
  });

  it("沒有指定輸出欄位時作答框不預填: empty, with no 回答 label", () => {
    panel(
      ["free_text"],
      previewRecord({ text: "輸入", context: "背景" }, { text: "input", context: "evidence" }),
    );

    expect(answer()).toHaveValue("");
    expect(screen.queryByText("回答")).toBeNull();
    expect(screen.queryByText("這一欄內容太大，無法預覽")).toBeNull();
  });

  it("leaves the answer empty under the notice when the matched output value was omitted", () => {
    const record = previewRecord(
      { text: "輸入", answer: "x" },
      { text: "input", answer: "output" },
    );
    panel(
      ["free_text"],
      {
        ...record,
        firstRecord: {
          columns: ["text", "answer"],
          view: {
            cells: [
              { kind: "text", text: "輸入", length: 2, truncated: false },
              { kind: "omitted" },
            ],
          },
        },
      },
      undefined,
      previewPrefillOf({
        free_text: { value: { shape: "label", value: "x" }, column: "answer" },
      }),
    );

    expect(answer()).toHaveValue("");
    expect(screen.getByText("這一欄內容太大，無法預覽")).toBeInTheDocument();
  });

  it("says nothing when the matched column is not prefilled: some record has no value", () => {
    const record = previewRecord(
      { text: "輸入", answer: "x" },
      { text: "input", answer: "output" },
    );
    const omittedAnswer = {
      ...record,
      firstRecord: {
        columns: ["text", "answer"],
        view: {
          cells: [
            { kind: "text" as const, text: "輸入", length: 2, truncated: false },
            { kind: "omitted" as const },
          ],
        },
      },
    };
    panel(
      ["free_text"],
      omittedAnswer,
      undefined,
      previewPrefillOf({ free_text: { column: "answer" } }),
    );

    expect(answer()).toHaveValue("");
    expect(screen.queryByText("這一欄內容太大，無法預覽")).toBeNull();
  });

  it("reads only the matched Output column: an omitted first Output does not clear the answer", () => {
    const record = previewRecord(
      { text: "輸入", big: "x", answer: "標準回答" },
      { text: "input", big: "output", answer: "output" },
    );
    panel(
      ["free_text"],
      {
        ...record,
        firstRecord: {
          columns: ["text", "big", "answer"],
          view: {
            cells: [
              { kind: "text", text: "輸入", length: 2, truncated: false },
              { kind: "omitted" },
              { kind: "text", text: "標準回答", length: 4, truncated: false },
            ],
          },
        },
      },
      undefined,
      previewPrefillOf({
        free_text: { value: { shape: "label", value: "標準回答" }, column: "answer" },
      }),
    );

    expect(answer()).toHaveValue("標準回答");
    expect(screen.queryByText("這一欄內容太大，無法預覽")).toBeNull();
  });

  it("[03-02-S154] (screen half) leaves the input card empty, without the background, the output or the sample", () => {
    panel(
      ["free_text"],
      previewRecord(
        { text: "", context: "背景內容", answer: "標準回答" },
        { text: "input", context: "evidence", answer: "output" },
      ),
    );

    const card = screen.getByTestId("free-text-input-content");
    expect(card).toHaveTextContent(/^$/);
    expect(screen.getByTestId("generation-evidence-preview")).toHaveTextContent("背景內容");
    expect(screen.queryByText("這是一段範例文字，用於預覽自由文字作答介面。")).toBeNull();
  });

  it("放不下的欄位明說無法預覽: the input card says it cannot be previewed", () => {
    const record = previewRecord({ text: "有值" }, { text: "input" });
    panel(["free_text"], { ...record, firstRecord: { columns: ["text"], view: null } });

    expect(
      within(screen.getByTestId("free-text-input-content")).getByText("這一欄內容太大，無法預覽"),
    ).toBeInTheDocument();
  });

  it("hides the input card beside entity recognition, keeping the instruction (Q18)", () => {
    panel(["entity_recognition", "free_text"], previewRecord({ text: "原文" }, { text: "input" }));

    expect(screen.queryByTestId("free-text-input-content")).toBeNull();
    expect(screen.getByTestId("free-text-input-instruction")).toHaveTextContent("請閱讀以下內容");
  });

  it("序列標註加自由文字仍有輸入內容卡: keeps the card beside sequence tagging", () => {
    panel(["sequence_tagging", "free_text"], previewRecord({ text: "原文" }, { text: "input" }));

    expect(
      within(screen.getByTestId("free-text-input-content")).getByText("原文"),
    ).toBeInTheDocument();
  });

  it("counts what is typed", async () => {
    panel(["free_text"], null);

    await userEvent.setup().type(answer(), "你好");

    expect(screen.getByText("2 / 512")).toBeInTheDocument();
  });

  it("counts and limits the answer in characters, so an emoji is one", async () => {
    const values = defaultValues(["free_text"]);
    panel(["free_text"], null, { free_text: { ...values.free_text, max_length: 3 } });

    await userEvent.setup().type(answer(), "😀😀😀😀");

    expect(answer()).toHaveValue("😀😀😀");
    expect(answer()).not.toHaveAttribute("maxlength");
    expect(screen.getByText("3 / 3")).toBeInTheDocument();
  });

  it("titles both instructions alike, each 6px above its own part, the second 12px below the input", () => {
    panel(["free_text"], previewRecord({ text: "文章內容" }, { text: "input" }));

    const input = screen.getByTestId("free-text-input-instruction");
    const output = screen.getByTestId("free-text-output-instruction");
    for (const title of [input, output]) {
      expectPreviewTitle(title);
      expect(gapAround(title)).toEqual(["gap-1.5"]);
      expect(gapAround(title.parentElement)).toEqual(["gap-3"]);
    }
  });

  it("draws the answer box 10px 12px inside with a 1.5px border, its count 13px below on the right", () => {
    panel(["free_text"], null);

    expect(plainClasses(answer(), /^p[xy]?-/)).toEqual(["px-3", "py-2.5"]);
    expect(plainClasses(answer(), /^border/)).toEqual(["border-[1.5px]", "border-input"]);
    expect(answer()).toHaveClass("bg-card", "text-foreground");
    expect(gapAround(answer())).toEqual(["gap-3.25"]);
    const count = screen.getByText("0 / 512");
    expect(count).toHaveClass("self-end", "leading-(--leading-body-zh)", "text-muted-foreground");
  });
});

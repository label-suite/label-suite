/**
 * The prefill's line under the card title and the blocker's step-two reasons
 * (design D4; ui-design §帶入讀取中、取消與失敗, §從資料集帶入; clarification
 * Q1, Q25; spec task-label-config 「帶入讀取中、取消與失敗」「帶入的資料錯誤」,
 * task-creation 「第二步的下一步由三個條件決定」).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { chosenOf, defaultValues } from "./label-config.test-helper";
import type { OutputSettingsValue } from "./output-config";
import { selectionOverflow } from "./prefill/plan-prefill";
import type { PrefillStatus } from "./prefill/prefill-state";
import { StepTwoCard } from "./step-two-card";
import { stepTwoConditions, type DataProblem, type StepTwoInputs } from "./step-two-conditions";

/** Props of {@link Host}. */
interface HostProps {
  /** The output types. */
  keys: string[];
  /** The prefill's status. */
  status?: PrefillStatus;
  /** Inputs to the leave conditions, beyond a passing config. */
  inputs?: Partial<StepTwoInputs>;
  /** Selection counts that S157 checks against the multi-label limit. */
  counts?: number[];
}

/** The card with settings it keeps itself and the conditions the page would compute. */
function Host({ keys, status = "idle", inputs = {}, counts }: HostProps) {
  const [values, setValues] = useState<Record<string, OutputSettingsValue>>(() =>
    defaultValues(keys),
  );
  const max = values.multi_label?.max_selections;
  const overflow =
    counts === undefined || typeof max !== "number" ? null : selectionOverflow(counts, max, 10);
  const data: DataProblem[] =
    overflow === null
      ? []
      : [
          {
            kind: "too_many_selected",
            ...overflow,
            column: "labels",
            max: Number(max),
            outputType: "multi_label",
          },
        ];
  const conditions = stepTwoConditions({
    prefillReading: status === "reading",
    configProblems: [],
    dataProblems: data,
    editorStatus: "synced",
    ...inputs,
  });
  return (
    <>
      <StepTwoCard
        chosen={chosenOf(keys, values)}
        conditions={conditions}
        record={null}
        inputFieldCount={1}
        prefill={{ status, progress: 40 }}
        onChange={(type, key, value) => {
          setValues((current) => ({ ...current, [type]: { ...current[type], [key]: value } }));
        }}
      />
      <button type="button" disabled={!conditions.canProceed}>
        下一步
      </button>
    </>
  );
}

const next = () => screen.getByRole("button", { name: "下一步" });
const blocker = () => screen.queryByTestId("step-two-blocker");

describe("PrefillStatus and the step-two reasons", () => {
  it("帶入讀取中下一步不能點: a status line and bar, an inert workspace, and only the reading reason", () => {
    render(<Host keys={["single_label"]} status="reading" inputs={{ editorStatus: "unsaved" }} />);

    expect(screen.getByRole("status")).toHaveTextContent("正在從資料集帶入預設值…");
    expect(
      screen.getByRole("progressbar", { name: "正在從資料集帶入預設值…" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("step-two-body")).toHaveAttribute("inert");
    expect(blocker()).toHaveTextContent(/^正在從資料集帶入預設值，請稍候$/);
    expect(next()).toBeDisabled();
  });

  it("帶入讀取失敗時改用預設值: an error alert without retry, an editable workspace, Next enabled", () => {
    render(<Host keys={["single_label"]} status="unreadable" />);

    expect(screen.getByRole("alert")).toHaveTextContent("無法從資料集帶入預設值，已改用預設設定。");
    expect(screen.queryByRole("button", { name: /重試/ })).toBeNull();
    expect(screen.getByTestId("step-two-body")).not.toHaveAttribute("inert");
    expect(blocker()).toBeNull();
    expect(next()).toBeEnabled();
  });

  it("shows nothing when idle, and only announces the end when done", () => {
    const { rerender } = render(<Host keys={["single_label"]} status="reading" />);

    rerender(<Host keys={["single_label"]} status="done" />);

    expect(screen.queryByTestId("prefill-status")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("已從資料集帶入預設值。");
    expect(screen.getByRole("status")).toHaveClass("sr-only");
    rerender(<Host keys={["single_label"]} status="idle" />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("[03-02-S157] (blocker half) a row over the limit blocks with its sentence until the limit is raised", async () => {
    const user = userEvent.setup();
    render(<Host keys={["multi_label"]} counts={[1, 2, 3]} />);
    const limit = screen.getByRole("spinbutton", { name: "最多可選數量（0 = 不限）" });
    await user.clear(limit);
    await user.type(limit, "2");

    expect(blocker()).toHaveTextContent(
      "1. 多標籤：第 3 列「labels」預選 3 個標籤，超過最多可選數量（2），請調整資料或上限。",
    );
    expect(next()).toBeDisabled();

    await user.clear(limit);
    await user.type(limit, "3");

    expect(blocker()).toBeNull();
    expect(next()).toBeEnabled();
  });

  it("names a data error with its row, column and reason (Q7, Q27)", () => {
    const problem: DataProblem = {
      kind: "data_error",
      row: 4,
      column: "labels",
      code: "not_from_root",
      outputType: "multi_label",
    };
    render(<Host keys={["multi_label"]} inputs={{ dataProblems: [problem] }} />);

    expect(blocker()).toHaveTextContent(
      "1. 多標籤：第 4 列「labels」：路徑沒有從根開始，對不上任何一條完整路徑",
    );
  });

  it("[03-02-S76] (blocker half) an unsaved editor asks to save first", () => {
    render(<Host keys={["single_label"]} inputs={{ editorStatus: "unsaved" }} />);

    expect(blocker()).toHaveTextContent(/^請先儲存 Code 內容$/);
    expect(next()).toBeDisabled();
  });
});

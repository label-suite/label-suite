/**
 * The sampling editor (spec task-settings 「抽樣設定的編輯」「在抽樣設定關掉資料
 * 隔離先在畫面上確認」; ui-design §關掉資料隔離; clarification Q13).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { settingsData } from "../settings-fixtures.test-helper";
import { agreementRows, type AgreementRow } from "./agreement-rows";
import { NO_SAMPLING_ERRORS, type SamplingErrors, type SamplingValues } from "./sampling-form";
import { SamplingEditor } from "./sampling-editor";

const ON: SamplingValues = {
  samplingValue: "12",
  minAnnotators: "2",
  isolationEnabled: true,
  thresholds: {},
};

let latest: SamplingValues = ON;

function Editor({
  start = ON,
  errors: startErrors = NO_SAMPLING_ERRORS,
  reset = false,
  rows = [],
}: {
  start?: SamplingValues;
  errors?: SamplingErrors;
  reset?: boolean;
  rows?: AgreementRow[];
}) {
  const [draft, setDraft] = useState(start);
  const [errors, setErrors] = useState(startErrors);
  latest = draft;
  return (
    <SamplingEditor
      draft={draft}
      errors={errors}
      rows={rows}
      resetShown={reset}
      saving={false}
      onChange={(next, nextErrors) => {
        setDraft(next);
        setErrors(nextErrors);
      }}
    />
  );
}

const TWO_ROWS = agreementRows(
  settingsData({ outputTypes: ["entity_recognition", "relation_identification"] }),
  OPTIONS_ZH,
);

describe("SamplingEditor", () => {
  it("marks the sample count as required and puts the thresholds before the isolation switch", async () => {
    const user = userEvent.setup();
    render(<Editor rows={TWO_ROWS} />);
    expect(screen.getByLabelText("每回合抽樣筆數")).toBeRequired();

    const order: string[] = [];
    for (let step = 0; step < 6; step += 1) {
      await user.tab();
      const at = document.activeElement;
      if (at !== null) order.push(at.getAttribute("aria-label") ?? at.id);
    }

    expect(order).toEqual([
      "抽樣筆數規則",
      "sampling-value",
      "sampling-min-annotators",
      "目標門檻 - 實體辨識",
      "目標門檻 - 關係識別",
      "sampling-isolation",
    ]);
  });

  it("drops only the message of the threshold that changes", async () => {
    const user = userEvent.setup();
    render(
      <Editor
        rows={TWO_ROWS}
        errors={{
          samplingValue: null,
          minAnnotators: true,
          thresholds: ["entity_recognition", "relation_identification"],
        }}
      />,
    );

    await user.type(screen.getByRole("textbox", { name: "目標門檻 - 實體辨識" }), "0.9");

    expect(latest.thresholds).toEqual({ entity_recognition: "0.9" });
    expect(screen.queryByText("實體辨識：目標門檻要介於 0 到 1。")).not.toBeInTheDocument();
    expect(screen.getByText("關係識別：目標門檻要介於 0 到 1。")).toBeInTheDocument();
    expect(screen.getByTestId("min-annotators-error")).toBeInTheDocument();
  });

  it("lets both numbers be typed directly, with no percentage switch or standing hint", async () => {
    const user = userEvent.setup();
    render(<Editor />);
    const count = screen.getByLabelText("每回合抽樣筆數");
    const min = screen.getByLabelText("最少標記者數");

    await user.clear(count);
    await user.type(count, "30");
    await user.clear(min);
    await user.type(min, "3");

    expect(latest).toEqual({ ...ON, samplingValue: "30", minAnnotators: "3" });
    expect(count).not.toHaveAttribute("type", "number");
    expect(screen.queryByText(/%|百分比/)).not.toBeInTheDocument();
    expect(screen.queryByText(/資料集共/)).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /門檻/ })).not.toBeInTheDocument();
  });

  it("keeps the count's rule behind the 「?」 bubble, naming the upper bound in words", async () => {
    const user = userEvent.setup();
    render(<Editor />);

    await user.hover(screen.getByRole("button", { name: "抽樣筆數規則" }));

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "每回合抽樣筆數要是 1 以上、小於資料集總筆數的整數。試標只抽資料集的一部分。",
    );
  });

  it("shows each field's message under it and drops it once that field changes", async () => {
    const user = userEvent.setup();
    render(
      <Editor errors={{ ...NO_SAMPLING_ERRORS, samplingValue: "invalid", minAnnotators: true }} />,
    );
    const count = screen.getByLabelText("每回合抽樣筆數");

    expect(screen.getByTestId("sampling-error")).toHaveTextContent(
      "每回合抽樣筆數要是 1 以上的整數。",
    );
    expect(count).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("min-annotators-error")).toHaveTextContent("最少標記者數需 >= 2。");

    await user.type(count, "1");

    expect(screen.queryByTestId("sampling-error")).not.toBeInTheDocument();
    expect(screen.getByTestId("min-annotators-error")).toBeInTheDocument();
  });

  it("words the platform's range refusal without any number", () => {
    render(<Editor errors={{ ...NO_SAMPLING_ERRORS, samplingValue: "outOfRange" }} />);

    expect(screen.getByTestId("sampling-error")).toHaveTextContent(
      "每回合抽樣筆數超出可抽樣的範圍，請調低後再儲存。",
    );
  });

  it("shows the reset tag under the sample count while it was reset", () => {
    render(<Editor reset />);
    expect(screen.getByTestId("sampling-reset-tag")).toHaveTextContent("已重設為預設值");
  });

  it("asks before turning isolation off and keeps it on after 取消", async () => {
    const user = userEvent.setup();
    render(<Editor />);
    const toggle = screen.getByRole("switch", { name: "是否啟用資料隔離（試標 / 正式）" });

    await user.click(toggle);

    expect(screen.getByRole("alertdialog", { name: "關掉資料隔離？" })).toBeInTheDocument();
    expect(toggle).toBeChecked();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(toggle).toBeChecked();
    expect(toggle).toHaveFocus();
    expect(latest.isolationEnabled).toBe(true);
  });

  it("restores the switch on Esc", async () => {
    const user = userEvent.setup();
    render(<Editor />);
    const toggle = screen.getByRole("switch", { name: "是否啟用資料隔離（試標 / 正式）" });

    await user.click(toggle);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(toggle).toBeChecked();
    expect(toggle).toHaveFocus();
  });

  it("turns isolation off after 關掉隔離 and shows the risk line", async () => {
    const user = userEvent.setup();
    render(<Editor />);

    await user.click(screen.getByRole("switch", { name: "是否啟用資料隔離（試標 / 正式）" }));
    await user.click(screen.getByRole("button", { name: "關掉隔離" }));

    expect(
      screen.getByRole("switch", { name: "是否啟用資料隔離（試標 / 正式）" }),
    ).not.toBeChecked();
    expect(screen.getByTestId("isolation-risk")).toHaveTextContent(
      "關掉後，試標與正式標記的資料與結果可能混用，這個影響無法復原。",
    );
    expect(latest.isolationEnabled).toBe(false);
  });

  it("turns isolation back on without asking", async () => {
    const user = userEvent.setup();
    render(<Editor start={{ ...ON, isolationEnabled: false }} />);

    await user.click(screen.getByRole("switch", { name: "是否啟用資料隔離（試標 / 正式）" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(latest.isolationEnabled).toBe(true);
    expect(screen.queryByTestId("isolation-risk")).not.toBeInTheDocument();
  });
});

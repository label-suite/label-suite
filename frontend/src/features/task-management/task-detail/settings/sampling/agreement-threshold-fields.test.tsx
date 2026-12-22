/**
 * The metrics and target threshold fields of the sampling editor (spec
 * task-settings 「只有登錄過預設門檻的輸出類型能填目標門檻」「目標門檻按儲存才檢查
 * 並在各自欄位說明」; ui-design §編輯與檢查).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { settingsData } from "../settings-fixtures.test-helper";
import { AgreementThresholdFields } from "./agreement-threshold-fields";
import { agreementRows, type AgreementRow } from "./agreement-rows";

const ALL_THREE = ["entity_recognition", "sequence_tagging", "free_text"];

function rowsOf(
  outputTypes: string[],
  options: TaskCreationOptionsData = OPTIONS_ZH,
): AgreementRow[] {
  return agreementRows(settingsData({ outputTypes }), options);
}

/** The options after `outputType` got the default threshold `defaultThreshold`. */
function calibrated(outputType: string, defaultThreshold: number): TaskCreationOptionsData {
  return {
    ...OPTIONS_ZH,
    categories: OPTIONS_ZH.categories.map((category) => ({
      ...category,
      outputTypes: category.outputTypes.map((type) =>
        type.key === outputType && type.agreementMetric !== null
          ? { ...type, agreementMetric: { ...type.agreementMetric, defaultThreshold } }
          : type,
      ),
    })),
  };
}

function Fields({
  rows,
  errors = [],
  saving = false,
}: {
  rows: AgreementRow[];
  errors?: string[];
  saving?: boolean;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  return (
    <AgreementThresholdFields
      rows={rows}
      values={values}
      errors={errors}
      saving={saving}
      onChange={(outputType, text) => {
        setValues({ ...values, [outputType]: text });
      }}
    />
  );
}

describe("AgreementThresholdFields", () => {
  it("gives a field to an output type with a default threshold only", () => {
    render(<Fields rows={rowsOf(ALL_THREE)} />);

    expect(screen.getAllByRole("group")).toHaveLength(3);
    const entity = screen.getByRole("group", { name: "實體辨識—IAA 指標（自動選定）" });
    expect(within(entity).getByText("Pairwise Entity-level F1（strict）")).toBeInTheDocument();
    expect(within(entity).getByText("目標門檻")).toBeInTheDocument();
    const field = within(entity).getByRole("textbox", { name: "目標門檻 - 實體辨識" });
    expect(field).toHaveValue("");
    expect(field).toHaveAttribute("placeholder", "0.80");
    expect(field).toHaveAttribute("inputmode", "decimal");

    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getByRole("group", { name: "序列標註—IAA 指標（自動選定）" })).toHaveTextContent(
      /^序列標註—IAA 指標（自動選定）Krippendorff 單位化 u-α$/,
    );
    expect(screen.getByRole("group", { name: "自由文字—IAA 指標（自動選定）" })).toHaveTextContent(
      /^自由文字—IAA 指標（自動選定）不適用—由審核員評估$/,
    );
  });

  it("lets no metric be chosen and keeps it out of the Tab order", async () => {
    const user = userEvent.setup();
    render(<Fields rows={rowsOf(ALL_THREE)} />);

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await user.tab();
    expect(screen.getByRole("textbox", { name: "目標門檻 - 實體辨識" })).toHaveFocus();
    await user.tab();
    expect(document.body).toHaveFocus();
  });

  it("[03-03-S128] 某型別校準後自動多出門檻: only the options changed", () => {
    const { unmount } = render(<Fields rows={rowsOf(["sequence_tagging"])} />);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    unmount();

    render(<Fields rows={rowsOf(["sequence_tagging"], calibrated("sequence_tagging", 0.65))} />);

    expect(screen.getByRole("textbox", { name: "目標門檻 - 序列標註" })).toHaveAttribute(
      "placeholder",
      "0.65",
    );
  });

  it("describes and marks a wrong field with its own sentence and leaves the others alone", () => {
    render(
      <Fields
        rows={rowsOf(["entity_recognition", "relation_identification"])}
        errors={["relation_identification"]}
      />,
    );

    const wrong = screen.getByRole("textbox", { name: "目標門檻 - 關係識別" });
    expect(wrong).toHaveAttribute("aria-invalid", "true");
    expect(wrong).toHaveAccessibleDescription("關係識別：目標門檻要介於 0 到 1。");
    const other = screen.getByRole("textbox", { name: "目標門檻 - 實體辨識" });
    expect(other).not.toHaveAttribute("aria-invalid");
    expect(other).not.toHaveAccessibleDescription();
  });

  it("keeps what is typed as it is", async () => {
    const user = userEvent.setup();
    render(<Fields rows={rowsOf(["entity_recognition"])} />);
    const field = screen.getByRole("textbox", { name: "目標門檻 - 實體辨識" });

    await user.type(field, "-0.5abc");

    expect(field).toHaveValue("-0.5abc");
  });

  it("is read-only while the save is out", () => {
    render(<Fields rows={rowsOf(["entity_recognition"])} saving />);

    expect(screen.getByRole("textbox")).toHaveAttribute("readonly");
  });

  it("puts the reset tag below the field of the output type that was reset only", () => {
    const [entity, relation] = rowsOf(["entity_recognition", "relation_identification"]);
    if (entity === undefined || relation === undefined) throw new Error("two rows expected");
    render(<Fields rows={[{ ...entity, wasReset: true }, relation]} />);

    const tag = screen.getByTestId("sampling-reset-tag");
    const field = screen.getByRole("textbox", { name: "目標門檻 - 實體辨識" });
    expect(tag).toHaveTextContent("已重設為預設值");
    expect(field.compareDocumentPosition(tag)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByRole("group", { name: /^實體辨識/ })).toContainElement(tag);
  });
});

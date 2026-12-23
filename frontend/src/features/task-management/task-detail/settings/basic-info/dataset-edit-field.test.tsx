/**
 * 「資料集」 in the basics editor by what the caller may do (ui-design §任務詳情
 * 的資料集, N12, N14, N15). Its behaviour inside the edit is in
 * basic-info-editor.test.tsx.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { datasetData, settingsData } from "../settings-fixtures.test-helper";
import { readDataset, storedDataset } from "./basic-dataset";
import { DatasetEditField, type DatasetEditFieldProps } from "./dataset-edit-field";
import { basicDatasetActions } from "./use-basic-dataset";
import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";

function renderField(props: Partial<DatasetEditFieldProps> = {}) {
  render(
    <DatasetEditField
      data={readDataset(settingsData(), datasetData())}
      read={{ phase: "ready", retry: vi.fn() }}
      total={1698}
      canReplace
      actions={basicDatasetActions("none", OPTIONS_ZH, vi.fn())}
      errors={[]}
      {...props}
    />,
  );
}

describe("DatasetEditField", () => {
  it("describes the upload area with its message", () => {
    renderField({ errors: ["至少要有一個資料集。"] });

    expect(screen.getByRole("group", { name: /^資料集/ })).toBeInTheDocument();
    expect(screen.getByTestId("dataset-drop-zone")).toHaveAccessibleDescription(
      "至少要有一個資料集。",
    );
  });

  it("沒有匯入的權限: the rows without an upload area or a remove button, and why", () => {
    renderField({ canReplace: false });

    expect(screen.getAllByTestId("imported-file-row")).toHaveLength(2);
    expect(screen.queryByTestId("dataset-drop-zone")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("你沒有匯入資料集的權限，不能追加或移除檔案。")).toBeInTheDocument();
    expect(screen.queryByText(/請洽系統管理員/)).toBeNull();
  });

  it("連檢視的權限也沒有: only the total, and why", () => {
    renderField({
      data: storedDataset(settingsData()),
      read: { phase: "denied", retry: vi.fn() },
      canReplace: false,
    });

    expect(screen.getByRole("group")).toHaveTextContent("1,698 筆你沒有查看資料集的權限。");
    expect(screen.queryByTestId("dataset-drop-zone")).toBeNull();
  });

  it("an old draft says it has none, and why it cannot be saved without the right to import", () => {
    renderField({ data: readDataset(settingsData(), null), canReplace: false, total: null });

    expect(screen.getByRole("note")).toHaveTextContent("這個任務還沒有資料集。");
    expect(
      screen.getByText("這個任務要先有資料集才能儲存基本資料，請洽系統管理員。"),
    ).toBeInTheDocument();
  });
});

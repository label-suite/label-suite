/**
 * The sentence above the action bar (ui-design §建立失敗與其他四種狀態, C1;
 * clarification Q6, Q8): one of the kinds, an alert that takes focus.
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import type { CreateRefusal } from "./create-attempt-store";
import { CreateTaskError } from "./create-task-error";

/** Two files were sent; the platform refused the second. */
function refused(...fields: [field: string, code: string][]): CreateRefusal {
  return {
    errors: fields.map(([field, code]) => ({
      field,
      code,
      location: "body" as const,
      message: `backend message of ${code}`,
    })),
    context: {
      place: "wizard",
      limits: OPTIONS_ZH.limits,
      inputType: null,
      sent: { fieldRoles: {}, listTitle: null, threadFields: null, dataset: { files: [] } },
      fileNames: ["a.json", "b.json"],
      evidenceNames: [],
      imported: [],
    },
    sampling: { total: 100, max: 99 },
  };
}

const FAILED = "任務沒有建立成功。已填的內容都還在，請再按一次「建立任務」。";

describe("CreateTaskError", () => {
  it.each<[string, CreateRefusal, string[]]>([
    [
      "a record's and the outer duplicate column",
      refused(
        ["datasetFiles.1.records.7", "duplicate_field"],
        ["datasetFiles.1", "duplicate_field"],
      ),
      [
        "「b.json」：第 7 筆有同名的欄位，請修正來源檔後重新上傳",
        "「b.json」有同名的欄位，請修正來源檔後重新上傳",
      ],
    ],
    [
      "an unknown code of a file",
      refused(["datasetFiles.0", "brand_new"]),
      ["「a.json」沒有通過平台的檢查，請確認分類與檔案內容後再試一次。"],
    ],
    ["an unknown code of nothing in particular", refused(["payload.x", "brand_new"]), [FAILED]],
    [
      "the sample count against the platform's total",
      refused(["payload.samplingValue", "out_of_range"]),
      ["每回合抽樣筆數要小於資料集總筆數 100 筆，請改成 99 筆以下。", FAILED],
    ],
  ])("[03-02-S266] 讀不了的紀錄在畫面上說出第幾筆: %s", (_name, refusal, sentences) => {
    render(<CreateTaskError kind="refused" problem={null} refusal={refusal} chosen={[]} />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveFocus();
    expect(
      within(alert)
        .getAllByTestId("create-task-error-line")
        .map((line) => line.textContent),
    ).toEqual(sentences);
    expect(alert).not.toHaveTextContent("backend message");
  });

  it.each([
    ["failed", "任務沒有建立成功。已填的內容都還在，請再按一次「建立任務」。"],
    [
      "conflict",
      "這次建立已經用不同的內容送出過，所以沒有建立新任務。上一次可能已經建立了任務，請先到任務列表確認。",
    ],
    ["permissionDenied", "無權限建立任務"],
    ["tooLarge", "送出的檔案太大，任務沒有建立。請減少檔案後再試一次。"],
    [
      "accountMismatch",
      "你已在其他分頁切換帳號，這個任務沒有建立。請重新整理後用目前的帳號再試一次。",
    ],
  ] as const)("%s reads its sentence as a focused alert", (kind, sentence) => {
    render(<CreateTaskError kind={kind} problem={null} refusal={null} chosen={[]} />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(sentence);
    expect(alert).toHaveFocus();
    expect(alert).toHaveAttribute("tabindex", "-1");
    expect(alert.textContent).not.toContain("backend message");
  });

  it("a config problem outside any output reads the sentence without a panel", () => {
    render(
      <CreateTaskError
        kind="configInvalid"
        problem={{ path: ["input_type"], code: "selection_mismatch", outputType: null }}
        refusal={null}
        chosen={[]}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "第三步的設定沒有通過檢查：輸入類型與輸出類型要和第一步一致。請按「上一步」回去修正。",
    );
  });
});

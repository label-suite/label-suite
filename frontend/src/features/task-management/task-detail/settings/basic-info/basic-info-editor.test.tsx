/**
 * The basics editor and its dataset (ui-design §任務詳情的資料集; specs
 * task-settings 「基本資料的編輯可以改檔案、欄位用途與清單標題」, task-dataset-replacement
 * 「有已匯入的檔案時不能換資料列來源」, 「只有還沒匯入的檔案可以預覽」). MSW answers
 * the read and only drives the screen states.
 */
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { i18n } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { pruneSettingsEdits } from "../settings-edit-store";
import {
  datasetBody,
  datasetData,
  settingsData,
  settingsError,
  settingsUrl,
} from "../settings-fixtures.test-helper";
import { jsonFile, renderBasics, roleSelect } from "./basic-info.test-helper";
import { TaskTypeChoices } from "./task-type-choices";

afterEach(() => {
  pruneSettingsEdits([]);
  vi.unstubAllGlobals();
});

const THREAD = { column: "turns", text: "say", speaker: "who", turnId: null, replyTo: null };

/** Records whose `turns` are three turns each, as the platform describes them. */
function dialogueDataset() {
  const field = (name: string) => ({
    name,
    isText: true,
    isTurnId: true,
    isScalar: true,
    isFilled: true,
  });
  const base = datasetData();
  const column = (name: string) => ({
    name,
    types: ["array" as const],
    presentCount: 1698,
    missingCount: 0,
    emptyListCount: 0,
    missingRecords: [],
  });
  return datasetData({
    columns: [...base.columns.slice(0, 1), column("turns")],
    records: base.records.map((record) => ({
      ...record,
      content: JSON.stringify({ id: "c-1", turns: [{ say: "第一句", who: "A" }] }),
    })),
    threadShapes: [{ columns: [{ name: "turns", fields: [field("say"), field("who")] }] }],
  });
}

function sourceSelect(name = "資料列來源"): HTMLElement {
  return screen.getByRole("combobox", { name });
}

function removeButton(name: string): HTMLElement {
  return screen.getByRole("button", { name: `移除「${name}」` });
}

describe("the files", () => {
  it("[03-03-S96] 已上傳的檔案一檔一列: name, size and 已匯入, a remove button and no preview", async () => {
    const { edit } = renderBasics();
    await edit();

    const rows = screen.getAllByTestId("imported-file-row");
    expect(rows.map((row) => row.textContent)).toEqual([
      "complaints.json470.8 KB已匯入",
      "refunds.json2.0 KB已匯入",
    ]);
    expect(within(rows[0] ?? document.body).getAllByRole("button")).toEqual([
      removeButton("complaints.json"),
    ]);
    const zone = screen.getByTestId("dataset-drop-zone");
    expect(zone.compareDocumentPosition(rows[0] ?? zone)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(document.title).not.toContain("complaints.json");
    expect(window.location.href).not.toContain("complaints");
  });

  it("讀取中: three rows of skeleton, the upload area shown but disabled", async () => {
    const { user } = renderBasics();
    server.use(
      http.get(settingsUrl("task-dataset"), async () => {
        await delay(100);
        return HttpResponse.json(datasetBody(datasetData()));
      }),
    );

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));

    const loading = screen.getByTestId("dataset-loading");
    expect(loading).toHaveAttribute("aria-busy", "true");
    expect(loading.children).toHaveLength(3);
    expect(screen.getByTestId("dataset-drop-zone")).toBeDisabled();
    expect(await screen.findAllByTestId("imported-file-row")).toHaveLength(2);
    expect(screen.getByTestId("dataset-drop-zone")).toBeEnabled();
  });

  it("讀取失敗: says so with 重試, the other fields still work", async () => {
    const { user } = renderBasics({
      dataset: [settingsError(500, "INTERNAL_ERROR"), datasetData()],
    });

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));

    expect(await screen.findByText("讀不到已匯入的檔案。")).toBeInTheDocument();
    expect(screen.getByTestId("dataset-drop-zone")).toBeDisabled();
    expect(screen.queryByRole("table")).toBeNull();
    await user.type(screen.getByLabelText(/任務名稱/), "改");
    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findAllByTestId("imported-file-row")).toHaveLength(2);
    expect(screen.getByLabelText(/任務名稱/)).toHaveValue(`${settingsData().name}改`);
  });

  it("[03-03-S369] 還沒匯入的檔案可以預覽: the first record, read only, sent nowhere", async () => {
    const { user, edit, upload, settle } = renderBasics();
    await edit();
    await upload(
      jsonFile("b.json", [{ id: "1", message: "新的一則", channel: "app", intent: "" }]),
    );
    const sent = vi.spyOn(globalThis, "fetch");

    const row = screen.getByTestId("dataset-file-row");
    expect(row).toHaveTextContent("新檔案");
    await user.click(screen.getByRole("button", { name: "預覽資料集" }));
    await settle();

    const dialog = screen.getByRole("dialog", { name: "資料集預覽" });
    expect(dialog).toHaveTextContent("新的一則");
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    expect(sent).not.toHaveBeenCalled();
    sent.mockRestore();
  });

  it("counts the imported files in the limits: the eleventh file is kept out", async () => {
    const sources = Array.from({ length: 10 }, (_, index) => ({
      ordinal: index + 1,
      name: `${String(index)}.json`,
      byteSize: 10,
      itemCount: 10,
    }));
    const { edit, upload } = renderBasics({ dataset: [datasetData({ sources, itemCount: 100 })] });
    await edit();

    await upload(jsonFile("b.json", [{ id: "1" }]));

    expect(screen.getByText("「b.json」：資料集超過 10 個檔案上限")).toBeInTheDocument();
    expect(screen.queryByTestId("dataset-file-row")).toBeNull();
  });

  it("合起來超過筆數上限: named with the total of both", async () => {
    const { edit, upload } = renderBasics({
      dataset: [
        datasetData({
          itemCount: 199_999,
          sources: [{ ordinal: 1, name: "a.json", byteSize: 10, itemCount: 199_999 }],
        }),
      ],
    });
    await edit();

    await upload(jsonFile("b.json", [{ id: "1" }, { id: "2" }]));

    expect(
      screen.getByText("「b.json」：資料列合計 200,001 筆，超過 200,000 筆上限"),
    ).toBeInTheDocument();
  });
});

describe("the field preview", () => {
  it("欄位預覽用真實資料: the public columns, two records, a role for every column", async () => {
    const { user, edit } = renderBasics();
    await edit();

    const table = screen.getByRole("table", { name: "欄位預覽・指定欄位角色" });
    expect(within(table).getAllByRole("combobox")).toHaveLength(4);
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(table).toHaveTextContent("第 1 則訊息");
    expect(screen.getByTestId("field-preview-hint")).toHaveTextContent("共 1,698 筆資料");
    expect(within(sourceSelect()).getByRole("option")).toHaveTextContent("1,698 筆");
    expect(table).toHaveTextContent("全部 1,698 筆有值");
    // Its own frame, as in the prototype; the table scrolls inside it.
    expect(table.parentElement).toHaveClass("rounded-md", "border", "border-border", "bg-card");
    expect(roleSelect("id")).toHaveValue("unused");
    expect(roleSelect("channel")).toHaveValue("evidence");
    expect(
      screen.getAllByTestId("list-title-preview-item").map((item) => item.textContent),
    ).toEqual(["第 1 則訊息", "第 2 則訊息", "第 3 則訊息"]);

    await user.selectOptions(roleSelect("id"), "evidence");
    expect(roleSelect("id")).toHaveValue("evidence");
  });

  describe("an output column of the imported files", () => {
    afterEach(async () => {
      await i18n.changeLanguage("zh-TW");
    });

    /** The dataset with 1,698 records whose `intent` lacks `missing` values, `lists` of them `[]`. */
    function withGaps(missing: number, lists: number) {
      const base = datasetData();
      return datasetData({
        columns: base.columns.map((column) =>
          column.name === "intent"
            ? {
                ...column,
                types: ["array" as const],
                presentCount: 1698 - missing,
                missingCount: missing,
                emptyListCount: lists,
                missingRecords: Array.from({ length: missing }, (_, index) => ({
                  sourceOrdinal: index < 2 ? 1 : 2,
                  rowNo: index + 1,
                  recordId: `m-${String(index)}`,
                  isEmptyList: index < lists,
                })),
              }
            : column,
        ),
      });
    }
    const note = (column = "角色：intent") =>
      screen
        .getByRole("combobox", { name: column })
        .closest("th")
        ?.querySelector('[data-testid="field-role-feedback"]')?.textContent ?? null;

    it("任務詳情與新增任務顯示同樣的覆蓋率: an empty list is a value, and missing as Evidence", async () => {
      const { user, edit } = renderBasics({ dataset: [withGaps(3, 3)] });
      await edit();
      await user.selectOptions(roleSelect("intent"), "output");

      expect(note()).toBe("1,698/1,698 筆有預標記");

      await user.selectOptions(roleSelect("intent"), "evidence");
      expect(note()).toBe("3/1,698 筆缺值如：m-0、m-1、m-2");
    });

    it("任務詳情的欄位預覽也有那一句, in both languages", async () => {
      const { user, edit } = renderBasics({ dataset: [withGaps(5, 3)] });
      await edit();
      await user.selectOptions(roleSelect("intent"), "output");

      expect(note()).toBe("1,696/1,698 筆有預標記有 2 筆沒有值，所以這一欄不會用來預填。");

      await act(() => i18n.changeLanguage("en"));
      expect(note("Role for: intent")).toBe(
        "1,696/1,698 rows pre-annotatedRecords without a value: 2. This column will not be used to prefill answers.",
      );
    });

    it("counts again without the file that was removed", async () => {
      const { user, edit } = renderBasics({ dataset: [withGaps(5, 2)] });
      await edit();
      await user.selectOptions(roleSelect("intent"), "output");

      // Removing a file resets the roles.
      await user.click(removeButton("complaints.json"));
      await user.selectOptions(roleSelect("intent"), "output");
      expect(note()).toBe("497/500 筆有預標記有 3 筆沒有值，所以這一欄不會用來預填。");
    });

    it("says neither when the numbers are not known", async () => {
      const known = withGaps(5, 2);
      const { user, edit } = renderBasics({
        dataset: [
          {
            ...known,
            columns: known.columns.map((column) => ({
              ...column,
              missingRecords: column.missingRecords.slice(0, 1),
            })),
          },
        ],
      });
      await edit();
      await user.selectOptions(roleSelect("intent"), "output");
      expect(note()).toContain("筆有預標記");

      // Removing a file resets the roles.
      await user.click(removeButton("complaints.json"));
      await user.selectOptions(roleSelect("intent"), "output");
      expect(note()).toBeNull();
    });
  });

  it("自動清單標題不用受保護的 id: the row number, without a reason", async () => {
    const base = datasetData();
    const { edit } = renderBasics({
      dataset: [
        datasetData({
          columns: base.columns.slice(1),
          records: base.records.map((record, index) => ({
            ...record,
            content: JSON.stringify({ message: index === 1 ? "" : `第 ${String(index + 1)} 則` }),
          })),
        }),
      ],
    });
    await edit();

    expect(screen.getAllByTestId("list-title-preview-item")[1]).toHaveTextContent(/^2$/);
    expect(screen.queryByText(/受保護|少/)).toBeNull();
  });

  it("清單標題那一欄改成輸出時退回自動, and cancelling puts both back", async () => {
    const { user, edit } = renderBasics({ detail: settingsData({ listTitle: "channel" }) });
    await edit();
    const title = () => screen.getByTestId("list-title-field-select");
    expect(title()).toHaveValue("channel");

    await user.selectOptions(roleSelect("channel"), "output");

    expect(title()).toHaveValue("");
    expect(screen.getByText("原本選定的欄位已不可用，清單標題已改回自動。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));
    await edit();
    expect(title()).toHaveValue("channel");
    expect(roleSelect("channel")).toHaveValue("evidence");
  });

  it("[03-03-S380] 有已匯入的檔案時不能換資料列來源, in both languages", async () => {
    const dataset = [datasetData({ rowSource: ["rows"] })];
    const { edit } = renderBasics({ dataset });
    await edit();

    expect(sourceSelect()).toBeDisabled();
    expect(sourceSelect()).toHaveAccessibleDescription("要換資料列來源，請先移除已匯入的檔案。");
    expect(within(sourceSelect()).getAllByRole("option")).toHaveLength(1);

    await act(() => i18n.changeLanguage("en"));
    try {
      expect(
        screen.getByText("To change the record source, remove the imported files first."),
      ).toBeInTheDocument();
    } finally {
      await act(() => i18n.changeLanguage("zh-TW"));
    }
  });

  it("[03-03-S381] 移除已匯入的檔案後可以換資料列來源", async () => {
    const { user, edit, upload, settle } = renderBasics();
    await edit();
    await user.click(removeButton("complaints.json"));
    await user.click(removeButton("refunds.json"));
    expect(screen.queryByRole("table")).toBeNull();

    await upload(
      jsonFile("c.json", { train: [{ text: "一" }, { text: "二" }], extra: [{ text: "三" }] }),
    );

    expect(screen.queryByText("要換資料列來源，請先移除已匯入的檔案。")).toBeNull();
    expect(sourceSelect()).toBeEnabled();
    const [, other] = within(sourceSelect()).getAllByRole<HTMLOptionElement>("option");
    await user.selectOptions(sourceSelect(), other?.value ?? "");
    await settle();
    expect(sourceSelect()).toHaveValue(other?.value ?? "none");
  });
});

describe("the dialogue", () => {
  it("對話串任務帶出確認區: on, with the stored mapping", async () => {
    const { edit } = renderBasics({
      detail: settingsData({
        threadFields: THREAD,
        fieldRoles: { turns: "input" },
        fieldOrder: ["turns"],
      }),
      dataset: [dialogueDataset()],
    });
    await edit();

    expect(screen.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" })).toBeChecked();
    expect(screen.getByRole("combobox", { name: "文字欄位" })).toHaveValue("say");
    expect(screen.getByRole("combobox", { name: "發言者欄位" })).toHaveValue("who");
    expect(screen.getByRole("combobox", { name: "發言編號欄位" })).toHaveValue("");
  });

  it("keeps a stored mapping the first records do not show", async () => {
    const { user, edit } = renderBasics({
      detail: settingsData({ threadFields: { ...THREAD, column: "channel" } }),
    });
    await edit();

    await user.selectOptions(roleSelect("id"), "evidence");

    expect(screen.getByRole("combobox", { name: "文字欄位" })).toHaveValue("say");
    const toggle = screen.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" });
    await user.click(toggle);
    await user.click(toggle);
    expect(screen.getByRole("combobox", { name: "發言者欄位" })).toHaveValue("who");
  });

  it("放棄變更 puts the stored mapping back", async () => {
    const { user, edit } = renderBasics({
      detail: settingsData({
        threadFields: THREAD,
        fieldRoles: { turns: "input" },
        fieldOrder: ["turns"],
      }),
      dataset: [dialogueDataset()],
    });
    await edit();
    await user.selectOptions(screen.getByRole("combobox", { name: "發言者欄位" }), "");

    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));
    await edit();

    expect(screen.getByRole("combobox", { name: "發言者欄位" })).toHaveValue("who");
  });

  it("[03-03-S99] 非對話串任務不顯示確認區", async () => {
    const { edit } = renderBasics();
    await edit();

    expect(screen.queryByTestId("dialogue-fields-block")).toBeNull();
  });

  it("[03-03-S340] 存成沒有的對話串不會自動打開: off with nothing filled in until it is ticked", async () => {
    const { user, edit } = renderBasics({
      detail: settingsData({ fieldRoles: { turns: "input" }, fieldOrder: ["turns"] }),
      dataset: [dialogueDataset()],
    });
    await edit();

    const toggle = screen.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" });
    expect(toggle).not.toBeChecked();
    expect(screen.getByRole("combobox", { name: "文字欄位" })).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();

    await edit();
    await user.click(screen.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" }));
    expect(screen.getByRole("combobox", { name: "文字欄位" })).toHaveValue("say");
  });
});

describe("removing and cancelling", () => {
  it("移除已匯入的檔案會重設用途, says so until a role is changed, and moves the focus on", async () => {
    const { user, edit } = renderBasics();
    await edit();
    await user.selectOptions(roleSelect("message"), "output");
    await user.selectOptions(roleSelect("channel"), "input");

    await user.click(removeButton("complaints.json"));

    const note = "檔案已移除，欄位用途已重設，請重新確認。";
    expect(screen.getByText(note).closest("[aria-live='polite']")).not.toBeNull();
    expect(roleSelect("channel")).toHaveValue("unused");
    // No name of this dataset hints at an input; dataset-draft.test.ts has the guess.
    expect(roleSelect("message")).toHaveValue("unused");
    await waitFor(() => {
      expect(removeButton("refunds.json")).toHaveFocus();
    });
    expect(screen.getByText(/共 500 筆資料/)).toBeInTheDocument();

    await user.selectOptions(roleSelect("channel"), "evidence");
    expect(screen.queryByText(note)).toBeNull();

    await user.click(removeButton("refunds.json"));
    expect(screen.getByTestId("dataset-drop-zone")).toHaveFocus();
  });

  it("放棄變更 puts the files and the roles back", async () => {
    const { user, edit, upload } = renderBasics();
    await edit();
    await user.click(removeButton("complaints.json"));
    await upload(jsonFile("b.json", [{ id: "1", message: "a", channel: "b", intent: "" }]));

    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));
    await edit();

    expect(screen.getAllByTestId("imported-file-row")).toHaveLength(2);
    expect(screen.queryByTestId("dataset-file-row")).toBeNull();
    expect(roleSelect("message")).toHaveValue("input");
    expect(roleSelect("channel")).toHaveValue("evidence");
  });

  it("放棄變更 puts the record source and the automatic list title back", async () => {
    const { user, edit, upload, settle } = renderBasics();
    await edit();
    const title = () => screen.getByTestId("list-title-field-select");
    const stored = sourceSelect().textContent;
    await user.click(removeButton("complaints.json"));
    await user.click(removeButton("refunds.json"));
    await upload(jsonFile("c.json", { a: [{ text: "一" }, { text: "二" }], b: [{ text: "三" }] }));
    const [, other] = within(sourceSelect()).getAllByRole<HTMLOptionElement>("option");
    await user.selectOptions(sourceSelect(), other?.value ?? "");
    await settle();
    await user.selectOptions(title(), "text");
    expect(title()).toHaveValue("text");

    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));
    await edit();

    expect(sourceSelect()).toBeDisabled();
    expect(sourceSelect()).toHaveTextContent(stored);
    expect(title()).toHaveValue("");
    expect(screen.getAllByTestId("list-title-preview-item")[0]).toHaveTextContent("第 1 則訊息");
  });

  it("離開編輯就丟掉已匯入的內容: neither the cache nor the storage holds a file name", async () => {
    const { user, edit, client, dataset } = renderBasics();
    await edit();
    await user.click(screen.getByRole("button", { name: "取消" }));

    const kept = [
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((query) => query.state.data ?? null),
      ),
      JSON.stringify([Object.entries(window.localStorage), Object.entries(window.sessionStorage)]),
    ].join();
    expect(kept).not.toContain("complaints.json");
    expect(kept).not.toContain("則訊息");
    await edit();
    expect(dataset.requests()).toHaveLength(2);
  });
});

describe("TaskTypeChoices", () => {
  const values = {
    categoryKeys: ["classification", "generation"],
    inputTypeKey: "single_item",
    outputTypeKeys: ["single_label", "free_text"],
  };

  it("進編輯時反映存著的任務類型: only the stored choices are selected", async () => {
    const { edit } = renderBasics();
    await edit();

    expect(screen.getByRole("checkbox", { name: "分類" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "生成" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "回歸" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "單一項目" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "單一標籤" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "自由文字" })).toBeChecked();
  });

  it("drops the output types of a category taken off", async () => {
    const { user, edit } = renderBasics();
    await edit();

    await user.click(screen.getByRole("checkbox", { name: "生成" }));
    await user.click(screen.getByRole("checkbox", { name: "生成" }));

    expect(screen.getByRole("checkbox", { name: "自由文字" })).not.toBeChecked();
  });

  it("binds its message to the group, marked required and invalid", () => {
    const { rerender } = render(
      <TaskTypeChoices options={OPTIONS_ZH} value={values} error="說明" onChange={vi.fn()} />,
    );

    const group = screen.getByRole("group", { name: /^任務類型/ });
    expect(group).toHaveAccessibleDescription("說明");
    expect(group).toHaveAttribute("aria-invalid", "true");
    expect(group).toHaveAttribute("aria-required", "true");

    rerender(
      <TaskTypeChoices options={OPTIONS_ZH} value={values} error={null} onChange={vi.fn()} />,
    );
    expect(group).not.toHaveAttribute("aria-invalid");
  });
});

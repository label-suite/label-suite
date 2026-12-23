/**
 * One row per first-level column (spec dataset-classification 「有用途的欄位只能
 * 可公開」「整個第一層欄位一起分類」; ui-design §鍵盤、焦點與播報).
 */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { i18n } from "@/lib/i18n";

import type { FieldRoles } from "../task-new/field-role";
import {
  BLANK_CLASSIFICATION,
  fileClassification,
  finishSplitCheck,
  startSplitCheck,
  type ClassificationState,
} from "./classification-state";
import type { ClassificationFile } from "./classification-files";
import { ClassificationRows, type ClassificationRowsProps } from "./classification-rows";
import { checkOf, classified, fileOf, rolesOf } from "./classification.test-helper";

const FILE = fileOf("a", "a.json", ["text", "channel", "draft_label", "note"]);
const ROLES = rolesOf({ text: "input", channel: "evidence", draft_label: "output" });

/** A file with one array column, `utterances`. */
const NESTED: ClassificationFile = {
  id: "a",
  name: "a.json",
  columns: [
    {
      name: "utterances",
      type: "array",
      first: {
        summary: { kind: "array", length: 2 },
        raw: '[{"text":"hi"},{"text":"yo"}]',
        truncated: false,
      },
    },
    {
      name: "meta",
      type: "object",
      first: { summary: { kind: "text", text: "{gold}" }, raw: '{"gold":1}', truncated: false },
    },
    ...fileOf("a", "a.json", ["note"]).columns,
  ],
};

function show(
  file: ClassificationFile,
  state: ClassificationState,
  roles: FieldRoles = rolesOf({}),
  props: Partial<ClassificationRowsProps> = {},
) {
  const onKindChange = vi.fn<ClassificationRowsProps["onKindChange"]>();
  const onViewContent = vi.fn<ClassificationRowsProps["onViewContent"]>();
  render(
    <ClassificationRows
      file={file}
      check={checkOf(file, state, roles)}
      kinds={fileClassification(state, file.id).kinds}
      roles={roles}
      place="wizard"
      onKindChange={onKindChange}
      onViewContent={onViewContent}
      {...props}
    />,
  );
  return { onKindChange, onViewContent };
}

const select = (column: string) => screen.getByRole("combobox", { name: `${column} 的分類` });
const row = (column: string) => {
  const found = select(column).closest("tr");
  if (found === null) throw new Error(`no row of ${column}`);
  return found;
};

describe("ClassificationRows", () => {
  it("[03-02-S234] 有用途的欄位只能可公開: the three protected kinds are there but off, with the reason", () => {
    show(FILE, BLANK_CLASSIFICATION, ROLES);

    for (const column of ["text", "channel", "draft_label"]) {
      expect(select(column)).toHaveDisplayValue("請選擇");
      expect(within(select(column)).getByRole("option", { name: "可公開" })).toBeEnabled();
      for (const name of ["受保護：標準答案", "受保護：資料切分", "受保護：個資或其他"]) {
        expect(within(select(column)).getByRole("option", { name })).toBeDisabled();
      }
      expect(row(column)).toHaveTextContent("這一欄有用途，只能是可公開。");
    }
    expect(within(select("note")).getByRole("option", { name: "受保護：標準答案" })).toBeEnabled();
    expect(row("note")).not.toHaveTextContent("這一欄有用途");
    expect(row("text")).toHaveTextContent("Input（輸入）");
    expect(row("channel")).toHaveTextContent("Evidence（背景）");
    expect(row("draft_label")).toHaveTextContent("輸出");
    expect(row("note")).toHaveTextContent("不使用");
  });

  it("passes the choice on, and names the select's error for screen readers", async () => {
    const { onKindChange } = show(FILE, BLANK_CLASSIFICATION);

    expect(select("note")).toBeInvalid();
    expect(select("note")).toHaveAccessibleDescription("還沒有分類，請選擇可公開或受保護。");
    await userEvent.selectOptions(select("note"), "受保護：個資或其他");

    expect(onKindChange).toHaveBeenCalledWith("note", "other");
  });

  it("[03-02-S241] 巢狀欄位整欄一起分類: one select, 「看內容」, and what public means for it", async () => {
    const state = classified(BLANK_CLASSIFICATION, "a", { utterances: "public", note: "public" });
    const { onViewContent } = show(NESTED, state);

    expect(within(row("utterances")).getAllByRole("combobox")).toHaveLength(1);
    expect(row("utterances")).toHaveTextContent("裡面的所有子欄位都會一起公開。");
    expect(row("note")).not.toHaveTextContent("裡面的所有子欄位");
    expect(within(row("note")).queryByRole("button")).toBeNull();
    const view = within(row("utterances")).getByRole("button", { name: "看內容：utterances" });
    await userEvent.click(view);

    expect(onViewContent).toHaveBeenCalledWith("utterances", view);
  });

  it("describes the select of a public object or list with it, and holds nothing back", () => {
    const said = "裡面的所有子欄位都會一起公開。";
    const state = classified(BLANK_CLASSIFICATION, "a", {
      utterances: "public",
      meta: "public",
      note: "public",
    });
    show(NESTED, state);

    expect(select("utterances")).toHaveAccessibleDescription(said);
    expect(select("meta")).toHaveAccessibleDescription(said);
    expect(select("meta")).toBeValid();
    expect(select("note")).not.toHaveAccessibleDescription();
    expect(checkOf(NESTED, state).columns.size).toBe(0);
  });

  it("does not say so for a nested column that is protected or not classified", () => {
    show(NESTED, classified(BLANK_CLASSIFICATION, "a", { utterances: "other" }));

    expect(row("utterances")).not.toHaveTextContent("裡面的所有子欄位");
    expect(row("meta")).not.toHaveTextContent("裡面的所有子欄位");
  });

  it("[03-02-S239] 切分值不合法就擋下: checking first, then the count, never the value", () => {
    const target = { fileId: "a", column: "note" };
    const waiting = startSplitCheck(
      classified(BLANK_CLASSIFICATION, "a", { note: "split" }),
      target,
      1,
    );
    const { unmount } = render(<div />);
    show(FILE, waiting);
    expect(row("note")).toHaveTextContent("正在檢查這一欄的值…");
    expect(select("note")).not.toBeInvalid();
    unmount();

    show(FILE, finishSplitCheck(waiting, target, 1, { invalid: 1, hasTest: false }));
    const last = screen.getAllByRole("combobox", { name: "note 的分類" }).at(-1);
    expect(last).toHaveAccessibleDescription(
      "「note」有 1 筆的值不是訓練、驗證或測試，請修正來源檔後重新上傳。",
    );
    expect(last).toHaveDisplayValue("受保護：資料切分");
  });

  it("names the conflict, with the way out of the page it is on", () => {
    const state = classified(BLANK_CLASSIFICATION, "a", { note: "other" });
    show(FILE, state, rolesOf({ note: "evidence" }));

    expect(select("note")).toHaveDisplayValue("受保護：個資或其他");
    expect(select("note")).toHaveAccessibleDescription(
      "「note」的用途是背景，不能受保護。請改成可公開，或回基本資料把用途改成不使用。",
    );
  });

  it("任務詳情的用途衝突: points above instead (N24)", () => {
    const state = classified(BLANK_CLASSIFICATION, "a", { note: "other" });
    show(FILE, state, rolesOf({ note: "evidence" }), { place: "basics" });

    expect(select("note")).toHaveAccessibleDescription(
      "「note」的用途是背景，不能受保護。請改成可公開，或在上方把用途改成不使用。",
    );
    expect(screen.getByRole("columnheader", { name: "用途" })).toBeInTheDocument();
  });

  it("shows a dash for a first record without the column, null and blank text", () => {
    const text = (raw: string, value: string) => ({
      summary: { kind: "text" as const, text: value },
      raw,
      truncated: false,
    });
    show(
      {
        id: "a",
        name: "a.json",
        columns: [
          { name: "late", type: "string", first: null },
          { name: "none", type: "empty", first: text("null", "") },
          { name: "blank", type: "empty", first: text("  ", "  ") },
          { name: "zero", type: "number", first: text("0", "0") },
        ],
      },
      BLANK_CLASSIFICATION,
    );

    const first = (column: string) =>
      within(row(column)).getByTestId("classification-first-value").textContent;
    expect(["late", "none", "blank", "zero"].map(first)).toEqual(["—", "—", "—", "0"]);
  });

  it("keeps the table's meaning for screen readers when the rows are drawn as blocks", () => {
    show(FILE, BLANK_CLASSIFICATION);

    expect(screen.getByRole("table", { name: "欄位分類：a.json" })).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
      "欄位",
      "第一筆的內容",
      "用途（在基本資料設定）",
      "分類",
    ]);
    expect(screen.getAllByRole("rowheader")).toHaveLength(4);
    for (const element of screen.getAllByRole("cell")) {
      expect(element).toHaveAttribute("role", "cell");
    }
  });

  it("只用鍵盤完成: Tab goes row by row, from the content to its select", async () => {
    const user = userEvent.setup();
    show(NESTED, BLANK_CLASSIFICATION);

    await user.tab();
    expect(screen.getByRole("button", { name: "看內容：utterances" })).toHaveFocus();
    await user.tab();
    expect(select("utterances")).toHaveFocus();
    await user.tab();
    await user.tab();
    expect(select("meta")).toHaveFocus();
    await user.tab();
    expect(select("note")).toHaveFocus();
  });

  it("一千個欄位全部列出: every column is on the page, none of them on another one", () => {
    const names = Array.from({ length: 1000 }, (_, index) => `c${String(index + 1)}`);
    show(fileOf("a", "wide.json", names), BLANK_CLASSIFICATION);

    expect(document.querySelectorAll("select")).toHaveLength(1000);
    expect(document.querySelector('select[aria-label="c1000 的分類"]')).toBeInTheDocument();
  });

  it("writes English", async () => {
    await act(() => i18n.changeLanguage("en"));
    try {
      show(FILE, BLANK_CLASSIFICATION, ROLES);
      const text = screen.getByRole("combobox", { name: "Classification for text" });
      expect(text).toHaveDisplayValue("Choose");
      expect(text.closest("tr")).toHaveTextContent(
        "This column has a role, so it can only be public.",
      );
      expect(screen.getByRole("columnheader", { name: "Role (set in Basic info)" })).toBeVisible();
    } finally {
      await act(() => i18n.changeLanguage("zh-TW"));
    }
  });
});

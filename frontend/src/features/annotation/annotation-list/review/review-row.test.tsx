/**
 * One review unit as a row (reviewer-list-rows ui-design §九欄, §操作與焦點;
 * specs/review-unit-list).
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ReviewListUnitData } from "@/api/generated/label-suite.schemas";
import { readTaskAddress } from "@/lib/annotation-address";
import { formatLocalDateTime } from "@/lib/date";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { TASK_ID } from "../annotation-fixtures.test-helper";
import { AnnotationTable } from "../annotation-table";
import { annotator, itemId, unit } from "./review-fixtures.test-helper";
import { REVIEW_LAYOUT } from "./review-columns";
import { ReviewRows } from "./review-row";
import { ReviewTableSkeleton } from "./review-table-skeleton";

const VIEW = "&reviewer_id=r-1&status=disputed&q=abc&limit=50&page=2";

afterEach(async () => {
  vi.restoreAllMocks();
  await changeInterfaceLanguage("zh-TW");
});

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
}

function renderRows(units: ReviewListUnitData[]): void {
  const address = readTaskAddress(
    new URLSearchParams(`task_id=${TASK_ID}&role=reviewer&run_type=dry_run${VIEW}`),
  );
  if (address === null) throw new Error("the fixture names a task");
  render(
    <MemoryRouter initialEntries={["/here"]}>
      <AnnotationTable busy={false} layout={REVIEW_LAYOUT}>
        <ReviewRows units={units} address={address} />
      </AnnotationTable>
      <Where />
    </MemoryRouter>,
  );
}

function rows(): HTMLElement[] {
  return screen.getAllByTestId("ws-sample-item");
}

/** The row at `index`, from the top. */
function row(index = 0): HTMLElement {
  const found = rows()[index];
  if (found === undefined) throw new Error(`no row ${String(index)}`);
  return found;
}

const where = () => screen.getByTestId("where").textContent;

/** Three units of one item and one of another. */
function twoItems(): ReviewListUnitData[] {
  return [
    unit({ annotator: annotator("王小明") }),
    unit({ annotator: annotator("李雅婷") }),
    unit({ annotator: annotator("陳怡") }),
    unit({ datasetItemId: itemId(2), sampleId: "absa-002", annotator: annotator("王小明") }),
  ];
}

describe("審核員的表格", () => {
  it.each([
    [
      "zh-TW",
      [
        "ID",
        "標記員",
        "審核狀態",
        "完成時間",
        "文本摘要",
        "標記結果",
        "標記分布統計",
        "處理狀況",
        "操作",
      ],
    ],
    [
      "en",
      [
        "ID",
        "Annotator",
        "Review Status",
        "Completed At",
        "Text Summary",
        "Annotation Result",
        "Label Distribution",
        "Processing",
        "Actions",
      ],
    ],
  ] as const)("[04-01-S118] 審核員清單的九個欄位, in their order (%s)", async (language, heads) => {
    await changeInterfaceLanguage(language);
    renderRows([unit()]);

    expect(screen.getAllByRole("columnheader").map((head) => head.textContent)).toEqual(heads);
    expect(within(row()).getAllByRole("cell")).toHaveLength(9);
  });

  it("holds who, how far, when, what about and the last action with its time", () => {
    renderRows([unit({ lastAction: "accepted", lastActivityAt: "2026-12-23T03:04:00.000Z" })]);
    const [id, who, state, completed, summary, , , activity] = within(row()).getAllByRole("cell");

    expect(id).toHaveTextContent(/^absa-001$/);
    expect(who).toHaveTextContent(/^王小明$/);
    expect(state).toHaveTextContent(/^待審$/);
    expect(completed).toHaveTextContent(formatLocalDateTime("2026-12-22T02:00:00.000Z"));
    expect(summary).toHaveTextContent(/^CANARY-摘要一$/);
    expect(activity).toHaveTextContent(
      `審核通過${formatLocalDateTime("2026-12-23T03:04:00.000Z")}`,
    );
  });

  it("leaves the last action empty when nothing happened", () => {
    renderRows([unit({ lastAction: null, lastActivityAt: null, review: null })]);
    expect(within(row()).getAllByRole("cell")[7]).toBeEmptyDOMElement();
  });

  it.each([
    ["zh-TW", annotator("王小明", "K7QX3M"), "王小明 #K7QX3M"],
    ["zh-TW", annotator(null, "M2NW6D"), "已刪除的使用者 #M2NW6D"],
    ["en", annotator(null, "M2NW6D"), "Deleted user #M2NW6D"],
  ] as const)("同名與已刪除的姓名 (%s): %o is written %s", async (language, person, words) => {
    await changeInterfaceLanguage(language);
    renderRows([unit({ annotator: person })]);
    expect(screen.getByTestId("list-review-annotator")).toHaveTextContent(words);
  });

  it("[04-01-S124] 分組的第一列有上邊框: not the first of the page, whose line is the head's", () => {
    renderRows(twoItems());

    expect(rows().map((each) => each.dataset.groupStart)).toEqual([
      "true",
      "false",
      "false",
      "true",
    ]);
    expect(rows().map((each) => each.classList.contains("border-t"))).toEqual([
      false,
      false,
      false,
      true,
    ]);
    // Two lines that meet are drawn as the upper one, so the last row of a group has none.
    expect(rows().map((each) => each.classList.contains("border-b-0"))).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });

  it("[04-01-S125] 後續列的 ID 文字仍然在, only paler", () => {
    renderRows(twoItems());
    const ids = screen.getAllByTestId("list-review-id");

    expect(ids.map((id) => id.textContent)).toEqual([
      "absa-001",
      "absa-001",
      "absa-001",
      "absa-002",
    ]);
    expect(ids.map((id) => id.dataset.repeated)).toEqual([undefined, "true", "true", undefined]);
    expect(ids.map((id) => id.classList.contains("text-muted-foreground"))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it("[04-01-S122] 清單沒有展開控制項, [04-01-S123] 清單沒有決策控件", () => {
    renderRows([unit({ state: "disputed" }), unit({ action: "arbitrate", state: "disputed" })]);

    const names = screen
      .getAllByRole("link")
      .concat(screen.queryAllByRole("button"))
      .map((control) => control.textContent);
    expect(names).toEqual(["編輯", "仲裁"]);
    expect(document.querySelector("[aria-expanded], input, select, summary")).toBeNull();
    expect(document.body.textContent).not.toMatch(/退回|送出審核|批次/);
  });

  it("draws the skeleton in the same nine columns", () => {
    render(
      <AnnotationTable busy={false} layout={REVIEW_LAYOUT}>
        <ReviewTableSkeleton />
      </AnnotationTable>,
    );
    const drawn = [...document.querySelectorAll("tbody tr")];
    expect(drawn).toHaveLength(5);
    expect(
      [...(drawn[0]?.querySelectorAll("td") ?? [])].map(
        (cell) => cell.querySelectorAll("[data-slot=skeleton]").length,
      ),
    ).toEqual([1, 1, 1, 1, 3, 1, 3, 3, 1]);
  });
});

describe("每一列的動作", () => {
  const ADDRESS = `/annotation/annotation-workspace?task_id=${TASK_ID}&sample_id=${itemId(1)}&role=reviewer&run_type=dry_run`;
  const kept = "reviewer_id=r-1&status=disputed&q=abc&limit=50&page=2";

  it("[04-01-S130] 仲裁與編輯同一個網址: the annotator of the row and nothing more", () => {
    renderRows([
      unit({ state: "disputed", action: "arbitrate" }),
      unit({ state: "disputed", action: "edit" }),
    ]);
    const [arbitrate, edit] = [
      screen.getByRole("link", { name: "仲裁 absa-001 王小明" }),
      screen.getByRole("link", { name: "編輯 absa-001 王小明" }),
    ].map((link) => link.getAttribute("href"));

    expect(arbitrate).toBe(edit);
    const id = encodeURIComponent(annotator("王小明").annotatorId);
    expect(edit).toBe(`${ADDRESS}&annotator_id=${id}&${kept}`);
  });

  it("is named in English with the item and the annotator", async () => {
    await changeInterfaceLanguage("en");
    renderRows([unit({ action: "arbitrate" }), unit({ annotator: annotator("李雅婷", "P4RT8Z") })]);
    expect(screen.getByRole("link", { name: "Arbitrate absa-001 王小明" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Edit absa-001 李雅婷 #P4RT8Z" })).toBeVisible();
  });

  it("審核員點整列: goes where the row's own button goes, that annotator's unit", async () => {
    const user = userEvent.setup();
    renderRows(twoItems());
    const link = within(row(1)).getByRole("link").getAttribute("href");

    await user.click(within(row(1)).getByText("CANARY-摘要一"));

    expect(where()).toBe(link);
    expect(link).toContain(encodeURIComponent(annotator("李雅婷").annotatorId));
  });

  it("選取文字時不換頁", () => {
    renderRows([unit()]);
    const selected = { toString: () => "CANARY" };
    vi.spyOn(window, "getSelection").mockReturnValue(selected as unknown as Selection);

    fireEvent.click(within(row()).getByText("CANARY-摘要一"));

    expect(where()).toBe("/here");
  });
});

describe("自己沒送出就先不能審那一筆", () => {
  it.each([
    ["zh-TW", "送出後顯示", "先送出自己的標記，才能審核這一筆", "編輯 absa-001 王小明"],
    [
      "en",
      "Shown after you submit",
      "Submit your own annotation before reviewing this item",
      "Edit absa-001 王小明",
    ],
  ] as const)("in %s: %s, and the button says why", async (language, hidden, reason, name) => {
    await changeInterfaceLanguage(language);
    renderRows([unit({ review: null })]);
    const cells = within(row()).getAllByRole("cell");

    for (const cell of [cells[5], cells[6]])
      expect(cell).toHaveTextContent(new RegExp(`^${hidden}$`));
    // Never written as an answer that is not there, nor as a time nobody knows.
    expect(row()).not.toHaveTextContent(/（無）|\(none\)|未知|Unknown|—/);
    expect(within(row()).queryByRole("link")).toBeNull();
    const button = within(row()).getByRole("button", { name });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription(reason);
    expect(within(row()).getByTestId("list-own-pending-reason")).toBeVisible();
  });

  it("a click anywhere on the row stays on the page and leaves the focus on the button", async () => {
    const user = userEvent.setup();
    renderRows([unit({ review: null })]);

    await user.click(within(row()).getByText("CANARY-摘要一"));
    expect(screen.getByRole("button", { name: /^編輯/ })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: /^編輯/ }));
    await user.keyboard("{Enter}");

    expect(where()).toBe("/here");
  });

  it("the keyboard reaches the button, and one row has its own reason", async () => {
    const user = userEvent.setup();
    renderRows([unit({ review: null }), unit({ review: null, action: "arbitrate" })]);

    await user.tab();
    await user.tab();
    expect(screen.getByRole("button", { name: /^編輯/ })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: /^仲裁/ })).toHaveFocus();
    const ids = screen.getAllByTestId("list-own-pending-reason").map(({ id }) => id);
    expect(new Set(ids).size).toBe(2);
  });
});

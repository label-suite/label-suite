/**
 * The annotator's table (annotator-list-view ui-design §兩個新欄位, §版面與控制項
 * 對照; spec 04-01 §標記員視圖的清單): six columns, and what the two new ones hold.
 */
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import type { AnnotationItemData } from "@/api/generated/label-suite.schemas";
import { readTaskAddress } from "@/lib/annotation-address";
import { formatLocalDateTime } from "@/lib/date";

import { TASK_ID, itemData } from "./annotation-fixtures.test-helper";
import { AnnotationRow, AnnotationTable } from "./annotation-table";
import { AnnotationTableSkeleton } from "./annotation-table-skeleton";

const AT = "2026-12-23T01:00:00.000Z";

function renderRows(items: AnnotationItemData[]) {
  const address = readTaskAddress(
    new URLSearchParams(`task_id=${TASK_ID}&role=annotator&run_type=dry_run`),
  );
  if (address === null) throw new Error("the fixture names a task");
  return render(
    <MemoryRouter>
      <AnnotationTable busy={false}>
        {items.map((item) => (
          <AnnotationRow key={item.datasetItemId} item={item} address={address} />
        ))}
      </AnnotationTable>
    </MemoryRouter>,
  );
}

/** The cells of the first body row. */
function cells(): HTMLElement[] {
  const [, row] = screen.getAllByRole("row");
  if (row === undefined) throw new Error("no row");
  return within(row).getAllByRole("cell");
}

describe("AnnotationTable", () => {
  it("[04-01-S57] 標記員清單的六個欄位, in their order", () => {
    renderRows([itemData()]);
    expect(screen.getAllByRole("columnheader").map((head) => head.textContent)).toEqual([
      "ID",
      "完成狀態",
      "完成時間",
      "文本摘要",
      "處理狀況",
      "操作",
    ]);
    expect(cells()).toHaveLength(6);
  });

  it("[04-01-S58] 標記員清單沒有標記者欄", () => {
    renderRows([itemData()]);
    expect(screen.queryByText("標記者")).toBeNull();
  });

  it("[04-01-S100] 表格不加區塊標題", () => {
    renderRows([itemData()]);
    expect(screen.queryByText("任務資料清單")).toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("caption")).toBeNull();
  });

  it("holds the summary, and the last action over its time", () => {
    renderRows([
      itemData({
        summary: "湯頭很濃，但等了四十分鐘。",
        status: "submitted",
        submittedAt: "2026-12-22T02:00:00.000Z",
        lastAction: "submitted",
        lastActivityAt: AT,
      }),
    ]);
    const [, , completed, summary, activity] = cells();
    expect(completed).toHaveTextContent(formatLocalDateTime("2026-12-22T02:00:00.000Z"));
    expect(summary).toHaveTextContent(/^湯頭很濃，但等了四十分鐘。$/);
    expect(activity).toHaveTextContent(`已送出${formatLocalDateTime(AT)}`);
  });

  it("leaves the completion time and the last action empty for an item nobody touched", () => {
    renderRows([itemData()]);
    const [, status, completed, , activity] = cells();
    expect(status).toHaveTextContent("待處理");
    expect(completed).toBeEmptyDOMElement();
    expect(activity).toBeEmptyDOMElement();
  });

  it("draws the skeleton in the same six columns: three bars for the summary, two for the activity", () => {
    render(
      <AnnotationTable busy={false}>
        <AnnotationTableSkeleton />
      </AnnotationTable>,
    );
    const [first] = document.querySelectorAll("tbody tr");
    const bars = [...(first?.querySelectorAll("td") ?? [])].map(
      (cell) => cell.querySelectorAll("[data-slot=skeleton]").length,
    );
    expect(bars).toEqual([1, 1, 1, 3, 2, 1]);
  });
});

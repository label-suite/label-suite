/** Sorting from the table head, and what is said about it (list-controls design D3, D4). */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  DataTable,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import { changeInterfaceLanguage } from "@/lib/i18n";
import type { ListSort } from "@/lib/list-sort";

import { ListSorting, type SortColumn } from "./list-sorting";
import { SortableHead } from "./sortable-head";

const NEWEST: ListSort = { column: "updatedAt", direction: "desc" };
const OLDEST: ListSort = { column: "updatedAt", direction: "asc" };
const NAME_UP: ListSort = { column: "name", direction: "asc" };
const NAME_DOWN: ListSort = { column: "name", direction: "desc" };

const ZH: readonly SortColumn[] = [
  { key: "name", label: "任務名稱", kind: "name" },
  { key: "updatedAt", label: "更新時間", kind: "date" },
];
const EN: readonly SortColumn[] = [
  { key: "name", label: "Task Name", kind: "name" },
  { key: "updatedAt", label: "Updated", kind: "date" },
];

/** Props of {@link Table}. */
interface TableProps {
  sort: ListSort;
  onSort: (sort: ListSort) => void;
  columns?: readonly SortColumn[];
  name?: string;
}

function Table({ sort, onSort, columns = ZH, name = "任務" }: TableProps) {
  return (
    <section data-testid={name}>
      <ListSorting columns={columns} sort={sort} onSort={onSort}>
        <DataTable label={name} sortable>
          <DataTableHeader>
            <DataTableRow>
              <SortableHead column="name" />
              <DataTableHead>狀態</DataTableHead>
              <SortableHead column="updatedAt" />
            </DataTableRow>
          </DataTableHeader>
        </DataTable>
      </ListSorting>
    </section>
  );
}

/** A list that takes over what the control tells it; `outside` changes the sort without it. */
function List({ sort: initial, onSort, ...rest }: TableProps) {
  const [sort, setSort] = useState(initial);
  return (
    <>
      <Table
        {...rest}
        sort={sort}
        onSort={(next) => {
          onSort(next);
          setSort(next);
        }}
      />
      <button
        type="button"
        onClick={() => {
          setSort(NAME_DOWN);
        }}
      >
        outside
      </button>
    </>
  );
}

function setup(sort: ListSort, columns = ZH) {
  const onSort = vi.fn<(sort: ListSort) => void>();
  const user = userEvent.setup();
  render(<List sort={sort} onSort={onSort} columns={columns} />);
  return { onSort, user };
}

function head(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

describe("sorting from the head", () => {
  it.each([
    ["更新時間新到舊", NEWEST, "任務名稱", NAME_UP],
    ["更新時間新到舊", NEWEST, "更新時間", OLDEST],
    ["任務名稱由小到大", NAME_UP, "任務名稱", NAME_DOWN],
    ["任務名稱由小到大", NAME_UP, "更新時間", NEWEST],
  ])("第一次點與反轉: from %s, on %s", async (_name, sort, column, told) => {
    const { user, onSort } = setup(sort);
    await user.click(head(column));

    expect(onSort.mock.calls).toEqual([[told]]);
    expect(head(column)).toHaveFocus();
  });

  it("takes the focus itself, without scrolling: Safari gives a pressed button none", () => {
    const { onSort } = setup(NEWEST);
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    // A click alone moves no focus, as in Safari.
    fireEvent.click(head("任務名稱"));

    expect(onSort.mock.calls).toEqual([[NAME_UP]]);
    expect(head("任務名稱")).toHaveFocus();
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    focus.mockRestore();
  });

  it.each(["{Enter}", " "])("用鍵盤按表頭: %j", async (key) => {
    const { user, onSort } = setup(NEWEST);
    act(() => {
      head("任務名稱").focus();
    });
    await user.keyboard(key);

    expect(onSort.mock.calls).toEqual([[NAME_UP]]);
    expect(head("任務名稱")).toHaveFocus();
  });

  it("只有可排序的欄有按鈕", async () => {
    const { user } = setup(NEWEST);
    const [name, status, updated] = screen.getAllByRole("columnheader");

    expect(status).toHaveTextContent("狀態");
    expect(status?.querySelector("button, svg")).toBeNull();
    expect(name?.querySelector("button svg.lucide-chevrons-up-down")).not.toBeNull();
    expect(updated?.querySelector("button svg.lucide-arrow-down")).not.toBeNull();
    expect(name).not.toHaveAttribute("aria-sort");
    expect(status).not.toHaveAttribute("aria-sort");
    expect(updated).toHaveAttribute("aria-sort", "descending");
    expect(head("任務名稱")).toHaveAttribute("title", "點選排序");
    expect(head("更新時間")).toHaveAttribute("title", "新到舊");

    await user.click(head("更新時間"));
    expect(updated).toHaveAttribute("aria-sort", "ascending");
    expect(updated?.querySelector("button svg.lucide-arrow-up")).not.toBeNull();
  });

  it("says in English what a click does", async () => {
    await changeInterfaceLanguage("en");
    setup(NEWEST, EN);
    expect(head("Task Name")).toHaveAttribute("title", "Click to sort");
    expect(head("Updated")).toHaveAttribute("title", "newest first");
  });

  it("同一頁兩張表互不影響", async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const user = userEvent.setup();
    render(
      <>
        <List name="第一張" sort={NEWEST} onSort={first} />
        <List name="第二張" sort={NEWEST} onSort={second} />
      </>,
    );
    const inFirst = within(screen.getByTestId("第一張"));
    await user.click(inFirst.getByRole("button", { name: "任務名稱" }));

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    const [one, two] = screen.getAllByRole("status");
    expect(one).toHaveTextContent("已依任務名稱排序：筆劃少到多");
    expect(two).toBeEmptyDOMElement();
    const updated = screen.getAllByRole("columnheader", { name: "更新時間" });
    expect(updated.map((each) => each.getAttribute("aria-sort"))).toEqual([null, "descending"]);
  });
});

describe("what is said about it", () => {
  it.each([
    [
      "zh-TW",
      ZH,
      [
        "已依任務名稱排序：筆劃少到多",
        "已依任務名稱排序：筆劃多到少",
        "已依更新時間排序：新到舊",
        "已依更新時間排序：舊到新",
      ],
    ],
    [
      "en",
      EN,
      [
        "Sorted by Task Name: fewest strokes first",
        "Sorted by Task Name: most strokes first",
        "Sorted by Updated: newest first",
        "Sorted by Updated: oldest first",
      ],
    ],
  ] as const)("四種排序的播報, from the head: %s", async (language, columns, sentences) => {
    await changeInterfaceLanguage(language);
    const { user } = setup(NEWEST, columns);
    const [name, updated] = columns.map((each) => each.label) as [string, string];
    const said: string[] = [];
    for (const column of [name, name, updated, updated]) {
      await user.click(head(column));
      said.push(screen.getByRole("status").textContent);
    }
    expect(said).toEqual(sentences);
  });

  it("不是使用者換的不說, and another language clears the last sentence", async () => {
    const { user } = setup(NEWEST);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();

    await user.click(head("任務名稱"));
    expect(status).not.toBeEmptyDOMElement();
    await act(() => changeInterfaceLanguage("en"));
    expect(status).toBeEmptyDOMElement();
    await act(() => changeInterfaceLanguage("zh-TW"));
    expect(status).toBeEmptyDOMElement();

    await user.click(head("更新時間"));
    expect(status).not.toBeEmptyDOMElement();
    await user.click(screen.getByRole("button", { name: "outside" }));
    expect(screen.getAllByRole("columnheader")[0]).toHaveAttribute("aria-sort", "descending");
    expect(status).toBeEmptyDOMElement();
  });

  it("says nothing while the list has not taken the sort over, and then says it", async () => {
    const user = userEvent.setup();
    const view = render(<Table sort={NEWEST} onSort={vi.fn()} />);
    await user.click(head("任務名稱"));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    view.rerender(<Table sort={NAME_UP} onSort={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("已依任務名稱排序：筆劃少到多");
  });

  it("says nothing when the list goes back by itself to a sort the user once asked for", async () => {
    const user = userEvent.setup();
    const view = render(<Table sort={NEWEST} onSort={vi.fn()} />);
    await user.click(head("任務名稱"));
    for (const [sort, said] of [
      [NAME_UP, "已依任務名稱排序：筆劃少到多"],
      [NEWEST, ""],
      [NAME_UP, ""],
    ] as const) {
      view.rerender(<Table sort={sort} onSort={vi.fn()} />);
      expect(screen.getByRole("status").textContent).toBe(said);
    }
  });

  it("樣本 ID 前後留一格", async () => {
    const { user } = setup(NEWEST, [
      { key: "name", label: "樣本 ID", kind: "id" },
      { key: "updatedAt", label: "更新時間", kind: "date" },
    ]);
    await user.click(head("樣本 ID"));
    expect(screen.getByRole("status").textContent).toBe("已依樣本 ID 排序：小到大");
  });
});

/**
 * The shared pagination bar of the paged lists, in both page-size layouts:
 * the name only read out (the account list) and the name shown (the task and
 * member lists). Every word comes from the caller.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ListPagination, type ListPaginationProps } from "./list-pagination";

function setup(props: Partial<ListPaginationProps> = {}) {
  const onPageChange = vi.fn();
  const onLimitChange = vi.fn();
  render(
    <ListPagination
      total={25}
      page={1}
      pageCount={2}
      limit={20}
      onPageChange={onPageChange}
      onLimitChange={onLimitChange}
      labels={{
        navigation: "成員清單分頁",
        previous: "上一頁",
        next: "下一頁",
        pageSize: "每頁顯示",
      }}
      formatInfo={({ total, page, pageCount }) =>
        `共 ${String(total)} 筆 · 第 ${String(page)} / ${String(pageCount)} 頁`
      }
      formatPageSizeOption={(size) => `${String(size)} 筆/頁`}
      {...props}
    />,
  );
  const bar = screen.getByRole("navigation", { name: "成員清單分頁" });
  return { bar, onPageChange, onLimitChange };
}

describe.each([
  { layout: "page-size name only read out", showPageSizeLabel: undefined },
  { layout: "page-size name shown", showPageSizeLabel: true },
])("ListPagination, $layout", ({ showPageSizeLabel }) => {
  it("summarises and changes the page and the page size", async () => {
    const user = userEvent.setup();
    const { bar, onPageChange, onLimitChange } = setup({ showPageSizeLabel });

    expect(bar).toHaveTextContent("共 25 筆 · 第 1 / 2 頁");
    await user.click(within(bar).getByRole("button", { name: "下一頁" }));
    expect(onPageChange).toHaveBeenCalledWith(2);
    await user.selectOptions(within(bar).getByRole("combobox", { name: "每頁顯示" }), "50");
    expect(onLimitChange).toHaveBeenCalledWith(50);
  });

  it("never reads past the last page", () => {
    const { bar } = setup({ showPageSizeLabel, total: 3, page: 9, pageCount: 1 });

    expect(bar).toHaveTextContent("共 3 筆 · 第 1 / 1 頁");
    expect(within(bar).getByRole("button", { name: "1" })).toHaveAttribute("aria-current", "page");
  });

  it("offers the three page sizes in the caller's words, the current one selected", () => {
    const { bar } = setup({ showPageSizeLabel, limit: 50 });

    const options = within(bar).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "20 筆/頁",
      "50 筆/頁",
      "100 筆/頁",
    ]);
    expect(within(bar).getByRole("combobox")).toHaveValue("50");
  });

  it("disables previous and next on a single page", () => {
    const { bar } = setup({ showPageSizeLabel, total: 3, pageCount: 1 });

    expect(within(bar).getByRole("button", { name: "上一頁" })).toBeDisabled();
    expect(within(bar).getByRole("button", { name: "下一頁" })).toBeDisabled();
  });

  it("ignores a page size it does not offer", () => {
    const { bar, onLimitChange } = setup({ showPageSizeLabel });
    const select = within(bar).getByRole("combobox");
    const foreign = document.createElement("option");
    foreign.value = "30";
    select.append(foreign);

    fireEvent.change(select, { target: { value: "30" } });

    expect(onLimitChange).not.toHaveBeenCalled();
  });
});

describe("ListPagination's page-size name", () => {
  it("is the select's aria-label, not visible text, by default", () => {
    const { bar } = setup();

    expect(within(bar).queryByText("每頁顯示")).not.toBeInTheDocument();
    expect(within(bar).getByRole("combobox")).toHaveAttribute("aria-label", "每頁顯示");
  });

  it("is visible text that names the select, without an aria-label, when shown", () => {
    const { bar } = setup({ showPageSizeLabel: true });

    expect(within(bar).getByText("每頁顯示")).toBeVisible();
    expect(within(bar).getByRole("combobox", { name: "每頁顯示" })).not.toHaveAttribute(
      "aria-label",
    );
  });
});

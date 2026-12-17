/**
 * The member list's pagination (spec 03-03 §成員管理 第 20 條): the summary,
 * 「每頁顯示」 and the page buttons, worded from the task detail language file.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { MemberListPagination } from "./member-list-pagination";

describe("MemberListPagination", () => {
  it("summarises and changes the page and the page size", async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    const onLimitChange = vi.fn();
    render(
      <MemberListPagination
        total={25}
        page={1}
        limit={20}
        onPageChange={onPageChange}
        onLimitChange={onLimitChange}
      />,
    );

    const bar = screen.getByRole("navigation", { name: "成員清單分頁" });
    expect(bar).toHaveTextContent("共 25 筆 · 第 1 / 2 頁");
    expect(bar).toHaveTextContent("每頁顯示");
    await user.click(screen.getByRole("button", { name: "下一頁" }));
    expect(onPageChange).toHaveBeenCalledWith(2);
    await user.selectOptions(screen.getByRole("combobox"), "50");
    expect(onLimitChange).toHaveBeenCalledWith(50);
  });

  it("never reads past the last page", () => {
    render(
      <MemberListPagination
        total={3}
        page={9}
        limit={20}
        onPageChange={vi.fn()}
        onLimitChange={vi.fn()}
      />,
    );

    expect(screen.getByRole("navigation")).toHaveTextContent("共 3 筆 · 第 1 / 1 頁");
  });
});

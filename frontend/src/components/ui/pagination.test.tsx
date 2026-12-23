/**
 * Pagination (design/system pagination.md; user-management ui-design §元件樹
 * UserListPagination): the summary on the left, previous, page numbers and
 * next on the right; at most five page numbers with an ellipsis.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { Pagination, PaginationControls, PaginationInfo, pageItems } from "./pagination";

function Sample({
  page,
  pageCount,
  onPageChange = vi.fn(),
}: {
  page: number;
  pageCount: number;
  onPageChange?: (page: number) => void;
}) {
  return (
    <Pagination aria-label="分頁">
      <PaginationInfo>
        共 24 筆 · 第 {page} / {pageCount} 頁
      </PaginationInfo>
      <PaginationControls
        page={page}
        pageCount={pageCount}
        onPageChange={onPageChange}
        previousLabel="上一頁"
        nextLabel="下一頁"
      />
    </Pagination>
  );
}

describe("pageItems", () => {
  it.each([
    [1, 1, [1]],
    [2, 5, [1, 2, 3, 4, 5]],
    [1, 7, [1, 2, 3, 4, "ellipsis", 7]],
    [4, 9, [1, "ellipsis", 3, 4, 5, "ellipsis", 9]],
    [9, 9, [1, "ellipsis", 6, 7, 8, 9]],
  ] as const)("page %i of %i shows %j", (page, pageCount, expected) => {
    expect(pageItems(page, pageCount)).toEqual(expected);
  });

  it("never shows more than five page numbers", () => {
    for (let pageCount = 1; pageCount <= 30; pageCount += 1) {
      for (let page = 1; page <= pageCount; page += 1) {
        const numbers = pageItems(page, pageCount).filter((item) => item !== "ellipsis");
        expect(numbers.length).toBeLessThanOrEqual(5);
        expect(numbers).toContain(page);
      }
    }
  });
});

describe("Pagination", () => {
  it("is a named navigation landmark with the summary and the controls", () => {
    render(<Sample page={1} pageCount={2} />);

    const nav = screen.getByRole("navigation", { name: "分頁" });
    expect(within(nav).getByText("共 24 筆 · 第 1 / 2 頁")).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "上一頁" })).toBeDisabled();
    expect(within(nav).getByRole("button", { name: "下一頁" })).toBeEnabled();
  });

  it("marks the current page and disables next on the last page", () => {
    render(<Sample page={2} pageCount={2} />);

    expect(screen.getByRole("button", { name: "2" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "1" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("button", { name: "下一頁" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "上一頁" })).toBeEnabled();
  });

  it("asks for the page that was picked: a number, previous or next", async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<Sample page={2} pageCount={3} onPageChange={onPageChange} />);

    await user.click(screen.getByRole("button", { name: "3" }));
    await user.click(screen.getByRole("button", { name: "上一頁" }));
    await user.click(screen.getByRole("button", { name: "下一頁" }));

    expect(onPageChange.mock.calls).toEqual([[3], [1], [3]]);
  });

  it("does not ask again for the page already shown", async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<Sample page={2} pageCount={3} onPageChange={onPageChange} />);

    await user.click(screen.getByRole("button", { name: "2" }));

    expect(onPageChange).not.toHaveBeenCalled();
  });

  it("hides the ellipsis from assistive technology", () => {
    render(<Sample page={1} pageCount={9} />);

    const ellipsis = screen.getByText("…");
    expect(ellipsis).toHaveAttribute("aria-hidden", "true");
  });

  it("draws the current page solid in the primary colour, with a focus ring on every button", () => {
    render(<Sample page={1} pageCount={2} />);

    const current = screen.getByRole("button", { name: "1" });
    expect(current).toHaveClass("aria-[current=page]:bg-primary", "focus-visible:ring-[3px]");
  });

  it("sets the summary, the page numbers and the ellipsis in the meta type size, not a hardcoded 13px", () => {
    render(<Sample page={1} pageCount={9} />);

    const summary = document.querySelector('[data-slot="pagination-info"]');
    for (const node of [
      summary,
      screen.getByRole("button", { name: "1" }),
      screen.getByText("…"),
    ]) {
      expect(node).toHaveClass("text-(length:--text-meta)");
      expect(node).not.toHaveClass("text-[13px]");
    }
  });
});

/** The bar over a page that changes, as a list's does, and a field elsewhere on the page. */
function Paged({ from, pageCount }: { from: number; pageCount: number }) {
  const [page, setPage] = useState(from);
  const [asked, setAsked] = useState<number | null>(null);
  return (
    <>
      <Sample page={page} pageCount={pageCount} onPageChange={setPage} />
      <Sample page={page} pageCount={pageCount} onPageChange={setAsked} />
      <button
        type="button"
        onClick={() => {
          if (asked !== null) setPage(asked);
        }}
      >
        arrive
      </button>
      <input aria-label="elsewhere" />
    </>
  );
}

describe("PaginationControls: focus after a page change", () => {
  /** The first bar answers at once; the second only when 「arrive」 is pressed. */
  function bars(from: number, pageCount: number) {
    render(<Paged from={from} pageCount={pageCount} />);
    const [atOnce, later] = screen.getAllByRole("navigation", { name: "分頁" });
    if (atOnce === undefined || later === undefined) throw new Error("two bars expected");
    return { atOnce: within(atOnce), later: within(later) };
  }

  it("moves from next to the current page when the last page disables next", async () => {
    const user = userEvent.setup();
    const { atOnce } = bars(1, 2);
    atOnce.getByRole("button", { name: "下一頁" }).focus();
    await user.keyboard("{Enter}");

    expect(atOnce.getByRole("button", { name: "下一頁" })).toBeDisabled();
    expect(atOnce.getByRole("button", { name: "2" })).toHaveFocus();
  });

  it("moves from previous to the current page when the first page disables previous", async () => {
    const user = userEvent.setup();
    const { atOnce } = bars(2, 2);
    atOnce.getByRole("button", { name: "上一頁" }).focus();
    await user.keyboard("{Enter}");

    expect(atOnce.getByRole("button", { name: "上一頁" })).toBeDisabled();
    expect(atOnce.getByRole("button", { name: "1" })).toHaveFocus();
  });

  it("stays on the pressed button while it still leads somewhere", async () => {
    const user = userEvent.setup();
    const { atOnce } = bars(1, 3);
    const next = atOnce.getByRole("button", { name: "下一頁" });
    next.focus();
    await user.keyboard("{Enter}");

    expect(atOnce.getByRole("button", { name: "2" })).toHaveAttribute("aria-current", "page");
    expect(next).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(atOnce.getByRole("button", { name: "3" })).toHaveFocus();
  });

  it("does not take the focus back from where the user went meanwhile", async () => {
    const user = userEvent.setup();
    const { later } = bars(1, 2);
    await user.click(later.getByRole("button", { name: "下一頁" }));
    await user.click(screen.getByRole("button", { name: "arrive" }));

    expect(later.getByRole("button", { name: "下一頁" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "arrive" })).toHaveFocus();
  });
});

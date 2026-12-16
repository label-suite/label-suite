/** 未開放的分頁不冒充空狀態 (spec task-detail 「尚未開放的分頁只顯示一句暫時說明」). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TabNotAvailable } from "./tab-not-available";

describe("TabNotAvailable", () => {
  it("is one card with one sentence, no button, table or retry", () => {
    const { container } = render(<TabNotAvailable />);

    expect(screen.getByText("這個分頁尚未開放，其他分頁可以照常使用。")).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(screen.queryAllByRole("table")).toEqual([]);
    expect(screen.queryAllByRole("img")).toEqual([]);
    expect(container.querySelectorAll("[data-slot='card']")).toHaveLength(1);
    expect(container.textContent).toBe("這個分頁尚未開放，其他分頁可以照常使用。");
  });
});

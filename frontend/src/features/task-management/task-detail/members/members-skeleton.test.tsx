/**
 * Member management's skeleton (spec task-members 「成員管理的載入中、載入失敗
 * 與沒有未儲存變更」): three card shapes, one 「載入中」 status, no member data.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MembersSkeleton } from "./members-skeleton";

describe("MembersSkeleton", () => {
  it("draws three busy cards with one 載入中 and nothing else to read", () => {
    const { container } = render(<MembersSkeleton />);

    expect(screen.getByRole("status")).toHaveTextContent("載入中");
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-slot="card"]')).toHaveLength(3);
    expect(container.textContent).toBe("載入中");
  });
});

/** The card-high loading bars shared by the two audit drawers (design D-2). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AuditLogLoading } from "./audit-log-loading";

describe("AuditLogLoading", () => {
  it("is busy and announces 載入中 to assistive technology", () => {
    const { container } = render(<AuditLogLoading count={3} />);

    expect(screen.getByRole("status")).toHaveTextContent("載入中");
    expect(screen.getByRole("status")).toHaveClass("sr-only");
    expect(container.firstElementChild).toHaveAttribute("aria-busy", "true");
  });

  it.each([1, 3])("draws %i bars", (count) => {
    const { container } = render(<AuditLogLoading count={count} />);

    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(count);
  });
});

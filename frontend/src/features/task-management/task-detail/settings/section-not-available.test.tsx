/** The three sections #766 will fill (ui-design W1; spec task-settings 「尚未開放的三個區塊只有標題列與暫時說明」). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SectionNotAvailable } from "./section-not-available";

describe("SectionNotAvailable", () => {
  it("says the one sentence, with no field or table", () => {
    const { container } = render(<SectionNotAvailable />);

    expect(screen.getByText("這個區塊尚未開放，其他區塊可以照常使用。")).toBeInTheDocument();
    expect(container.querySelector("input, textarea, select, table, button")).toBeNull();
  });
});

/** The sample pool (spec task-overview 「樣本池分配在沒有資料時只畫空的軌道」). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SamplePoolSplit } from "./sample-pool-split";

describe("SamplePoolSplit", () => {
  it("草稿任務的樣本池只顯示總筆數: 總筆數 —, an empty named bar and no legend", () => {
    render(<SamplePoolSplit summaryKey="overview.samplePool.totalUnknown" />);

    expect(screen.getByText("樣本池分配")).toBeInTheDocument();
    expect(screen.getByTestId("overview-split-summary")).toHaveTextContent(/^總筆數 —$/);
    const bar = screen.getByRole("img", { name: "資料分配比例" });
    expect(bar.childElementCount).toBe(0);
    expect(screen.queryByText(/已用試標|可進正式|正式 \d/)).toBeNull();
  });
});

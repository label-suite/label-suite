/** The row that names a cycle (spec task-overview 「回合表有兩輪以上時標出輪次」; ui-design §回合表的分隔列). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CycleSeparatorRow, type CycleSeparatorRowProps } from "./cycle-separator-row";
import { cycleData, sentBackCycle } from "./overview-fixtures.test-helper";

function renderRow(props: Partial<CycleSeparatorRowProps> = {}) {
  render(
    <table>
      <tbody>
        <CycleSeparatorRow cycle={cycleData()} running columns={7} {...props} />
      </tbody>
    </table>,
  );
  return screen.getByRole("rowheader");
}

describe("CycleSeparatorRow", () => {
  it.each([
    ["the current one, still in trial", { running: true }, "第 1 輪試標（進行中）"],
    ["the current one, after its trials", { running: false }, "第 1 輪試標"],
    [
      "a completed one",
      { running: false, cycle: cycleData({ closeReason: "completed" }) },
      "第 1 輪試標",
    ],
    [
      "one sent back with a reason",
      { cycle: sentBackCycle("標記說明要重寫") },
      "第 1 輪試標（已退回：標記說明要重寫）",
    ],
    ["one sent back without a reason", { cycle: sentBackCycle("") }, "第 1 輪試標（已退回）"],
  ])("names %s", (_name, props, text) => {
    expect(renderRow(props).textContent).toBe(text);
  });

  it("heads its row group across the whole table", () => {
    const header = renderRow();

    expect(header).toHaveAttribute("scope", "rowgroup");
    expect(header).toHaveAttribute("colspan", "7");
    expect(screen.getByTestId("trial-cycle-separator")).toContainElement(header);
  });

  it.each(["<img src=x onerror=alert(1)>", "{{n}} $t(title) $& &amp;"])(
    "退回原因當成純文字: %s",
    (reason) => {
      const header = renderRow({ cycle: sentBackCycle(reason) });

      expect(header.textContent).toBe(`第 1 輪試標（已退回：${reason}）`);
      expect(header.querySelector("img")).toBeNull();
    },
  );

  it("很長的退回原因: the whole text, free to wrap inside the visible width", () => {
    const reason = `https://example.com/${"a".repeat(480)}`;
    const header = renderRow({ cycle: sentBackCycle(reason) });

    expect(header).toHaveTextContent(reason);
    expect(header).toHaveClass("whitespace-normal");
    expect(header.firstElementChild).toHaveClass("sticky", "left-0", "wrap-anywhere");
    // Padding on its sides would push the text out of the box at the end of the scroll.
    expect(header).toHaveClass("px-0");
  });
});

/**
 * The question before a tab with something unsaved is closed, with the words of
 * who asks it (annotation-review-unit ui-design §頁籤). What an annotator is
 * asked is tested on the page.
 */
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { UnsavedDialog } from "./unsaved-dialog";

it("asks in the words it is given and calls each item by its own name, five at most", () => {
  const items = ["甲", "乙", "丙", "丁", "戊", "己"].map((name) => ({
    itemId: name,
    position: null,
    name,
  }));
  render(
    <UnsavedDialog
      items={items}
      words={{ title: "要放棄嗎？", describe: (n, list) => `${n} 個：${list}` }}
      onKeep={vi.fn()}
      onDiscard={vi.fn()}
    />,
  );

  const dialog = screen.getByRole("alertdialog", { name: "要放棄嗎？" });
  expect(dialog).toHaveAccessibleDescription("6 個：甲、乙、丙、丁、戊 等");
});

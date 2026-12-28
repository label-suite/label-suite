/**
 * The guidelines at the right and in the phone's drawer (spec 04-02 §右欄, §工作區的
 * 外殼 第 4–7 條; annotation-workspace-open ui-design §右欄與手機抽屜).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { GuidelineColumn } from "./guideline-column";
import { GuidelineDrawer } from "./guideline-drawer";
import type { GuidelineContents } from "./task-guide";

const GUIDE: GuidelineContents = {
  taskName: "CANARY-任務甲",
  instructions: "先讀完整則評論。\n<b>再</b>判斷 https://example.com",
  files: [],
};

function Drawer({ guide = GUIDE }: { guide?: GuidelineContents | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <GuidelineDrawer
        guide={guide}
        open={open}
        onToggle={() => {
          setOpen(!open);
        }}
      />
      <button type="button">下一筆</button>
    </>
  );
}

describe("右欄", () => {
  it("[04-02-S46] 任務名稱在右欄: the task's own name under 「任務說明」", () => {
    render(<GuidelineColumn open guide={GUIDE} />);

    const column = screen.getByRole("complementary", { name: "說明與檔案" });
    expect(within(column).getByRole("heading", { level: 2 })).toHaveTextContent("說明與檔案");
    expect(within(column).getByRole("heading", { level: 3, name: "任務說明" })).toBeVisible();
    expect(within(column).getByTestId("ws-task-name").textContent).toBe("CANARY-任務甲");
  });

  it("shows the instructions as they were written, as text, with their line breaks", () => {
    render(<GuidelineColumn open guide={GUIDE} />);

    expect(screen.getByRole("heading", { level: 3, name: "操作指引" })).toBeVisible();
    const text = screen.getByTestId("ws-instructions-text");
    expect(text.textContent).toBe(GUIDE.instructions);
    expect(text).toHaveClass("whitespace-pre-wrap");
    expect(text.querySelector("b, a")).toBeNull();
  });

  it("沒有操作指引: only the task's name, no small title and no word about it", () => {
    render(<GuidelineColumn open guide={{ ...GUIDE, instructions: "" }} />);

    expect(screen.queryByText("操作指引")).toBeNull();
    expect(screen.getByRole("complementary").textContent).toBe("說明與檔案任務說明CANARY-任務甲");
  });

  it("沒有檔案: has neither a goal, nor a list of files, nor a history", () => {
    render(<GuidelineColumn open guide={GUIDE} />);

    expect(screen.queryByText(/任務目標|操作紀錄|沒有說明|沒有檔案|預覽/)).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("is not there at all once it is hidden", () => {
    render(<GuidelineColumn open={false} guide={GUIDE} />);

    expect(document.body.textContent).toBe("");
  });

  it("has a skeleton in the box, and no name, while the frame is read", () => {
    render(<GuidelineColumn open guide={null} />);

    expect(
      screen.getByTestId("ws-task-guide").querySelector("[data-slot=skeleton]"),
    ).not.toBeNull();
    expect(screen.queryByTestId("ws-task-name")).toBeNull();
  });

  it("speaks English around the task's own words", async () => {
    await changeInterfaceLanguage("en");
    render(<GuidelineColumn open guide={GUIDE} />);

    expect(screen.getByRole("complementary", { name: "Guidelines & Files" })).toHaveTextContent(
      /Task Guideline.*CANARY-任務甲.*Instructions/s,
    );
  });
});

describe("手機抽屜", () => {
  const handle = () => screen.getByRole("button", { name: "說明與檔案" });

  it("[04-02-S44] 手機抽屜不含操作紀錄: opened, it holds the task's name and the instructions", async () => {
    render(<Drawer />);
    await userEvent.click(handle());

    const drawer = screen.getByRole("region", { name: "說明與檔案" });
    expect(within(drawer).getByTestId("ws-task-name")).toHaveTextContent("CANARY-任務甲");
    expect(within(drawer).getByText("操作指引")).toBeVisible();
    expect(drawer).not.toHaveTextContent("操作紀錄");
    expect(within(drawer).getAllByRole("button")).toHaveLength(1);
  });

  it("starts closed and opens and closes by its handle, which keeps the focus", async () => {
    render(<Drawer />);
    expect(handle()).toHaveAttribute("aria-expanded", "false");

    await userEvent.click(handle());
    expect(handle()).toHaveAttribute("aria-expanded", "true");
    expect(handle()).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(handle()).toHaveAttribute("aria-expanded", "false");
    expect(handle()).toHaveFocus();
  });

  it("收合的抽屜 Tab 走不進去: what is inside is inert and hidden until it is open", async () => {
    render(<Drawer />);
    const inside = screen.getByTestId("ws-guideline-drawer-content");
    expect(inside).toHaveAttribute("inert");
    expect(inside).toHaveClass("invisible");
    expect(handle()).toHaveAttribute("aria-controls", inside.id);

    await userEvent.tab();
    expect(handle()).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "下一筆" })).toHaveFocus();

    await userEvent.click(handle());
    expect(inside).not.toHaveAttribute("inert");
    expect(inside).not.toHaveClass("invisible");
  });

  it("is not a dialog: no mask, no trap, and what is behind it can be pressed", async () => {
    render(<Drawer />);
    await userEvent.click(handle());

    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "下一筆" }));
    expect(handle()).toHaveAttribute("aria-expanded", "true");
  });
});

/**
 * The shared task header (spec task-detail 「共用任務標頭」, 「找不到任務時標頭
 * 不顯示任務名稱」, 「任務詳情的載入中顯示骨架」; ui-design §畫面狀態).
 */
import { act, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { TASK_NAME } from "./task-detail-fixtures.test-helper";
import { TaskDetailHeader } from "./task-detail-header";
import { renderInRouter } from "./task-detail-render.test-helper";

function header(): HTMLElement {
  return screen.getByRole("banner", { hidden: true });
}

describe("TaskDetailHeader", () => {
  it.each([
    ["dry_run_in_progress", "試標階段 · 第 2 回合"],
    ["waiting_iaa_confirmation", "試標階段 · 第 2 回合"],
    ["draft", "草稿"],
    ["official_run_in_progress", "正式標記中"],
    ["completed", "已完成"],
  ] as const)("標頭的階段與概覽同源: %s after an R2 reads %s", (status, text) => {
    renderInRouter(
      <TaskDetailHeader state={{ kind: "ready", name: TASK_NAME, status, currentRoundNo: 2 }} />,
    );

    const stage = screen.getByText(text);
    expect(stage).toHaveTextContent(new RegExp(`^${text}$`));
    expect(stage.closest("[data-slot='badge']")).toBeNull();
    expect(header().textContent.includes("第 2 回合")).toBe(text.includes("第 2 回合"));
  });

  it("標頭顯示任務名稱與階段: the name as the only h1, the stage as plain text beside it", () => {
    renderInRouter(
      <TaskDetailHeader
        state={{
          kind: "ready",
          name: TASK_NAME,
          status: "dry_run_in_progress",
          currentRoundNo: null,
        }}
      />,
    );

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent(TASK_NAME);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const stage = screen.getByText("試標階段");
    expect(stage.closest("[data-slot='badge']")).toBeNull();
    expect(heading.compareDocumentPosition(stage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("[03-03-S12] 麵包屑顯示任務名稱: 任務管理 / name, the last part is plain text with the same name as the h1", () => {
    renderInRouter(
      <TaskDetailHeader
        state={{ kind: "ready", name: TASK_NAME, status: "draft", currentRoundNo: null }}
      />,
    );

    const nav = screen.getByRole("navigation", { name: "頁面路徑" });
    expect(within(nav).getByRole("link", { name: "任務管理" })).toHaveAttribute(
      "href",
      "/task-management/task-list",
    );
    const current = within(nav).getByText(TASK_NAME);
    expect(current).toHaveAttribute("aria-current", "page");
    expect(current.closest("a")).toBeNull();
    expect(within(nav).getByText("/")).toHaveAttribute("aria-hidden", "true");
    const heading = screen.getByRole("heading", { level: 1 });
    expect(current).toHaveTextContent(heading.textContent);
    expect(heading.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("[03-03-S334] 長名稱: the breadcrumb text and hover title are the full name", () => {
    const longName = "很長的任務名稱".repeat(30);
    renderInRouter(
      <TaskDetailHeader
        state={{ kind: "ready", name: longName, status: "draft", currentRoundNo: null }}
      />,
    );

    const nav = screen.getByRole("navigation", { name: "頁面路徑" });
    const current = within(nav).getByText(longName);
    expect(current).toHaveAttribute("title", longName);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(longName);
  });

  it("[03-03-S350] 切換語言時任務名稱不變: only 任務管理 and the nav label follow the language", async () => {
    renderInRouter(
      <TaskDetailHeader
        state={{ kind: "ready", name: TASK_NAME, status: "draft", currentRoundNo: null }}
      />,
    );
    expect(
      within(screen.getByRole("navigation", { name: "頁面路徑" })).getByText(TASK_NAME),
    ).toBeInTheDocument();

    await act(async () => {
      await i18n.changeLanguage("en");
    });

    const nav = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(nav).getByRole("link", { name: "Task Management" })).toBeInTheDocument();
    expect(within(nav).getByText(TASK_NAME)).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(TASK_NAME);
  });

  it("標頭不放主要操作: no button anywhere in the header", () => {
    renderInRouter(
      <TaskDetailHeader
        state={{ kind: "ready", name: TASK_NAME, status: "draft", currentRoundNo: null }}
      />,
    );

    expect(within(header()).queryAllByRole("button")).toEqual([]);
  });

  it("[03-03-S349] shows two skeleton bars and only 任務管理 while the first read is out", () => {
    renderInRouter(<TaskDetailHeader state={{ kind: "loading" }} />);

    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(header().querySelectorAll("[data-slot='skeleton']")).toHaveLength(2);
    const nav = screen.getByRole("navigation", { name: "頁面路徑" });
    expect(within(nav).getByRole("link", { name: "任務管理" })).toBeInTheDocument();
    expect(within(nav).queryByText("/")).toBeNull();
  });

  it("[03-03-S349] 任務不存在時標頭不顯示名稱: 任務詳情 as the h1, no stage and only 任務管理", () => {
    renderInRouter(<TaskDetailHeader state={{ kind: "fallback" }} />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("任務詳情");
    const nav = screen.getByRole("navigation", { name: "頁面路徑" });
    expect(within(nav).getAllByRole("listitem")).toHaveLength(1);
    expect(within(nav).queryByText("/")).toBeNull();
    for (const stage of ["草稿", "試標階段", "正式標記中", "已完成"]) {
      expect(screen.queryByText(stage)).toBeNull();
    }
  });
});

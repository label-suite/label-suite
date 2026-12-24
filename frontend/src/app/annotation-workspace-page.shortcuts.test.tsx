/**
 * The shortcut overview on the annotation workspace (annotation-workspace-open
 * 7.6; spec 07-01 §快捷鍵總覽; ui-design S5): one more group, with what the
 * page can do now and nothing else.
 */
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import {
  workspaceBackend,
  workspaceUrl,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import { currentQuery, openAt } from "./annotation-list-page.test-helper";

beforeEach(async () => {
  server.use(...workspaceBackend(3).handlers);
  openAt(workspaceUrl(1));
  await screen.findByText("CANARY-題目 1");
});

/** The titles of the groups, and the rows of the one named `name`. */
async function overview(title: string, name: string) {
  const dialog = await screen.findByRole("dialog", { name: title });
  const group = within(dialog).getByRole("heading", { level: 3, name }).closest("section");
  if (group === null) throw new Error("a group is a section");
  return {
    groups: within(dialog)
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent),
    rows: within(group)
      .getAllByRole("term")
      .map((term) => [
        term.textContent,
        [...(term.nextElementSibling?.querySelectorAll("kbd") ?? [])]
          .map((key) => key.textContent)
          .join("+"),
      ]),
  };
}

describe("標記工作區的快捷鍵總覽", () => {
  it("[07-01-S50] 快捷鍵總覽不合併動作: every action has a row of its own", async () => {
    await userEvent.keyboard("?");
    const shown = await overview("目前頁面可用快捷鍵", "工作區");

    expect(shown.groups).toEqual(["全域", "頁籤", "工作區"]);
    expect(shown.rows).toEqual([
      ["上一筆", "Alt+←"],
      ["下一筆", "Alt+→"],
      ["儲存草稿", "Ctrl/Cmd+S"],
      ["送出標記", "Ctrl/Cmd+Enter"],
    ]);
  });

  it("speaks English, too", async () => {
    await act(() => changeInterfaceLanguage("en"));
    await userEvent.keyboard("?");
    const heading = await screen.findByRole("heading", { name: "Annotation workspace" });
    const group = heading.closest("section");

    expect(group).toHaveTextContent("Previous sample");
    expect(group).toHaveTextContent("Next sample");
    expect(group).toHaveTextContent("Save draft");
    expect(group).toHaveTextContent("Submit");
  });

  it("does not move to another item while it is open, and does once it is closed", async () => {
    const at = currentQuery().get("sample_id");
    await userEvent.keyboard("?");
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(currentQuery().get("sample_id")).toBe(at);

    await userEvent.keyboard("{Escape}");
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(await screen.findByText("CANARY-題目 2")).toBeVisible();
  });
});

/**
 * The delete confirmation and what each answer shows (task-list ui-design
 * §元件樹 DeleteTaskDialog, §`deleteTask` 的回應分類, §刪除確認視窗; D19, D20,
 * D29). MSW only drives the screen; whether a person may archive a task is
 * verified by the backend integration tests.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";

import type { TaskListItem } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import { LIST_PATH, renderTaskList } from "./render-task-list.test-helper";
import {
  accessHandler,
  catalogHandler,
  deleteHandler,
  deleted,
  listHandler,
  pageBody,
  taskErrorResponse,
  taskItem,
  viewDenied,
} from "./task-list-fixtures.test-helper";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

/** A promise a handler can wait on, and the way to let it through. */
function gate() {
  let open: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

/** Serves `tasks` until `archive` removes one, then the rest. */
function serveTasks(tasks: TaskListItem[]) {
  let rows = [...tasks];
  const list = listHandler(() => HttpResponse.json(pageBody({ items: rows })));
  server.use(catalogHandler(), accessHandler(true), list);
  return {
    list,
    archive: (id: string) => {
      rows = rows.filter((task) => task.id !== id);
    },
  };
}

function rowOf(name: string): HTMLElement {
  const row = screen.getByRole("link", { name }).closest("tr");
  if (row === null) throw new Error(`no row for ${name}`);
  return row;
}

/** Opens the confirmation for `name` and returns the row's 刪除. */
async function openDialog(user: ReturnType<typeof userEvent.setup>, name: string) {
  const button = within(rowOf(name)).getByRole("button", { name: "刪除" });
  await user.click(button);
  return { button, dialog: await screen.findByRole("alertdialog") };
}

const DRAFT_NAME = "情緒分類 2026 秋";

describe("刪除確認視窗", () => {
  it("[03-01-S56] 刪除要先確認: the confirmation names the task and nothing is sent yet", async () => {
    const user = userEvent.setup();
    const remove = deleteHandler(() => deleted());
    serveTasks([taskItem({ name: DRAFT_NAME })]);
    server.use(remove);
    renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });

    const { dialog } = await openDialog(user, DRAFT_NAME);

    expect(within(dialog).getByText(new RegExp(DRAFT_NAME))).toBeVisible();
    expect(remove.count()).toBe(0);
    expect(within(dialog).getByRole("button", { name: "取消" })).toHaveFocus();
  });

  it("[03-01-S44] 確認視窗不承諾可以復原: the exact body, no promise to restore", async () => {
    const user = userEvent.setup();
    serveTasks([taskItem({ name: DRAFT_NAME })]);
    renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });

    const { dialog } = await openDialog(user, DRAFT_NAME);

    expect(within(dialog).getByRole("heading", { name: "確認刪除任務" })).toBeVisible();
    expect(
      within(dialog).getByText(`將「${DRAFT_NAME}」移到封存？移到封存後不會再出現在任務列表。`),
    ).toBeVisible();
    expect(dialog.textContent).not.toMatch(/復原/);
  });

  it("[03-01-S57] 按 Esc 關閉確認視窗: closed, nothing sent, focus back on 刪除", async () => {
    const user = userEvent.setup();
    const remove = deleteHandler(() => deleted());
    serveTasks([taskItem({ name: DRAFT_NAME })]);
    server.use(remove);
    renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });
    const { button } = await openDialog(user, DRAFT_NAME);

    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(remove.count()).toBe(0);
    expect(button).toHaveFocus();
  });

  it("[03-01-S58] 點視窗外不關閉確認視窗", async () => {
    const user = userEvent.setup();
    serveTasks([taskItem({ name: DRAFT_NAME })]);
    renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });
    await openDialog(user, DRAFT_NAME);

    const overlay = document.querySelector("[data-slot='dialog-overlay']");
    if (!(overlay instanceof HTMLElement)) throw new Error("no overlay");
    await user.click(overlay);

    expect(screen.getByRole("alertdialog")).toBeVisible();
  });

  it("[03-01-S59] 在確認視窗取消刪除: closed and the task still listed", async () => {
    const user = userEvent.setup();
    const remove = deleteHandler(() => deleted());
    serveTasks([taskItem({ name: DRAFT_NAME })]);
    server.use(remove);
    renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });
    const { dialog } = await openDialog(user, DRAFT_NAME);

    await user.click(within(dialog).getByRole("button", { name: "取消" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("link", { name: DRAFT_NAME })).toBeVisible();
    expect(remove.count()).toBe(0);
  });

  it("[03-01-S80] 取消不送請求: with the dialog open, 取消 sends no DELETE and the task stays listed", async () => {
    const user = userEvent.setup();
    const remove = deleteHandler(() => deleted());
    serveTasks([taskItem({ name: DRAFT_NAME })]);
    server.use(remove);
    renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });
    const { dialog } = await openDialog(user, DRAFT_NAME);
    expect(dialog).toBeVisible();

    await user.click(within(dialog).getByRole("button", { name: "取消" }));

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(remove.count()).toBe(0);
    expect(screen.getByRole("link", { name: DRAFT_NAME })).toBeVisible();
  });
});

describe("刪除的結果", () => {
  it("[03-01-S55] 刪除草稿任務: loading while sending, then closed, gone and 「任務已移至封存」", async () => {
    const user = userEvent.setup();
    const task = taskItem({ name: DRAFT_NAME });
    const sent = gate();
    const served = serveTasks([task, taskItem({ name: "另一個任務" })]);
    const remove = deleteHandler(async (taskId) => {
      await sent.wait;
      served.archive(taskId);
      return deleted();
    });
    server.use(remove);
    const view = renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });
    const { dialog } = await openDialog(user, DRAFT_NAME);

    const confirm = within(dialog).getByRole("button", { name: "刪除" });
    await user.click(confirm);
    await user.click(confirm);

    expect(confirm).toHaveAttribute("aria-busy", "true");
    expect(within(dialog).getByRole("button", { name: "取消" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog")).toBeVisible();
    await act(async () => {
      sent.open();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: DRAFT_NAME })).toBeNull();
    });
    expect(remove.count()).toBe(1);
    expect(view.notices).toEqual([
      { variant: "success", message: "任務已移至封存", placement: "bottom-end" },
    ]);
  });

  it("returns focus to 新增任務 after a delete (ui-design §響應式與 a11y 焦點)", async () => {
    const user = userEvent.setup();
    const served = serveTasks([taskItem({ name: DRAFT_NAME }), taskItem({ name: "另一個任務" })]);
    server.use(
      deleteHandler((taskId) => {
        served.archive(taskId);
        return deleted();
      }),
    );
    renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });
    const { dialog } = await openDialog(user, DRAFT_NAME);

    await user.click(within(dialog).getByRole("button", { name: "刪除" }));

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "新增任務" })).toHaveFocus();
    });
  });

  it("returns focus to the first remaining row after a delete when New Task is not shown", async () => {
    const user = userEvent.setup();
    const rows = [taskItem({ name: DRAFT_NAME }), taskItem({ name: "另一個任務" })];
    let left = [...rows];
    server.use(
      catalogHandler(),
      accessHandler(false),
      listHandler(() => HttpResponse.json(pageBody({ items: left }))),
      deleteHandler((taskId) => {
        left = left.filter((task) => task.id !== taskId);
        return deleted();
      }),
    );
    renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });
    const { dialog } = await openDialog(user, DRAFT_NAME);

    await user.click(within(dialog).getByRole("button", { name: "刪除" }));

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "另一個任務" })).toHaveFocus();
    });
  });

  it("deleting on page two without New Task holds focus on the table, then moves it to page one's first row", async () => {
    const user = userEvent.setup();
    const target = taskItem({ name: "第二頁要刪的草稿" });
    const firstPage = Array.from({ length: 20 }, (_, index) =>
      taskItem({ name: `第一頁任務 ${String(index + 1)}` }),
    );
    let archived = false;
    const pageOne = gate();
    server.use(
      catalogHandler(),
      accessHandler(false),
      listHandler(async (request) => {
        const offset = new URL(request.url).searchParams.get("offset");
        if (offset === "20") {
          return HttpResponse.json(
            pageBody({ items: archived ? [] : [target], total: archived ? 20 : 21, offset: 20 }),
          );
        }
        if (archived) await pageOne.wait;
        return HttpResponse.json(pageBody({ items: firstPage, total: archived ? 20 : 21 }));
      }),
      deleteHandler(() => {
        archived = true;
        return deleted();
      }),
    );
    renderTaskList({ url: `${LIST_PATH}?page=2` });
    await screen.findByRole("link", { name: target.name });
    const { dialog } = await openDialog(user, target.name);

    await user.click(within(dialog).getByRole("button", { name: "刪除" }));

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    // Page one is still on its way: focus waits on the table, never on a row about to go.
    expect(screen.getByRole("region", { name: "任務列表" })).toHaveFocus();
    await act(async () => {
      pageOne.open();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "第一頁任務 1" })).toHaveFocus();
    });
  });

  it("[03-01-S62] 系統管理員可以刪除草稿任務 (the screen half): the list goes back to the first page", async () => {
    const user = userEvent.setup();
    const target = taskItem({ name: "第二頁的草稿" });
    let archived = false;
    const list = listHandler((request) => {
      const offset = new URL(request.url).searchParams.get("offset");
      const rest = Array.from({ length: 20 }, (_, index) =>
        taskItem({ name: `第一頁 ${String(index + 1)}` }),
      );
      if (offset === "20") {
        return HttpResponse.json(
          pageBody({ items: archived ? [] : [target], total: archived ? 20 : 21, offset: 20 }),
        );
      }
      return HttpResponse.json(pageBody({ items: rest, total: archived ? 20 : 21 }));
    });
    server.use(
      catalogHandler(),
      accessHandler(true),
      list,
      deleteHandler(() => {
        archived = true;
        return deleted();
      }),
    );
    const view = renderTaskList({ url: `${LIST_PATH}?page=2` });
    await screen.findByRole("link", { name: "第二頁的草稿" });
    const { dialog } = await openDialog(user, "第二頁的草稿");

    await user.click(within(dialog).getByRole("button", { name: "刪除" }));

    await screen.findByRole("link", { name: "第一頁 1" });
    expect(view.location()).toBe(LIST_PATH);
  });

  it("[03-01-S43] 刪除送出之後失敗: closed, the task still listed, the error stays and the list is not read again", async () => {
    const user = userEvent.setup();
    const served = serveTasks([taskItem({ name: DRAFT_NAME })]);
    server.use(deleteHandler(() => taskErrorResponse("INTERNAL_ERROR", 500)));
    const view = renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });
    const reads = served.list.count();
    const { dialog } = await openDialog(user, DRAFT_NAME);

    await user.click(within(dialog).getByRole("button", { name: "刪除" }));

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(screen.getByRole("link", { name: DRAFT_NAME })).toBeVisible();
    expect(view.notices).toEqual([
      {
        variant: "error",
        message: "刪除未完成，任務仍在列表上，請重試",
        placement: "bottom-end",
      },
    ]);
    expect(screen.getByText("刪除未完成，任務仍在列表上，請重試")).toBeVisible();
    expect(served.list.count()).toBe(reads);
    expect(screen.queryByText("尚無任務")).not.toBeInTheDocument();
  });

  it("[03-01-S81] the English notice after a 500: the sentence shows, the task stays and the list is not read again", async () => {
    await changeInterfaceLanguage("en");
    const user = userEvent.setup();
    const served = serveTasks([taskItem({ name: DRAFT_NAME })]);
    server.use(deleteHandler(() => taskErrorResponse("INTERNAL_ERROR", 500)));
    const view = renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });
    const reads = served.list.count();

    await user.click(within(rowOf(DRAFT_NAME)).getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(view.notices).toEqual([
        {
          variant: "error",
          message: "The task wasn't deleted and is still in the list. Try again.",
          placement: "bottom-end",
        },
      ]);
    });
    expect(screen.getByRole("link", { name: DRAFT_NAME })).toBeVisible();
    expect(served.list.count()).toBe(reads);
    expect(screen.queryByText(/backend message/)).not.toBeInTheDocument();
  });

  it("[03-01-S76] 手動關掉錯誤通知: it goes at once and the task stays", async () => {
    const user = userEvent.setup();
    serveTasks([taskItem({ name: DRAFT_NAME })]);
    server.use(deleteHandler(() => HttpResponse.error()));
    renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });
    const { dialog } = await openDialog(user, DRAFT_NAME);
    await user.click(within(dialog).getByRole("button", { name: "刪除" }));
    await screen.findByText("刪除未完成，任務仍在列表上，請重試");

    await user.click(screen.getByRole("button", { name: "關閉通知" }));

    await waitFor(() => {
      expect(screen.queryByText("刪除未完成，任務仍在列表上，請重試")).toBeNull();
    });
    expect(screen.getByRole("link", { name: DRAFT_NAME })).toBeVisible();
  });

  it.each([
    ["[03-01-S61] 刪除前權限失效時先顯示無權限", "TASK_DELETE_FORBIDDEN", 403, "無權限刪除任務"],
    ["刪除遇到找不到時顯示無權限刪除", "NOT_FOUND", 404, "無權限刪除任務"],
    ["[03-01-S75] 不是草稿時刪除被擋下", "TASK_NOT_DRAFT", 409, "此任務狀態不允許刪除"],
  ] as const)(
    "%s: closed, 「%s」 → the page's sentence, and the list is read again",
    async (_title, code, status, sentence) => {
      const user = userEvent.setup();
      const served = serveTasks([taskItem({ name: DRAFT_NAME })]);
      server.use(deleteHandler(() => taskErrorResponse(code, status)));
      const view = renderTaskList();
      await screen.findByRole("link", { name: DRAFT_NAME });
      const reads = served.list.count();
      const { dialog } = await openDialog(user, DRAFT_NAME);

      await user.click(within(dialog).getByRole("button", { name: "刪除" }));

      await waitFor(() => {
        expect(screen.queryByRole("alertdialog")).toBeNull();
      });
      expect(view.notices).toEqual([
        { variant: "error", message: sentence, placement: "bottom-end" },
      ]);
      await waitFor(() => {
        expect(served.list.count()).toBe(reads + 1);
      });
      expect(screen.queryByText(/backend message/)).not.toBeInTheDocument();
    },
  );

  it("英文介面的刪除通知: the English sentences, never the backend's message (frontend-i18n 任務列表的刪除通知不顯示後端訊息)", async () => {
    await changeInterfaceLanguage("en");
    const user = userEvent.setup();
    serveTasks([taskItem({ name: DRAFT_NAME })]);
    server.use(deleteHandler(() => taskErrorResponse("TASK_NOT_DRAFT", 409)));
    const view = renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });

    await user.click(within(rowOf(DRAFT_NAME)).getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByRole("heading", { name: "Delete Task" })).toBeVisible();
    expect(
      within(dialog).getByText(
        `Move "${DRAFT_NAME}" to archive? It will no longer appear in the task list.`,
      ),
    ).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(view.notices.map((notice) => notice.message)).toEqual([
        "This task can't be deleted in its current status",
      ]);
    });
    expect(screen.queryByText(/backend message/)).not.toBeInTheDocument();
  });

  it("a refusal of the viewing cell closes the dialog, shows no notice and hands the page to the recheck", async () => {
    const user = userEvent.setup();
    let denied = false;
    const list = listHandler(() =>
      denied
        ? viewDenied()
        : HttpResponse.json(pageBody({ items: [taskItem({ name: DRAFT_NAME })] })),
    );
    server.use(
      catalogHandler(),
      accessHandler(true),
      list,
      deleteHandler(() => {
        denied = true;
        return viewDenied();
      }),
    );
    const view = renderTaskList();
    await screen.findByRole("link", { name: DRAFT_NAME });
    const { dialog } = await openDialog(user, DRAFT_NAME);

    await user.click(within(dialog).getByRole("button", { name: "刪除" }));

    expect(await screen.findByText("access denied")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(view.notices).toEqual([]);
    expect(screen.queryByText(DRAFT_NAME)).toBeNull();
  });
});

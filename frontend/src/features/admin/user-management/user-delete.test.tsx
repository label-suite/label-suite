/**
 * Deleting a deactivated account on the user management page (spec 06-01
 * §刪除帳號; account-deletion ui-design §互動與表單, §提示文字, §文案 DL-*;
 * design D10). The fake backend below keeps a list and answers the status
 * filter, so the screen can be read after each delete. MSW only drives the
 * screen; who may delete is proven by the backend's integration tests. Every
 * error message is a test-only string, so a toast showing it word for word
 * proves the code was not re-translated (A8).
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse, type HttpHandler } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { getListAccountChangesQueryKey } from "@/api/generated/label-suite";
import type { ManagedUserData } from "@/api/generated/label-suite.schemas";
import { i18n } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import {
  ADMIN_ROW,
  DISABLED_ROW,
  INVITEE_ROW,
  MEMBER_ROW,
  SEEDER_ROW,
  USERS_URL,
  USER_STATUS_URL,
  USER_URL,
  accountChangesBody,
  userErrorBody,
  userErrorResponse,
  userPageBody,
} from "@/test/user-fixtures";

import { emptyClear } from "./clear-buttons.test-helper";
import { renderUserManagement } from "./render-user-management.test-helper";

/** The fake backend's accounts, newest first. */
let accounts: ManagedUserData[] = [];
/** Every DELETE path received, and how many list reads were made. */
let deletes: string[] = [];
let listReads = 0;

/** listUsers as the backend answers it: no deleted account unless asked for. */
function listHandler(): HttpHandler {
  return http.get(USERS_URL, ({ request }) => {
    listReads += 1;
    const status = new URL(request.url).searchParams.get("status");
    const rows = accounts.filter((account) =>
      status === null ? account.status !== "deleted" : account.status === status,
    );
    return HttpResponse.json(userPageBody(rows));
  });
}

/** A delete that succeeds for a deactivated or already deleted account. */
function deleteHandler(): HttpHandler {
  return http.delete(USER_URL, ({ params }) => {
    accounts = accounts.map((account) =>
      account.id === params.userId
        ? { ...account, status: "deleted", name: null, email: null, deletedCode: "7KQ2MX" }
        : account,
    );
    return new HttpResponse(null, { status: 204 });
  });
}

beforeEach(() => {
  accounts = [INVITEE_ROW, DISABLED_ROW, MEMBER_ROW, ADMIN_ROW, SEEDER_ROW];
  deletes = [];
  listReads = 0;
  server.events.removeAllListeners();
  server.events.on("request:start", ({ request }) => {
    if (request.method === "DELETE") deletes.push(new URL(request.url).pathname);
  });
  server.use(listHandler(), deleteHandler());
});

/** The row of `name`, found by text: while a modal is open the table is aria-hidden. */
function rowOf(name: string): HTMLElement {
  const row = screen.getByText(name, { selector: "td" }).closest("tr");
  if (row === null) throw new Error(`no row for ${name}`);
  return row;
}

/** The toast whose title is `title`. */
async function toastWith(title: string): Promise<HTMLElement> {
  const text = await screen.findByText(title);
  const toast = text.closest<HTMLElement>('[data-slot="toast"]');
  if (toast === null) throw new Error(`"${title}" is not in a toast`);
  return toast;
}

type User = ReturnType<typeof userEvent.setup>;

/** Opens the delete confirmation of `name`'s row. */
async function openDelete(user: User, name = "Jason Huang"): Promise<HTMLElement> {
  await screen.findByRole("cell", { name });
  await user.click(within(rowOf(name)).getByRole("button", { name: `刪除 ${name}` }));
  return screen.getByRole("alertdialog");
}

/** Confirms the open delete dialog. */
async function confirm(user: User, dialog: HTMLElement): Promise<void> {
  await user.click(within(dialog).getByRole("button", { name: "刪除" }));
}

describe("the 刪除 button on a row", () => {
  it("[06-01-S65] is only on a deactivated row, after 啟用, with no icon", async () => {
    renderUserManagement();
    await screen.findByRole("cell", { name: "Jason Huang" });

    const buttons = within(rowOf("Jason Huang")).getAllByRole("button");
    expect(
      buttons.map((button) =>
        button.textContent === "" ? button.getAttribute("aria-label") : button.textContent,
      ),
    ).toEqual(["編輯", "查看 Jason Huang 的異動紀錄", "啟用", "刪除"]);
    const remove = buttons[3];
    expect(remove).toHaveAccessibleName("刪除 Jason Huang");
    expect(remove).toHaveClass("text-error");
    expect(remove?.querySelector("svg")).toBeNull();
    for (const name of ["Alex Wang", "Iris Tsai", "Rachel Su", "Admin Chen"]) {
      expect(within(rowOf(name)).queryByRole("button", { name: /^刪除/ })).toBeNull();
    }
  });
});

describe("the delete confirmation", () => {
  it("shows DL-03 in the error colour, DL-04 as its description, and starts on 刪除", async () => {
    const user = userEvent.setup();
    renderUserManagement();
    const dialog = await openDelete(user);

    expect(dialog).toHaveAccessibleName("確定要刪除 Jason Huang 的帳號嗎？");
    expect(within(dialog).getByRole("heading")).toHaveClass("text-error");
    expect(dialog).toHaveAccessibleDescription(
      "刪除後無法復原：姓名與 Email 會被清除，對方再也無法登入。他留下的紀錄會保留。",
    );
    const remove = within(dialog).getByRole("button", { name: "刪除" });
    expect(remove).toHaveFocus();
    expect(remove.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(within(dialog).getByRole("button", { name: "取消" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "關閉" })).toBeInTheDocument();
  });

  it("keeps the shared dialog look at 400px, as the disable confirmation (#1185)", async () => {
    const user = userEvent.setup();
    renderUserManagement();

    const dialog = await openDelete(user);

    expect(dialog).toHaveAttribute("data-size", "sm");
    const header = dialog.querySelector('[data-slot="dialog-header"]');
    expect(header).toHaveClass("mb-(--space-md)");
    // The shared line above the actions, with no margin of its own.
    const footer = dialog.querySelector('[data-slot="dialog-footer"]');
    expect(footer).toHaveClass("mt-(--space-sm)", "border-t", "pt-(--space-lg)");
  });

  it("reads the same in the English interface", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    renderUserManagement();
    await screen.findByRole("cell", { name: "Jason Huang" });
    await user.click(
      within(rowOf("Jason Huang")).getByRole("button", { name: "Delete Jason Huang" }),
    );
    const dialog = screen.getByRole("alertdialog");

    expect(dialog).toHaveAccessibleName("Delete Jason Huang's account?");
    expect(dialog).toHaveAccessibleDescription(
      "This can't be undone. Their name and email are erased and they can no longer sign in. Records they left stay.",
    );
    expect(within(dialog).getByRole("button", { name: "Delete" })).toHaveFocus();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("[06-01-S67] sends nothing on 取消, keeps the account disabled and gives focus back to 刪除", async () => {
    const user = userEvent.setup();
    renderUserManagement();
    await screen.findByRole("cell", { name: "Jason Huang" });
    const trigger = within(rowOf("Jason Huang")).getByRole("button", { name: "刪除 Jason Huang" });
    const dialog = await openDelete(user);

    await user.click(within(dialog).getByRole("button", { name: "取消" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
    expect(within(rowOf("Jason Huang")).getByText("停用")).toBeInTheDocument();
    expect(deletes).toEqual([]);
  });

  it("does not close on a click on the mask, and closes on Esc", async () => {
    const user = userEvent.setup();
    renderUserManagement();
    await openDelete(user);

    const overlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');
    if (overlay !== null) await user.click(overlay);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(deletes).toEqual([]);
  });

  it("locks every way out and the row while sending, and sends once", async () => {
    const user = userEvent.setup();
    let answer: (response: Response) => void = () => undefined;
    server.use(
      http.delete(
        USER_URL,
        () =>
          new Promise<Response>((resolve) => {
            answer = resolve;
          }),
      ),
    );
    renderUserManagement();
    const dialog = await openDelete(user);
    const remove = within(dialog).getByRole("button", { name: "刪除" });

    await user.click(remove);
    await waitFor(() => {
      expect(remove).toHaveAttribute("aria-busy", "true");
    });
    await user.click(remove);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "取消" })).toBeDisabled();
    expect(
      within(rowOf("Jason Huang")).getByRole("button", { name: "編輯 Jason Huang", hidden: true }),
    ).toBeDisabled();
    expect(deletes).toHaveLength(1);

    answer(new HttpResponse(null, { status: 204 }));
    await toastWith("帳號已刪除");
  });
});

describe("a delete that goes through", () => {
  it("[06-01-S64] says 帳號已刪除, drops the row and puts focus on the 編輯 now in its place", async () => {
    const user = userEvent.setup();
    const view = renderUserManagement();
    const otherHistory = getListAccountChangesQueryKey(MEMBER_ROW.id, { limit: 100, offset: 0 });
    view.client.setQueryData(otherHistory, accountChangesBody([]));
    const dialog = await openDelete(user);

    await confirm(user, dialog);

    await toastWith("帳號已刪除");
    expect(view.notices.at(-1)).toEqual({ variant: "success", message: "帳號已刪除" });
    await waitFor(() => {
      expect(screen.queryByText("Jason Huang")).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "編輯 Alex Wang" })).toHaveFocus();
    });
    expect(deletes).toEqual([`/api/v1/users/${DISABLED_ROW.id}`]);
    expect(view.client.getQueryState(otherHistory)?.isInvalidated).toBe(true);
  });

  it("[06-01-S69] looks the same when another admin deleted the account first", async () => {
    const user = userEvent.setup();
    renderUserManagement();
    const dialog = await openDelete(user);
    accounts = accounts.map((account) =>
      account.id === DISABLED_ROW.id
        ? { ...account, status: "deleted", name: null, email: null, deletedCode: "7KQ2MX" }
        : account,
    );

    await confirm(user, dialog);

    await toastWith("帳號已刪除");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "編輯 Alex Wang" })).toHaveFocus();
    });
    expect(screen.queryByText("Jason Huang")).toBeNull();
  });

  it("puts focus on the new last row's 編輯 when the deleted row was the page's last", async () => {
    const user = userEvent.setup();
    accounts = [MEMBER_ROW, DISABLED_ROW];
    renderUserManagement();
    const dialog = await openDelete(user);

    await confirm(user, dialog);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "編輯 Alex Wang" })).toHaveFocus();
    });
  });

  it("puts focus on 清除篩選 when the disabled filter's only row was deleted", async () => {
    const user = userEvent.setup();
    renderUserManagement({ url: "/admin/user-management?status=inactive" });
    const dialog = await openDelete(user);

    await confirm(user, dialog);

    expect(await screen.findByText("找不到符合條件的使用者")).toBeInTheDocument();
    await waitFor(() => {
      expect(emptyClear()).toHaveFocus();
    });
  });

  it("puts focus on 重試 when the list cannot be read again", async () => {
    const user = userEvent.setup();
    renderUserManagement();
    const dialog = await openDelete(user);
    server.use(http.get(USERS_URL, () => userErrorResponse("INTERNAL_ERROR", 500)));

    await confirm(user, dialog);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "重試" })).toHaveFocus();
    });
  });
});

describe("a delete that is refused", () => {
  it("[06-01-S68] closes, shows only the backend's message, and puts focus on the row's new 停用", async () => {
    const user = userEvent.setup();
    server.use(
      http.delete(USER_URL, () => {
        accounts = accounts.map((account) =>
          account.id === DISABLED_ROW.id ? { ...account, status: "active" } : account,
        );
        return userErrorResponse("ACCOUNT_USER_NOT_DEACTIVATED", 409, "測試用：帳號未停用");
      }),
    );
    const view = renderUserManagement();
    const dialog = await openDelete(user);

    await confirm(user, dialog);

    await toastWith("測試用：帳號未停用");
    expect(view.notices.at(-1)).toEqual({ variant: "error", message: "測試用：帳號未停用" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "停用 Jason Huang" })).toHaveFocus();
    });
    expect(within(rowOf("Jason Huang")).queryByRole("button", { name: /^刪除/ })).toBeNull();
  });

  it.each<[string, () => Response, string | null]>([
    [
      "a 500",
      () =>
        HttpResponse.json(
          { ...userErrorBody("INTERNAL_ERROR", "x"), traceId: "9c1d7e2a" },
          { status: 500 },
        ),
      "9c1d7e2a",
    ],
    ["a network failure", () => HttpResponse.error(), null],
    [
      "ACCOUNT_SEEDER_PROTECTED",
      () =>
        HttpResponse.json(
          { ...userErrorBody("ACCOUNT_SEEDER_PROTECTED", "x"), traceId: "9c1d7e2a" },
          { status: 409 },
        ),
      "9c1d7e2a",
    ],
  ])(
    "keeps the dialog for %s with ER-13 and ER-15, focus back on 刪除",
    async (_label, reply, traceId) => {
      const user = userEvent.setup();
      server.use(http.delete(USER_URL, reply));
      renderUserManagement();
      const dialog = await openDelete(user);

      await confirm(user, dialog);

      const toast = await toastWith("這次的變更沒有儲存");
      expect(toast).toHaveTextContent("平台暫時沒有回應，帳號維持原狀。請稍後再試。");
      if (traceId === null) expect(toast).not.toHaveTextContent("追蹤碼");
      else expect(toast).toHaveTextContent(`追蹤碼：${traceId}`);
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
      await waitFor(() => {
        expect(within(dialog).getByRole("button", { name: "刪除" })).toHaveFocus();
      });
    },
  );

  it("keeps the dialog for a write conflict with ER-13 and ER-14, and reads the list again", async () => {
    const user = userEvent.setup();
    server.use(http.delete(USER_URL, () => userErrorResponse("ACCOUNT_UPDATE_CONFLICT", 409)));
    renderUserManagement();
    const dialog = await openDelete(user);
    const readsBefore = listReads;

    await confirm(user, dialog);

    const toast = await toastWith("這次的變更沒有儲存");
    expect(toast).toHaveTextContent(
      "同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。",
    );
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await waitFor(() => {
      expect(listReads).toBeGreaterThan(readsBefore);
    });
  });

  it("closes for a missing account with ER-16 and ER-17, and reads the list again", async () => {
    const user = userEvent.setup();
    server.use(
      http.delete(USER_URL, () => {
        accounts = accounts.filter((account) => account.id !== DISABLED_ROW.id);
        return userErrorResponse("NOT_FOUND", 404);
      }),
    );
    renderUserManagement();
    const dialog = await openDelete(user);

    await confirm(user, dialog);

    const toast = await toastWith("找不到這個帳號");
    expect(toast).toHaveTextContent("列表已重新整理。");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => {
      expect(screen.queryByText("Jason Huang")).toBeNull();
    });
  });

  it("closes with no toast for a 403 and hands over to the guard", async () => {
    const user = userEvent.setup();
    server.use(http.delete(USER_URL, () => userErrorResponse("PERMISSION_DENIED", 403)));
    const view = renderUserManagement();
    const dialog = await openDelete(user);

    await confirm(user, dialog);

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(view.notices).toEqual([]);
  });
});

describe("writing to an account deleted while the list was out of date", () => {
  it("shows ER-13 and ER-14 when 啟用 meets ACCOUNT_USER_DELETED, and reads the list again", async () => {
    const user = userEvent.setup();
    server.use(
      http.put(USER_STATUS_URL, () => {
        accounts = accounts.map((account) =>
          account.id === DISABLED_ROW.id
            ? { ...account, status: "deleted", name: null, email: null, deletedCode: "7KQ2MX" }
            : account,
        );
        return userErrorResponse("ACCOUNT_USER_DELETED", 409, "測試用：已刪除");
      }),
    );
    renderUserManagement();
    await screen.findByRole("cell", { name: "Jason Huang" });

    await user.click(
      within(rowOf("Jason Huang")).getByRole("button", { name: "啟用 Jason Huang" }),
    );

    const toast = await toastWith("這次的變更沒有儲存");
    expect(toast).toHaveTextContent(
      "同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。",
    );
    expect(toast).not.toHaveTextContent("測試用：已刪除");
    await waitFor(() => {
      expect(screen.queryByText("Jason Huang")).toBeNull();
    });
  });

  it("closes the edit dialog with ER-13 and ER-14 when saving meets ACCOUNT_USER_DELETED", async () => {
    const user = userEvent.setup();
    server.use(http.put(USER_URL, () => userErrorResponse("ACCOUNT_USER_DELETED", 409)));
    renderUserManagement();
    await screen.findByRole("cell", { name: "Jason Huang" });
    await user.click(
      within(rowOf("Jason Huang")).getByRole("button", { name: "編輯 Jason Huang" }),
    );
    const dialog = screen.getByRole("dialog", { name: "編輯使用者" });

    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    await toastWith("這次的變更沒有儲存");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "編輯使用者" })).toBeNull();
    });
  });
});

describe("deleting the last row of the last page", () => {
  it("goes back to the first page after the last row of the last page is deleted (06-01 帳號列表 第 8 條)", async () => {
    const user = userEvent.setup();
    let deleted = false;
    server.use(
      http.get(USERS_URL, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get("offset"));
        if (offset === 0) {
          return HttpResponse.json(userPageBody([INVITEE_ROW], { total: deleted ? 20 : 21 }));
        }
        return HttpResponse.json(
          userPageBody(deleted ? [] : [DISABLED_ROW], { total: deleted ? 20 : 21, offset }),
        );
      }),
      http.delete(USER_URL, () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const view = renderUserManagement({ url: "/admin/user-management?page=2" });

    await confirm(user, await openDelete(user));

    expect(await screen.findByRole("cell", { name: "Rachel Su" })).toBeInTheDocument();
    expect(view.location()).toBe("/admin/user-management");
    expect(screen.queryByText("找不到符合條件的使用者")).toBeNull();
  });
});

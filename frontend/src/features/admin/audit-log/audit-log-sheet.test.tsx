/**
 * The change history panel (spec 06-01 §異動紀錄; user-management ui-design
 * §元件樹 AuditLogSheet, §畫面狀態, §文案 AL-*), opened from a row of the list.
 */
import { QueryClientProvider, onlineManager, type QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AccountChangeData,
  AccountChangeFieldData,
} from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { Toast, ToastProvider, ToastViewport } from "@/components/ui/toast";
import { i18n } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { SAMPLE_ADMIN } from "@/test/session-fixtures";
import {
  ACCOUNT_CHANGES_URL,
  DELETED_ROW,
  DISABLED_ROW,
  INVITEE_ROW,
  MEMBER_ROW,
  SETUP_MAILS_URL,
  accountChangesBody,
  userErrorBody,
  userErrorResponse,
  managedUser,
  usersHandler,
} from "@/test/user-fixtures";

import { renderUserManagement } from "../user-management/render-user-management.test-helper";
import { AuditLogSheet } from "./audit-log-sheet";

const ACTOR = { id: SAMPLE_ADMIN.id, name: SAMPLE_ADMIN.name, deletedCode: null };

function change(overrides: Partial<AccountChangeData>): AccountChangeData {
  return {
    id: "1",
    occurredAt: "2026-11-04T01:00:00Z",
    action: "updated",
    actor: ACTOR,
    changes: [],
    ...overrides,
  };
}

/** The five kinds of change of S51, newest first. */
const FIVE_CHANGES: AccountChangeData[] = [
  change({
    id: "5",
    action: "roleChanged",
    changes: [
      {
        field: "role",
        before: "user",
        after: "super_admin",
        beforeRemoved: false,
        afterRemoved: false,
      },
    ],
  }),
  change({
    id: "4",
    action: "activated",
    changes: [
      {
        field: "status",
        before: "inactive",
        after: "active",
        beforeRemoved: false,
        afterRemoved: false,
      },
    ],
  }),
  change({
    id: "3",
    action: "deactivated",
    changes: [
      {
        field: "status",
        before: "active",
        after: "inactive",
        beforeRemoved: false,
        afterRemoved: false,
      },
    ],
  }),
  change({
    id: "2",
    action: "updated",
    changes: [
      {
        field: "name",
        before: "Alex",
        after: "Alex Wang",
        beforeRemoved: false,
        afterRemoved: false,
      },
    ],
  }),
  change({
    id: "1",
    action: "created",
    changes: [
      { field: "name", before: null, after: "Alex", beforeRemoved: false, afterRemoved: false },
      {
        field: "email",
        before: null,
        after: "alex.wang@example.com",
        beforeRemoved: false,
        afterRemoved: false,
      },
      { field: "role", before: null, after: "user", beforeRemoved: false, afterRemoved: false },
      { field: "status", before: null, after: "active", beforeRemoved: false, afterRemoved: false },
    ],
  }),
];

let historyRequests: URL[] = [];

beforeEach(() => {
  historyRequests = [];
  server.events.on("request:start", ({ request }) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/account-changes")) historyRequests.push(url);
  });
  server.use(usersHandler());
});

afterEach(() => {
  server.events.removeAllListeners();
  vi.restoreAllMocks();
  // onlineManager is a module-level singleton: the next test starts online.
  onlineManager.setOnline(true);
});

/** Lets a macrotask pass, so a read an event started would have begun. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

/** The window regaining focus as TanStack Query hears it: `visibilitychange` on `window`. */
function focusWindow(): void {
  act(() => {
    window.dispatchEvent(new Event("visibilitychange"));
  });
}

/** The connection going away and coming back: `offline`, then `online`, on `window`. */
function reconnect(): void {
  act(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
}

function historyHandler(byUser: Record<string, AccountChangeData[]>) {
  return http.get(ACCOUNT_CHANGES_URL, ({ params }) =>
    HttpResponse.json(accountChangesBody(byUser[String(params.userId)] ?? [])),
  );
}

async function openHistory(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
): Promise<HTMLElement> {
  const button = await screen.findByRole("button", { name: `查看 ${name} 的異動紀錄` });
  await user.click(button);
  return screen.getByRole("dialog", { name: "異動紀錄" });
}

describe("the change history panel", () => {
  it("[06-01-S56] is opened by an icon button whose name says what it is for and whose row", async () => {
    renderUserManagement();

    const button = await screen.findByRole("button", { name: "查看 Alex Wang 的異動紀錄" });
    expect(button).toHaveAttribute("title", "查看 Alex Wang 的異動紀錄");
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(button).toHaveTextContent("");
  });

  it("[06-01-S51] lists the five kinds of change with time, kind, actor and before and after in screen words", async () => {
    const user = userEvent.setup();
    server.use(historyHandler({ [MEMBER_ROW.id]: FIVE_CHANGES }));
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    expect(panel).toHaveAccessibleDescription("目標帳號：Alex Wang");
    const items = await within(panel).findAllByRole("listitem");
    expect(items).toHaveLength(5);
    expect(
      items.map((item) => within(item).getByText(/^(新增|編輯|停用|啟用|角色變更)$/).textContent),
    ).toEqual(["角色變更", "啟用", "停用", "編輯", "新增"]);
    for (const item of items) {
      expect(within(item).getByText("操作者：Admin Chen")).toBeInTheDocument();
      expect(item.querySelector("time")).toHaveAttribute("datetime", "2026-11-04T01:00:00Z");
    }
    expect(
      within(items[0] ?? panel).getByText("系統角色：平台成員 → 系統管理員"),
    ).toBeInTheDocument();
    expect(within(items[1] ?? panel).getByText("帳號狀態：停用 → 啟用")).toBeInTheDocument();
    expect(within(items[3] ?? panel).getByText("姓名：Alex → Alex Wang")).toBeInTheDocument();
    expect(
      within(items[4] ?? panel).getByText("電子郵件：alex.wang@example.com"),
    ).toBeInTheDocument();
    expect(within(items[4] ?? panel).getByText("系統角色：平台成員")).toBeInTheDocument();
    expect(within(panel).queryByText(/super_admin|inactive|roleChanged|—/)).toBeNull();
  });

  it("[06-01-S52] shows the resend as one sentence with no link", async () => {
    const user = userEvent.setup();
    server.use(historyHandler({ [INVITEE_ROW.id]: [change({ action: "setupMailResent" })] }));
    renderUserManagement();
    const panel = await openHistory(user, "Rachel Su");

    expect(await within(panel).findByText("重發設定密碼信")).toBeInTheDocument();
    expect(within(panel).getByText("已產生新的設定密碼連結，舊連結已失效。")).toBeInTheDocument();
    expect(panel).not.toHaveTextContent(/https?:|token|reset-password/);
  });

  it("[06-01-S54] shows an Email change as before and after, with nothing used to sign in", async () => {
    const user = userEvent.setup();
    server.use(
      historyHandler({
        [MEMBER_ROW.id]: [
          change({
            changes: [
              {
                field: "email",
                before: "alex@old.example.com",
                after: "alex.wang@example.com",
                beforeRemoved: false,
                afterRemoved: false,
              },
            ],
          }),
        ],
      }),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    expect(
      await within(panel).findByText("電子郵件：alex@old.example.com → alex.wang@example.com"),
    ).toBeInTheDocument();
    expect(panel).not.toHaveTextContent(/密碼|password|token|https?:/i);
  });

  it("[06-01-S55] asks only for the opened account's records, one page of 100", async () => {
    const user = userEvent.setup();
    server.use(
      historyHandler({
        [MEMBER_ROW.id]: [
          change({
            id: "b",
            action: "updated",
            changes: [
              {
                field: "name",
                before: "B1",
                after: "B2",
                beforeRemoved: false,
                afterRemoved: false,
              },
            ],
          }),
        ],
        [INVITEE_ROW.id]: [
          change({
            id: "c",
            action: "updated",
            changes: [
              {
                field: "name",
                before: "C1",
                after: "C2",
                beforeRemoved: false,
                afterRemoved: false,
              },
            ],
          }),
        ],
      }),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    expect(await within(panel).findByText("姓名：B1 → B2")).toBeInTheDocument();
    expect(within(panel).queryByText("姓名：C1 → C2")).toBeNull();
    expect(historyRequests).toHaveLength(1);
    expect(historyRequests[0]?.pathname).toBe(`/api/v1/users/${MEMBER_ROW.id}/account-changes`);
    expect(historyRequests[0]?.searchParams.get("limit")).toBe("100");
    expect(historyRequests[0]?.searchParams.get("offset")).toBe("0");
  });

  it("[06-01-S57] shows the time in the device's time zone (Tokyo)", async () => {
    const reported = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...reported,
      timeZone: "Asia/Tokyo",
    });
    const user = userEvent.setup();
    // 2026-11-04 09:00 in Taipei.
    server.use(
      historyHandler({ [MEMBER_ROW.id]: [change({ occurredAt: "2026-11-04T01:00:00Z" })] }),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    expect(await within(panel).findByText("2026-11-04 10:00")).toBeInTheDocument();
  });

  it("[06-01-S58] says 尚無異動紀錄 for an account without records, never an error", async () => {
    const user = userEvent.setup();
    server.use(historyHandler({}));
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    expect(await within(panel).findByText("尚無異動紀錄")).toBeInTheDocument();
    expect(within(panel).queryByRole("alert")).toBeNull();
    expect(within(panel).queryByRole("list")).toBeNull();
  });

  it("names the actor 系統 when a record has none", async () => {
    const user = userEvent.setup();
    server.use(historyHandler({ [MEMBER_ROW.id]: [change({ actor: null })] }));
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    expect(await within(panel).findByText("操作者：系統")).toBeInTheDocument();
  });

  it("sets the actor line in the meta type size, not a hardcoded 13px", async () => {
    const user = userEvent.setup();
    server.use(historyHandler({ [MEMBER_ROW.id]: [change({ actor: null })] }));
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    const actor = await within(panel).findByText("操作者：系統");
    expect(actor).toHaveClass("text-(length:--text-meta)");
    expect(actor).not.toHaveClass("text-[13px]");
  });

  it("shows three card-sized bars and a status line while reading", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(ACCOUNT_CHANGES_URL, async () => {
        await delay("infinite");
        return HttpResponse.error();
      }),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    expect(within(panel).getByRole("status")).toHaveTextContent("載入中");
    expect(panel.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
    expect(within(panel).getByRole("heading", { name: "異動紀錄" })).toBeInTheDocument();
  });

  it("shows ST-02 with 重試 when the read fails, stays open, and reads again", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get(ACCOUNT_CHANGES_URL, () => {
        calls += 1;
        return calls === 1
          ? userErrorResponse("INTERNAL_ERROR", 500)
          : HttpResponse.json(accountChangesBody(FIVE_CHANGES));
      }),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    const alert = await within(panel).findByRole("alert");
    expect(alert).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    await user.click(within(alert).getByRole("button", { name: "重試" }));

    expect(await within(panel).findAllByRole("listitem")).toHaveLength(5);
    expect(screen.getByRole("dialog", { name: "異動紀錄" })).toBeInTheDocument();
  });

  it("closes on Esc and gives focus back to the row's history button", async () => {
    const user = userEvent.setup();
    server.use(historyHandler({}));
    renderUserManagement();
    const button = await screen.findByRole("button", { name: "查看 Alex Wang 的異動紀錄" });
    await user.click(button);
    expect(
      within(screen.getByRole("dialog", { name: "異動紀錄" })).getByRole("button", {
        name: "關閉",
      }),
    ).toHaveFocus();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => {
      expect(button).toHaveFocus();
    });
  });

  it("rises from the bottom on a phone", async () => {
    const user = userEvent.setup();
    server.use(historyHandler({}));
    renderUserManagement({ sheetSide: "bottom" });
    const panel = await openHistory(user, "Alex Wang");

    expect(panel).toHaveAttribute("data-side", "bottom");
  });
});

/** A field whose name or Email was cleared on one or both sides (null plus its flag). */
function cleared(
  field: AccountChangeFieldData["field"],
  sides: {
    before?: string | null;
    after?: string | null;
    beforeRemoved?: boolean;
    afterRemoved?: boolean;
  },
): AccountChangeFieldData {
  return {
    field,
    before: sides.before ?? null,
    after: sides.after ?? null,
    beforeRemoved: sides.beforeRemoved ?? false,
    afterRemoved: sides.afterRemoved ?? false,
  };
}

/** The line of the difference box whose whole text is `text`. */
function line(scope: HTMLElement, text: string): HTMLElement {
  return within(scope).getByText(
    (_, element) => element?.tagName === "P" && element.textContent === text,
  );
}

describe("cleared names and Emails (spec 06-01 §異動紀錄, Q13)", () => {
  it("[06-01-S62] shows 已清除 for each cleared value in secondary text, with time, kind and actor as before", async () => {
    const user = userEvent.setup();
    server.use(
      historyHandler({
        [MEMBER_ROW.id]: [
          change({
            changes: [
              cleared("name", { beforeRemoved: true, afterRemoved: true }),
              cleared("email", { beforeRemoved: true, afterRemoved: true }),
            ],
          }),
        ],
      }),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    const [item] = await within(panel).findAllByRole("listitem");
    if (item === undefined) throw new Error("no record shown");
    const nameLine = line(item, "姓名：已清除 → 已清除");
    const emailLine = line(item, "電子郵件：已清除 → 已清除");
    const removed = within(item).getAllByText("已清除");
    expect(removed).toHaveLength(4);
    for (const node of removed) {
      expect(node).toHaveClass("text-muted-foreground");
      expect(node).not.toHaveAttribute("aria-hidden");
    }
    expect(nameLine.parentElement).toBe(emailLine.parentElement);
    expect(within(item).getByText("編輯")).toBeInTheDocument();
    expect(within(item).getByText("操作者：Admin Chen")).toBeInTheDocument();
    expect(item.querySelector("time")).toHaveAttribute("datetime", "2026-11-04T01:00:00Z");
    expect(item).not.toHaveTextContent(/Alex|@|—|無/);
  });

  it("shows 已清除 only on the cleared side when the other side still has its value", async () => {
    const user = userEvent.setup();
    server.use(
      historyHandler({
        [MEMBER_ROW.id]: [
          change({
            changes: [
              cleared("name", { beforeRemoved: true, after: "Alex Wang" }),
              cleared("email", { before: "alex@old.example.com", afterRemoved: true }),
            ],
          }),
        ],
      }),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    const [item] = await within(panel).findAllByRole("listitem");
    if (item === undefined) throw new Error("no record shown");
    expect(line(item, "姓名：已清除 → Alex Wang")).toBeInTheDocument();
    expect(line(item, "電子郵件：alex@old.example.com → 已清除")).toBeInTheDocument();
    expect(within(item).getAllByText("已清除")).toHaveLength(2);
  });

  it("shows a cleared value of a new account as 「電子郵件：已清除」, with no arrow and no blank", async () => {
    const user = userEvent.setup();
    server.use(
      historyHandler({
        [MEMBER_ROW.id]: [
          change({
            action: "created",
            changes: [
              cleared("name", { afterRemoved: true }),
              cleared("email", { afterRemoved: true }),
              cleared("role", { after: "user" }),
            ],
          }),
        ],
      }),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    const [item] = await within(panel).findAllByRole("listitem");
    if (item === undefined) throw new Error("no record shown");
    expect(line(item, "姓名：已清除")).toBeInTheDocument();
    expect(line(item, "電子郵件：已清除")).toBeInTheDocument();
    expect(line(item, "系統角色：平台成員")).toBeInTheDocument();
    expect(item).not.toHaveTextContent(/→|—|無/);
  });

  it("keeps the one-value line for a value that was not there before and was not cleared", async () => {
    const user = userEvent.setup();
    server.use(
      historyHandler({
        [MEMBER_ROW.id]: [
          change({ action: "created", changes: [cleared("name", { after: "Alex" })] }),
        ],
      }),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    const [item] = await within(panel).findAllByRole("listitem");
    if (item === undefined) throw new Error("no record shown");
    expect(line(item, "姓名：Alex")).toBeInTheDocument();
    expect(within(item).queryByText("已清除")).toBeNull();
  });

  it("[06-01-S63] shows a disabling record from long ago with no 已清除 at all", async () => {
    const user = userEvent.setup();
    server.use(
      historyHandler({
        [MEMBER_ROW.id]: [
          change({
            action: "deactivated",
            occurredAt: "2025-01-04T01:00:00Z",
            changes: [cleared("status", { before: "active", after: "inactive" })],
          }),
        ],
      }),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    const [item] = await within(panel).findAllByRole("listitem");
    if (item === undefined) throw new Error("no record shown");
    expect(line(item, "帳號狀態：啟用 → 停用")).toBeInTheDocument();
    expect(within(item).getByText("停用")).toBeInTheDocument();
    expect(within(item).getByText("操作者：Admin Chen")).toBeInTheDocument();
    expect(panel).not.toHaveTextContent("已清除");
  });

  it("shows a name holding markup as literal text, never as an element", async () => {
    const user = userEvent.setup();
    server.use(
      historyHandler({
        [MEMBER_ROW.id]: [
          change({ changes: [cleared("name", { before: "<strong>x</strong>", after: "Alex" })] }),
        ],
      }),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    const [item] = await within(panel).findAllByRole("listitem");
    if (item === undefined) throw new Error("no record shown");
    expect(line(item, "姓名：<strong>x</strong> → Alex")).toBeInTheDocument();
    expect(panel.querySelector("strong")).toBeNull();
  });

  it("says Removed in the English interface", async () => {
    await i18n.changeLanguage("en");
    server.use(
      historyHandler({
        [MEMBER_ROW.id]: [
          change({ changes: [cleared("name", { beforeRemoved: true, after: "Alex Wang" })] }),
        ],
      }),
    );
    render(
      <QueryClientProvider client={createQueryClient()}>
        <AuditLogSheet
          target={MEMBER_ROW}
          side="right"
          onClose={vi.fn()}
          onAccessLost={vi.fn()}
          returnFocus={null}
        />
      </QueryClientProvider>,
    );
    const panel = screen.getByRole("dialog", { name: "Change History" });

    const [item] = await within(panel).findAllByRole("listitem");
    if (item === undefined) throw new Error("no record shown");
    expect(line(item, "Name: Removed → Alex Wang")).toBeInTheDocument();
    expect(within(item).getByText("Removed")).toHaveClass("text-muted-foreground");
  });
});

describe("no read when the window regains focus or the connection comes back (spec 07-02 §權限或資料失效 第 4 條)", () => {
  it("異動紀錄面板回焦與恢復連線時不重讀: the open panel keeps its records and reads nothing", async () => {
    const user = userEvent.setup();
    const newer = change({ id: "6", action: "deactivated" });
    let calls = 0;
    server.use(
      http.get(ACCOUNT_CHANGES_URL, () => {
        calls += 1;
        // Someone else changes the account after the first read.
        return HttpResponse.json(
          accountChangesBody(calls === 1 ? FIVE_CHANGES : [newer, ...FIVE_CHANGES]),
        );
      }),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");
    expect(await within(panel).findAllByRole("listitem")).toHaveLength(5);

    focusWindow();
    await settle();

    expect(historyRequests).toHaveLength(1);

    reconnect();
    await settle();

    expect(historyRequests).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "異動紀錄" })).toBe(panel);
    expect(within(panel).getAllByRole("listitem")).toHaveLength(5);
  });

  it("異動紀錄讀取失敗後恢復連線停在錯誤與重試: the error and 重試 stay in the open panel and nothing is read", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get(ACCOUNT_CHANGES_URL, () => {
        calls += 1;
        return calls === 1
          ? userErrorResponse("INTERNAL_ERROR", 500)
          : HttpResponse.json(accountChangesBody(FIVE_CHANGES));
      }),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "平台暫時沒有回應，請稍後再試。",
    );

    reconnect();
    await settle();

    expect(historyRequests).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "異動紀錄" })).toBe(panel);
    const alert = within(panel).getByRole("alert");
    expect(alert).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(within(alert).getByRole("button", { name: "重試" })).toBeEnabled();
    expect(within(panel).queryByRole("listitem")).toBeNull();
  });
});

/** Props of {@link PanelUnderToast}. */
interface PanelUnderToastProps {
  /** The query cache the panel reads through. */
  client: QueryClient;
  /** Whether the panel is open. */
  panel: boolean;
  /** Whether the error toast is shown. */
  toast: boolean;
  /** Called when the panel asks to close. */
  onClose: () => void;
}

/** The panel and an error toast in one toast host, each mounted while its flag is set. */
function PanelUnderToast({ client, panel, toast, onClose }: PanelUnderToastProps) {
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        {panel ? (
          <AuditLogSheet
            target={MEMBER_ROW}
            side="right"
            onClose={onClose}
            onAccessLost={() => undefined}
            returnFocus={null}
          />
        ) : null}
        {toast ? <Toast variant="error" message="錯誤提示" /> : null}
        <ToastViewport />
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe("the panel under an error toast", () => {
  it("closes once on Esc with no toast shown: Radix and the keydown handler do not both close it", async () => {
    const user = userEvent.setup();
    server.use(historyHandler({}));
    const onClose = vi.fn();
    render(<PanelUnderToast client={createQueryClient()} panel toast={false} onClose={onClose} />);
    const panel = screen.getByRole("dialog", { name: "異動紀錄" });
    await within(panel).findByText("尚無異動紀錄");
    within(panel).getByRole("button", { name: "關閉" }).focus();

    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("[06-01-S91] still closes on Esc when an error toast shown after it opened is the top layer, and the toast stays", async () => {
    const user = userEvent.setup();
    server.use(historyHandler({}));
    const client = createQueryClient();
    const onClose = vi.fn();
    const { rerender } = render(
      <PanelUnderToast client={client} panel toast={false} onClose={onClose} />,
    );
    const panel = screen.getByRole("dialog", { name: "異動紀錄" });
    await within(panel).findByText("尚無異動紀錄");
    rerender(<PanelUnderToast client={client} panel toast onClose={onClose} />);
    await screen.findByText("錯誤提示");
    within(panel).getByRole("button", { name: "關閉" }).focus();

    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByText("錯誤提示")).toBeInTheDocument();
  });

  it("[06-01-S91] closes on Esc when it opened over an error toast already shown, and the toast stays", async () => {
    const user = userEvent.setup();
    server.use(historyHandler({}));
    const client = createQueryClient();
    const onClose = vi.fn();
    const { rerender } = render(
      <PanelUnderToast client={client} panel={false} toast onClose={onClose} />,
    );
    await screen.findByText("錯誤提示");
    rerender(<PanelUnderToast client={client} panel toast onClose={onClose} />);
    const panel = screen.getByRole("dialog", { name: "異動紀錄" });
    await within(panel).findByText("尚無異動紀錄");
    within(panel).getByRole("button", { name: "關閉" }).focus();

    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByText("錯誤提示")).toBeInTheDocument();
  });

  it("[06-01-S91] on the page, Esc closes the panel the failed-resend toast came over, back to the list with the toast kept", async () => {
    const user = userEvent.setup();
    let sending = false;
    let answer: () => void = () => undefined;
    server.use(
      historyHandler({ [MEMBER_ROW.id]: FIVE_CHANGES }),
      http.post(SETUP_MAILS_URL, async () => {
        sending = true;
        // The resend fails only after the panel has been opened.
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        return userErrorResponse("ACCOUNT_SETUP_MAIL_FAILED", 503, "測試用：寄不出去");
      }),
    );
    renderUserManagement();
    await user.click(await screen.findByRole("button", { name: "重發設定密碼信 Rachel Su" }));
    await waitFor(() => {
      expect(sending).toBe(true);
    });
    const panel = await openHistory(user, "Alex Wang");
    expect(await within(panel).findAllByRole("listitem")).toHaveLength(5);
    answer();
    const title = await screen.findByText("測試用：寄不出去");
    expect(title.closest("[data-slot=toast]")).toHaveAttribute("data-variant", "error");
    within(panel).getByRole("button", { name: "關閉" }).focus();

    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(screen.getByText("測試用：寄不出去")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "查看 Alex Wang 的異動紀錄" })).toHaveFocus();
    });
  });
});

describe("the change history panel's trace id (error-trace-id)", () => {
  it("shows the failed read's trace id under ST-02, with 重試 still there", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(ACCOUNT_CHANGES_URL, () =>
        HttpResponse.json(
          { ...userErrorBody("INTERNAL_ERROR", "x"), traceId: "9c1d7e2a" },
          { status: 500 },
        ),
      ),
    );
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    const alert = await within(panel).findByRole("alert");
    expect(alert).toHaveTextContent(/^平台暫時沒有回應，請稍後再試。追蹤碼：9c1d7e2a複製重試$/);
    expect(within(alert).getByRole("button", { name: "重試" })).toBeEnabled();
  });

  it("[07-01-S75] shows no trace id line when the read loses its connection", async () => {
    const user = userEvent.setup();
    server.use(http.get(ACCOUNT_CHANGES_URL, () => HttpResponse.error()));
    renderUserManagement();
    const panel = await openHistory(user, "Alex Wang");

    const alert = await within(panel).findByRole("alert");
    expect(alert).toHaveTextContent(/^平台暫時沒有回應，請稍後再試。重試$/);
    expect(within(panel).queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});

describe("deleted accounts in the history (account-deletion ui-design §元件樹 AuditLogSheet)", () => {
  it("[06-01-S74] opens a deleted account's history: DL-10 subtitle, 刪除 on top with no difference box, cleared values below", async () => {
    const user = userEvent.setup();
    const ben = { id: "6e7f8a9b-0c1d-4e2f-9a3b-5c6d7e8f9a01", name: "Ben Chen", deletedCode: null };
    server.use(
      usersHandler([DELETED_ROW]),
      historyHandler({
        [DELETED_ROW.id]: [
          change({ id: "9", action: "deleted", actor: ben, changes: [] }),
          change({
            id: "1",
            action: "created",
            changes: [
              cleared("name", { afterRemoved: true }),
              cleared("email", { afterRemoved: true }),
            ],
          }),
        ],
      }),
    );
    renderUserManagement({ url: "/admin/user-management?status=deleted" });
    const panel = await openHistory(user, "已刪除的使用者 #7KQ2MX");

    expect(panel).toHaveAccessibleDescription("目標帳號：已刪除的使用者 #7KQ2MX");
    const [deleted, created] = await within(panel).findAllByRole("listitem");
    if (deleted === undefined || created === undefined) throw new Error("records missing");
    const badge = within(deleted).getByText("刪除");
    expect(badge).toHaveClass("text-error");
    expect(within(deleted).getByText("操作者：Ben Chen")).toBeInTheDocument();
    expect(deleted).toHaveTextContent(/操作者：Ben Chen$/);
    expect(deleted.querySelector("time")).toHaveAttribute("datetime", "2026-11-04T01:00:00Z");
    expect(line(created, "姓名：已清除")).toBeInTheDocument();
    expect(line(created, "電子郵件：已清除")).toBeInTheDocument();
    expect(panel).not.toHaveTextContent(/@|null|deleted/);
  });

  it("[06-01-S76] names a deleted actor by DL-10, the same words as their row in the list", async () => {
    const user = userEvent.setup();
    const deletedAdmin = managedUser({
      id: "7f8a9b0c-1d2e-4f3a-8b4c-6d7e8f9a0b12",
      name: null,
      email: null,
      role: "super_admin",
      status: "deleted",
      deletedCode: "R4TW9P",
    });
    server.use(
      usersHandler([DISABLED_ROW, deletedAdmin]),
      historyHandler({
        [DISABLED_ROW.id]: [
          change({
            action: "deactivated",
            actor: { id: deletedAdmin.id, name: null, deletedCode: "R4TW9P" },
            changes: [
              {
                field: "status",
                before: "active",
                after: "inactive",
                beforeRemoved: false,
                afterRemoved: false,
              },
            ],
          }),
        ],
      }),
    );
    renderUserManagement();
    const listed = await screen.findByRole("cell", { name: "已刪除的使用者 #R4TW9P" });
    const panel = await openHistory(user, "Jason Huang");

    const [item] = await within(panel).findAllByRole("listitem");
    if (item === undefined) throw new Error("no record shown");
    expect(within(item).getByText("操作者：已刪除的使用者 #R4TW9P")).toBeInTheDocument();
    expect(listed).toHaveTextContent("已刪除的使用者 #R4TW9P");
    expect(item).not.toHaveTextContent(/null|系統/);
  });

  it("says Deleted and Deleted user #code in the English interface", async () => {
    await i18n.changeLanguage("en");
    server.use(
      historyHandler({
        [DELETED_ROW.id]: [
          change({
            action: "deleted",
            actor: { id: "a", name: null, deletedCode: "R4TW9P" },
            changes: [],
          }),
        ],
      }),
    );
    render(
      <QueryClientProvider client={createQueryClient()}>
        <AuditLogSheet
          target={DELETED_ROW}
          side="right"
          onClose={vi.fn()}
          onAccessLost={vi.fn()}
          returnFocus={null}
        />
      </QueryClientProvider>,
    );
    const panel = screen.getByRole("dialog", { name: "Change History" });

    expect(panel).toHaveAccessibleDescription("Target: Deleted user #7KQ2MX");
    const [item] = await within(panel).findAllByRole("listitem");
    if (item === undefined) throw new Error("no record shown");
    expect(within(item).getByText("Deleted")).toBeInTheDocument();
    expect(within(item).getByText("By: Deleted user #R4TW9P")).toBeInTheDocument();
  });
});

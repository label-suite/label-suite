/**
 * The change history drawer (role-settings design D9; ui-design §元件樹
 * RoleAuditLogSheet, §資料來源「操作紀錄抽屜」, §版面與控制項對照「操作紀錄抽屜」;
 * spec 06-02 §操作紀錄抽屜, Q28, Q38, Q32; times follow the device's time zone per Q38). jsdom has no IntersectionObserver,
 * so a stand-in lets the test say when the sentinel at the list's end shows.
 */
import { QueryClientProvider, onlineManager, type QueryClient } from "@tanstack/react-query";
import { act, getDefaultNormalizer, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { Toast, ToastProvider, ToastViewport } from "@/components/ui/toast";
import { server } from "@/test/msw-server";
import {
  ROLE_MATRIX_CHANGES_URL,
  ROLE_MATRIX_URL,
  defaultMatrix,
  matrixChange,
  matrixChanges,
  matrixChangesHandler,
  matrixChangesPage,
  roleMatrixBody,
  roleMatrixError,
  roleMatrixHandler,
  roleMatrixSavedBody,
} from "@/test/role-matrix-fixtures";
import {
  CURRENT_SESSION_URL,
  SAMPLE_ADMIN,
  SESSION_REFRESH_URL,
  SPEC_MEMBER,
  sessionBody,
  sessionCreatedResponse,
} from "@/test/session-fixtures";

import { renderRoleSettings } from "./render-role-settings.test-helper";
import { RoleAuditLogSheet } from "./role-audit-log-sheet";

/** Matches a change line exactly, its two spaces included. */
const RAW = { normalizer: getDefaultNormalizer({ collapseWhitespace: false }) };

/** The IntersectionObservers the drawer made, newest last. */
let observers: FakeObserver[] = [];

/** A stand-in IntersectionObserver whose callback the test calls. */
class FakeObserver {
  readonly targets: Element[] = [];
  constructor(private readonly callback: IntersectionObserverCallback) {
    observers.push(this);
  }
  observe(target: Element): void {
    this.targets.push(target);
  }
  unobserve(): void {}
  disconnect(): void {
    this.targets.length = 0;
  }
  /** Reports every observed target as visible. */
  show(): void {
    const entries = this.targets.map((target) => ({ target, isIntersecting: true }));
    this.callback(
      entries as unknown as IntersectionObserverEntry[],
      this as unknown as IntersectionObserver,
    );
  }
}

/** Scrolls the list to its end: the sentinel shows. */
function scrollToEnd(): void {
  act(() => {
    for (const observer of observers.filter((item) => item.targets.length > 0)) observer.show();
  });
}

/** Every request MSW saw for the change history, with its query string. */
let historyReads: string[] = [];

/** Opens the drawer from the page, waiting for the matrix first. */
async function openDrawer(user: UserEvent): Promise<HTMLElement> {
  await screen.findByRole("table", { name: "角色權限矩陣" });
  await user.click(screen.getByRole("button", { name: "操作紀錄" }));
  return screen.findByRole("dialog", { name: "操作紀錄" });
}

/** The entries' actor lines, top to bottom. */
function actors(drawer: HTMLElement): string[] {
  return within(drawer)
    .getAllByRole("listitem")
    .map((item) => within(item).getByText(/^(操作者：|By: )/).textContent);
}

beforeEach(() => {
  observers = [];
  historyReads = [];
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  server.use(
    roleMatrixHandler(),
    http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SAMPLE_ADMIN))),
  );
  server.events.on("request:start", ({ request }) => {
    if (request.url.startsWith(ROLE_MATRIX_CHANGES_URL))
      historyReads.push(new URL(request.url).search);
  });
});

afterEach(() => {
  server.events.removeAllListeners();
  vi.unstubAllGlobals();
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

describe("the drawer's records", () => {
  it("[06-02-S61] lists the newest 20, the other 5 once scrolled to the end, the oldest by a deleted user", async () => {
    const user = userEvent.setup();
    server.use(matrixChangesHandler(matrixChanges(25)));
    renderRoleSettings();

    const drawer = await openDrawer(user);
    expect(within(drawer).getByText("角色權限矩陣")).toBeInTheDocument();
    await waitFor(() => {
      expect(within(drawer).getAllByRole("listitem")).toHaveLength(20);
    });
    expect(historyReads).toEqual(["?limit=20&offset=0"]);

    scrollToEnd();

    await waitFor(() => {
      expect(within(drawer).getAllByRole("listitem")).toHaveLength(25);
    });
    expect(historyReads).toEqual(["?limit=20&offset=0", "?limit=20&offset=20"]);
    const names = actors(drawer);
    expect(names[0]).toBe("操作者：Admin 25");
    expect(names.at(-1)).toBe("操作者：已刪除的使用者 #K7Q2ZP");
    for (const item of within(drawer).getAllByRole("listitem")) {
      expect(within(item).getByText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)).toBeInTheDocument();
      expect(within(item).getByText("權限更新")).toBeInTheDocument();
      expect(
        within(item).getByText("project_leader · annotation.review  OFF → ON", RAW),
      ).toBeInTheDocument();
    }
    const times = within(drawer)
      .getAllByRole("listitem")
      .map((item) => item.querySelector("time")?.dateTime ?? "");
    expect([...times].sort().reverse()).toEqual(times);

    scrollToEnd();
    await act(async () => {
      await delay(20);
    });
    expect(historyReads).toHaveLength(2);
  });

  it("[06-02-S61] shows the time in the device's time zone (Tokyo)", async () => {
    const reported = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...reported,
      timeZone: "Asia/Tokyo",
    });
    const user = userEvent.setup();
    server.use(matrixChangesHandler([matrixChange({ occurredAt: "2026-12-08T02:30:00Z" })]));
    renderRoleSettings();

    const drawer = await openDrawer(user);

    expect(await within(drawer).findByText("2026-12-08 11:30")).toBeInTheDocument();
  });

  it("[06-02-S62] shows only 尚無操作紀錄 when there is no record", async () => {
    const user = userEvent.setup();
    server.use(matrixChangesHandler([]));
    renderRoleSettings();

    const drawer = await openDrawer(user);

    expect(within(drawer).getByRole("heading", { name: "操作紀錄" })).toBeInTheDocument();
    expect(within(drawer).getByText("角色權限矩陣")).toBeInTheDocument();
    expect(await within(drawer).findByText("尚無操作紀錄")).toBeInTheDocument();
    expect(within(drawer).queryByRole("listitem")).toBeNull();
  });

  it("[06-02-S74] still shows the time, the actor and the cells of a record older than 13 months", async () => {
    const reported = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...reported,
      timeZone: "Asia/Taipei",
    });
    const user = userEvent.setup();
    server.use(
      matrixChangesHandler([
        matrixChange({
          id: "7",
          occurredAt: "2025-10-01T04:00:00Z",
          actor: { name: "Iris Tsai", deletedCode: null },
          cells: [
            {
              roleKey: "annotator",
              permissionKey: "dataset.stats.view",
              before: false,
              after: true,
            },
            { roleKey: "reviewer", permissionKey: "task.detail.edit", before: false, after: true },
          ],
        }),
      ]),
    );
    renderRoleSettings();

    const drawer = await openDrawer(user);

    const item = await within(drawer).findByRole("listitem");
    expect(within(item).getByText("2025-10-01 12:00")).toBeInTheDocument();
    expect(within(item).getByText(/^操作者：/)).toHaveTextContent(/^操作者：Iris Tsai$/);
    expect(
      within(item).getByText("annotator · dataset.stats.view  OFF → ON", RAW),
    ).toBeInTheDocument();
    expect(
      within(item).getByText("reviewer · task.detail.edit  OFF → ON", RAW),
    ).toBeInTheDocument();
    expect(item).not.toHaveTextContent("已清除");
  });

  it("names an actor that cannot be found 操作者：—, never blank nor 系統", async () => {
    const user = userEvent.setup();
    server.use(matrixChangesHandler([matrixChange({ actor: null })]));
    renderRoleSettings();

    const drawer = await openDrawer(user);

    const item = await within(drawer).findByRole("listitem");
    expect(within(item).getByText(/^操作者：/)).toHaveTextContent(/^操作者：—$/);
    expect(item).not.toHaveTextContent("系統");
  });

  it("shows an overlapping record only once when a newer save shifted the pages (design D9)", async () => {
    const user = userEvent.setup();
    const all = matrixChanges(25);
    server.use(
      http.get(ROLE_MATRIX_CHANGES_URL, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get("offset"));
        // Someone saved meanwhile: the second page starts one record earlier.
        const shifted = offset === 0 ? all : [matrixChange({ id: "26" }), ...all];
        return HttpResponse.json(matrixChangesPage(shifted, offset, 20));
      }),
    );
    renderRoleSettings();
    const drawer = await openDrawer(user);
    await waitFor(() => {
      expect(within(drawer).getAllByRole("listitem")).toHaveLength(20);
    });

    scrollToEnd();

    await waitFor(() => {
      expect(within(drawer).getAllByRole("listitem")).toHaveLength(25);
    });
    expect(actors(drawer).filter((name) => name === "操作者：Admin 6")).toHaveLength(1);
  });
});

describe("loading and failing", () => {
  it("shows three card-high bars while the first page is read", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(ROLE_MATRIX_CHANGES_URL, async () => {
        await delay("infinite");
        return HttpResponse.json(matrixChangesPage([], 0, 20));
      }),
    );
    renderRoleSettings();

    const drawer = await openDrawer(user);

    expect(within(drawer).getByRole("status")).toHaveTextContent("載入中");
    expect(drawer.querySelectorAll("[data-slot=skeleton]")).toHaveLength(3);
  });

  it("[06-02-S63] keeps the drawer open with the error, trace id and 重試, and keeps the two edits and the banner after closing", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(ROLE_MATRIX_CHANGES_URL, () =>
        roleMatrixError("INTERNAL_ERROR", { traceId: "7a7a7a7a" }),
      ),
    );
    renderRoleSettings();
    await screen.findByRole("table", { name: "角色權限矩陣" });
    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(
      screen.getByRole("checkbox", { name: "專案負責人 × 以 reviewer 模式執行審核" }),
    );
    await user.click(screen.getByRole("checkbox", { name: "標記員 × 以 annotator 模式執行標記" }));
    const trigger = screen.getByRole("button", { name: "操作紀錄" });

    await user.click(trigger);
    const drawer = await screen.findByRole("dialog", { name: "操作紀錄" });
    const banner = await within(drawer).findByRole("alert");
    expect(banner).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(banner).toHaveTextContent("7a7a7a7a");
    expect(within(banner).getByRole("button", { name: "重試" })).toBeInTheDocument();

    await user.click(within(drawer).getByRole("button", { name: "關閉" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "操作紀錄" })).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "操作紀錄" })).toHaveFocus();
    });
    expect(
      screen.getByRole("checkbox", { name: "專案負責人 × 以 reviewer 模式執行審核" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "標記員 × 以 annotator 模式執行標記" }),
    ).not.toBeChecked();
    expect(screen.getByText("有未儲存的變更")).toBeInTheDocument();
  });

  it("keeps the loaded records and puts the error at the list's end when the next page fails", async () => {
    const user = userEvent.setup();
    const all = matrixChanges(25);
    server.use(
      http.get(ROLE_MATRIX_CHANGES_URL, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get("offset"));
        return offset === 0
          ? HttpResponse.json(matrixChangesPage(all, 0, 20))
          : roleMatrixError("INTERNAL_ERROR", { traceId: "8b8b8b8b" });
      }),
    );
    renderRoleSettings();
    const drawer = await openDrawer(user);
    await waitFor(() => {
      expect(within(drawer).getAllByRole("listitem")).toHaveLength(20);
    });

    scrollToEnd();

    const banner = await within(drawer).findByRole("alert");
    expect(banner).toHaveTextContent("8b8b8b8b");
    expect(within(drawer).getAllByRole("listitem")).toHaveLength(20);
    const list = within(drawer).getByRole("list");
    expect(list.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    server.use(matrixChangesHandler(all));
    await user.click(within(banner).getByRole("button", { name: "重試" }));
    await waitFor(() => {
      expect(within(drawer).getAllByRole("listitem")).toHaveLength(25);
    });
  });
});

describe("no read when the window regains focus or the connection comes back (spec 07-02 §權限或資料失效 第 4 條)", () => {
  const BOTH_PAGES = ["?limit=20&offset=0", "?limit=20&offset=20"];

  it("操作紀錄抽屜回焦與恢復連線時不重讀: the two pages read stay and neither is read again", async () => {
    const user = userEvent.setup();
    server.use(matrixChangesHandler(matrixChanges(25)));
    renderRoleSettings();
    const drawer = await openDrawer(user);
    await waitFor(() => {
      expect(within(drawer).getAllByRole("listitem")).toHaveLength(20);
    });
    scrollToEnd();
    await waitFor(() => {
      expect(within(drawer).getAllByRole("listitem")).toHaveLength(25);
    });
    expect(historyReads).toEqual(BOTH_PAGES);

    focusWindow();
    await settle();

    expect(historyReads).toEqual(BOTH_PAGES);

    reconnect();
    await settle();

    expect(historyReads).toEqual(BOTH_PAGES);
    expect(screen.getByRole("dialog", { name: "操作紀錄" })).toBe(drawer);
    expect(within(drawer).getAllByRole("listitem")).toHaveLength(25);
  });

  it("操作紀錄讀取失敗後恢復連線停在錯誤與重試: the error, its trace id and 重試 stay and nothing is read", async () => {
    const user = userEvent.setup();
    const all = matrixChanges(25);
    let calls = 0;
    server.use(
      http.get(ROLE_MATRIX_CHANGES_URL, ({ request }) => {
        calls += 1;
        const offset = Number(new URL(request.url).searchParams.get("offset"));
        return calls === 1
          ? roleMatrixError("INTERNAL_ERROR", { traceId: "7a7a7a7a" })
          : HttpResponse.json(matrixChangesPage(all, offset, 20));
      }),
    );
    renderRoleSettings();
    const drawer = await openDrawer(user);
    const banner = await within(drawer).findByRole("alert");
    expect(banner).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(banner).toHaveTextContent("7a7a7a7a");

    reconnect();
    await settle();

    expect(historyReads).toEqual(["?limit=20&offset=0"]);
    expect(screen.getByRole("dialog", { name: "操作紀錄" })).toBe(drawer);
    const still = within(drawer).getByRole("alert");
    expect(still).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(still).toHaveTextContent("7a7a7a7a");
    expect(within(still).getByRole("button", { name: "重試" })).toBeEnabled();
    expect(within(drawer).queryByRole("listitem")).toBeNull();
  });

  it("下一批讀取失敗後恢復連線停在錯誤與重試: the 20 records, the error at the list's end and 重試 stay", async () => {
    const user = userEvent.setup();
    const all = matrixChanges(25);
    server.use(
      http.get(ROLE_MATRIX_CHANGES_URL, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get("offset"));
        return offset === 0
          ? HttpResponse.json(matrixChangesPage(all, 0, 20))
          : roleMatrixError("INTERNAL_ERROR", { traceId: "8b8b8b8b" });
      }),
    );
    renderRoleSettings();
    const drawer = await openDrawer(user);
    await waitFor(() => {
      expect(within(drawer).getAllByRole("listitem")).toHaveLength(20);
    });
    scrollToEnd();
    expect(await within(drawer).findByRole("alert")).toHaveTextContent("8b8b8b8b");

    reconnect();
    await settle();

    expect(historyReads).toEqual(BOTH_PAGES);
    expect(within(drawer).getAllByRole("listitem")).toHaveLength(20);
    const still = within(drawer).getByRole("alert");
    expect(still).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(still).toHaveTextContent("8b8b8b8b");
    expect(within(still).getByRole("button", { name: "重試" })).toBeEnabled();
    const list = within(drawer).getByRole("list");
    expect(list.compareDocumentPosition(still) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

/** The notice of a failed save (06-02 §儲存成功與失敗的回饋 第 6 條). */
const SAVE_FAILED = "無法儲存角色權限設定，你的修改仍保留。請再按一次儲存。";
const LEADER_REVIEW_CELL = "專案負責人 × 以 reviewer 模式執行審核";

/** Props of {@link DrawerUnderToast}. */
interface DrawerUnderToastProps {
  /** The query cache the drawer reads through. */
  client: QueryClient;
  /** Whether the drawer is open; open unless set to false. */
  drawer?: boolean;
  /** Whether the error toast is shown. */
  toast: boolean;
  /** Called when the drawer asks to close. */
  onClose: () => void;
}

/** The drawer and an error toast in one toast host, each mounted while its flag is set. */
function DrawerUnderToast({ client, drawer = true, toast, onClose }: DrawerUnderToastProps) {
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        {drawer ? (
          <RoleAuditLogSheet
            side="right"
            onClose={onClose}
            onAccessLost={() => undefined}
            returnFocus={null}
          />
        ) : null}
        {toast ? <Toast variant="error" message={SAVE_FAILED} /> : null}
        <ToastViewport />
      </ToastProvider>
    </QueryClientProvider>
  );
}

/** Enters edit mode on the page, turns the leader's 以 reviewer 模式執行審核 on and presses 儲存. */
async function editAndSave(user: UserEvent): Promise<void> {
  await screen.findByRole("table", { name: "角色權限矩陣" });
  await user.click(screen.getByRole("button", { name: "編輯" }));
  await user.click(screen.getByRole("checkbox", { name: LEADER_REVIEW_CELL }));
  await user.click(screen.getByRole("button", { name: "儲存" }));
}

/** The drawer is gone, the failed-save toast and the draft stay, and focus is back on 操作紀錄. */
async function expectClosedWithToastAndDraft(): Promise<void> {
  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name: "操作紀錄" })).toBeNull();
  });
  expect(screen.getByText(SAVE_FAILED)).toBeInTheDocument();
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "操作紀錄" })).toHaveFocus();
  });
  expect(screen.getByRole("checkbox", { name: LEADER_REVIEW_CELL })).toBeChecked();
  expect(screen.getByText("有未儲存的變更")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "儲存" })).toBeInTheDocument();
}

describe("the drawer under an error toast", () => {
  it("closes once on Esc with no toast shown: Radix and the keydown handler do not both close it", async () => {
    const user = userEvent.setup();
    server.use(matrixChangesHandler([]));
    const onClose = vi.fn();
    render(<DrawerUnderToast client={createQueryClient()} toast={false} onClose={onClose} />);
    const drawer = screen.getByRole("dialog", { name: "操作紀錄" });
    await within(drawer).findByText("尚無操作紀錄");
    within(drawer).getByRole("button", { name: "關閉" }).focus();

    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("[06-02-S77] closes once on Esc when it opened over an error toast already shown, and the toast stays", async () => {
    const user = userEvent.setup();
    server.use(matrixChangesHandler([]));
    const client = createQueryClient();
    const onClose = vi.fn();
    const { rerender } = render(
      <DrawerUnderToast client={client} drawer={false} toast onClose={onClose} />,
    );
    await screen.findByText(SAVE_FAILED);
    rerender(<DrawerUnderToast client={client} toast onClose={onClose} />);
    const drawer = screen.getByRole("dialog", { name: "操作紀錄" });
    await within(drawer).findByText("尚無操作紀錄");
    within(drawer).getByRole("button", { name: "關閉" }).focus();

    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByText(SAVE_FAILED)).toBeInTheDocument();
  });

  it("[06-02-S77] closes on Esc when an error toast shown after it opened is the top layer, and the toast stays", async () => {
    const user = userEvent.setup();
    server.use(matrixChangesHandler([]));
    const client = createQueryClient();
    const onClose = vi.fn();
    const { rerender } = render(
      <DrawerUnderToast client={client} toast={false} onClose={onClose} />,
    );
    const drawer = screen.getByRole("dialog", { name: "操作紀錄" });
    await within(drawer).findByText("尚無操作紀錄");
    rerender(<DrawerUnderToast client={client} toast onClose={onClose} />);
    await screen.findByText(SAVE_FAILED);
    within(drawer).getByRole("button", { name: "關閉" }).focus();

    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByText(SAVE_FAILED)).toBeInTheDocument();
  });

  it("[06-02-S77] on the page, Esc closes the drawer the failed-save toast came over; the toast, focus and draft stay", async () => {
    const user = userEvent.setup();
    let saving = false;
    let answer: () => void = () => undefined;
    server.use(
      matrixChangesHandler(matrixChanges(2)),
      http.put(ROLE_MATRIX_URL, async () => {
        saving = true;
        // The save fails only after the drawer has been opened.
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        return roleMatrixError("INTERNAL_ERROR");
      }),
    );
    renderRoleSettings();
    await editAndSave(user);
    await waitFor(() => {
      expect(saving).toBe(true);
    });
    await user.click(screen.getByRole("button", { name: "操作紀錄" }));
    const drawer = await screen.findByRole("dialog", { name: "操作紀錄" });
    expect(await within(drawer).findAllByRole("listitem")).toHaveLength(2);
    answer();
    await screen.findByText(SAVE_FAILED);
    within(drawer).getByRole("button", { name: "關閉" }).focus();

    await user.keyboard("{Escape}");

    await expectClosedWithToastAndDraft();
  });

  it("[06-02-S77] on the page, Esc closes the drawer opened over the failed-save toast; the toast, focus and draft stay", async () => {
    const user = userEvent.setup();
    server.use(
      matrixChangesHandler(matrixChanges(2)),
      http.put(ROLE_MATRIX_URL, () => roleMatrixError("INTERNAL_ERROR")),
    );
    renderRoleSettings();
    await editAndSave(user);
    await screen.findByText(SAVE_FAILED);
    await user.click(screen.getByRole("button", { name: "操作紀錄" }));
    const drawer = await screen.findByRole("dialog", { name: "操作紀錄" });
    expect(await within(drawer).findAllByRole("listitem")).toHaveLength(2);
    within(drawer).getByRole("button", { name: "關閉" }).focus();

    await user.keyboard("{Escape}");

    await expectClosedWithToastAndDraft();
  });
});

describe("the drawer and the rest of the page", () => {
  it("[06-02-S09] opens beside a saved matrix that cannot be shown, with no record added by those reads", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(ROLE_MATRIX_URL, () => roleMatrixError("ADMIN_ROLE_MATRIX_STORED_INVALID")),
      matrixChangesHandler(matrixChanges(2)),
    );
    renderRoleSettings();
    await screen.findByText("已儲存的權限設定有問題，整份無法顯示", {
      selector: "[data-slot=alert] *",
    });
    await user.click(screen.getByRole("button", { name: "重試" }));

    await user.click(screen.getByRole("button", { name: "操作紀錄" }));
    const drawer = await screen.findByRole("dialog", { name: "操作紀錄" });

    await waitFor(() => {
      expect(within(drawer).getAllByRole("listitem")).toHaveLength(2);
    });
  });

  it("reads from the first page again after a save that changed something", async () => {
    const user = userEvent.setup();
    let stored = defaultMatrix(3);
    let records = matrixChanges(2);
    server.use(
      http.get(ROLE_MATRIX_URL, () => HttpResponse.json(roleMatrixBody(stored))),
      http.get(ROLE_MATRIX_CHANGES_URL, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get("offset"));
        return HttpResponse.json(matrixChangesPage(records, offset, 20));
      }),
      http.put(ROLE_MATRIX_URL, () => {
        stored = defaultMatrix(4, [
          { roleKey: "project_leader", permissionKey: "annotation.review", allowed: true },
        ]);
        records = [
          matrixChange({ id: "3", actor: { name: "Admin Chen", deletedCode: null } }),
          ...records,
        ];
        return HttpResponse.json(roleMatrixSavedBody(true, stored));
      }),
    );
    renderRoleSettings();
    let drawer = await openDrawer(user);
    await waitFor(() => {
      expect(within(drawer).getAllByRole("listitem")).toHaveLength(2);
    });
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(
      screen.getByRole("checkbox", { name: "專案負責人 × 以 reviewer 模式執行審核" }),
    );
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await screen.findByRole("button", { name: "編輯" });
    historyReads = [];

    await user.click(screen.getByRole("button", { name: "操作紀錄" }));
    drawer = await screen.findByRole("dialog", { name: "操作紀錄" });

    await waitFor(() => {
      expect(within(drawer).getAllByRole("listitem")).toHaveLength(3);
    });
    expect(historyReads[0]).toBe("?limit=20&offset=0");
    expect(actors(drawer)[0]).toBe("操作者：Admin Chen");
  });

  it("stays open with the error and 重試 on a 401 while the sign-in is good", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse(SAMPLE_ADMIN)),
      http.get(ROLE_MATRIX_CHANGES_URL, () => roleMatrixError("AUTH_REQUIRED")),
    );
    renderRoleSettings();

    const drawer = await openDrawer(user);

    expect(await within(drawer).findByRole("button", { name: "重試" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "無法開啟角色權限設定" })).toBeNull();
  });

  it("closes and shows the denied screen on a 403 while still an admin, with no notice", async () => {
    const user = userEvent.setup();
    server.use(http.get(ROLE_MATRIX_CHANGES_URL, () => roleMatrixError("PERMISSION_DENIED")));
    const view = renderRoleSettings();

    await screen.findByRole("table", { name: "角色權限矩陣" });
    // The refusal can close the drawer before a test would see it open.
    await user.click(screen.getByRole("button", { name: "操作紀錄" }));

    expect(
      await screen.findByRole("heading", { level: 2, name: "無法開啟角色權限設定" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "操作紀錄" })).toBeNull();
    expect(view.notices).toEqual([]);
  });

  it("closes and shows nothing more on a 403 once no longer an admin (the guard moves the page)", async () => {
    const user = userEvent.setup();
    server.use(http.get(ROLE_MATRIX_CHANGES_URL, () => roleMatrixError("PERMISSION_DENIED")));
    const view = renderRoleSettings();
    await screen.findByRole("table", { name: "角色權限矩陣" });
    let rechecked = false;
    server.use(
      http.get(CURRENT_SESSION_URL, () => {
        rechecked = true;
        return HttpResponse.json(sessionBody(SPEC_MEMBER));
      }),
    );

    await user.click(screen.getByRole("button", { name: "操作紀錄" }));

    await waitFor(() => {
      expect(rechecked).toBe(true);
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "操作紀錄" })).toBeNull();
    });
    expect(screen.queryByRole("heading", { name: "無法開啟角色權限設定" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(view.notices).toEqual([]);
  });

  it("comes from the bottom below 768px", async () => {
    const user = userEvent.setup();
    server.use(matrixChangesHandler([]));
    renderRoleSettings({ sheetSide: "bottom" });

    const drawer = await openDrawer(user);

    expect(drawer).toHaveAttribute("data-side", "bottom");
  });
});

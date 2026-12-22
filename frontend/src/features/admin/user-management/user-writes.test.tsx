/**
 * Adding, editing, disabling, enabling and resending on the user management
 * page (spec 06-01 §新增帳號, §編輯帳號, §停用與啟用, §重發設定密碼信;
 * user-management design D8; ui-design §互動與表單, §提示文字). The fake
 * backend below keeps a list so the screen can be read after each write. Every
 * error message is a test-only string: a toast showing it word for word, next
 * to the page's own sentence, proves the code was not re-translated (A8).
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse, type HttpHandler } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ManagedUserData, UserCreateRequest } from "@/api/generated/label-suite.schemas";
import { server } from "@/test/msw-server";
import {
  ADMIN_ROW,
  DISABLED_ROW,
  INVITEE_ROW,
  MEMBER_ROW,
  SEEDER_ROW,
  SETUP_MAILS_URL,
  USERS_URL,
  USER_STATUS_URL,
  USER_URL,
  createdUserBody,
  managedUser,
  setupMailBody,
  updatedUserBody,
  userErrorBody,
  userErrorResponse,
  userPageBody,
} from "@/test/user-fixtures";

import { renderUserManagement } from "./render-user-management.test-helper";

/** The fake backend's accounts, newest first, and what it received. */
let accounts: ManagedUserData[] = [];
let received: { method: string; path: string; body: unknown }[] = [];

function listHandler(): HttpHandler {
  return http.get(USERS_URL, () => HttpResponse.json(userPageBody(accounts)));
}

beforeEach(() => {
  accounts = [INVITEE_ROW, DISABLED_ROW, MEMBER_ROW, ADMIN_ROW, SEEDER_ROW];
  received = [];
  server.events.removeAllListeners();
  server.events.on("request:start", ({ request }) => {
    if (request.method === "GET") return;
    void request
      .clone()
      .text()
      .then((text) => {
        received.push({
          method: request.method,
          path: new URL(request.url).pathname,
          body: text === "" ? null : (JSON.parse(text) as unknown),
        });
      });
  });
  server.use(listHandler());
});

/** The row of `name`, found by text: while a modal is open the table is aria-hidden. */
function rowOf(name: string): HTMLElement {
  const row = screen.getByText(name, { selector: "td" }).closest("tr");
  if (row === null) throw new Error(`no row for ${name}`);
  return row;
}

/**
 * The dialog keeps the shared look at `size`: 32px from its title to its
 * content (the panel's gap and this margin) and the shared line above the
 * actions, with no margin of its own (#1185).
 */
function expectSharedLook(dialog: HTMLElement, size: string): void {
  expect(dialog).toHaveAttribute("data-size", size);
  expect(dialog).not.toHaveClass("gap-0");
  const header = dialog.querySelector('[data-slot="dialog-header"]');
  expect(header).toHaveClass("mb-(--space-md)");
  const footer = dialog.querySelector('[data-slot="dialog-footer"]');
  expect(footer).toHaveClass("mt-(--space-sm)", "border-t", "pt-(--space-lg)");
}

async function openAdd(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await screen.findByRole("cell", { name: "Rachel Su" });
  await user.click(screen.getByRole("button", { name: "新增使用者" }));
  return screen.getByRole("dialog", { name: "新增使用者" });
}

async function fill(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  values: Partial<UserCreateRequest & { roleLabel: string }>,
): Promise<void> {
  const form = within(dialog);
  if (values.name !== undefined) {
    await user.clear(form.getByRole("textbox", { name: "姓名" }));
    if (values.name !== "") await user.click(form.getByRole("textbox", { name: "姓名" }));
    if (values.name !== "") await user.paste(values.name);
  }
  if (values.email !== undefined) {
    await user.clear(form.getByRole("textbox", { name: "電子郵件" }));
    if (values.email !== "") await user.click(form.getByRole("textbox", { name: "電子郵件" }));
    if (values.email !== "") await user.paste(values.email);
  }
  if (values.roleLabel !== undefined) {
    await user.selectOptions(form.getByRole("combobox", { name: "系統角色" }), values.roleLabel);
  }
}

function writes(): typeof received {
  return received;
}

describe("adding an account", () => {
  it("[06-01-S20] offers only name, Email and system role, and starts on the name", async () => {
    const user = userEvent.setup();
    renderUserManagement();
    const dialog = await openAdd(user);

    expect(within(dialog).getByRole("textbox", { name: "姓名" })).toHaveFocus();
    expect(
      within(dialog)
        .getAllByRole("textbox")
        .map((box) => box.getAttribute("type") ?? "text"),
    ).toEqual(["text", "email"]);
    expect(within(dialog).getAllByRole("combobox")).toHaveLength(1);
    expect(within(dialog).queryByText(/帳號狀態|啟用|停用/)).toBeNull();
  });

  it("keeps the shared dialog look at 520px, adding and editing (#1185)", async () => {
    const user = userEvent.setup();
    renderUserManagement();
    expectSharedLook(await openAdd(user), "default");
    await user.keyboard("{Escape}");

    await user.click(within(rowOf("Rachel Su")).getByRole("button", { name: /^編輯/ }));
    expectSharedLook(screen.getByRole("dialog", { name: "編輯使用者" }), "default");
  });

  it("sets the field labels in the meta type size, not a hardcoded 13px", async () => {
    const user = userEvent.setup();
    renderUserManagement();
    const dialog = await openAdd(user);

    const labels = within(dialog).getAllByText(/^(姓名|電子郵件)/, { selector: "label" });
    expect(labels).toHaveLength(2);
    for (const label of labels) {
      expect(label).toHaveClass("text-(length:--text-meta)");
      expect(label).not.toHaveClass("text-[13px]");
    }
  });

  it("[06-01-S17] points task roles to the task page and offers no task role", async () => {
    const user = userEvent.setup();
    renderUserManagement();
    const dialog = await openAdd(user);

    expect(
      within(dialog).getByText("任務角色（標記員、審核員等）在任務詳情頁個別指派"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("建立帳號後將寄送設定密碼信至此信箱")).toBeInTheDocument();
    const roles = within(within(dialog).getByRole("combobox", { name: "系統角色" })).getAllByRole(
      "option",
    );
    expect(roles.map((option) => option.textContent)).toEqual([
      "請選擇系統角色",
      "平台成員",
      "系統管理員",
    ]);
  });

  it("[06-01-S18] creates the account, says the mail went out, closes and shows it first on page 1", async () => {
    const user = userEvent.setup();
    const created = managedUser({
      id: "new",
      name: "Nina Ho",
      email: "nina@example.com",
      passwordSetupPending: true,
    });
    server.use(
      http.post(USERS_URL, () => {
        accounts = [created, ...accounts];
        return HttpResponse.json(createdUserBody(created), { status: 201 });
      }),
    );
    const view = renderUserManagement({ url: "/admin/user-management?q=n&page=2" });
    await screen.findByRole("cell", { name: "Rachel Su" });
    await user.click(screen.getByRole("button", { name: "新增使用者" }));
    const dialog = screen.getByRole("dialog", { name: "新增使用者" });

    await fill(user, dialog, { name: "Nina Ho", email: "nina@example.com", roleLabel: "平台成員" });
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(await screen.findByText("使用者已建立")).toBeInTheDocument();
    expect(screen.getByText("設定密碼信已寄出")).toBeInTheDocument();
    expect(view.notices.at(-1)?.variant).toBe("success");
    expect(view.location()).toBe("/admin/user-management?q=n");
    expect(await screen.findByRole("cell", { name: "Nina Ho" })).toBeInTheDocument();
    expect(within(rowOf("Nina Ho")).getByText("啟用")).toBeInTheDocument();
    expect(writes().at(-1)?.body).toEqual({
      name: "Nina Ho",
      email: "nina@example.com",
      role: "user",
    });
  });

  it("[06-01-S48] without a mail service, says so in the info colour and shows no link", async () => {
    const user = userEvent.setup();
    const created = managedUser({
      id: "new",
      name: "Nina Ho",
      passwordSetupPending: true,
      setupMailUnsent: true,
    });
    server.use(
      http.post(USERS_URL, () => {
        accounts = [created, ...accounts];
        return HttpResponse.json(createdUserBody(created, "not_configured"), { status: 201 });
      }),
    );
    const view = renderUserManagement();
    const dialog = await openAdd(user);
    await fill(user, dialog, { name: "Nina Ho", email: "nina@example.com", roleLabel: "平台成員" });
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    expect(await screen.findByText("使用者已建立，設定密碼信沒有寄出")).toBeInTheDocument();
    expect(
      screen.getByText(
        "這個部署沒有設定寄信服務。設定密碼連結已寫進伺服器紀錄，請從紀錄取出後轉給對方。",
      ),
    ).toBeInTheDocument();
    expect(view.notices.at(-1)?.variant).toBe("info");
    expect(screen.queryByText("設定密碼信寄送失敗")).toBeNull();
    expect(screen.queryByText(/reset-password|token=/)).toBeNull();
    expect(
      within(
        await screen
          .findByRole("cell", { name: "Nina Ho" })
          .then((cell) => cell.closest("tr") ?? cell),
      ).getByText("信未寄出"),
    ).toBeInTheDocument();
  });

  it.each([
    ["[06-01-S21] no Email", { name: "Nina Ho", email: "", roleLabel: "平台成員" }],
    [
      "[06-01-S22] a 101-character name",
      { name: "名".repeat(101), email: "nina@example.com", roleLabel: "平台成員" },
    ],
    [
      "[06-01-S23] a 255-character Email",
      { name: "Nina Ho", email: `${"a".repeat(243)}@example.com`, roleLabel: "平台成員" },
    ],
    ["[06-01-S25] no system role picked", { name: "Nina Ho", email: "nina@example.com" }],
  ])("%s: sends nothing, shows FM-03 and keeps what was typed", async (_label, values) => {
    const user = userEvent.setup();
    renderUserManagement();
    const dialog = await openAdd(user);
    expect(within(dialog).getByRole("combobox", { name: "系統角色" })).toHaveValue("");

    await fill(user, dialog, values);
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    expect(await screen.findByText("請填寫姓名與有效 Email")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "新增使用者" })).toBeInTheDocument();
    expect(within(dialog).getByRole("textbox", { name: "姓名" })).toHaveValue(values.name);
    expect(within(dialog).getByRole("textbox", { name: "電子郵件" })).toHaveValue(values.email);
    expect(within(dialog).getByRole("textbox", { name: "姓名" })).not.toHaveAttribute("maxlength");
    expect(writes()).toEqual([]);
  });

  it("[06-01-S24] sends a 100-character name and a 254-character Email whole, and lists them whole", async () => {
    const user = userEvent.setup();
    const name = "名".repeat(100);
    const email = `${"a".repeat(242)}@example.com`;
    server.use(
      http.post(USERS_URL, () => {
        const created = managedUser({ id: "long", name, email, passwordSetupPending: true });
        accounts = [created, ...accounts];
        return HttpResponse.json(createdUserBody(created), { status: 201 });
      }),
    );
    renderUserManagement();
    const dialog = await openAdd(user);
    await fill(user, dialog, { name, email, roleLabel: "系統管理員" });
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    expect(await screen.findByRole("cell", { name })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: email })).toBeInTheDocument();
    expect(writes().at(-1)?.body).toEqual({ name, email, role: "super_admin" });
  });

  it("[06-01-S26] shows the backend's Email-exists message as the title and the typed Email under it, keeping the form", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(USERS_URL, () =>
        userErrorResponse("ACCOUNT_USER_EMAIL_EXISTS", 409, "測試用：信箱重複"),
      ),
    );
    renderUserManagement();
    const dialog = await openAdd(user);
    await fill(user, dialog, { name: "Ann", email: "ann@example.com", roleLabel: "平台成員" });
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    const toast = await toastWith("測試用：信箱重複");
    expect(within(toast).getByText("ann@example.com")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "新增使用者" })).toBeInTheDocument();
    expect(within(dialog).getByRole("textbox", { name: "姓名" })).toHaveValue("Ann");
    expect(within(dialog).getByRole("button", { name: "儲存" })).toHaveFocus();
  });

  it("[06-01-S27] shows the backend's mail-failed message with ER-03, keeps the form, and lists no new account", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(USERS_URL, () =>
        userErrorResponse("ACCOUNT_SETUP_MAIL_FAILED", 503, "測試用：寄不出去"),
      ),
    );
    renderUserManagement();
    const dialog = await openAdd(user);
    await fill(user, dialog, { name: "Nina Ho", email: "nina@example.com", roleLabel: "平台成員" });
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    const toast = await toastWith("測試用：寄不出去");
    expect(within(toast).getByText("帳號未建立，請稍後再試")).toBeInTheDocument();
    expect(within(dialog).getByRole("textbox", { name: "電子郵件" })).toHaveValue(
      "nina@example.com",
    );
    expect(screen.queryByRole("cell", { name: "Nina Ho" })).toBeNull();
  });

  it("keeps the error toast readable and closable while the dialog stays open", async () => {
    const user = userEvent.setup();
    renderUserManagement();
    const dialog = await openAdd(user);
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    const toast = await toastWith("請填寫姓名與有效 Email");
    expect(toast.closest("[aria-hidden='true']")).toBeNull();
    await user.click(within(toast).getByRole("button", { name: "關閉通知" }));

    await waitFor(() => {
      expect(screen.queryByText("請填寫姓名與有效 Email")).toBeNull();
    });
    expect(screen.getByRole("dialog", { name: "新增使用者" })).toBeInTheDocument();
  });

  it("locks every way out while sending, and closes on Esc afterwards without saving what was typed", async () => {
    const user = userEvent.setup();
    let answer: (response: Response) => void = () => undefined;
    server.use(
      http.post(
        USERS_URL,
        () =>
          new Promise<Response>((resolve) => {
            answer = resolve;
          }),
      ),
    );
    renderUserManagement();
    const dialog = await openAdd(user);
    await fill(user, dialog, { name: "Nina Ho", email: "nina@example.com", roleLabel: "平台成員" });
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    const save = within(dialog).getByRole("button", { name: "儲存" });
    await waitFor(() => {
      expect(save).toHaveAttribute("aria-busy", "true");
    });
    expect(within(dialog).getByRole("button", { name: "取消" })).toBeDisabled();
    await user.keyboard("{Escape}");
    await user.click(save);
    expect(screen.getByRole("dialog", { name: "新增使用者" })).toBeInTheDocument();
    expect(writes().filter((write) => write.method === "POST")).toHaveLength(1);

    answer(userErrorResponse("ACCOUNT_USER_EMAIL_EXISTS", 409, "測試用：信箱重複"));
    await toastWith("測試用：信箱重複");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await user.click(screen.getByRole("button", { name: "新增使用者" }));
    expect(within(screen.getByRole("dialog")).getByRole("textbox", { name: "姓名" })).toHaveValue(
      "",
    );
  });
});

/** The toast whose title is `title`. */
async function toastWith(title: string): Promise<HTMLElement> {
  const text = await screen.findByText(title);
  const toast = text.closest<HTMLElement>('[data-slot="toast"]');
  if (toast === null) throw new Error(`"${title}" is not in a toast`);
  return toast;
}

async function openEdit(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
): Promise<HTMLElement> {
  await screen.findByRole("cell", { name });
  await user.click(within(rowOf(name)).getByRole("button", { name: `編輯 ${name}` }));
  return screen.getByRole("dialog", { name: "編輯使用者" });
}

function editHandler(
  change: (user: ManagedUserData, body: UserCreateRequest) => ManagedUserData,
  signedOut = false,
): HttpHandler {
  return http.put(USER_URL, async ({ request, params }) => {
    const body = (await request.json()) as UserCreateRequest;
    const target = accounts.find((account) => account.id === params.userId);
    if (target === undefined) return userErrorResponse("NOT_FOUND", 404);
    const saved = change(target, body);
    accounts = accounts.map((account) => (account.id === saved.id ? saved : account));
    return HttpResponse.json(updatedUserBody(saved, signedOut));
  });
}

describe("editing an account", () => {
  it("[06-01-S20] fills in the row's values, with no status field and no role placeholder", async () => {
    const user = userEvent.setup();
    renderUserManagement();
    const dialog = await openEdit(user, "Alex Wang");

    expect(within(dialog).getByRole("textbox", { name: "姓名" })).toHaveValue("Alex Wang");
    expect(within(dialog).getByRole("textbox", { name: "電子郵件" })).toHaveValue(
      "alex.wang@example.com",
    );
    expect(within(dialog).getByRole("combobox", { name: "系統角色" })).toHaveValue("user");
    expect(
      within(within(dialog).getByRole("combobox", { name: "系統角色" })).getAllByRole("option"),
    ).toHaveLength(2);
    expect(within(dialog).queryByText(/任務角色|建立帳號後將寄送/)).toBeNull();
  });

  it("[06-01-S30] saves a new name, says 帳號資訊已更新 and lists the new name", async () => {
    const user = userEvent.setup();
    server.use(editHandler((target, body) => ({ ...target, ...body })));
    renderUserManagement();
    const dialog = await openEdit(user, "Alex Wang");
    await fill(user, dialog, { name: "Alex Wong" });
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    expect(await screen.findByText("帳號資訊已更新")).toBeInTheDocument();
    expect(await screen.findByRole("cell", { name: "Alex Wong" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("[06-01-S32] makes a member a system admin, shown in screen words", async () => {
    const user = userEvent.setup();
    server.use(editHandler((target, body) => ({ ...target, ...body })));
    renderUserManagement();
    const dialog = await openEdit(user, "Alex Wang");
    await fill(user, dialog, { roleLabel: "系統管理員" });
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    await screen.findByText("帳號資訊已更新");
    await waitFor(() => {
      expect(within(rowOf("Alex Wang")).getByText("系統管理員")).toBeInTheDocument();
    });
    expect(writes().at(-1)?.body).toMatchObject({ role: "super_admin" });
  });

  it("adds no TS-06 when the saved account is no longer waiting for a link, whatever the list showed", async () => {
    const user = userEvent.setup();
    // The list still shows Rachel as pending; meanwhile she set a password.
    server.use(
      editHandler((target, body) => ({ ...target, ...body, passwordSetupPending: false })),
    );
    renderUserManagement();
    const dialog = await openEdit(user, "Rachel Su");
    await fill(user, dialog, { email: "rachel.new@example.com" });
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    const toast = await toastWith("帳號資訊已更新");
    expect(within(toast).queryByText(/原本的設定密碼連結已失效/)).toBeNull();
  });

  it("adds TS-06 when an active invitee's Email changed", async () => {
    const user = userEvent.setup();
    server.use(editHandler((target, body) => ({ ...target, ...body })));
    renderUserManagement();
    const dialog = await openEdit(user, "Rachel Su");
    await fill(user, dialog, { email: "rachel.new@example.com" });
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    const toast = await toastWith("帳號資訊已更新");
    expect(
      within(toast).getByText(
        "原本的設定密碼連結已失效。請在這一列點「重發設定密碼信」，為新的電子郵件產生新連結。",
      ),
    ).toBeInTheDocument();
  });

  it.each([
    [
      "[06-01-S33] the Seeder admin",
      "Iris Tsai",
      "ACCOUNT_SEEDER_PROTECTED",
      "Seeder 管理員不可降為平台成員",
    ],
    [
      "[06-01-S34] the last active system admin",
      "Admin Chen",
      "ACCOUNT_LAST_ADMIN",
      "無法改為平台成員",
    ],
  ])(
    "refuses demoting %s with the page's title over the backend's message, keeping the form",
    async (_label, name, code, title) => {
      const user = userEvent.setup();
      server.use(http.put(USER_URL, () => userErrorResponse(code, 409, `測試用：${code}`)));
      renderUserManagement();
      const dialog = await openEdit(user, name);
      await fill(user, dialog, { roleLabel: "平台成員" });
      await user.click(within(dialog).getByRole("button", { name: "儲存" }));

      const toast = await toastWith(title);
      expect(within(toast).getByText(`測試用：${code}`)).toBeInTheDocument();
      expect(within(dialog).getByRole("combobox", { name: "系統角色" })).toHaveValue("user");
      expect(screen.getByRole("dialog", { name: "編輯使用者" })).toBeInTheDocument();
      expect(within(rowOf(name)).getByText("系統管理員")).toBeInTheDocument();
    },
  );

  it("shows ER-13 and ER-14 for a write conflict, not the backend's sentence, and reads the list again", async () => {
    const user = userEvent.setup();
    let reads = 0;
    server.use(
      http.get(USERS_URL, () => {
        reads += 1;
        return HttpResponse.json(userPageBody(accounts));
      }),
      http.put(USER_URL, () => userErrorResponse("ACCOUNT_UPDATE_CONFLICT", 409, "測試用：衝突")),
    );
    renderUserManagement();
    const dialog = await openEdit(user, "Alex Wang");
    const before = reads;
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    const toast = await toastWith("這次的變更沒有儲存");
    expect(
      within(toast).getByText("同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。"),
    ).toBeInTheDocument();
    expect(screen.queryByText("測試用：衝突")).toBeNull();
    await waitFor(() => {
      expect(reads).toBeGreaterThan(before);
    });
  });

  it("[06-01-S53] shows ER-13 and ER-15 for a 500, whatever the backend said, keeping the form", async () => {
    const user = userEvent.setup();
    server.use(
      http.put(USER_URL, () => userErrorResponse("INTERNAL_ERROR", 500, "測試用：伺服器錯誤")),
    );
    renderUserManagement();
    const dialog = await openEdit(user, "Alex Wang");
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    const toast = await toastWith("這次的變更沒有儲存");
    expect(
      within(toast).getByText("平台暫時沒有回應，帳號維持原狀。請稍後再試。"),
    ).toBeInTheDocument();
    expect(screen.queryByText("測試用：伺服器錯誤")).toBeNull();
    expect(screen.getByRole("dialog", { name: "編輯使用者" })).toBeInTheDocument();
  });

  it("shows ER-16 and ER-17 when the account is gone, closes the form and reads the list again", async () => {
    const user = userEvent.setup();
    server.use(
      http.put(USER_URL, () => {
        accounts = accounts.filter((account) => account.id !== MEMBER_ROW.id);
        return userErrorResponse("NOT_FOUND", 404, "測試用：找不到");
      }),
    );
    renderUserManagement();
    const dialog = await openEdit(user, "Alex Wang");
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    const toast = await toastWith("找不到這個帳號");
    expect(within(toast).getByText("列表已重新整理。")).toBeInTheDocument();
    expect(screen.queryByText("測試用：找不到")).toBeNull();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await waitFor(() => {
      expect(screen.queryByRole("cell", { name: "Alex Wang" })).toBeNull();
    });
  });

  it("[01-05-S18] goes to sign-in, with no toast, after changing the admin's own Email", async () => {
    const user = userEvent.setup();
    server.use(editHandler((target, body) => ({ ...target, ...body }), true));
    const view = renderUserManagement();
    const dialog = await openEdit(user, "Admin Chen");
    await fill(user, dialog, { email: "admin.new@example.com" });
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(view.onSignedOut).toHaveBeenCalledTimes(1);
    });
    expect(view.notices).toEqual([]);
  });
});

function statusHandler(signedOut = false): HttpHandler {
  return http.put(USER_STATUS_URL, async ({ request, params }) => {
    const { status } = (await request.json()) as { status: "active" | "inactive" };
    const target = accounts.find((account) => account.id === params.userId);
    if (target === undefined) return userErrorResponse("NOT_FOUND", 404);
    const saved = { ...target, status };
    accounts = accounts.map((account) => (account.id === saved.id ? saved : account));
    return HttpResponse.json(updatedUserBody(saved, signedOut));
  });
}

describe("disabling and enabling", () => {
  it("[06-01-S35] confirms in an alertdialog that starts on 停用, then lists the account as disabled", async () => {
    const user = userEvent.setup();
    server.use(statusHandler());
    renderUserManagement();
    await screen.findByRole("cell", { name: "Alex Wang" });
    await user.click(within(rowOf("Alex Wang")).getByRole("button", { name: "停用 Alex Wang" }));

    const confirm = screen.getByRole("alertdialog", { name: "停用帳號" });
    expect(confirm).toHaveAccessibleDescription(
      "停用帳號後，對方會立即無法登入，所有登入中的狀態一併失效。",
    );
    expect(within(confirm).getByText("Alex Wang").tagName).toBe("STRONG");
    expect(confirm).toHaveTextContent("確定要停用 Alex Wang 的帳號嗎？");
    expect(within(confirm).getByRole("button", { name: "停用" })).toHaveFocus();
    await user.keyboard("{Enter}");

    const toast = await toastWith("帳號已停用");
    expect(
      within(toast).getByText("Alex Wang 已無法登入，所有登入中的狀態都已失效。"),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(within(rowOf("Alex Wang")).getByText("停用")).toBeInTheDocument();
    });
    expect(writes().at(-1)?.body).toEqual({ status: "inactive" });
  });

  it("keeps the shared dialog look at 400px, its title in the error colour (#1185)", async () => {
    const user = userEvent.setup();
    renderUserManagement();
    await screen.findByRole("cell", { name: "Rachel Su" });

    await user.click(within(rowOf("Rachel Su")).getByRole("button", { name: /^停用/ }));

    const dialog = screen.getByRole("alertdialog", { name: "停用帳號" });
    expectSharedLook(dialog, "sm");
    expect(within(dialog).getByRole("heading", { name: "停用帳號" })).toHaveClass("text-error");
  });

  it("[06-01-S36] closes on 取消 and on Esc, not on a click outside, and keeps the account active", async () => {
    const user = userEvent.setup();
    renderUserManagement();
    await screen.findByRole("cell", { name: "Alex Wang" });
    const trigger = within(rowOf("Alex Wang")).getByRole("button", { name: "停用 Alex Wang" });

    await user.click(trigger);
    const overlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');
    if (overlay !== null) await user.click(overlay);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });

    await user.click(trigger);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(within(rowOf("Alex Wang")).getByText("啟用")).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("[06-01-S43] warns with DS-02 on the admin's own row, and 取消 leaves them on the list", async () => {
    const user = userEvent.setup();
    const view = renderUserManagement();
    await screen.findByRole("cell", { name: "Admin Chen" });
    await user.click(within(rowOf("Admin Chen")).getByRole("button", { name: "停用 Admin Chen" }));

    expect(screen.getByRole("alertdialog")).toHaveAccessibleDescription(
      "這是你自己的帳號。停用後你會立即登出並回到登入頁，之後要由另一位系統管理員重新啟用才能再登入。",
    );
    await user.click(screen.getByRole("button", { name: "取消" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("cell", { name: "Admin Chen" })).toBeInTheDocument();
    expect(view.onSignedOut).not.toHaveBeenCalled();
  });

  it("[06-01-S42] forgets the session without a toast after disabling the admin's own account", async () => {
    const user = userEvent.setup();
    server.use(statusHandler(true));
    const view = renderUserManagement();
    await screen.findByRole("cell", { name: "Admin Chen" });
    await user.click(within(rowOf("Admin Chen")).getByRole("button", { name: "停用 Admin Chen" }));
    await user.click(screen.getByRole("button", { name: "停用" }));

    await waitFor(() => {
      expect(view.onSignedOut).toHaveBeenCalledTimes(1);
    });
    expect(view.notices).toEqual([]);
  });

  it.each([
    ["[06-01-S40] the last active system admin", "ACCOUNT_LAST_ADMIN", "無法停用這個帳號"],
    [
      "[06-01-S38] the Seeder admin, refused by the backend",
      "ACCOUNT_SEEDER_PROTECTED",
      "Seeder 管理員不可停用",
    ],
  ])(
    "refuses disabling %s with the page's title over the backend's message",
    async (_label, code, title) => {
      const user = userEvent.setup();
      server.use(http.put(USER_STATUS_URL, () => userErrorResponse(code, 409, `測試用：${code}`)));
      renderUserManagement();
      await screen.findByRole("cell", { name: "Alex Wang" });
      await user.click(within(rowOf("Alex Wang")).getByRole("button", { name: "停用 Alex Wang" }));
      await user.click(screen.getByRole("button", { name: "停用" }));

      const toast = await toastWith(title);
      expect(within(toast).getByText(`測試用：${code}`)).toBeInTheDocument();
      expect(within(rowOf("Alex Wang")).getByText("啟用")).toBeInTheDocument();
    },
  );

  it("[06-01-S37] enables a disabled account at once, says 帳號已重新啟用 with the name, and lists it active", async () => {
    const user = userEvent.setup();
    server.use(statusHandler());
    renderUserManagement();
    await screen.findByRole("cell", { name: "Jason Huang" });
    await user.click(
      within(rowOf("Jason Huang")).getByRole("button", { name: "啟用 Jason Huang" }),
    );

    const toast = await toastWith("帳號已重新啟用");
    expect(within(toast).getByText("Jason Huang")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => {
      expect(within(rowOf("Jason Huang")).getByText("啟用")).toBeInTheDocument();
    });
  });

  it("locks only the row being enabled while its request is in flight", async () => {
    const user = userEvent.setup();
    let answer: (response: Response) => void = () => undefined;
    server.use(
      http.put(
        USER_STATUS_URL,
        () =>
          new Promise<Response>((resolve) => {
            answer = resolve;
          }),
      ),
    );
    renderUserManagement();
    await screen.findByRole("cell", { name: "Jason Huang" });
    const enable = within(rowOf("Jason Huang")).getByRole("button", { name: "啟用 Jason Huang" });
    await user.click(enable);

    await waitFor(() => {
      expect(enable).toHaveAttribute("aria-busy", "true");
    });
    expect(
      within(rowOf("Jason Huang")).getByRole("button", { name: "編輯 Jason Huang" }),
    ).toBeDisabled();
    expect(
      within(rowOf("Alex Wang")).getByRole("button", { name: "編輯 Alex Wang" }),
    ).toBeEnabled();
    answer(HttpResponse.json(updatedUserBody({ ...DISABLED_ROW, status: "active" })));
    await toastWith("帳號已重新啟用");
  });
});

describe("resending the set-password mail", () => {
  it("[06-01-S45] resends at once and says 設定密碼信已寄出 with the address", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(SETUP_MAILS_URL, () => HttpResponse.json(setupMailBody("sent"), { status: 201 })),
    );
    renderUserManagement();
    await screen.findByRole("cell", { name: "Rachel Su" });
    await user.click(
      within(rowOf("Rachel Su")).getByRole("button", { name: "重發設定密碼信 Rachel Su" }),
    );

    const toast = await toastWith("設定密碼信已寄出");
    expect(within(toast).getByText("rachel.su@example.com")).toBeInTheDocument();
    expect(writes().at(-1)).toMatchObject({ method: "POST", body: {} });
  });

  it("[06-01-S49] without a mail service, says the new link is in the server log, in the info colour", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(SETUP_MAILS_URL, () =>
        HttpResponse.json(setupMailBody("not_configured"), { status: 201 }),
      ),
    );
    const view = renderUserManagement();
    await screen.findByRole("cell", { name: "Rachel Su" });
    await user.click(
      within(rowOf("Rachel Su")).getByRole("button", { name: "重發設定密碼信 Rachel Su" }),
    );

    const toast = await toastWith("已產生新的設定密碼連結，信沒有寄出");
    expect(
      within(toast).getByText(
        "這個部署沒有設定寄信服務。舊連結已失效，新連結在伺服器紀錄裡，請轉給對方。",
      ),
    ).toBeInTheDocument();
    expect(view.notices.at(-1)?.variant).toBe("info");
  });

  it("[06-01-S47] shows the backend's mail-failed message with ER-04", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(SETUP_MAILS_URL, () =>
        userErrorResponse("ACCOUNT_SETUP_MAIL_FAILED", 503, "測試用：寄不出去"),
      ),
    );
    renderUserManagement();
    await screen.findByRole("cell", { name: "Rachel Su" });
    await user.click(
      within(rowOf("Rachel Su")).getByRole("button", { name: "重發設定密碼信 Rachel Su" }),
    );

    const toast = await toastWith("測試用：寄不出去");
    expect(within(toast).getByText("原連結仍然有效，請稍後再試")).toBeInTheDocument();
  });

  it("shows the backend's refusal with ER-06 and reads the list again, where the button is gone", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(SETUP_MAILS_URL, () => {
        accounts = accounts.map((account) =>
          account.id === INVITEE_ROW.id ? { ...account, passwordSetupPending: false } : account,
        );
        return userErrorResponse("ACCOUNT_SETUP_NOT_PENDING", 409, "測試用：不能重發");
      }),
    );
    renderUserManagement();
    await screen.findByRole("cell", { name: "Rachel Su" });
    await user.click(
      within(rowOf("Rachel Su")).getByRole("button", { name: "重發設定密碼信 Rachel Su" }),
    );

    const toast = await toastWith("測試用：不能重發");
    expect(
      within(toast).getByText(
        "這個帳號已經可以登入，或目前是停用狀態；停用中的帳號要先啟用才能重發。列表已重新整理。",
      ),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        within(rowOf("Rachel Su")).queryByRole("button", { name: /重發設定密碼信/ }),
      ).toBeNull();
    });
  });
});

describe("a refusal for lack of access", () => {
  it("[06-01-S07] shows nothing for a 403 on a write, keeps the account as it was, and hands over to the guard", async () => {
    const user = userEvent.setup();
    server.use(http.put(USER_STATUS_URL, () => userErrorResponse("PERMISSION_DENIED", 403)));
    const view = renderUserManagement();
    await screen.findByRole("cell", { name: "Alex Wang" });
    await user.click(within(rowOf("Alex Wang")).getByRole("button", { name: "停用 Alex Wang" }));
    await user.click(screen.getByRole("button", { name: "停用" }));

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(view.notices).toEqual([]);
    expect(screen.queryByText(/@example\.com/)).toBeNull();
  });
});

describe("the trace id in a write's error toast (error-trace-id)", () => {
  /** An error envelope with `code`, `status` and `traceId`. */
  function traced(code: string, status: number, message: string, traceId = "9c1d7e2a"): Response {
    return HttpResponse.json({ ...userErrorBody(code, message), traceId }, { status });
  }

  it("[07-01-S81] 錯誤提示附上追蹤碼: the last row of the toast, still there after 60 seconds", async () => {
    const user = userEvent.setup();
    server.use(http.put(USER_STATUS_URL, () => traced("INTERNAL_ERROR", 500, "x")));
    renderUserManagement();
    await screen.findByRole("cell", { name: "Alex Wang" });
    await user.click(within(rowOf("Alex Wang")).getByRole("button", { name: "停用 Alex Wang" }));
    await user.click(
      within(screen.getByRole("alertdialog", { name: "停用帳號" })).getByRole("button", {
        name: "停用",
      }),
    );

    const toast = await toastWith("這次的變更沒有儲存");
    expect(toast).toHaveTextContent(
      /^這次的變更沒有儲存平台暫時沒有回應，帳號維持原狀。請稍後再試。追蹤碼：9c1d7e2a複製/,
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
    } finally {
      vi.useRealTimers();
    }
    expect(screen.getByText("這次的變更沒有儲存")).toBeInTheDocument();
    expect(within(toast).getByRole("button", { name: "複製追蹤碼" })).toBeInTheDocument();
  });

  it("設定密碼信寄送失敗的提示附上追蹤碼, keeping the dialog and listing no new account", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(USERS_URL, () => traced("ACCOUNT_SETUP_MAIL_FAILED", 503, "設定密碼信寄送失敗")),
    );
    renderUserManagement();
    const dialog = await openAdd(user);
    await fill(user, dialog, { name: "Nina Ho", email: "nina@example.com", roleLabel: "平台成員" });
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    const toast = await toastWith("設定密碼信寄送失敗");
    expect(toast).toHaveTextContent(/追蹤碼：9c1d7e2a複製$/);
    expect(within(dialog).getByRole("textbox", { name: "電子郵件" })).toHaveValue(
      "nina@example.com",
    );
    expect(screen.queryByRole("cell", { name: "Nina Ho" })).toBeNull();
  });

  it("使用者管理頁原規格自己的提示不附追蹤碼: a 409 ACCOUNT_UPDATE_CONFLICT", async () => {
    const user = userEvent.setup();
    server.use(http.put(USER_STATUS_URL, () => traced("ACCOUNT_UPDATE_CONFLICT", 409, "x")));
    renderUserManagement();
    await screen.findByRole("cell", { name: "Alex Wang" });
    await user.click(within(rowOf("Alex Wang")).getByRole("button", { name: "停用 Alex Wang" }));
    await user.click(
      within(screen.getByRole("alertdialog", { name: "停用帳號" })).getByRole("button", {
        name: "停用",
      }),
    );

    const toast = await toastWith("這次的變更沒有儲存");
    expect(toast).toHaveTextContent(
      "同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。",
    );
    expect(toast).not.toHaveTextContent("追蹤碼");
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});

/**
 * The register page (spec self-registration, the register-page side;
 * frontend-i18n「註冊頁的錯誤橫幅不顯示後端訊息」; self-register ui-design
 * §元件樹 › 註冊頁, §畫面狀態, §送出結果對到畫面, §無障礙與鍵盤). Rendered behind
 * PublicOnlyRoute in a memory router, so the guard's session query runs as in
 * the app; the real sign-in page sits at /account/login for the way back.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { i18n, LANGUAGE_STORAGE_KEY, readStoredLanguage } from "@/lib/i18n";
import { errorBody } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  AUTH_OPTIONS_URL,
  REGISTRATIONS_URL,
  accountErrorBody,
  authOptionsHandler,
  registrationAcceptedResponse,
  signedOutHandlers,
} from "@/test/session-fixtures";

import { LoginView } from "../login/login-view";
import { RegisterView } from "./register-view";
import { PublicOnlyRoute } from "../route-guards";

type Router = ReturnType<typeof createMemoryRouter>;
type User = ReturnType<typeof userEvent.setup>;

const STRONG = "Secret123";

const GOOD = { name: "王小明", email: "user@example.com", password: STRONG };

/**
 * The password and its confirmation as one object, so the field names never
 * sit beside a literal value.
 */
function pair(
  first: string,
  second: string = first,
): { password: string; confirmPassword: string } {
  return { password: first, confirmPassword: second };
}

/** Renders the register page at /account/register. */
function renderRegister(): Router {
  const router = createMemoryRouter(
    [
      {
        element: <PublicOnlyRoute />,
        children: [
          { path: "/account/register", element: <RegisterView /> },
          { path: "/account/login", element: <LoginView /> },
        ],
      },
      { path: "/dashboard/dashboard", element: <p>landing</p> },
    ],
    { initialEntries: ["/account/register"] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider useTransitions={false} router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/** The register card with its form, once the options have arrived. */
async function formCard(): Promise<HTMLElement> {
  const region = await screen.findByRole("region", { name: "建立帳號" });
  await within(region).findByRole("button", { name: "建立帳號" });
  return region;
}

/** The four fields, by their visible labels. */
function fields() {
  return {
    name: screen.getByLabelText("姓名"),
    email: screen.getByLabelText("電子郵件"),
    password: screen.getByLabelText("密碼"),
    confirmPassword: screen.getByLabelText("確認密碼"),
  };
}

/** Types each given value into its field; empty strings are skipped. */
async function fill(
  user: User,
  values: { name?: string; email?: string; password?: string; confirmPassword?: string },
): Promise<void> {
  const { name, email, password, confirmPassword } = fields();
  if (values.name) await enter(user, name, values.name);
  if (values.email) await enter(user, email, values.email);
  if (values.password) await enter(user, password, values.password);
  if (values.confirmPassword) await enter(user, confirmPassword, values.confirmPassword);
}

/**
 * Types `value` into `field`; a long value is pasted instead, because typing
 * hundreds of keys one by one can outrun the test timeout on a loaded machine.
 */
async function enter(user: User, field: HTMLElement, value: string): Promise<void> {
  if (value.length <= 40) {
    await user.type(field, value);
    return;
  }
  await user.click(field);
  await user.paste(value);
}

/** Fills the four fields with good values. */
async function fillGood(user: User): Promise<void> {
  await fill(user, { ...GOOD, confirmPassword: GOOD.password });
}

/** Counts the registration requests, records their bodies and answers with `respond`. */
function countRegistrations(respond: () => Response | Promise<Response>): {
  count: () => number;
  bodies: unknown[];
} {
  const bodies: unknown[] = [];
  server.use(
    http.post(REGISTRATIONS_URL, async ({ request }) => {
      const body: unknown = await request.json();
      bodies.push(body);
      return respond();
    }),
  );
  return { count: () => bodies.length, bodies };
}

/** An answer that never arrives. */
async function never(): Promise<Response> {
  await delay("infinite");
  return HttpResponse.error();
}

/** Counts the sign-in options requests and answers with `respond`. */
function countOptions(respond: () => Response | Promise<Response>): { count: () => number } {
  let requests = 0;
  server.use(
    http.get(AUTH_OPTIONS_URL, () => {
      requests += 1;
      return respond();
    }),
  );
  return { count: () => requests };
}

/** The sign-in options body with self-registration on or off. */
function optionsResponse(selfRegistrationEnabled: boolean): Response {
  return HttpResponse.json({
    success: true,
    code: "OK",
    message: "Success",
    data: { googleEnabled: false, selfRegistrationEnabled },
    timestamp: "2026-11-29T08:00:00.000Z",
    traceId: "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f",
  });
}

beforeEach(() => {
  server.use(...signedOutHandlers(), authOptionsHandler());
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.title = "";
});

describe("註冊頁依部署設定顯示表單或說明卡", () => {
  it("[01-02-S01] 註冊頁顯示四個欄位與返回登入: shows the card's parts in prototype order", async () => {
    renderRegister();
    const region = await formCard();

    const order = [
      within(region).getByRole("heading", { level: 1, name: "建立帳號" }),
      within(region).getByText("填寫以下資訊以建立你的帳號"),
      within(region).getByLabelText("姓名"),
      within(region).getByLabelText("電子郵件"),
      within(region).getByLabelText("密碼"),
      within(region).getByText("至少 8 個字元，含大寫英文、小寫英文與數字"),
      within(region).getByLabelText("確認密碼"),
      within(region).getByRole("button", { name: "建立帳號" }),
      within(region).getByText("已有帳號？"),
      within(region).getByRole("link", { name: "返回登入" }),
    ];
    for (let index = 1; index < order.length; index += 1) {
      const previous = order[index - 1];
      const next = order[index];
      if (previous === undefined || next === undefined) throw new Error("missing element");
      expect(
        previous.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    const { name, email, password, confirmPassword } = fields();
    expect(name).toHaveAttribute("autocomplete", "name");
    expect(email).toHaveAttribute("autocomplete", "email");
    expect(password).toHaveAttribute("autocomplete", "new-password");
    expect(confirmPassword).toHaveAttribute("autocomplete", "new-password");
    expect(name).not.toHaveFocus();
  });

  it("[01-02-S40] 有設定寄信服務時註冊頁照舊: has the form and no closed notice", async () => {
    renderRegister();
    await formCard();

    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(screen.queryByText("目前不開放自行註冊")).not.toBeInTheDocument();
  });

  it("沒有設定寄信服務時註冊頁顯示說明卡: shows the closed notice without a subtitle", async () => {
    server.use(authOptionsHandler({ googleEnabled: true, selfRegistrationEnabled: false }));
    renderRegister();

    const region = await screen.findByRole("region", { name: "建立帳號" });
    const heading = await within(region).findByRole("heading", {
      level: 1,
      name: "目前不開放自行註冊",
    });
    expect(
      within(region).getByText(
        "這個 Label Suite 還沒有設定寄信服務，無法寄出驗證信，所以暫停自行註冊。",
      ),
    ).toBeInTheDocument();
    expect(
      within(region).getByText("需要帳號的話，請聯絡系統管理員為你建立帳號。"),
    ).toBeInTheDocument();
    expect(within(region).getByRole("link", { name: "回到登入" })).toBeInTheDocument();
    expect(heading.nextElementSibling).toBeNull();
    expect(within(region).queryByText("填寫以下資訊以建立你的帳號")).not.toBeInTheDocument();
    expect(heading).not.toHaveFocus();
  });

  it("說明卡上沒有註冊表單: has no field, no submit and no back row", async () => {
    server.use(authOptionsHandler({ googleEnabled: false, selfRegistrationEnabled: false }));
    renderRegister();
    const region = await screen.findByRole("region", { name: "建立帳號" });
    await within(region).findByRole("heading", { name: "目前不開放自行註冊" });

    expect(within(region).queryByRole("textbox")).not.toBeInTheDocument();
    expect(within(region).queryByLabelText("密碼")).not.toBeInTheDocument();
    expect(within(region).queryByLabelText("確認密碼")).not.toBeInTheDocument();
    expect(within(region).queryByRole("button", { name: "建立帳號" })).not.toBeInTheDocument();
    expect(within(region).queryByText("已有帳號？")).not.toBeInTheDocument();
    expect(within(region).queryByRole("link", { name: "返回登入" })).not.toBeInTheDocument();
  });

  it("讀不到寄信設定時先顯示表單: a 503 shows the form and no banner", async () => {
    server.use(
      http.get(AUTH_OPTIONS_URL, () =>
        HttpResponse.json(errorBody({ code: "DATABASE_UNAVAILABLE" }), { status: 503 }),
      ),
    );
    renderRegister();
    await formCard();

    expect(screen.getByLabelText("姓名")).toBeInTheDocument();
    expect(screen.queryByText("目前不開放自行註冊")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("讀取設定中只顯示骨架: shows a skeleton named 載入中 and no field", async () => {
    server.use(http.get(AUTH_OPTIONS_URL, never));
    renderRegister();

    expect(await screen.findByRole("status", { name: "載入中" })).toBeInTheDocument();
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("密碼")).not.toBeInTheDocument();
    expect(screen.queryByText("目前不開放自行註冊")).not.toBeInTheDocument();
  });
});

describe("註冊頁的導覽去路", () => {
  it("點返回登入: goes to the sign-in page", async () => {
    const user = userEvent.setup();
    const router = renderRegister();
    await formCard();

    await user.click(screen.getByRole("link", { name: "返回登入" }));

    expect(router.state.location.pathname).toBe("/account/login");
    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
  });

  it("說明卡點回到登入: goes to the sign-in page from the closed notice", async () => {
    const user = userEvent.setup();
    server.use(authOptionsHandler({ googleEnabled: false, selfRegistrationEnabled: false }));
    const router = renderRegister();

    await user.click(await screen.findByRole("link", { name: "回到登入" }));

    expect(router.state.location.pathname).toBe("/account/login");
  });

  it("註冊頁沒有選角色的地方: has only the four fields and no choice control", async () => {
    renderRegister();
    const region = await formCard();

    const inputs = region.querySelectorAll("input, select, textarea");
    expect(inputs).toHaveLength(4);
    expect(within(region).queryByRole("radio")).not.toBeInTheDocument();
    expect(within(region).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(region).queryByRole("checkbox")).not.toBeInTheDocument();
  });
});

describe("送出前檢查四個欄位", () => {
  it.each([
    [
      "[01-02-S03] 任一欄沒填就送出",
      { ...GOOD, name: "", confirmPassword: GOOD.password },
      "請輸入姓名",
    ],
    [
      "[01-02-S04] 姓名只填空白字元",
      { ...GOOD, name: "   ", confirmPassword: GOOD.password },
      "請輸入姓名",
    ],
    [
      "[01-02-S05] Email 格式不合法",
      { ...GOOD, email: "user.example.com", confirmPassword: GOOD.password },
      "請輸入有效的電子郵件格式",
    ],
    [
      "Email 超過 254 字視為格式不合法",
      { ...GOOD, email: `${"a".repeat(243)}@example.com`, confirmPassword: GOOD.password },
      "請輸入有效的電子郵件格式",
    ],
    [
      "[01-02-S07] 密碼不符組成規則",
      { ...GOOD, ...pair("Ab1cde") },
      "密碼至少需 8 個字元，含大寫英文、小寫英文與數字",
    ],
    [
      "[01-02-S08] 密碼長度夠但缺大寫",
      { ...GOOD, ...pair("abcdefg1") },
      "密碼至少需 8 個字元，含大寫英文、小寫英文與數字",
    ],
    [
      "[01-02-S13] 姓名超過一百字",
      { ...GOOD, name: "王".repeat(101), confirmPassword: GOOD.password },
      "姓名最多 100 字",
    ],
  ])("%s: shows the field's sentence and sends nothing", async (_case, values, sentence) => {
    const user = userEvent.setup();
    const requests = countRegistrations(() => registrationAcceptedResponse(GOOD.email));
    renderRegister();
    await formCard();
    await fill(user, values);

    await user.click(screen.getByRole("button", { name: "建立帳號" }));

    expect(await screen.findByText(sentence)).toBeInTheDocument();
    expect(requests.count()).toBe(0);
  });

  it("[01-02-S09] 兩次密碼不一致: marks the confirmation only", async () => {
    const user = userEvent.setup();
    const requests = countRegistrations(() => registrationAcceptedResponse(GOOD.email));
    renderRegister();
    await formCard();
    await fill(user, { ...GOOD, ...pair(GOOD.password, "Secret124") });

    await user.click(screen.getByRole("button", { name: "建立帳號" }));

    const { password, confirmPassword } = fields();
    expect(screen.getByTestId("confirm-password-error")).toHaveTextContent(
      "密碼不一致，請重新確認",
    );
    expect(confirmPassword).toHaveAttribute("aria-invalid", "true");
    expect(password).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByTestId("password-error")).not.toBeInTheDocument();
    expect(requests.count()).toBe(0);
  });

  it("[01-02-S06] Email 前後空白不影響檢查: trims the Email it sends", async () => {
    const user = userEvent.setup();
    const requests = countRegistrations(() => registrationAcceptedResponse(GOOD.email));
    renderRegister();
    await formCard();
    await fill(user, { ...GOOD, email: " user@example.com ", confirmPassword: GOOD.password });

    await user.click(screen.getByRole("button", { name: "建立帳號" }));

    await waitFor(() => {
      expect(requests.count()).toBe(1);
    });
    expect(screen.queryByTestId("email-error")).not.toBeInTheDocument();
    expect(requests.bodies[0]).toMatchObject({ email: "user@example.com" });
  });

  it("[01-02-S10] 多個欄位同時出錯: shows both sentences together", async () => {
    const user = userEvent.setup();
    renderRegister();
    await formCard();
    await fill(user, { email: "abc", password: GOOD.password, confirmPassword: GOOD.password });

    await user.click(screen.getByRole("button", { name: "建立帳號" }));

    expect(screen.getByTestId("name-error")).toHaveTextContent("請輸入姓名");
    expect(screen.getByTestId("email-error")).toHaveTextContent("請輸入有效的電子郵件格式");
    expect(fields().name).toHaveAccessibleDescription("請輸入姓名");
  });

  it("送出被擋時焦點移到第一個有錯誤的欄位: focuses the Email", async () => {
    const user = userEvent.setup();
    renderRegister();
    await formCard();
    await fill(user, {
      name: GOOD.name,
      email: "abc",
      ...pair(GOOD.password, "x"),
    });

    await user.click(screen.getByRole("button", { name: "建立帳號" }));

    expect(fields().email).toHaveFocus();
  });
});

describe("密碼規則常駐顯示與改正時清掉錯誤", () => {
  it("密碼規則常駐顯示: shows the rule before anything is typed, tied to the field", async () => {
    renderRegister();
    await formCard();

    expect(screen.getByText("至少 8 個字元，含大寫英文、小寫英文與數字")).toBeVisible();
    expect(fields().password).toHaveAccessibleDescription(
      "至少 8 個字元，含大寫英文、小寫英文與數字",
    );
  });

  it("ties the password's error and the rule to the field together", async () => {
    const user = userEvent.setup();
    renderRegister();
    await formCard();
    // An empty confirmation is left untouched by fill().
    await fill(user, pair("short", ""));

    await user.click(screen.getByRole("button", { name: "建立帳號" }));

    const description = fields().password.getAttribute("aria-describedby") ?? "";
    expect(description.split(" ")).toHaveLength(2);
    expect(fields().password).toHaveAccessibleDescription(
      /至少 8 個字元，含大寫英文、小寫英文與數字.*密碼至少需 8 個字元/,
    );
  });

  it("[01-02-S12] 重新輸入就清掉錯誤: clears only the field typed in", async () => {
    const user = userEvent.setup();
    renderRegister();
    await formCard();
    await fill(user, { email: "abc" });
    await user.click(screen.getByRole("button", { name: "建立帳號" }));
    expect(screen.getByText("請輸入姓名")).toBeInTheDocument();

    await user.type(fields().name, "王");

    expect(screen.queryByText("請輸入姓名")).not.toBeInTheDocument();
    expect(fields().name).not.toHaveAttribute("aria-invalid");
    expect(screen.getByText("請輸入有效的電子郵件格式")).toBeInTheDocument();
  });

  it("輸入時清掉錯誤橫幅: typing in the password clears the banner, which has no close button", async () => {
    const user = userEvent.setup();
    countRegistrations(() => HttpResponse.error());
    renderRegister();
    await formCard();
    await fillGood(user);
    await user.click(screen.getByRole("button", { name: "建立帳號" }));
    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(within(banner).queryByRole("button")).not.toBeInTheDocument();

    await user.type(fields().password, "x");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("密碼欄與確認密碼欄可各自切換顯示", () => {
  it("[01-02-S28] 密碼可切換顯示: shows the password and renames the toggle", async () => {
    const user = userEvent.setup();
    renderRegister();
    await formCard();
    await fill(user, { password: GOOD.password });
    expect(fields().password).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: "顯示密碼" }));

    expect(fields().password).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "隱藏密碼" })).toBeInTheDocument();
  });

  it("[01-02-S29] 兩個密碼欄各自獨立切換: the confirmation toggles alone, with its own icon", async () => {
    const user = userEvent.setup();
    renderRegister();
    const region = await formCard();

    await user.click(screen.getByRole("button", { name: "顯示確認密碼" }));

    expect(fields().confirmPassword).toHaveAttribute("type", "text");
    expect(fields().password).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "隱藏確認密碼" })).toBeInTheDocument();
    expect(region.querySelectorAll("svg.lucide-lock-keyhole")).toHaveLength(1);
    expect(region.querySelectorAll("svg.lucide-lock")).toHaveLength(1);
  });

  it("[01-02-S30] 密碼顯示中切換語言: keeps the password shown and renames the toggle in English", async () => {
    const user = userEvent.setup();
    renderRegister();
    await formCard();
    await user.click(screen.getByRole("button", { name: "顯示密碼" }));

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    expect(await screen.findByRole("button", { name: "Hide password" })).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("Confirm Password")).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "Show confirm password" })).toBeInTheDocument();
  });
});

describe("送出中只停用按鈕且只送出一次", () => {
  it("[01-02-S22] 送出中按鈕停用: one request however often it is clicked; the rest stays usable", async () => {
    const user = userEvent.setup();
    const requests = countRegistrations(never);
    renderRegister();
    await formCard();
    await fillGood(user);

    await user.click(screen.getByRole("button", { name: "建立帳號" }));
    const busy = await screen.findByRole("button", { name: "載入中" });
    await user.click(busy);
    await user.click(busy);

    expect(busy).toBeDisabled();
    expect(requests.count()).toBe(1);
    expect(fields().name).toBeEnabled();
    expect(screen.getByRole("button", { name: /ZH/ })).toBeEnabled();
    expect(screen.getByRole("link", { name: "返回登入" })).not.toHaveAttribute("aria-disabled");
  });

  it("sends one request when the form is submitted twice in the same tick", async () => {
    const user = userEvent.setup();
    const requests = countRegistrations(never);
    renderRegister();
    await formCard();
    await fillGood(user);
    const form = screen.getByRole("button", { name: "建立帳號" }).closest("form");
    if (form === null) throw new Error("no form");

    act(() => {
      form.requestSubmit();
      form.requestSubmit();
    });

    await screen.findByRole("button", { name: "載入中" });
    expect(requests.count()).toBe(1);
  });

  it("送出的 body 不含確認密碼: sends exactly name, email and password", async () => {
    const user = userEvent.setup();
    const requests = countRegistrations(() => registrationAcceptedResponse(GOOD.email));
    renderRegister();
    await formCard();
    await fillGood(user);

    await user.click(screen.getByRole("button", { name: "建立帳號" }));

    await waitFor(() => {
      expect(requests.count()).toBe(1);
    });
    expect(requests.bodies[0]).toStrictEqual({
      name: "王小明",
      email: "user@example.com",
      password: STRONG,
    });
  });
});

describe("送出成功一律顯示驗證信已寄出", () => {
  it("[01-02-S15] 送出成功顯示驗證信已寄出: swaps the title, disables the fields and focuses the message", async () => {
    const user = userEvent.setup();
    countRegistrations(() => registrationAcceptedResponse(GOOD.email));
    renderRegister();
    const region = await formCard();
    await fillGood(user);

    await user.click(screen.getByRole("button", { name: "建立帳號" }));

    const notice = await screen.findByRole("status");
    expect(notice).toHaveAttribute("data-testid", "success-banner");
    expect(within(region).getByRole("heading", { level: 1 })).toHaveTextContent("驗證信已寄出");
    expect(within(region).queryByText("填寫以下資訊以建立你的帳號")).not.toBeInTheDocument();
    expect(notice).toHaveTextContent(
      "我們已經寄了一封信到 user@example.com。請打開信件並點裡面的連結，你的帳號會在那時候建立。",
    );
    expect(notice).toHaveTextContent("沒收到的話，看一下垃圾郵件匣。");
    const { name, email, password, confirmPassword } = fields();
    for (const field of [name, email, password, confirmPassword]) {
      expect(field).toBeDisabled();
    }
    expect(email).toHaveValue("user@example.com");
    expect(screen.queryByRole("button", { name: "建立帳號" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "返回登入" })).toBeInTheDocument();
    expect(notice).toHaveFocus();
  });

  it("sends nothing more once the form has been accepted", async () => {
    const user = userEvent.setup();
    const requests = countRegistrations(() => registrationAcceptedResponse(GOOD.email));
    renderRegister();
    await formCard();
    await fillGood(user);
    const form = screen.getByRole("button", { name: "建立帳號" }).closest("form");
    if (form === null) throw new Error("no form");
    await user.click(screen.getByRole("button", { name: "建立帳號" }));
    await screen.findByRole("status");

    act(() => {
      form.requestSubmit();
    });
    // Give a second request time to reach the handler, had one been sent.
    await act(async () => {
      await delay(50);
    });

    expect(requests.count()).toBe(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("已有帳號的 Email 看不出差別: the screen does not depend on the answer's content", async () => {
    const screens: string[] = [];
    for (const answered of ["user@example.com", "someone-else@example.com"]) {
      const user = userEvent.setup();
      countRegistrations(() => registrationAcceptedResponse(answered));
      renderRegister();
      const region = await formCard();
      await fillGood(user);
      await user.click(screen.getByRole("button", { name: "建立帳號" }));
      await screen.findByRole("status");
      screens.push(region.textContent);
      cleanup();
    }

    expect(screens[0]).toBe(screens[1]);
    expect(screens[0]).not.toMatch(/已(經)?註冊|已有帳號的/);
  });

  it("驗證信已寄出時切換語言不消失: redraws the message in English with the same Email", async () => {
    const user = userEvent.setup();
    countRegistrations(() => registrationAcceptedResponse(GOOD.email));
    renderRegister();
    await formCard();
    await fillGood(user);
    await user.click(screen.getByRole("button", { name: "建立帳號" }));
    await screen.findByRole("status");

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Verification email sent" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "We've sent an email to user@example.com.",
    );
    expect(screen.getByLabelText("Email")).toBeDisabled();
    expect(screen.getByLabelText("Name")).toBeDisabled();
  });

  it("Email 以純文字呈現: shows markup in the Email as text", async () => {
    const user = userEvent.setup();
    const typed = "<b>x</b>@example.com";
    countRegistrations(() => registrationAcceptedResponse("x@example.com"));
    renderRegister();
    await formCard();
    await fill(user, { ...GOOD, email: typed, confirmPassword: GOOD.password });

    await user.click(screen.getByRole("button", { name: "建立帳號" }));

    const notice = await screen.findByRole("status");
    expect(notice).toHaveTextContent(typed);
    expect(notice.querySelector("b")).toBeNull();
    expect(within(notice).getByText(typed).tagName).toBe("STRONG");
  });
});

describe("送出時平台沒有回應顯示可重試的說明", () => {
  /** Submits good values and returns the banner. */
  async function submitAndGetBanner(user: User): Promise<HTMLElement> {
    await formCard();
    await fillGood(user);
    await user.click(screen.getByRole("button", { name: "建立帳號" }));
    return screen.findByRole("alert");
  }

  /** Asserts that the four typed values are still there and the button is usable. */
  function expectKept(): void {
    const { name, email, password, confirmPassword } = fields();
    expect(name).toHaveValue(GOOD.name);
    expect(email).toHaveValue(GOOD.email);
    expect(password).toHaveValue(GOOD.password);
    expect(confirmPassword).toHaveValue(GOOD.password);
    expect(screen.getByRole("button", { name: "建立帳號" })).toBeEnabled();
  }

  it("送出後沒有回應保留已填: a timeout shows the sentence and keeps the fields", async () => {
    const user = userEvent.setup();
    countRegistrations(never);
    renderRegister();
    await formCard();
    await fillGood(user);
    const form = screen.getByRole("button", { name: "建立帳號" }).closest("form");
    if (form === null) throw new Error("no form");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    act(() => {
      form.requestSubmit();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(screen.getByRole("alert")).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expectKept();
  });

  it("送出後平台沒有回應: a failed connection shows the sentence and keeps the fields", async () => {
    const user = userEvent.setup();
    countRegistrations(() => HttpResponse.error());
    renderRegister();

    const banner = await submitAndGetBanner(user);

    expect(banner).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(banner).toHaveAttribute("data-testid", "error-banner");
    expectKept();
  });

  it("無法受理寄信時顯示平台沒有回應: a 503 shows our sentence, not the backend's", async () => {
    const user = userEvent.setup();
    countRegistrations(() =>
      HttpResponse.json(
        { ...accountErrorBody("ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE"), message: "佇列壞了" },
        { status: 503 },
      ),
    );
    renderRegister();

    const banner = await submitAndGetBanner(user);

    expect(banner).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(document.body).not.toHaveTextContent("佇列壞了");
    expectKept();
  });

  it("註冊頁的錯誤橫幅不顯示後端訊息: CANARY-backend-message never reaches the screen", async () => {
    const user = userEvent.setup();
    countRegistrations(() =>
      HttpResponse.json(
        { ...errorBody({ code: "INTERNAL_ERROR" }), message: "CANARY-backend-message" },
        { status: 503 },
      ),
    );
    renderRegister();

    const banner = await submitAndGetBanner(user);

    expect(banner).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(document.body).not.toHaveTextContent("CANARY-backend-message");
  });

  it("[01-02-S52] 英文介面的平台沒有回應顯示英文那句", async () => {
    const user = userEvent.setup();
    countRegistrations(() => HttpResponse.error());
    renderRegister();
    await formCard();
    await user.click(screen.getByRole("button", { name: /ZH/ }));
    await user.type(await screen.findByLabelText("Name"), GOOD.name);
    await user.type(screen.getByLabelText("Email"), GOOD.email);
    await user.type(screen.getByLabelText("Password"), GOOD.password);
    await user.type(screen.getByLabelText("Confirm Password"), GOOD.password);

    await user.click(screen.getByRole("button", { name: "Create Account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The platform is not responding. Please try again later.",
    );
  });

  it("後端欄位錯誤不轉述後端訊息: a 422 the form did not expect shows the retry sentence", async () => {
    const user = userEvent.setup();
    countRegistrations(() =>
      HttpResponse.json(
        errorBody({
          code: "VALIDATION_FAILED",
          errors: [
            {
              field: "password",
              location: "body",
              message: "CANARY-field-message",
              code: "password_policy",
            },
          ],
        }),
        { status: 422 },
      ),
    );
    renderRegister();

    const banner = await submitAndGetBanner(user);

    expect(banner).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(document.body).not.toHaveTextContent("CANARY-field-message");
    expect(document.body).not.toHaveTextContent("輸入資料有誤");
    expect(screen.queryByTestId("password-error")).not.toBeInTheDocument();
  });

  it.each([
    ["403 CSRF_FAILED", () => HttpResponse.json(accountErrorBody("CSRF_FAILED"), { status: 403 })],
    [
      "a body that is not an envelope",
      () => new HttpResponse("<html>Bad Gateway</html>", { status: 502 }),
    ],
    [
      "a 409 with another code",
      () => HttpResponse.json(accountErrorBody("ACCOUNT_LINK_UNUSABLE"), { status: 409 }),
    ],
  ])("treats %s as no response", async (_case, respond) => {
    const user = userEvent.setup();
    countRegistrations(respond);
    renderRegister();

    const banner = await submitAndGetBanner(user);

    expect(banner).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expectKept();
  });
});

describe("註冊送出失敗的追蹤碼 (error-trace-id)", () => {
  /** Submits good values and returns the banner. */
  async function submitAndGetBanner(user: User): Promise<HTMLElement> {
    await formCard();
    await fillGood(user);
    await user.click(screen.getByRole("button", { name: "建立帳號" }));
    return screen.findByRole("alert");
  }

  it("[07-01-S78] 表單錯誤附上追蹤碼: a 500 shows the trace id under the sentence and keeps the fields", async () => {
    const user = userEvent.setup();
    countRegistrations(() =>
      HttpResponse.json(errorBody({ code: "INTERNAL_ERROR", traceId: "9c1d7e2a" }), {
        status: 500,
      }),
    );
    renderRegister();

    const banner = await submitAndGetBanner(user);

    expect(banner).toHaveTextContent(/^平台暫時沒有回應，請稍後再試。追蹤碼：9c1d7e2a複製$/);
    expect(screen.getByLabelText("姓名")).toHaveValue(GOOD.name);
    expect(screen.getByLabelText("電子郵件")).toHaveValue(GOOD.email);
  });

  it.each([
    [
      "a 503 ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE",
      () =>
        HttpResponse.json(accountErrorBody("ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE"), {
          status: 503,
        }),
    ],
    [
      "an unexpected 422",
      () => HttpResponse.json(accountErrorBody("CSRF_FAILED"), { status: 422 }),
    ],
  ])("shows the trace id with the generic sentence after %s", async (_case, respond) => {
    const user = userEvent.setup();
    countRegistrations(respond);
    renderRegister();

    const banner = await submitAndGetBanner(user);

    expect(banner).toHaveTextContent("追蹤碼：8e3d5f2b-6c4a-4d9e-8f1b-2a3c4d5e6f70");
  });

  it("[07-01-S75] shows no trace id line when the connection fails", async () => {
    const user = userEvent.setup();
    countRegistrations(() => HttpResponse.error());
    renderRegister();

    const banner = await submitAndGetBanner(user);

    expect(banner).toHaveTextContent(/^平台暫時沒有回應，請稍後再試。$/);
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });

  it("removes the trace id line with the sentence when a field is typed in", async () => {
    const user = userEvent.setup();
    countRegistrations(() =>
      HttpResponse.json(errorBody({ code: "INTERNAL_ERROR", traceId: "9c1d7e2a" }), {
        status: 500,
      }),
    );
    renderRegister();
    await submitAndGetBanner(user);

    await user.type(screen.getByLabelText("姓名"), "x");

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/追蹤碼/)).toBeNull();
  });

  it("does not attach the trace id to the closed notice of a 409 ACCOUNT_REGISTRATION_UNAVAILABLE", async () => {
    const user = userEvent.setup();
    countRegistrations(() =>
      HttpResponse.json(accountErrorBody("ACCOUNT_REGISTRATION_UNAVAILABLE"), { status: 409 }),
    );
    renderRegister();
    await formCard();
    await fillGood(user);

    await user.click(screen.getByRole("button", { name: "建立帳號" }));

    await screen.findByRole("heading", { level: 1, name: "目前不開放自行註冊" });
    expect(screen.queryByText(/追蹤碼/)).toBeNull();
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});

describe("送出時才發現沒有設定寄信服務就換成說明卡", () => {
  it("讀不到寄信設定而部署沒有寄信服務時送出被拒: swaps in the closed notice and refetches the options", async () => {
    const user = userEvent.setup();
    let optionsFail = true;
    const options = countOptions(() =>
      optionsFail ? HttpResponse.error() : optionsResponse(false),
    );
    countRegistrations(() => {
      optionsFail = false;
      return HttpResponse.json(accountErrorBody("ACCOUNT_REGISTRATION_UNAVAILABLE"), {
        status: 409,
      });
    });
    renderRegister();
    await formCard();
    await fillGood(user);

    await user.click(screen.getByRole("button", { name: "建立帳號" }));

    const heading = await screen.findByRole("heading", { level: 1, name: "目前不開放自行註冊" });
    expect(heading).toHaveFocus();
    expect(screen.queryByLabelText("姓名")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(options.count()).toBe(2);
    });
    expect(screen.getByRole("heading", { level: 1, name: "目前不開放自行註冊" })).toBeVisible();
  });
});

describe("註冊頁的語言切換", () => {
  it("[01-02-S02] 語言切換鈕只顯示代號: the switch's visible text is ZH", async () => {
    renderRegister();
    await formCard();

    expect(screen.getByTestId("lang-toggle")).toHaveTextContent(/^ZH$/);
  });

  it("[01-02-S23] 切換語言清掉所有錯誤: field errors and the banner go away", async () => {
    const user = userEvent.setup();
    countRegistrations(() => HttpResponse.error());
    renderRegister();
    await formCard();
    await fill(user, {
      email: GOOD.email,
      password: GOOD.password,
      confirmPassword: GOOD.password,
    });
    await user.click(screen.getByRole("button", { name: "建立帳號" }));
    expect(screen.getByText("請輸入姓名")).toBeInTheDocument();
    await user.type(fields().name, GOOD.name);
    await user.click(screen.getByRole("button", { name: "建立帳號" }));
    await screen.findByRole("alert");
    await user.clear(fields().name);
    await user.click(screen.getByRole("button", { name: "建立帳號" }));
    expect(screen.getByText("請輸入姓名")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    expect(await screen.findByRole("heading", { name: "Create Account" })).toBeInTheDocument();
    expect(screen.queryByText("Name is required")).not.toBeInTheDocument();
    expect(screen.queryByText("請輸入姓名")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("[01-02-S24] 切換語言整頁即時更新: text, placeholders, the rule and the tab title switch", async () => {
    const user = userEvent.setup();
    renderRegister();
    await formCard();
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 建立帳號");
    });

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    const region = await screen.findByRole("region", { name: "Create account" });
    expect(within(region).getByRole("heading", { level: 1 })).toHaveTextContent("Create Account");
    expect(within(region).getByLabelText("Name")).toHaveAttribute("placeholder", "John Doe");
    expect(within(region).getByLabelText("Email")).toBeInTheDocument();
    expect(within(region).getByLabelText("Password")).toBeInTheDocument();
    expect(
      within(region).getByText("At least 8 characters with uppercase, lowercase, and a number"),
    ).toBeInTheDocument();
    expect(within(region).getByRole("button", { name: "Create Account" })).toBeInTheDocument();
    expect(within(region).getByRole("link", { name: "Sign in" })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Create Account");
    });
  });

  it("[01-02-S37] 說明卡的文字隨語言切換: the closed notice stays and switches", async () => {
    const user = userEvent.setup();
    server.use(authOptionsHandler({ googleEnabled: false, selfRegistrationEnabled: false }));
    renderRegister();
    await screen.findByRole("heading", { name: "目前不開放自行註冊" });

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Self-registration is closed" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "This Label Suite has no mail service set up, so it can't send verification emails and self-registration is paused.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "If you need an account, please ask a system administrator to create one for you.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to sign in" })).toBeInTheDocument();
  });

  it("切換語言後回到登入頁仍是同一種語言", async () => {
    const user = userEvent.setup();
    renderRegister();
    await formCard();
    await user.click(screen.getByRole("button", { name: /ZH/ }));

    await user.click(await screen.findByRole("link", { name: "Sign in" }));

    expect(await screen.findByRole("region", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText("Sign in to your account")).toBeInTheDocument();
  });

  it("[01-02-S26] 第一次來的訪客看到繁體中文: an en-US browser with nothing remembered", async () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");
    await i18n.changeLanguage(readStoredLanguage());
    renderRegister();

    expect(await screen.findByRole("heading", { level: 1, name: "建立帳號" })).toBeInTheDocument();
  });

  it("[01-02-S27] 記住的語言值無效時用繁體中文: ja falls back to Traditional Chinese", async () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "ja");
    await i18n.changeLanguage(readStoredLanguage());
    renderRegister();

    expect(await screen.findByRole("heading", { level: 1, name: "建立帳號" })).toBeInTheDocument();
    expect(i18n.language).toBe("zh-TW");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

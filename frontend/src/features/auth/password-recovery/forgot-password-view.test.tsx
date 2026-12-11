/**
 * The forgot-password request page (spec password-reset, the request-page
 * side; frontend-routing「申請頁的瀏覽器標題」; reset-password ui-design
 * §元件樹 › 申請頁, §畫面狀態 › 申請頁, §送出結果對到畫面, §無障礙與鍵盤; design
 * D13). Rendered behind PublicOnlyRoute in a memory router, so the guard's
 * session query runs as in the app; the real sign-in page sits at
 * /account/login for the way back.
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
  PASSWORD_RESET_REQUESTS_URL,
  accountErrorBody,
  authOptionsHandler,
  passwordResetAcceptedResponse,
  signedOutHandlers,
} from "@/test/session-fixtures";

import { ForgotPasswordView } from "./forgot-password-view";
import { LoginView } from "../login/login-view";
import { PublicOnlyRoute } from "../route-guards";

type Router = ReturnType<typeof createMemoryRouter>;
type User = ReturnType<typeof userEvent.setup>;
type Responder = () => Response | Promise<Response>;

const PATH = "/account/forgot-password";
const SENT = "若此電子郵件已註冊，重設連結已寄出，請查收信箱。";
const NO_RESPONSE = "平台暫時沒有回應，請稍後再試。";
const MEMBER_EMAIL = "user@example.com";
const STRANGER_EMAIL = "nobody-here@example.com";

/** Renders the request page at /account/forgot-password, with the sign-in page behind it. */
function renderPage(): Router {
  const router = createMemoryRouter(
    [
      {
        element: <PublicOnlyRoute />,
        children: [
          { path: PATH, element: <ForgotPasswordView /> },
          { path: "/account/login", element: <LoginView /> },
        ],
      },
      { path: "/dashboard/dashboard", element: <p>landing</p> },
    ],
    { initialEntries: [PATH] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider useTransitions={false} router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/** The request card, once the guard has let the page through. */
async function card(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "忘記密碼" });
}

/** The Email field, by its visible label. */
function emailField(): HTMLElement {
  return screen.getByLabelText("電子郵件");
}

/** The send button by its visible name. */
function sendButton(): HTMLElement {
  return screen.getByRole("button", { name: "寄送重設連結" });
}

/** Answers the reset requests with `respond` and records their bodies. */
function answerRequests(respond: Responder): { count: () => number; bodies: unknown[] } {
  const bodies: unknown[] = [];
  server.use(
    http.post(PASSWORD_RESET_REQUESTS_URL, async ({ request }) => {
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

/** Types `email` and presses the send button. */
async function send(user: User, email: string): Promise<void> {
  await card();
  await user.type(emailField(), email);
  await user.click(sendButton());
}

beforeEach(() => {
  server.use(...signedOutHandlers(), authOptionsHandler());
});

afterEach(() => {
  vi.restoreAllMocks();
  document.title = "";
});

describe("申請頁的版面與導覽", () => {
  it("[01-03-S01] 申請頁顯示 Email 欄與返回登入: shows the card's parts in prototype order", async () => {
    renderPage();
    const region = await card();

    const brand = screen.getByRole("link", { name: "Label Suite 首頁" });
    const toggle = screen.getByRole("button", { name: /ZH/ });
    const order = [
      within(region).getByRole("heading", { level: 1, name: "忘記密碼" }),
      within(region).getByText("輸入你的電子郵件，我們將寄送重設連結"),
      within(region).getByLabelText("電子郵件"),
      within(region).getByRole("button", { name: "寄送重設連結" }),
      within(region).getByRole("link", { name: "返回登入" }),
    ];
    expect(brand).toBeInTheDocument();
    expect(toggle).toBeInTheDocument();
    for (let index = 1; index < order.length; index += 1) {
      const previous = order[index - 1];
      const current = order[index];
      if (previous === undefined || current === undefined) throw new Error("missing part");
      expect(previous.compareDocumentPosition(current) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }
  });

  it("uses the prototype's test ids, the Email autofill hint and no native validation", async () => {
    renderPage();
    await card();

    const email = screen.getByTestId("email-input");
    expect(email).toBe(emailField());
    expect(email).toHaveAttribute("type", "email");
    expect(email).toHaveAttribute("autocomplete", "email");
    expect(email).toHaveAttribute("placeholder", "name@example.com");
    expect(email.closest("form")).toHaveAttribute("novalidate");
    expect(screen.getByTestId("send-reset-btn")).toBe(sendButton());
    expect(screen.getByTestId("back-to-login-link")).toHaveAccessibleName("返回登入");
  });

  it("leads 返回登入 with a decorative ArrowLeft and takes no focus on opening", async () => {
    renderPage();
    await card();

    const icon = screen.getByTestId("back-to-login-link").querySelector("svg.lucide-arrow-left");
    expect(icon).not.toBeNull();
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(document.body).toHaveFocus();
  });

  it("[01-03-S30] 點返回登入: goes to the sign-in page", async () => {
    const user = userEvent.setup();
    const router = renderPage();
    await card();

    await user.click(screen.getByRole("link", { name: "返回登入" }));

    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/account/login");
  });

  it("成功面板有返回登入: the success panel's link goes to the sign-in page", async () => {
    const user = userEvent.setup();
    answerRequests(passwordResetAcceptedResponse);
    const router = renderPage();
    await send(user, MEMBER_EMAIL);
    const panel = await screen.findByRole("status");

    const back = within(panel).getByRole("link", { name: "返回登入" });
    expect(back.querySelector("svg.lucide-arrow-left")).toHaveAttribute("aria-hidden", "true");
    await user.click(back);

    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/account/login");
  });
});

describe("申請頁只檢查 Email 有沒有填", () => {
  it.each([
    ["empty", ""],
    ["only spaces", "   "],
  ])(
    "[01-03-S02] 沒填 Email 就申請 (%s): marks the field, focuses it and sends nothing",
    async (_case, typed) => {
      const user = userEvent.setup();
      const requests = answerRequests(passwordResetAcceptedResponse);
      const router = renderPage();
      await card();
      if (typed !== "") await user.type(emailField(), typed);

      await user.click(sendButton());

      const error = screen.getByTestId("email-error");
      expect(error).toHaveTextContent("請輸入電子郵件");
      expect(emailField()).toHaveAttribute("aria-invalid", "true");
      expect(emailField()).toHaveAttribute("aria-describedby", error.id);
      expect(emailField()).toHaveFocus();
      expect(router.state.location.pathname).toBe(PATH);
      expect(requests.count()).toBe(0);
    },
  );

  it("不檢查 Email 格式: sends the trimmed value once and shows the success panel", async () => {
    const user = userEvent.setup();
    const requests = answerRequests(passwordResetAcceptedResponse);
    renderPage();

    await send(user, "  not-an-email  ");

    expect(await screen.findByRole("status")).toHaveTextContent(SENT);
    expect(requests.bodies).toEqual([{ email: "not-an-email" }]);
    expect(screen.queryByText("請輸入有效的電子郵件格式")).not.toBeInTheDocument();
  });

  it("改正: typing clears the field error and the banner without checking again", async () => {
    const user = userEvent.setup();
    answerRequests(() => HttpResponse.error());
    renderPage();
    await send(user, MEMBER_EMAIL);
    await screen.findByRole("alert");

    await user.type(emailField(), "x");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.clear(emailField());
    await user.click(sendButton());
    expect(screen.getByTestId("email-error")).toHaveTextContent("請輸入電子郵件");

    await user.type(emailField(), "a");

    expect(screen.queryByTestId("email-error")).not.toBeInTheDocument();
    expect(emailField()).not.toHaveAttribute("aria-invalid");
  });
});

describe("申請成功一律顯示同一句通用訊息", () => {
  it("[01-03-S03] 申請成功顯示通用訊息: hides the form, swaps the subtitle and focuses the title", async () => {
    const user = userEvent.setup();
    answerRequests(passwordResetAcceptedResponse);
    renderPage();

    await send(user, MEMBER_EMAIL);

    const region = await card();
    expect(await within(region).findByRole("status")).toHaveTextContent(SENT);
    expect(within(region).getByText("請查看你的信箱")).toBeInTheDocument();
    expect(within(region).queryByText("輸入你的電子郵件，我們將寄送重設連結")).toBeNull();
    expect(within(region).queryByLabelText("電子郵件")).toBeNull();
    expect(within(region).queryByRole("button")).toBeNull();
    expect(within(region).getByRole("heading", { level: 1, name: "忘記密碼" })).toHaveFocus();
  });

  it("申請成功不透露帳號是否存在: the screen is the same for both Emails and shows neither", async () => {
    const user = userEvent.setup();
    answerRequests(passwordResetAcceptedResponse);
    const screens: string[] = [];

    for (const email of [STRANGER_EMAIL, MEMBER_EMAIL]) {
      const router = renderPage();
      await send(user, email);
      const region = await card();
      await within(region).findByRole("status");
      expect(document.body).not.toHaveTextContent(email);
      screens.push(region.innerHTML);
      cleanup();
      router.dispose();
    }

    expect(screens[0]).toBe(screens[1]);
  });

  it("連續申請很多次都看到同一句話: three requests show the same sentence", async () => {
    const user = userEvent.setup();
    const requests = answerRequests(passwordResetAcceptedResponse);
    const sentences: (string | null)[] = [];

    for (let round = 0; round < 3; round += 1) {
      const router = renderPage();
      await send(user, MEMBER_EMAIL);
      sentences.push((await screen.findByRole("status")).textContent);
      cleanup();
      router.dispose();
    }

    expect(requests.count()).toBe(3);
    expect(new Set(sentences)).toEqual(new Set([`${SENT}返回登入`]));
  });

  it("寄不出信也顯示同一句: an accepted request shows the sentence and no banner", async () => {
    const user = userEvent.setup();
    // The backend accepts with the same 202 whether or not the mail can be
    // queued (clarification D2): the page has nothing else to go by.
    answerRequests(passwordResetAcceptedResponse);
    renderPage();

    await send(user, MEMBER_EMAIL);

    expect(await screen.findByRole("status")).toHaveTextContent(SENT);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("送出中全頁不可互動", () => {
  it("送出中顯示進行中的指示: the button spins, is named 載入中 and the field is disabled", async () => {
    const user = userEvent.setup();
    answerRequests(never);
    renderPage();

    await send(user, MEMBER_EMAIL);

    const button = screen.getByTestId("send-reset-btn");
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleName("載入中");
    expect(emailField()).toBeDisabled();
    expect(screen.getByRole("button", { name: /ZH/ })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Label Suite 首頁" })).toHaveAttribute(
      "tabindex",
      "-1",
    );
    expect(screen.getByTestId("back-to-login-link")).toHaveAttribute("aria-disabled", "true");
  });

  it("[01-03-S16] 送出中全頁不可互動: the language does not change while a request is in flight", async () => {
    const user = userEvent.setup();
    answerRequests(never);
    renderPage();
    await send(user, MEMBER_EMAIL);

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    expect(i18n.language).toBe("zh-TW");
    expect(screen.getByRole("heading", { level: 1, name: "忘記密碼" })).toBeInTheDocument();
  });

  it("送出中重複點擊只送出一次: one request however often it is clicked", async () => {
    const user = userEvent.setup();
    const requests = answerRequests(never);
    renderPage();
    await send(user, MEMBER_EMAIL);

    await user.click(screen.getByTestId("send-reset-btn"));
    await user.click(screen.getByTestId("send-reset-btn"));

    await waitFor(() => {
      expect(requests.count()).toBe(1);
    });
  });

  it("sends one request when the form is submitted twice in the same tick", async () => {
    const user = userEvent.setup();
    const requests = answerRequests(never);
    renderPage();
    await card();
    await user.type(emailField(), MEMBER_EMAIL);
    const form = emailField().closest("form");
    if (form === null) throw new Error("no form");

    act(() => {
      form.requestSubmit();
      form.requestSubmit();
    });

    await waitFor(() => {
      expect(requests.count()).toBe(1);
    });
  });

  it("送出中點返回登入沒反應: the URL stays on the request page", async () => {
    const user = userEvent.setup();
    answerRequests(never);
    const router = renderPage();
    await send(user, MEMBER_EMAIL);

    await user.click(screen.getByTestId("back-to-login-link"));

    expect(router.state.location.pathname).toBe(PATH);
  });
});

describe("送出後平台沒有回應", () => {
  /** Sends a good Email and returns the banner. */
  async function sendAndGetBanner(user: User): Promise<HTMLElement> {
    await send(user, MEMBER_EMAIL);
    return screen.findByRole("alert");
  }

  /** The typed Email is still there and the button can be pressed again. */
  function expectKept(): void {
    expect(emailField()).toHaveValue(MEMBER_EMAIL);
    expect(emailField()).toBeEnabled();
    expect(sendButton()).toBeEnabled();
    // The trace id line has its own status region, so the success panel is found by its sentence.
    expect(screen.queryByText(SENT)).not.toBeInTheDocument();
  }

  it("申請頁平台沒有回應時保留 Email: a 503 shows our sentence, not the backend's, and focuses it", async () => {
    const user = userEvent.setup();
    answerRequests(() =>
      HttpResponse.json(
        { ...errorBody({ code: "INTERNAL_ERROR" }), message: "CANARY-backend-message" },
        { status: 503 },
      ),
    );
    renderPage();

    const banner = await sendAndGetBanner(user);

    expect(banner).toHaveTextContent(NO_RESPONSE);
    await waitFor(() => {
      expect(banner).toHaveFocus();
    });
    expect(document.body).not.toHaveTextContent("CANARY-backend-message");
    expectKept();
  });

  it("申請頁收到 422 也當成平台沒有回應: no success panel and the Email is kept", async () => {
    const user = userEvent.setup();
    answerRequests(() =>
      HttpResponse.json(
        { ...errorBody({ code: "VALIDATION_FAILED" }), message: "CANARY-422" },
        { status: 422 },
      ),
    );
    renderPage();

    const banner = await sendAndGetBanner(user);

    expect(banner).toHaveTextContent(NO_RESPONSE);
    expect(document.body).not.toHaveTextContent("CANARY-422");
    expectKept();
  });

  it.each<[string, Responder]>([
    ["a failed connection", () => HttpResponse.error()],
    [
      "a 403 CSRF_FAILED",
      () => HttpResponse.json(accountErrorBody("CSRF_FAILED"), { status: 403 }),
    ],
    ["an answer that is not an envelope", () => new HttpResponse("<html>bad gateway</html>")],
  ])("treats %s as no response", async (_case, respond) => {
    const user = userEvent.setup();
    answerRequests(respond);
    renderPage();

    const banner = await sendAndGetBanner(user);

    expect(banner).toHaveTextContent(NO_RESPONSE);
    expectKept();
  });

  it("lets the visitor send again after no response", async () => {
    const user = userEvent.setup();
    let calls = 0;
    answerRequests(() => {
      calls += 1;
      return calls === 1 ? HttpResponse.error() : passwordResetAcceptedResponse();
    });
    renderPage();
    await sendAndGetBanner(user);

    await user.click(sendButton());

    expect(await screen.findByRole("status")).toHaveTextContent(SENT);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("申請頁通用錯誤的追蹤碼 (error-trace-id)", () => {
  /** The spec's 500 envelope for POST /api/v1/password-reset-requests. */
  function serverError(traceId: string): Response {
    return HttpResponse.json(
      {
        success: false,
        code: "INTERNAL_ERROR",
        message: "系統發生錯誤",
        data: null,
        timestamp: "2026-12-06T08:00:00.000Z",
        traceId,
        errors: null,
      },
      { status: 500 },
    );
  }

  it("[07-01-S74] 通用錯誤附上追蹤碼: shows 追蹤碼：9c1d7e2a under the sentence and nothing internal", async () => {
    const user = userEvent.setup();
    answerRequests(() => serverError("9c1d7e2a"));
    renderPage();

    await send(user, MEMBER_EMAIL);

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(new RegExp(`^${NO_RESPONSE}追蹤碼：9c1d7e2a複製$`));
    expect(within(banner).getByRole("button", { name: "複製追蹤碼" })).toHaveTextContent(/^複製$/);
    const text = document.body.textContent;
    for (const internal of [
      "INTERNAL_ERROR",
      "系統發生錯誤",
      "500",
      "2026-12-06T08:00:00.000Z",
      "/api/v1/password-reset-requests",
    ]) {
      expect(text).not.toContain(internal);
    }
  });

  it("非外層回應以回應標頭的追蹤碼為準: a 502 HTML page shows its X-Correlation-ID", async () => {
    const user = userEvent.setup();
    answerRequests(
      () =>
        new HttpResponse("<html><body>CANARY-proxy-page</body></html>", {
          status: 502,
          headers: {
            "Content-Type": "text/html",
            "X-Correlation-ID": "3f2e1d0c-aaaa-4bbb-8ccc-0123456789ab",
          },
        }),
    );
    renderPage();

    await send(user, MEMBER_EMAIL);

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(
      new RegExp(`^${NO_RESPONSE}追蹤碼：3f2e1d0c-aaaa-4bbb-8ccc-0123456789ab複製$`),
    );
    expect(document.body).not.toHaveTextContent("CANARY-proxy-page");
  });

  it("再次失敗換成新的追蹤碼: sending again shows only the new trace id", async () => {
    const user = userEvent.setup();
    let calls = 0;
    answerRequests(() => {
      calls += 1;
      return calls === 1
        ? serverError("9c1d7e2a")
        : HttpResponse.json(errorBody({ code: "DATABASE_UNAVAILABLE", traceId: "7b6a5c4d" }), {
            status: 503,
          });
    });
    renderPage();
    await send(user, MEMBER_EMAIL);
    await screen.findByText("9c1d7e2a");

    await user.click(sendButton());

    expect(await screen.findByText("7b6a5c4d")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("追蹤碼：7b6a5c4d");
    expect(document.body).not.toHaveTextContent("9c1d7e2a");
  });

  it("[07-01-S75] shows no trace id line when the connection fails", async () => {
    const user = userEvent.setup();
    answerRequests(() => HttpResponse.error());
    renderPage();

    await send(user, MEMBER_EMAIL);

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(new RegExp(`^${NO_RESPONSE}$`));
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});

describe("兩頁的語言切換 (the request page)", () => {
  it("switches the whole card, the title and the toggle's own name at once", async () => {
    const user = userEvent.setup();
    renderPage();
    await card();
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 忘記密碼");
    });

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    const region = await screen.findByRole("region", { name: "Forgot Password" });
    expect(within(region).getByRole("heading", { level: 1 })).toHaveTextContent("Forgot Password");
    expect(
      within(region).getByText("Enter your email and we'll send you a reset link"),
    ).toBeInTheDocument();
    expect(within(region).getByLabelText("Email")).toHaveAttribute(
      "placeholder",
      "name@example.com",
    );
    expect(within(region).getByRole("button", { name: "Send Reset Link" })).toBeInTheDocument();
    expect(within(region).getByRole("link", { name: "Back to Login" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Label Suite home" })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Forgot Password");
    });
  });

  it("clears the field error and the banner", async () => {
    const user = userEvent.setup();
    renderPage();
    await card();
    await user.click(sendButton());
    expect(screen.getByTestId("email-error")).toHaveTextContent("請輸入電子郵件");

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    await screen.findByRole("region", { name: "Forgot Password" });
    expect(screen.queryByTestId("email-error")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Email")).not.toHaveAttribute("aria-invalid");
  });

  it("clears the no-response banner and keeps the Email", async () => {
    const user = userEvent.setup();
    answerRequests(() => HttpResponse.error());
    renderPage();
    await send(user, MEMBER_EMAIL);
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    await screen.findByRole("region", { name: "Forgot Password" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue(MEMBER_EMAIL);
  });

  it("keeps the success panel and redraws it in English", async () => {
    const user = userEvent.setup();
    answerRequests(passwordResetAcceptedResponse);
    renderPage();
    await send(user, MEMBER_EMAIL);
    await screen.findByRole("status");

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    const region = await screen.findByRole("region", { name: "Forgot Password" });
    expect(within(region).getByRole("status")).toHaveTextContent(
      "If this email is registered, a reset link has been sent. Please check your inbox.",
    );
    expect(within(region).getByText("Check your inbox")).toBeInTheDocument();
    expect(within(region).getByRole("link", { name: "Back to Login" })).toBeInTheDocument();
  });

  it("[01-03-S27] 切換語言後回到登入頁仍是同一種語言", async () => {
    const user = userEvent.setup();
    renderPage();
    await card();
    await user.click(screen.getByRole("button", { name: /ZH/ }));

    await user.click(await screen.findByRole("link", { name: "Back to Login" }));

    expect(await screen.findByRole("region", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText("Sign in to your account")).toBeInTheDocument();
  });

  it("[01-03-S28] 第一次來的訪客看到繁體中文: an en-US browser with nothing remembered", async () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");
    await i18n.changeLanguage(readStoredLanguage());
    renderPage();

    expect(await screen.findByRole("heading", { level: 1, name: "忘記密碼" })).toBeInTheDocument();
  });

  it("[01-03-S29] 記住的語言值無效時用繁體中文: fr falls back to Traditional Chinese", async () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "fr");
    await i18n.changeLanguage(readStoredLanguage());
    renderPage();

    expect(await screen.findByRole("heading", { level: 1, name: "忘記密碼" })).toBeInTheDocument();
    expect(i18n.language).toBe("zh-TW");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

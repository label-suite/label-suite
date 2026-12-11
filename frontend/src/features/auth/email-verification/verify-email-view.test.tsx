/**
 * The verification-link landing page (spec self-registration「驗證連結落地頁讀出
 * 權杖後只送一次」「落地頁的成功與連結無法使用」「落地頁平台沒有回應時可以重試」and
 * the screen side of「已登入的人點驗證連結照常處理」; self-register ui-design
 * §元件樹 › 驗證連結落地頁, §畫面狀態, §送出結果對到畫面, §無障礙與鍵盤; design
 * D12, D13; clarification D17). Rendered in StrictMode in a memory router with
 * no guard around it, as in the app.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { StrictMode } from "react";
import { createMemoryRouter, useLocation } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RegistrationVerificationRequest } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { errorBody } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  CURRENT_SESSION_URL,
  REGISTRATION_VERIFICATIONS_URL,
  SAMPLE_MEMBER,
  SPEC_MEMBER,
  accountErrorBody,
  accountErrorResponse,
  sessionBody,
  sessionCreatedResponse,
  signedOutHandlers,
} from "@/test/session-fixtures";

import { sessionQueryKey, type SessionState } from "../session-query";
import { VerifyEmailView } from "./verify-email-view";

type Router = ReturnType<typeof createMemoryRouter>;
type Responder = () => Response | Promise<Response>;

const PATH = "/account/verify-email";
const UNUSABLE = "連結無法使用，請重新申請";
const NO_RESPONSE = "平台暫時沒有回應，請稍後再試。";

/** The body the page sends for the given link value. */
function verifyBody(value: string): RegistrationVerificationRequest {
  return { token: value };
}

/** Props of {@link Probe}. */
interface ProbeProps {
  /** Which stand-in page this is. */
  name: string;
}

/** Shows where the router is, so a test can tell the page it landed on. */
function Probe({ name }: ProbeProps) {
  const location = useLocation();
  return (
    <p>
      {name} {location.pathname}
      {location.hash}
    </p>
  );
}

/** Opens `entry` with a previous page in the history, in StrictMode. */
function renderLanding(entry: string, client: QueryClient = createQueryClient()): Router {
  const router = createMemoryRouter(
    [
      { path: "/previous", element: <Probe name="previous page" /> },
      { path: PATH, element: <VerifyEmailView /> },
      { path: "/account/register", element: <Probe name="register page" /> },
      { path: "/dashboard/dashboard", element: <Probe name="dashboard page" /> },
    ],
    { initialEntries: ["/previous", entry], initialIndex: 1 },
  );
  render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <RouterProvider useTransitions={false} router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
  return router;
}

/** Answers the verification requests in order (the last one repeats) and records their bodies. */
function answerVerifications(...responders: Responder[]): {
  count: () => number;
  bodies: unknown[];
} {
  const bodies: unknown[] = [];
  server.use(
    http.post(REGISTRATION_VERIFICATIONS_URL, async ({ request }) => {
      const body: unknown = await request.json();
      bodies.push(body);
      const respond = responders[Math.min(bodies.length - 1, responders.length - 1)];
      if (respond === undefined) throw new Error("no responder");
      return respond();
    }),
  );
  return { count: () => bodies.length, bodies };
}

/** A created account: the session answers with `user` from then on. */
function created(user = SPEC_MEMBER): Responder {
  return () => {
    server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(user))));
    return sessionCreatedResponse(user);
  };
}

const unusable: Responder = () => accountErrorResponse("ACCOUNT_LINK_UNUSABLE", 400);

const unavailable503: Responder = () =>
  HttpResponse.json(
    { ...errorBody({ code: "DATABASE_UNAVAILABLE" }), message: "CANARY-503" },
    {
      status: 503,
    },
  );

/** An answer that never arrives. */
async function never(): Promise<Response> {
  await delay("infinite");
  return HttpResponse.error();
}

/** The landing card. */
function card(): HTMLElement {
  return screen.getByRole("region", { name: "完成註冊" });
}

/** Waits for the "link cannot be used" panel and returns it. */
async function unusablePanel(): Promise<HTMLElement> {
  return panelAround(UNUSABLE, "alert");
}

/** Waits for `text` and returns the element with `role` around it. */
async function panelAround(text: string, role: "alert" | "status"): Promise<HTMLElement> {
  const node = await screen.findByText(text);
  const panel = node.closest<HTMLElement>(`[role="${role}"]`);
  if (panel === null) throw new Error(`"${text}" is not inside a ${role}`);
  return panel;
}

/** Waits for the retry state and returns the 「重試」 button. */
async function retryButton(): Promise<HTMLElement> {
  return screen.findByRole("button", { name: "重試" });
}

beforeEach(() => {
  server.use(...signedOutHandlers());
});

afterEach(() => {
  vi.useRealTimers();
  document.title = "";
});

describe("驗證連結落地頁讀出權杖後只送一次", () => {
  it("讀到權杖後網址不再帶它: clears the fragment, sends the token once and keeps it out of history", async () => {
    const verifications = answerVerifications(never);

    const router = renderLanding(`${PATH}#token=abc123`);

    await waitFor(() => {
      expect(verifications.count()).toBe(1);
    });
    expect(router.state.location.pathname).toBe(PATH);
    expect(router.state.location.hash).toBe("");
    expect(verifications.bodies).toEqual([verifyBody("abc123")]);
    expect(document.body).not.toHaveTextContent("abc123");
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe("/previous");
  });

  it("頁面掛載兩次也只送一次: StrictMode's second mount sends nothing more", async () => {
    const verifications = answerVerifications(created());

    renderLanding(`${PATH}#token=abc123`);

    expect(await screen.findByText("帳號已建立")).toBeInTheDocument();
    expect(verifications.count()).toBe(1);
  });

  it("網址沒有權杖時直接顯示連結無法使用: sends nothing without a fragment", async () => {
    const verifications = answerVerifications(created());

    renderLanding(PATH);

    const panel = await unusablePanel();
    expect(within(panel).getByRole("link", { name: "重新註冊" })).toBeInTheDocument();
    expect(verifications.count()).toBe(0);
  });

  it("sends nothing for an empty token", async () => {
    const verifications = answerVerifications(created());

    const router = renderLanding(`${PATH}#token=`);

    await unusablePanel();
    expect(verifications.count()).toBe(0);
    expect(router.state.location.hash).toBe("");
  });

  it("網址權杖超過 512 字元時不送請求並顯示連結無法使用: refuses 513 characters", async () => {
    const verifications = answerVerifications(created());

    const router = renderLanding(`${PATH}#token=${"a".repeat(513)}`);

    const panel = await unusablePanel();
    expect(within(panel).getByRole("link", { name: "重新註冊" })).toBeInTheDocument();
    expect(verifications.count()).toBe(0);
    expect(router.state.location.pathname).toBe(PATH);
    expect(router.state.location.hash).toBe("");
  });

  it("sends a token of exactly 512 characters", async () => {
    const verifications = answerVerifications(never);
    const at512 = "a".repeat(512);

    renderLanding(`${PATH}#token=${at512}`);

    await waitFor(() => {
      expect(verifications.bodies).toEqual([verifyBody(at512)]);
    });
  });
});

describe("落地頁的成功與連結無法使用", () => {
  it("落地頁確認中: shows the title and a skeleton announced as loading", async () => {
    answerVerifications(never);

    renderLanding(`${PATH}#token=abc123`);

    expect(await screen.findByRole("heading", { level: 1, name: "完成註冊" })).toBeInTheDocument();
    expect(within(card()).getByRole("status", { name: "載入中" })).toBeInTheDocument();
    expect(screen.queryByText(UNUSABLE)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
  });

  it("點驗證連結後直接進儀表板: shows the success panel, then replaces the page with the dashboard", async () => {
    answerVerifications(created());

    const router = renderLanding(`${PATH}#token=abc123`);

    const panel = await panelAround("帳號已建立", "status");
    expect(panel).toHaveTextContent("正在帶你前往儀表板…");
    expect(within(card()).getByText("連結確認完成")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "前往儀表板" })).toBeInTheDocument();
    // Not straight away: the panel stays for two seconds first.
    expect(router.state.location.pathname).toBe(PATH);

    expect(
      await screen.findByText("dashboard page /dashboard/dashboard", undefined, { timeout: 3000 }),
    ).toBeInTheDocument();
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe("/previous");
  });

  it("點前往儀表板立即前往: the link goes at once, replacing the landing page", async () => {
    const user = userEvent.setup();
    answerVerifications(created());
    const router = renderLanding(`${PATH}#token=abc123`);

    await user.click(await screen.findByRole("link", { name: "前往儀表板" }));

    expect(router.state.location.pathname).toBe("/dashboard/dashboard");
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe("/previous");
  });

  it("連結不能用: a 400 ACCOUNT_LINK_UNUSABLE shows the panel and the invalid-link subtitle", async () => {
    answerVerifications(unusable);

    renderLanding(`${PATH}#token=abc123`);

    const panel = await unusablePanel();
    expect(within(card()).getByText("連結無效")).toBeInTheDocument();
    expect(within(panel).getByTestId("reregister-link")).toHaveAccessibleName("重新註冊");
    expect(document.body).not.toHaveTextContent("message of ACCOUNT_LINK_UNUSABLE");
  });

  it("從失效面板重新註冊: the button goes to the register page", async () => {
    const user = userEvent.setup();
    answerVerifications(unusable);
    const router = renderLanding(`${PATH}#token=abc123`);

    await user.click(await screen.findByRole("link", { name: "重新註冊" }));

    expect(router.state.location.pathname).toBe("/account/register");
  });

  it("驗證回 422 時顯示連結無法使用: no retry and no backend message", async () => {
    answerVerifications(() =>
      HttpResponse.json(
        { ...errorBody({ code: "VALIDATION_FAILED" }), message: "CANARY-422" },
        { status: 422 },
      ),
    );

    renderLanding(`${PATH}#token=abc123`);

    await unusablePanel();
    expect(within(card()).getByText("連結無效")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "重新註冊" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("CANARY-422");
  });

  it("[01-02-S60] 失效面板的按鈕隨語言切換: switches the button and the sentence to English", async () => {
    const user = userEvent.setup();
    renderLanding(PATH);
    await unusablePanel();

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    expect(await screen.findByRole("link", { name: "Sign up again" })).toBeInTheDocument();
    expect(
      screen.getByText("This link can no longer be used. Please request a new one."),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Finish Signing Up" })).getByText("Invalid link"),
    ).toBeInTheDocument();
  });
});

describe("落地頁平台沒有回應時可以重試", () => {
  it("落地頁平台沒有回應時可以重試: a 503 keeps the title and offers 重試", async () => {
    answerVerifications(unavailable503);

    renderLanding(`${PATH}#token=abc123`);

    const button = await retryButton();
    const region = card();
    expect(within(region).getByRole("heading", { level: 1, name: "完成註冊" })).toBeInTheDocument();
    expect(within(region).getByText("連結尚未確認")).toBeInTheDocument();
    const banner = within(region).getByRole("alert");
    expect(banner).toHaveTextContent(NO_RESPONSE);
    expect(banner).toContainElement(button);
    expect(screen.queryByText(UNUSABLE)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "重新註冊" })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("CANARY-503");
  });

  it.each<[string, Responder]>([
    ["a failed connection", () => HttpResponse.error()],
    ["a 500", () => HttpResponse.json(errorBody({ code: "INTERNAL_ERROR" }), { status: 500 })],
    [
      "a body that is not an envelope",
      () => new HttpResponse("<html>Bad Gateway</html>", { status: 502 }),
    ],
  ])("treats %s as no response", async (_case, respond) => {
    answerVerifications(respond);

    renderLanding(`${PATH}#token=abc123`);

    expect(await retryButton()).toBeEnabled();
    expect(screen.getByText(NO_RESPONSE)).toBeInTheDocument();
    expect(screen.queryByText(UNUSABLE)).not.toBeInTheDocument();
  });

  it("treats a timeout as no response", async () => {
    answerVerifications(never);
    // Before the mount, so the client's 15-second timeout runs on the fake clock.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    renderLanding(`${PATH}#token=abc123`);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(screen.getByRole("button", { name: "重試" })).toBeEnabled();
    expect(screen.getByText("連結尚未確認")).toBeInTheDocument();
  });

  it("落地頁點重試再檢查一次: resends the same token and lands on the dashboard", async () => {
    const user = userEvent.setup();
    const verifications = answerVerifications(unavailable503, created());
    renderLanding(`${PATH}#token=abc123`);

    await user.click(await retryButton());

    expect(await screen.findByText("帳號已建立")).toBeInTheDocument();
    expect(within(card()).getByText("連結確認完成")).toBeInTheDocument();
    expect(verifications.bodies).toEqual([verifyBody("abc123"), verifyBody("abc123")]);
    expect(
      await screen.findByText("dashboard page /dashboard/dashboard", undefined, { timeout: 3000 }),
    ).toBeInTheDocument();
  });

  it("[01-02-S64] 重試中按鈕停用: disables the button, shows progress, moves focus and sends once", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const verifications = answerVerifications(unavailable503, async () => {
      await gate;
      return unavailable503();
    });
    renderLanding(`${PATH}#token=abc123`);
    const button = await retryButton();

    // Three presses inside one render: the synchronous flag lets one through.
    act(() => {
      button.click();
      button.click();
      button.click();
    });

    const busy = screen.getByRole("button", { name: "載入中" });
    expect(busy).toBeDisabled();
    expect(busy).toHaveTextContent("重試");
    expect(screen.getByRole("alert")).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent(NO_RESPONSE);
    await waitFor(() => {
      expect(verifications.count()).toBe(2);
    });

    await act(async () => {
      release();
      await gate;
    });
    expect(await screen.findByRole("button", { name: "重試" })).toBeEnabled();
    expect(verifications.count()).toBe(2);
  });

  it("[01-02-S65] 重試時連結已不能用: a 400 on retry shows the unusable panel", async () => {
    const user = userEvent.setup();
    answerVerifications(unavailable503, unusable);
    renderLanding(`${PATH}#token=abc123`);

    await user.click(await retryButton());

    const panel = await unusablePanel();
    expect(within(panel).getByRole("link", { name: "重新註冊" })).toBeInTheDocument();
    expect(within(card()).getByText("連結無效")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
  });

  it("[01-02-S66] 重試後平台仍沒有回應: stays put with the button usable again", async () => {
    const user = userEvent.setup();
    const verifications = answerVerifications(unavailable503);
    renderLanding(`${PATH}#token=abc123`);

    await user.click(await retryButton());

    await waitFor(() => {
      expect(verifications.count()).toBe(2);
    });
    expect(await screen.findByRole("button", { name: "重試" })).toBeEnabled();
    expect(within(card()).getByText("連結尚未確認")).toBeInTheDocument();
    expect(screen.getByText(NO_RESPONSE)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveFocus();
  });

  it("重新整理不會重試: a reload has no token, sends nothing and shows the unusable panel", async () => {
    const verifications = answerVerifications(unavailable503);
    const first = renderLanding(`${PATH}#token=abc123`);
    await retryButton();
    const { pathname, search, hash } = first.state.location;
    // A reload: the page starts over at the URL the address bar now shows, with nothing kept.
    cleanup();
    first.dispose();

    renderLanding(`${pathname}${search}${hash}`);

    await unusablePanel();
    expect(verifications.count()).toBe(1);
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
  });

  it("落地頁沒有回應的文字隨語言切換: switches the subtitle, button and sentence to English", async () => {
    const user = userEvent.setup();
    answerVerifications(unavailable503);
    renderLanding(`${PATH}#token=abc123`);
    await retryButton();

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    expect(await screen.findByRole("button", { name: "Try again" })).toBeEnabled();
    expect(screen.getByText("Link not yet confirmed")).toBeInTheDocument();
    expect(
      screen.getByText("The platform is not responding. Please try again later."),
    ).toBeInTheDocument();
  });
});

describe("已登入的人點驗證連結照常處理 (the screen side)", () => {
  it("drops the previous account's cached queries and reloads the session as the new account", async () => {
    const client = createQueryClient();
    const previous: SessionState = { kind: "signedIn", user: SAMPLE_MEMBER };
    client.setQueryData(sessionQueryKey, previous);
    client.setQueryData(["previous-account", "tasks"], { tasks: ["of the previous account"] });
    server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SAMPLE_MEMBER))));
    answerVerifications(created(SPEC_MEMBER));

    renderLanding(`${PATH}#token=abc123`, client);

    expect(await screen.findByText("帳號已建立")).toBeInTheDocument();
    expect(client.getQueryData(["previous-account", "tasks"])).toBeUndefined();
    const now: SessionState = { kind: "signedIn", user: SPEC_MEMBER };
    expect(client.getQueryData(sessionQueryKey)).toEqual(now);
    expect(document.body).not.toHaveTextContent(SAMPLE_MEMBER.email);
  });

  it("leaves the previous account's session alone when the link cannot be used", async () => {
    const client = createQueryClient();
    const previous: SessionState = { kind: "signedIn", user: SAMPLE_MEMBER };
    client.setQueryData(sessionQueryKey, previous);
    client.setQueryData(["previous-account", "tasks"], { tasks: [] });
    answerVerifications(() =>
      HttpResponse.json(accountErrorBody("ACCOUNT_LINK_UNUSABLE"), { status: 400 }),
    );

    renderLanding(`${PATH}#token=abc123`, client);

    await unusablePanel();
    expect(client.getQueryData(sessionQueryKey)).toEqual(previous);
    expect(client.getQueryData(["previous-account", "tasks"])).toEqual({ tasks: [] });
  });
});

describe("the browser title", () => {
  it("names the landing page and follows the language", async () => {
    const user = userEvent.setup();
    renderLanding(PATH);
    await unusablePanel();

    expect(document.title).toBe("Label Suite — 完成註冊");
    await user.click(screen.getByRole("button", { name: /ZH/ }));
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Finish Signing Up");
    });
  });
});

describe("驗證連結沒有回應時的追蹤碼 (error-trace-id)", () => {
  /** A 503 error envelope carrying `traceId`. */
  function traced(traceId: string): () => Response {
    return () =>
      HttpResponse.json(errorBody({ code: "DATABASE_UNAVAILABLE", traceId }), { status: 503 });
  }

  it("[01-02-S66] 註冊驗證 沒有回應附上追蹤碼: sentence, trace id line, then 重試", async () => {
    answerVerifications(traced("9c1d7e2a"));
    renderLanding(`${PATH}#token=abc123`);

    const retry = await retryButton();
    const banner = screen.getByRole("alert");
    expect(banner).toHaveTextContent(new RegExp(`^${NO_RESPONSE}追蹤碼：9c1d7e2a複製重試$`));
    expect(banner).toContainElement(retry);
  });

  it("[07-01-S76] keeps the trace id during the retry and shows the new one with 複製 after it fails again", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    answerVerifications(traced("9c1d7e2a"), async () => {
      await gate;
      return traced("7b6a5c4d")();
    });
    renderLanding(`${PATH}#token=abc123`);
    const retry = await retryButton();

    act(() => {
      retry.click();
    });

    const banner = screen.getByRole("alert");
    expect(banner).toHaveTextContent(`${NO_RESPONSE}追蹤碼：9c1d7e2a`);
    expect(screen.getByRole("button", { name: "複製追蹤碼" })).toBeEnabled();
    await act(async () => {
      release();
      await gate;
    });
    expect(await screen.findByText("7b6a5c4d")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("9c1d7e2a");
    expect(screen.getByRole("button", { name: "複製追蹤碼" })).toHaveTextContent(/^複製$/);
  });

  it("[07-01-S75] shows no trace id line when the connection fails", async () => {
    answerVerifications(() => HttpResponse.error());
    renderLanding(`${PATH}#token=abc123`);

    await retryButton();
    expect(screen.getByRole("alert")).toHaveTextContent(new RegExp(`^${NO_RESPONSE}重試$`));
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});

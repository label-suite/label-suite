/**
 * The Email-change link's landing page (spec account-email-change 「點有效的驗證
 * 連結換成新 Email」「驗證連結不能用時顯示不分原因的失效面板」「落地頁檢查連結沒有
 * 回應時可以重試」; email-change ui-design.md §畫面狀態 落地頁, §版面與控制項對照
 * 區塊六; design decisions 6, 12). Rendered in StrictMode in a memory router with
 * no guard around it, as in the app; MSW answers the verification and the
 * session check and drives the screen states only.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { StrictMode } from "react";
import { createMemoryRouter, useLocation } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { EmailChangeVerificationRequest } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { errorBody } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import { EMAIL_CHANGE_VERIFICATIONS_URL, profileErrorResponse } from "@/test/profile-fixtures";
import {
  CURRENT_SESSION_URL,
  SPEC_MEMBER,
  sessionBody,
  signedInHandler,
  signedOutHandlers,
} from "@/test/session-fixtures";

import { sessionQueryKey, type SessionState } from "../session-query";
import { VerifyEmailChangeView } from "./verify-email-change-view";

type Router = ReturnType<typeof createMemoryRouter>;
type Responder = () => Response | Promise<Response>;

const PATH = "/account/verify-email-change";
const LINK_VALUE = "q2b9-sample-link-value";
const UNUSABLE = "連結無法使用，請重新申請";
const NO_RESPONSE = "平台暫時沒有回應，請稍後再試。";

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
      { path: PATH, element: <VerifyEmailChangeView /> },
      { path: "/account/login", element: <Probe name="sign-in page" /> },
      { path: "/account/profile", element: <Probe name="profile page" /> },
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

/** Answers the verifications in order (the last one repeats) and records their bodies. */
function answerVerifications(...responders: Responder[]): {
  count: () => number;
  bodies: unknown[];
} {
  const bodies: unknown[] = [];
  server.use(
    http.post(EMAIL_CHANGE_VERIFICATIONS_URL, async ({ request }) => {
      const body: unknown = await request.json();
      bodies.push(body);
      const respond = responders[Math.min(bodies.length - 1, responders.length - 1)];
      if (respond === undefined) throw new Error("no responder");
      return respond();
    }),
  );
  return { count: () => bodies.length, bodies };
}

/** The Email changed and this device's cookies were cleared: the session is gone from now on. */
const changed: Responder = () => {
  server.use(...signedOutHandlers());
  return new HttpResponse(null, { status: 204 });
};

const unusable: Responder = () => profileErrorResponse("ACCOUNT_LINK_UNUSABLE", 400);
const unavailable: Responder = () =>
  profileErrorResponse("ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE", 503);

/** An answer that never arrives. */
async function never(): Promise<Response> {
  await delay("infinite");
  return HttpResponse.error();
}

function body(value: string): EmailChangeVerificationRequest {
  return { token: value };
}

/** The landing card. */
function card(name = "變更電子郵件"): HTMLElement {
  return screen.getByRole("region", { name });
}

/** Waits for the "link cannot be used" panel and returns it. */
async function unusablePanel(sentence = UNUSABLE): Promise<HTMLElement> {
  const node = await screen.findByText(sentence);
  const panel = node.closest<HTMLElement>('[role="alert"]');
  if (panel === null) throw new Error("the unusable sentence is not in an alert");
  return panel;
}

async function retryButton(): Promise<HTMLElement> {
  return screen.findByRole("button", { name: "重試" });
}

beforeEach(() => {
  server.use(...signedOutHandlers());
});

afterEach(() => {
  document.title = "";
});

describe("點有效的驗證連結換成新 Email", () => {
  it("[01-04-S76] 換 Email 驗證成功後這一台回到登入頁: the token leaves the URL, 204 replaces the page with sign-in, nothing said", async () => {
    server.use(signedInHandler(SPEC_MEMBER));
    const verifications = answerVerifications(changed);
    const client = createQueryClient();
    client.setQueryData(["previous-account", "tasks"], { tasks: [] });

    const router = renderLanding(`${PATH}#token=${LINK_VALUE}`, client);

    expect(await screen.findByText("sign-in page /account/login")).toBeInTheDocument();
    expect(verifications.bodies).toEqual([body(LINK_VALUE)]);
    expect(router.state.location.hash).toBe("");
    expect(document.body).not.toHaveTextContent(LINK_VALUE);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(client.getQueryData(["previous-account", "tasks"])).toBeUndefined();
    const signedOut: SessionState = { kind: "signedOut", notice: null, traceId: null };
    await waitFor(() => {
      expect(client.getQueryData(sessionQueryKey)).toEqual(signedOut);
    });
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe("/previous");
  });

  it("[01-04-S76] 換 Email 驗證成功後這一台回到登入頁: a session check answered before the change does not keep this device signed in", async () => {
    // The page's own session check is still in flight when the 204 arrives;
    // the backend answered it before the change, so it says "signed in".
    let releaseEarlyCheck: () => void = () => undefined;
    const earlyCheckAnswered = new Promise<void>((resolve) => {
      releaseEarlyCheck = resolve;
    });
    let markEarlyCheckStarted: () => void = () => undefined;
    const earlyCheckStarted = new Promise<void>((resolve) => {
      markEarlyCheckStarted = resolve;
    });
    let sessionChecks = 0;
    server.use(
      http.get(CURRENT_SESSION_URL, async () => {
        sessionChecks += 1;
        markEarlyCheckStarted();
        await earlyCheckAnswered;
        return HttpResponse.json(sessionBody(SPEC_MEMBER));
      }),
    );
    answerVerifications(async () => {
      await earlyCheckStarted;
      server.use(...signedOutHandlers());
      releaseEarlyCheck();
      return new HttpResponse(null, { status: 204 });
    });
    const client = createQueryClient();

    renderLanding(`${PATH}#token=${LINK_VALUE}`, client);

    expect(await screen.findByText("sign-in page /account/login")).toBeInTheDocument();
    const signedOut: SessionState = { kind: "signedOut", notice: null, traceId: null };
    expect(client.getQueryData(sessionQueryKey)).toEqual(signedOut);
    expect(sessionChecks).toBe(1);
  });

  it("checks the link once under StrictMode and shows the skeleton with the fixed title meanwhile", async () => {
    const verifications = answerVerifications(never);

    renderLanding(`${PATH}#token=${LINK_VALUE}`);

    expect(
      await screen.findByRole("heading", { level: 1, name: "變更電子郵件" }),
    ).toBeInTheDocument();
    expect(within(card()).getByRole("status", { name: "載入中" })).toBeInTheDocument();
    await waitFor(() => {
      expect(verifications.count()).toBe(1);
    });
  });

  it("網址沒有連結值: sends nothing and shows the unusable panel", async () => {
    const verifications = answerVerifications(changed);

    renderLanding(PATH);

    await unusablePanel();
    expect(within(card()).getByText("連結無效")).toBeInTheDocument();
    expect(verifications.count()).toBe(0);
  });
});

describe("驗證連結不能用時顯示不分原因的失效面板", () => {
  it("[01-04-S33] 驗證連結過期: a 400 shows the panel, the invalid-link subtitle, no backend message", async () => {
    answerVerifications(unusable);

    renderLanding(`${PATH}#token=${LINK_VALUE}`);

    await unusablePanel();
    expect(within(card()).getByText("連結無效")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("message of ACCOUNT_LINK_UNUSABLE");
  });

  it("[01-04-S34] 失效連結不分原因同一句: two refused links show the same words only", async () => {
    answerVerifications(unusable);
    const first = renderLanding(`${PATH}#token=expired-link`);
    const firstText = (await unusablePanel()).textContent;
    cleanup();
    first.dispose();

    renderLanding(`${PATH}#token=superseded-link`);

    const second = await unusablePanel();
    expect(second.textContent).toBe(firstText);
    expect(second).not.toHaveTextContent(/過期|蓋掉|停用|已被使用/);
  });

  it("treats a 422 for a damaged link as unusable", async () => {
    answerVerifications(() => profileErrorResponse("VALIDATION_FAILED", 422));

    renderLanding(`${PATH}#token=${LINK_VALUE}`);

    await unusablePanel();
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
  });

  it("[01-04-S35] 已登入時失效連結的按鈕: 回個人設定 goes to the profile page as an ordinary navigation", async () => {
    server.use(signedInHandler(SPEC_MEMBER));
    answerVerifications(unusable);
    const user = userEvent.setup();
    const router = renderLanding(`${PATH}#token=${LINK_VALUE}`);

    const panel = await unusablePanel();
    expect(within(panel).queryByRole("link", { name: "前往登入" })).not.toBeInTheDocument();
    await user.click(within(panel).getByRole("link", { name: "回個人設定" }));

    expect(await screen.findByText("profile page /account/profile")).toBeInTheDocument();
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe(PATH);
  });

  it("[01-04-S36] 未登入時失效連結的按鈕: 前往登入 goes to the sign-in page", async () => {
    answerVerifications(unusable);
    const user = userEvent.setup();
    renderLanding(`${PATH}#token=${LINK_VALUE}`);

    const panel = await unusablePanel();
    expect(within(panel).queryByRole("link", { name: "回個人設定" })).not.toBeInTheDocument();
    await user.click(within(panel).getByRole("link", { name: "前往登入" }));

    expect(await screen.findByText("sign-in page /account/login")).toBeInTheDocument();
  });

  it("[01-04-S73] 英文介面的失效面板按鈕: Back to profile signed in", async () => {
    server.use(signedInHandler(SPEC_MEMBER));
    answerVerifications(unusable);
    const user = userEvent.setup();
    renderLanding(`${PATH}#token=${LINK_VALUE}`);
    await unusablePanel();

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    expect(await screen.findByRole("link", { name: "Back to profile" })).toBeInTheDocument();
  });

  it("[01-04-S73] 英文介面的失效面板按鈕: Go to sign in signed out", async () => {
    answerVerifications(unusable);
    const user = userEvent.setup();
    renderLanding(`${PATH}#token=${LINK_VALUE}`);
    await unusablePanel();

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    expect(await screen.findByRole("link", { name: "Go to sign in" })).toBeInTheDocument();
  });

  it("[01-04-S110] 換 Email 驗證連結落地頁的標題: 變更電子郵件 and 連結無效, Change Email and Invalid link in English", async () => {
    answerVerifications(unusable);
    const user = userEvent.setup();
    renderLanding(`${PATH}#token=${LINK_VALUE}`);
    await unusablePanel();
    expect(within(card()).getByRole("heading", { level: 1, name: "變更電子郵件" })).toBeVisible();
    expect(within(card()).getByText("連結無效")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /ZH/ }));

    const english = await screen.findByRole("region", { name: "Change Email" });
    expect(within(english).getByRole("heading", { level: 1, name: "Change Email" })).toBeVisible();
    expect(within(english).getByText("Invalid link")).toBeInTheDocument();
  });
});

describe("落地頁檢查連結沒有回應時可以重試", () => {
  it.each<[string, Responder]>([
    ["a 503", unavailable],
    ["a 409 ACCOUNT_UPDATE_CONFLICT", () => profileErrorResponse("ACCOUNT_UPDATE_CONFLICT", 409)],
    ["a 500", () => profileErrorResponse("INTERNAL_ERROR", 500)],
    ["a failed connection", () => HttpResponse.error()],
  ])(
    "[01-04-S127] 換 Email 落地頁平台沒有回應時可以重試 (%s): the pending subtitle, the banner and 重試",
    async (_case, respond) => {
      answerVerifications(respond);

      renderLanding(`${PATH}#token=${LINK_VALUE}`);

      const button = await retryButton();
      expect(within(card()).getByRole("heading", { level: 1, name: "變更電子郵件" })).toBeVisible();
      expect(within(card()).getByText("連結尚未確認")).toBeInTheDocument();
      const banner = within(card()).getByRole("alert");
      expect(banner).toHaveTextContent(NO_RESPONSE);
      expect(banner).toContainElement(button);
      expect(screen.queryByText(UNUSABLE)).not.toBeInTheDocument();
    },
  );

  it("[01-04-S128] 換 Email 落地頁點重試再檢查一次: the same link value once more, then sign-in", async () => {
    const verifications = answerVerifications(unavailable, changed);
    const user = userEvent.setup();
    renderLanding(`${PATH}#token=${LINK_VALUE}`);

    await user.click(await retryButton());

    expect(await screen.findByText("sign-in page /account/login")).toBeInTheDocument();
    expect(verifications.bodies).toEqual([body(LINK_VALUE), body(LINK_VALUE)]);
  });

  it("[01-04-S129] 換 Email 落地頁重試中按鈕停用: three presses send one request", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const verifications = answerVerifications(unavailable, async () => {
      await gate;
      return unavailable();
    });
    renderLanding(`${PATH}#token=${LINK_VALUE}`);
    const button = await retryButton();

    act(() => {
      button.click();
      button.click();
      button.click();
    });

    expect(screen.getByRole("button", { name: "載入中" })).toBeDisabled();
    await waitFor(() => {
      expect(verifications.count()).toBe(2);
    });
    await act(async () => {
      release();
      await gate;
    });
    expect(await retryButton()).toBeEnabled();
    expect(verifications.count()).toBe(2);
  });

  it("[01-04-S130] 換 Email 落地頁重試後仍沒有回應: stays with 重試 usable again", async () => {
    const verifications = answerVerifications(unavailable);
    const user = userEvent.setup();
    renderLanding(`${PATH}#token=${LINK_VALUE}`);

    await user.click(await retryButton());

    await waitFor(() => {
      expect(verifications.count()).toBe(2);
    });
    expect(await retryButton()).toBeEnabled();
    expect(within(card()).getByText("連結尚未確認")).toBeInTheDocument();
    expect(screen.getByText(NO_RESPONSE)).toBeInTheDocument();
  });

  it("[01-04-S131] 換 Email 落地頁重新整理不會重試: a reload sends nothing and shows the unusable panel", async () => {
    const verifications = answerVerifications(unavailable);
    const first = renderLanding(`${PATH}#token=${LINK_VALUE}`);
    await retryButton();
    const { pathname, search, hash } = first.state.location;
    cleanup();
    first.dispose();

    renderLanding(`${pathname}${search}${hash}`);

    await unusablePanel();
    expect(verifications.count()).toBe(1);
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
  });
});

describe("在另一個帳號登入的瀏覽器點驗證連結 (the screen side)", () => {
  it("still goes to sign-in after a 204 that left this browser's session alone; the guard there decides", async () => {
    server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SPEC_MEMBER))));
    answerVerifications(() => new HttpResponse(null, { status: 204 }));
    const client = createQueryClient();

    renderLanding(`${PATH}#token=${LINK_VALUE}`, client);

    expect(await screen.findByText("sign-in page /account/login")).toBeInTheDocument();
    const signedIn: SessionState = { kind: "signedIn", user: SPEC_MEMBER };
    await waitFor(() => {
      expect(client.getQueryData(sessionQueryKey)).toEqual(signedIn);
    });
  });
});

describe("驗證連結沒有回應時的追蹤碼 (error-trace-id)", () => {
  /** A 503 error envelope carrying `traceId`. */
  function traced(traceId: string): () => Response {
    return () =>
      HttpResponse.json(errorBody({ code: "DATABASE_UNAVAILABLE", traceId }), { status: 503 });
  }

  it("換 Email 驗證 沒有回應附上追蹤碼: sentence, trace id line, then 重試", async () => {
    answerVerifications(traced("9c1d7e2a"));
    renderLanding(`${PATH}#token=${LINK_VALUE}`);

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
    renderLanding(`${PATH}#token=${LINK_VALUE}`);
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
    renderLanding(`${PATH}#token=${LINK_VALUE}`);

    await retryButton();
    expect(screen.getByRole("alert")).toHaveTextContent(new RegExp(`^${NO_RESPONSE}重試$`));
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});

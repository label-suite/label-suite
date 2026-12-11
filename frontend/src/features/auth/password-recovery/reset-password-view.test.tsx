/**
 * The set-password page, for reset links and invitee links alike (spec
 * password-reset, the set-password side; frontend-routing「設定密碼頁的瀏覽器標題」;
 * frontend-i18n「設定密碼頁的橫幅與面板不顯示後端訊息」; reset-password
 * ui-design §元件樹 › 重設頁, §畫面狀態, §送出結果對到畫面, §無障礙與鍵盤;
 * design D10, D13; clarification Q3, Q5, Q10, D20–D24).
 *
 * Rendered in StrictMode behind PublicOnlyRoute in a memory router, so the
 * guard's session query runs as in the app. The link values are made up and
 * built at run time; the typed passwords are sample strings, never real ones.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { StrictMode } from "react";
import { createMemoryRouter, useLocation } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PasswordLinkCheckDataPurpose } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { errorBody, type FixtureErrorCode } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  PASSWORD_LINK_CHECKS_URL,
  PASSWORD_LINK_REDEMPTIONS_URL,
  accountErrorBody,
  accountErrorResponse,
  passwordLinkCheckResponse,
  passwordLinkRedemptionResponse,
  signedOutHandlers,
  type AccountErrorCode,
} from "@/test/session-fixtures";

import { PublicOnlyRoute } from "../route-guards";
import { ResetPasswordView } from "./reset-password-view";

type Router = ReturnType<typeof createMemoryRouter>;
type User = ReturnType<typeof userEvent.setup>;
type Responder = () => Response | Promise<Response>;

const PATH = "/account/reset-password";
const UNUSABLE = "連結無法使用，請重新申請";
const NO_RESPONSE = "平台暫時沒有回應，請稍後再試。";
const RULE_HINT = "至少 8 個字元，含大寫英文、小寫英文與數字";
const ALL_DEVICES = "所有裝置上的登入狀態都已失效，請用新密碼重新登入。";
const STRONG = "NewSecret123";
/** A made-up link value, assembled so no literal sits next to a token-like name. */
const LINK_VALUE = ["link", "value", "7f3a"].join("-");

/** The page's URL carrying `value` as the fragment's link value, plus any extra pairs. */
function linkUrl(value: string, extra = ""): string {
  return `${PATH}#${new URLSearchParams({ token: value }).toString()}${extra}`;
}

/** The body the page sends to check `value`. */
function checkBody(value: string): Record<string, string> {
  return Object.fromEntries([["token", value]]);
}

/** The body the page sends to set `typed` with `value`. */
function redemptionBody(value: string, typed: string): Record<string, string> {
  return Object.fromEntries([
    ["token", value],
    ["password", typed],
  ]);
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

/** Opens `entry` behind the guard, with a previous page in the history, in StrictMode. */
function renderPage(entry: string): Router {
  const router = createMemoryRouter(
    [
      { path: "/previous", element: <Probe name="previous page" /> },
      {
        element: <PublicOnlyRoute />,
        children: [
          { path: PATH, element: <ResetPasswordView /> },
          { path: "/account/forgot-password", element: <Probe name="request page" /> },
          { path: "/account/login", element: <Probe name="sign-in page" /> },
        ],
      },
      { path: "/dashboard/dashboard", element: <Probe name="dashboard page" /> },
    ],
    { initialEntries: ["/previous", entry], initialIndex: 1 },
  );
  render(
    <StrictMode>
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider useTransitions={false} router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
  return router;
}

/** Records the bodies sent to `url` and answers them in order (the last one repeats). */
function answer(
  url: string,
  ...responders: Responder[]
): { count: () => number; bodies: unknown[] } {
  const bodies: unknown[] = [];
  server.use(
    http.post(url, async ({ request }) => {
      const body: unknown = await request.json();
      bodies.push(body);
      const respond = responders[Math.min(bodies.length - 1, responders.length - 1)];
      if (respond === undefined) throw new Error("no responder");
      return respond();
    }),
  );
  return { count: () => bodies.length, bodies };
}

/** Answers the link checks. */
function answerChecks(...responders: Responder[]) {
  return answer(PASSWORD_LINK_CHECKS_URL, ...responders);
}

/** Answers the password settings. */
function answerRedemptions(...responders: Responder[]) {
  return answer(PASSWORD_LINK_REDEMPTIONS_URL, ...responders);
}

/** A usable link for `purpose`. */
function usable(purpose: PasswordLinkCheckDataPurpose): Responder {
  return () => passwordLinkCheckResponse(purpose);
}

/** A password set with a link for `purpose`. */
function done(purpose: PasswordLinkCheckDataPurpose): Responder {
  return () => passwordLinkRedemptionResponse(purpose);
}

const linkUnusable: Responder = () => accountErrorResponse("ACCOUNT_LINK_UNUSABLE", 400);

/** A `400 ACCOUNT_LINK_UNUSABLE` carrying `message`, which must never show. */
function linkUnusableSaying(message: string): Responder {
  return accountFailing(400, "ACCOUNT_LINK_UNUSABLE", message);
}

/** An error envelope with `status`, `code` and a canary `message` that must never show. */
function failing(status: number, code: FixtureErrorCode, message: string): Responder {
  return () => HttpResponse.json({ ...errorBody({ code }), message }, { status });
}

/** An account error envelope with `status`, `code` and a canary `message` that must never show. */
function accountFailing(status: number, code: AccountErrorCode, message: string): Responder {
  return () => HttpResponse.json({ ...accountErrorBody(code), message }, { status });
}

const unavailable503 = failing(503, "DATABASE_UNAVAILABLE", "CANARY-503");

/** An answer that never arrives. */
async function never(): Promise<Response> {
  await delay("infinite");
  return HttpResponse.error();
}

/** A gate that holds an answer until `release` is called. */
function gate(): { wait: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

/** The card, by the region name it has now. */
async function card(name = "重設密碼"): Promise<HTMLElement> {
  return screen.findByRole("region", { name });
}

/** Waits for `text` and returns the element with `role` around it. */
async function panelAround(text: string, role: "alert" | "status"): Promise<HTMLElement> {
  const node = await screen.findByText(text);
  const panel = node.closest<HTMLElement>(`[role="${role}"]`);
  if (panel === null) throw new Error(`"${text}" is not inside a ${role}`);
  return panel;
}

/** Waits for the "link cannot be used" panel and returns it. */
async function unusablePanel(): Promise<HTMLElement> {
  return panelAround(UNUSABLE, "alert");
}

/** The new password field, by its visible label. */
function newField(): HTMLInputElement {
  const field = screen.getByLabelText("新密碼");
  if (!(field instanceof HTMLInputElement)) throw new Error("not an input");
  return field;
}

/** The confirmation field, by its visible label. */
function confirmField(): HTMLInputElement {
  const field = screen.getByLabelText("確認新密碼");
  if (!(field instanceof HTMLInputElement)) throw new Error("not an input");
  return field;
}

/** Opens a usable link for `purpose` and waits for the form. */
async function openForm(purpose: PasswordLinkCheckDataPurpose): Promise<Router> {
  answerChecks(usable(purpose));
  const router = renderPage(linkUrl(LINK_VALUE));
  await screen.findByLabelText("新密碼");
  return router;
}

/** Types into both fields. */
async function fill(user: User, first: string, second: string): Promise<void> {
  if (first !== "") await user.type(newField(), first);
  if (second !== "") await user.type(confirmField(), second);
}

/** Switches the interface language with the header's toggle. */
async function switchLanguage(user: User): Promise<void> {
  await user.click(screen.getByRole("button", { name: /ZH|EN/ }));
}

beforeEach(() => {
  server.use(...signedOutHandlers());
});

afterEach(() => {
  vi.useRealTimers();
  document.title = "";
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("設定密碼頁讀出連結後先檢查", () => {
  it("連結有效時顯示兩個密碼欄: clears the fragment, checks once and shows the hidden fields", async () => {
    const checks = answerChecks(usable("reset"));

    const router = renderPage(linkUrl(LINK_VALUE));

    expect(await screen.findByLabelText("新密碼")).toHaveAttribute("type", "password");
    expect(confirmField()).toHaveAttribute("type", "password");
    expect(router.state.location.pathname).toBe(PATH);
    expect(router.state.location.hash).toBe("");
    expect(checks.bodies).toEqual([checkBody(LINK_VALUE)]);
    expect(screen.getByText(RULE_HINT)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "更新密碼" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "返回登入" })).toHaveAttribute(
      "href",
      "/account/login",
    );
    expect(within(await card()).getByText("設定新密碼以完成重設")).toBeInTheDocument();
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe("/previous");
  });

  it("checks once although StrictMode mounts the page twice", async () => {
    const checks = answerChecks(usable("reset"));

    renderPage(linkUrl(LINK_VALUE));

    await screen.findByLabelText("新密碼");
    expect(checks.count()).toBe(1);
  });

  it("[01-03-S11] 連結已經不能用: a 400 hides both fields and shows the panel with the invalid-link subtitle", async () => {
    answerChecks(linkUnusable);

    renderPage(linkUrl(LINK_VALUE));

    const panel = await unusablePanel();
    expect(within(panel).getByRole("link", { name: "重新申請" })).toBeInTheDocument();
    expect(within(await card()).getByText("連結無效")).toBeInTheDocument();
    expect(screen.queryByLabelText("新密碼")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("確認新密碼")).not.toBeInTheDocument();
  });

  it("連結不能用不分原因: an expired and a used link draw the very same card", async () => {
    answerChecks(linkUnusableSaying("expired"));
    renderPage(linkUrl(LINK_VALUE));
    await unusablePanel();
    const expired = (await card()).innerHTML;
    cleanup();

    answerChecks(linkUnusableSaying("used"));
    renderPage(linkUrl(`${LINK_VALUE}-2`));
    await unusablePanel();

    expect((await card()).innerHTML).toBe(expired);
    expect(document.body).not.toHaveTextContent("expired");
    expect(document.body).not.toHaveTextContent("used");
  });

  it("treats a 422 on the check as a link that cannot be used, without the backend's message", async () => {
    answerChecks(failing(422, "VALIDATION_FAILED", "CANARY-422"));

    renderPage(linkUrl(LINK_VALUE));

    await unusablePanel();
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("CANARY-422");
  });

  it("檢查中顯示骨架: the reset title, no subtitle, no fields and a skeleton announced as loading", async () => {
    answerChecks(never);

    renderPage(linkUrl(LINK_VALUE));

    const region = await card();
    expect(within(region).getByRole("heading", { level: 1, name: "重設密碼" })).toBeInTheDocument();
    expect(within(region).getByRole("status", { name: "載入中" })).toBeInTheDocument();
    for (const subtitle of ["設定新密碼以完成重設", "連結無效", "連結尚未確認", "密碼已更新"]) {
      expect(within(region).queryByText(subtitle)).not.toBeInTheDocument();
    }
    expect(screen.queryByLabelText("新密碼")).not.toBeInTheDocument();
    expect(document.title).toBe("Label Suite — 重設密碼");
  });

  it.each([
    ["no fragment", PATH],
    ["an empty value", linkUrl("")],
    ["513 characters", linkUrl("a".repeat(513))],
  ])("網址沒有連結值時不送請求: sends nothing for %s", async (_case, entry) => {
    const checks = answerChecks(usable("reset"));

    const router = renderPage(entry);

    await unusablePanel();
    expect(checks.count()).toBe(0);
    expect(router.state.location.pathname).toBe(PATH);
    expect(router.state.location.hash).toBe("");
  });

  it("sends a value of exactly 512 characters", async () => {
    const checks = answerChecks(never);
    const at512 = "a".repeat(512);

    renderPage(linkUrl(at512));

    await waitFor(() => {
      expect(checks.bodies).toEqual([checkBody(at512)]);
    });
  });

  it("連結能用時重新整理顯示失效面板: a reload has no value, checks nothing and shows the panel", async () => {
    const checks = answerChecks(usable("reset"));
    const first = renderPage(linkUrl(LINK_VALUE));
    await screen.findByLabelText("新密碼");
    const { pathname, search, hash } = first.state.location;
    // A reload: the page starts over at the URL the address bar now shows, with nothing kept.
    cleanup();
    first.dispose();

    renderPage(`${pathname}${search}${hash}`);

    await unusablePanel();
    expect(checks.count()).toBe(1);
  });

  it("連結值不出現在網址或儲存空間: not in the location, the history entry, storage or the page", async () => {
    const router = await openForm("reset");

    const { pathname, search, hash } = router.state.location;
    expect(`${pathname}${search}${hash}`).not.toContain(LINK_VALUE);
    expect(JSON.stringify(window.history.state)).not.toContain(LINK_VALUE);
    for (const storage of [window.localStorage, window.sessionStorage]) {
      const stored = Array.from({ length: storage.length }, (_unused, index) => {
        const key = storage.key(index) ?? "";
        return `${key}=${storage.getItem(key) ?? ""}`;
      });
      expect(stored.join("\n")).not.toContain(LINK_VALUE);
    }
    expect(document.body).not.toHaveTextContent(LINK_VALUE);
  });
});

describe("開頁檢查沒有回應時的分流 (task 7.1)", () => {
  it.each<[string, Responder]>([
    ["a 503", unavailable503],
    ["a failed connection", () => HttpResponse.error()],
    ["a 500", failing(500, "INTERNAL_ERROR", "CANARY-500")],
    [
      "a body that is not an envelope",
      () => new HttpResponse("<html>Bad Gateway</html>", { status: 502 }),
    ],
  ])("shows neither the unusable panel nor the fields after %s", async (_case, respond) => {
    answerChecks(respond);

    renderPage(linkUrl(LINK_VALUE));

    expect(await screen.findByText(NO_RESPONSE)).toBeInTheDocument();
    expect(screen.queryByText(UNUSABLE)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("新密碼")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("確認新密碼")).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/CANARY/);
  });
});

describe("設定密碼頁的兩欄檢查", () => {
  it("[01-03-S07] 新密碼沒填: shows the sentence, focuses the field and sends nothing", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    const redemptions = answerRedemptions(done("reset"));

    await fill(user, "", STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    expect(screen.getByTestId("new-password-error")).toHaveTextContent("請輸入新密碼");
    expect(newField()).toHaveFocus();
    expect(newField()).toHaveAttribute("aria-invalid", "true");
    expect(redemptions.count()).toBe(0);
  });

  it("[01-03-S08] 確認密碼沒填: shows the sentence on the confirmation and sends nothing", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    const redemptions = answerRedemptions(done("reset"));

    await fill(user, STRONG, "");
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    expect(screen.getByTestId("confirm-password-error")).toHaveTextContent("請輸入確認密碼");
    expect(confirmField()).toHaveFocus();
    expect(redemptions.count()).toBe(0);
  });

  it("[01-03-S09] 兩次密碼不一致: only the confirmation reports it", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    const redemptions = answerRedemptions(done("reset"));

    await fill(user, STRONG, "NewSecret124");
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    expect(screen.getByTestId("confirm-password-error")).toHaveTextContent("密碼不一致");
    expect(screen.queryByTestId("new-password-error")).not.toBeInTheDocument();
    expect(newField()).not.toHaveAttribute("aria-invalid");
    expect(redemptions.count()).toBe(0);
  });

  it("[01-03-S33] 新密碼不符組成規則: shows the register page's rule sentence and sends nothing", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    const redemptions = answerRedemptions(done("reset"));

    await fill(user, "Ab1cde", "Ab1cde");
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    expect(screen.getByTestId("new-password-error")).toHaveTextContent(
      "密碼至少需 8 個字元，含大寫英文、小寫英文與數字",
    );
    expect(redemptions.count()).toBe(0);
  });

  it("describes the new password field with the rule and, when shown, its error", async () => {
    const user = userEvent.setup();
    await openForm("reset");

    expect(newField()).toHaveAccessibleDescription(RULE_HINT);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    expect(newField()).toHaveAccessibleDescription(`${RULE_HINT} 請輸入新密碼`);
  });

  it("typing into one field clears only that field's sentence", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    await user.type(newField(), "x");

    expect(screen.queryByTestId("new-password-error")).not.toBeInTheDocument();
    expect(screen.getByTestId("confirm-password-error")).toHaveTextContent("請輸入確認密碼");
  });

  it("送出時只帶權杖與新密碼: sends the link value and the untrimmed password, nothing else", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    const redemptions = answerRedemptions(done("reset"));
    const spaced = ` ${STRONG} `;

    await fill(user, spaced, spaced);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    await screen.findByText("密碼重設成功，請重新登入。");
    expect(redemptions.bodies).toEqual([redemptionBody(LINK_VALUE, spaced)]);
  });
});

describe("兩個密碼欄可各自切換顯示", () => {
  it("[01-03-S21] 新密碼可切換顯示: the toggle shows the value and renames itself", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    await user.type(newField(), STRONG);

    await user.click(screen.getByRole("button", { name: "顯示密碼" }));

    expect(newField()).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "隱藏密碼" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "隱藏密碼" }));
    expect(newField()).toHaveAttribute("type", "password");
  });

  it("[01-03-S22] 兩個密碼欄各自獨立切換: only the confirmation shows, with its own names", async () => {
    const user = userEvent.setup();
    await openForm("reset");

    await user.click(screen.getByRole("button", { name: "顯示確認密碼" }));

    expect(confirmField()).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "隱藏確認密碼" })).toBeInTheDocument();
    expect(newField()).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "顯示密碼" })).toBeInTheDocument();
  });
});

describe("重設成功面板", () => {
  it("重設成功顯示成功面板: replaces the form, says all devices are signed out and focuses the title", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    answerRedemptions(done("reset"));

    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    const panel = await panelAround("密碼重設成功，請重新登入。", "status");
    expect(panel).toHaveTextContent(ALL_DEVICES);
    expect(within(panel).getByRole("link", { name: "前往登入" })).toBeInTheDocument();
    const region = await card();
    expect(within(region).getByText("密碼已更新")).toBeInTheDocument();
    expect(within(region).getByRole("heading", { level: 1, name: "重設密碼" })).toHaveFocus();
    expect(screen.queryByLabelText("新密碼")).not.toBeInTheDocument();
  });

  it("點前往登入: goes to the sign-in page", async () => {
    const user = userEvent.setup();
    const router = await openForm("reset");
    answerRedemptions(done("reset"));
    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    await user.click(await screen.findByRole("link", { name: "前往登入" }));

    expect(router.state.location.pathname).toBe("/account/login");
  });

  it("[01-03-S39] 英文介面的所有裝置那一句: the panel follows a language switch", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    answerRedemptions(done("reset"));
    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));
    await screen.findByText(ALL_DEVICES);

    await switchLanguage(user);

    expect(
      await screen.findByText(
        "You have been signed out on all devices. Please sign in with your new password.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Password reset successfully. Please sign in.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Login" })).toBeInTheDocument();
  });
});

describe("受邀者的設定密碼文案", () => {
  it("受邀者開啟可用連結看到設定密碼文案: title, button and subtitle switch after the check", async () => {
    const checks = answerChecks(usable("invite"));

    renderPage(linkUrl(LINK_VALUE));

    const region = await card("設定密碼");
    expect(within(region).getByRole("heading", { level: 1, name: "設定密碼" })).toBeInTheDocument();
    expect(within(region).getByText("設定密碼以啟用你的帳號")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "設定密碼" })).toBeInTheDocument();
    expect(checks.bodies).toEqual([checkBody(LINK_VALUE)]);
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 設定密碼");
    });
  });

  it("[01-03-S41] 英文介面的受邀者文案: the invitee copy in English", async () => {
    const user = userEvent.setup();
    await openForm("invite");

    await switchLanguage(user);

    const region = await card("Set Password");
    expect(
      within(region).getByRole("heading", { level: 1, name: "Set Password" }),
    ).toBeInTheDocument();
    expect(within(region).getByText("Set a password to activate your account")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set Password" })).toBeInTheDocument();
  });

  it("[01-03-S42] 受邀者設定成功顯示設定完成: no all-devices sentence", async () => {
    const user = userEvent.setup();
    await openForm("invite");
    answerRedemptions(done("invite"));

    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "設定密碼" }));

    const panel = await panelAround("密碼設定完成，請登入。", "status");
    expect(within(panel).getByRole("link", { name: "前往登入" })).toBeInTheDocument();
    expect(within(await card("設定密碼")).getByText("密碼已設定")).toBeInTheDocument();
    expect(screen.queryByText(ALL_DEVICES)).not.toBeInTheDocument();
  });

  it("檢查回應前受邀者連結也用重設標題: the reset title until the check answers invite", async () => {
    const hold = gate();
    answerChecks(async () => {
      await hold.wait;
      return passwordLinkCheckResponse("invite");
    });

    renderPage(linkUrl(LINK_VALUE));

    const region = await card();
    expect(within(region).getByRole("heading", { level: 1, name: "重設密碼" })).toBeInTheDocument();
    expect(document.title).toBe("Label Suite — 重設密碼");
    await act(async () => {
      hold.release();
      await hold.wait;
    });
    expect(await screen.findByRole("heading", { level: 1, name: "設定密碼" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "設定密碼" })).toBeInTheDocument();
  });

  it("網址片段的其他值不影響文案: a purpose in the fragment is not read", async () => {
    const checks = answerChecks(usable("reset"));

    renderPage(linkUrl(LINK_VALUE, "&purpose=invite"));

    expect(await screen.findByRole("button", { name: "更新密碼" })).toBeInTheDocument();
    expect(checks.bodies).toEqual([checkBody(LINK_VALUE)]);
    expect(screen.getByRole("heading", { level: 1, name: "重設密碼" })).toBeInTheDocument();
    expect(screen.queryByText("設定密碼")).not.toBeInTheDocument();
  });
});

describe("失效面板與重新申請", () => {
  it("從失效面板重新申請: the button goes to the request page", async () => {
    const user = userEvent.setup();
    answerChecks(linkUnusable);
    const router = renderPage(linkUrl(LINK_VALUE));

    await user.click(within(await unusablePanel()).getByTestId("reapply-link"));

    expect(router.state.location.pathname).toBe("/account/forgot-password");
  });

  it("受邀者的失效連結與重設同一面板: the reset title in the card and the tab", async () => {
    answerChecks(linkUnusable);

    renderPage(linkUrl(LINK_VALUE, "&purpose=invite"));

    await unusablePanel();
    expect(screen.getByRole("heading", { level: 1, name: "重設密碼" })).toBeInTheDocument();
    expect(document.title).toBe("Label Suite — 重設密碼");
    expect(screen.queryByText("設定密碼")).not.toBeInTheDocument();
  });

  it("送出時連結已失效就換成失效面板: no success, focus on the title", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    answerRedemptions(linkUnusable);

    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    await unusablePanel();
    expect(screen.queryByText("密碼重設成功，請重新登入。")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("新密碼")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "重設密碼" })).toHaveFocus();
  });

  it("an invitee's link that fails on submit also gets the reset title", async () => {
    const user = userEvent.setup();
    await openForm("invite");
    answerRedemptions(linkUnusable);

    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "設定密碼" }));

    await unusablePanel();
    expect(screen.getByRole("heading", { level: 1, name: "重設密碼" })).toBeInTheDocument();
    expect(document.title).toBe("Label Suite — 重設密碼");
  });

  it("does not take focus when the panel is the check's answer", async () => {
    answerChecks(linkUnusable);

    renderPage(linkUrl(LINK_VALUE));

    await unusablePanel();
    expect(screen.getByRole("heading", { level: 1, name: "重設密碼" })).not.toHaveFocus();
  });
});

describe("送出中全頁不可互動", () => {
  it("[01-03-S20] 送出中顯示進行中的指示: freezes the page and sends once", async () => {
    const user = userEvent.setup();
    const router = await openForm("reset");
    const hold = gate();
    const redemptions = answerRedemptions(async () => {
      await hold.wait;
      return passwordLinkRedemptionResponse("reset");
    });
    await fill(user, STRONG, STRONG);
    const submit = screen.getByRole("button", { name: "更新密碼" });

    // Three presses inside one render: the synchronous flag lets one through.
    act(() => {
      submit.click();
      submit.click();
      submit.click();
    });

    const busy = screen.getByRole("button", { name: "載入中" });
    expect(busy).toBeDisabled();
    expect(newField()).toBeDisabled();
    expect(confirmField()).toBeDisabled();
    expect(screen.getByRole("button", { name: "顯示密碼" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "顯示確認密碼" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /ZH/ })).toBeDisabled();
    await user.click(screen.getByTestId("back-to-login-link"));
    expect(router.state.location.pathname).toBe(PATH);
    await waitFor(() => {
      expect(redemptions.count()).toBe(1);
    });

    await act(async () => {
      hold.release();
      await hold.wait;
    });
    expect(await screen.findByText("密碼重設成功，請重新登入。")).toBeInTheDocument();
    expect(redemptions.count()).toBe(1);
  });
});

describe("送出後平台沒有回應", () => {
  it("[01-03-S31] 送出後平台沒有回應: the banner, both values kept, the button usable, focus on the banner", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    answerRedemptions(() => HttpResponse.error());

    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    const banner = await panelAround(NO_RESPONSE, "alert");
    expect(banner).toHaveFocus();
    expect(newField()).toHaveValue(STRONG);
    expect(confirmField()).toHaveValue(STRONG);
    expect(screen.getByRole("button", { name: "更新密碼" })).toBeEnabled();
    expect(within(banner).queryByRole("button")).not.toBeInTheDocument();
  });

  it.each<[string, Responder]>([
    ["a 503", failing(503, "DATABASE_UNAVAILABLE", "CANARY-backend-message")],
    ["a 403 CSRF_FAILED", accountFailing(403, "CSRF_FAILED", "CANARY-csrf")],
    ["a 422 the form's own checks accept", failing(422, "VALIDATION_FAILED", "CANARY-422")],
    ["a body that is not an envelope", () => new HttpResponse("oops", { status: 502 })],
  ])("treats %s as no response and never shows the backend's message", async (_case, respond) => {
    const user = userEvent.setup();
    await openForm("reset");
    answerRedemptions(respond);

    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    expect(await screen.findByText(NO_RESPONSE)).toBeInTheDocument();
    expect(screen.queryByTestId("new-password-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("confirm-password-error")).not.toBeInTheDocument();
    expect(newField()).toHaveValue(STRONG);
    expect(document.body).not.toHaveTextContent(/CANARY/);
  });

  it("sends again from the same form after no response", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    const redemptions = answerRedemptions(() => HttpResponse.error(), done("reset"));
    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));
    await screen.findByText(NO_RESPONSE);

    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    expect(await screen.findByText("密碼重設成功，請重新登入。")).toBeInTheDocument();
    expect(redemptions.bodies).toEqual([
      redemptionBody(LINK_VALUE, STRONG),
      redemptionBody(LINK_VALUE, STRONG),
    ]);
  });
});

describe("設定密碼頁通用錯誤的追蹤碼 (error-trace-id)", () => {
  /** An error envelope with `status` carrying `traceId`. */
  function tracedFailure(status: number, traceId: string): Responder {
    return () => HttpResponse.json(errorBody({ code: "INTERNAL_ERROR", traceId }), { status });
  }

  it("[07-01-S78] 送出失敗附上追蹤碼: the form banner shows the trace id and keeps both values", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    answerRedemptions(tracedFailure(500, "9c1d7e2a"));

    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    const banner = await panelAround(NO_RESPONSE, "alert");
    expect(banner).toHaveTextContent(new RegExp(`^${NO_RESPONSE}追蹤碼：9c1d7e2a複製$`));
    expect(newField()).toHaveValue(STRONG);
    expect(confirmField()).toHaveValue(STRONG);
  });

  it("送出時表單接受而後端拒絕的 422 也附上追蹤碼", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    answerRedemptions(tracedFailure(422, "9c1d7e2a"));

    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    expect(await panelAround(NO_RESPONSE, "alert")).toHaveTextContent("追蹤碼：9c1d7e2a");
  });

  it("[07-01-S75] 送出斷線不附追蹤碼", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    answerRedemptions(() => HttpResponse.error());

    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));

    const banner = await panelAround(NO_RESPONSE, "alert");
    expect(banner).toHaveTextContent(new RegExp(`^${NO_RESPONSE}$`));
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });

  it("removes the trace id line with the banner when a field is typed in", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    answerRedemptions(tracedFailure(500, "9c1d7e2a"));
    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));
    await panelAround(NO_RESPONSE, "alert");

    await user.type(newField(), "x");

    expect(screen.queryByText(/追蹤碼/)).toBeNull();
  });

  it("檢查連結沒有回應附上追蹤碼: sentence, trace id line, then 重試", async () => {
    answerChecks(tracedFailure(503, "9c1d7e2a"));

    renderPage(linkUrl(LINK_VALUE));

    const retry = await screen.findByRole("button", { name: "重試" });
    const banner = screen.getByRole("alert");
    expect(banner).toHaveTextContent(new RegExp(`^${NO_RESPONSE}追蹤碼：9c1d7e2a複製重試$`));
    expect(banner).toContainElement(retry);
  });

  it("檢查連結重試再失敗換成新的追蹤碼", async () => {
    const user = userEvent.setup();
    answerChecks(tracedFailure(503, "9c1d7e2a"), tracedFailure(503, "7b6a5c4d"));
    renderPage(linkUrl(LINK_VALUE));
    await screen.findByText("9c1d7e2a");

    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByText("7b6a5c4d")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("9c1d7e2a");
  });

  it("[07-01-S75] 檢查連結斷線不附追蹤碼", async () => {
    answerChecks(() => HttpResponse.error());

    renderPage(linkUrl(LINK_VALUE));

    await screen.findByRole("button", { name: "重試" });
    expect(screen.getByRole("alert")).toHaveTextContent(new RegExp(`^${NO_RESPONSE}重試$`));
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});

describe("兩頁的語言切換 (設定密碼頁)", () => {
  it("[01-03-S24] 切換語言整頁即時更新: the title, subtitle, labels and button switch without a reload", async () => {
    const user = userEvent.setup();
    const router = await openForm("reset");

    await switchLanguage(user);

    const region = await card("Reset Password");
    expect(
      within(region).getByRole("heading", { level: 1, name: "Reset Password" }),
    ).toBeInTheDocument();
    expect(
      within(region).getByText("Set a new password to complete your reset"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("New Password")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirm New Password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update Password" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(PATH);
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Reset Password");
    });
  });

  it("失效面板的文字也換語言: the sentence and the button", async () => {
    const user = userEvent.setup();
    renderPage(PATH);
    await unusablePanel();

    await switchLanguage(user);

    expect(
      await screen.findByText("This link can no longer be used. Please request a new one."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request New Link" })).toBeInTheDocument();
    expect(within(await card("Reset Password")).getByText("Invalid link")).toBeInTheDocument();
  });

  it("[01-03-S26] 切換語言會清掉欄位錯誤: the field sentences go away", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    await user.click(screen.getByRole("button", { name: "更新密碼" }));
    expect(screen.getByTestId("new-password-error")).toHaveTextContent("請輸入新密碼");

    await switchLanguage(user);

    await screen.findByLabelText("New Password");
    expect(screen.queryByTestId("new-password-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("confirm-password-error")).not.toBeInTheDocument();
  });

  it("clears the no-response banner too", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    answerRedemptions(() => HttpResponse.error());
    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));
    await screen.findByText(NO_RESPONSE);

    await switchLanguage(user);

    await screen.findByLabelText("New Password");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("New Password")).toHaveValue(STRONG);
  });

  it("[01-03-S23] 密碼顯示中切換語言: the field stays shown and only the toggle's name changes", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    await user.type(newField(), STRONG);
    await user.click(screen.getByRole("button", { name: "顯示密碼" }));
    expect(screen.getByRole("button", { name: "隱藏密碼" })).toBeInTheDocument();

    await switchLanguage(user);

    expect(await screen.findByRole("button", { name: "Hide password" })).toBeInTheDocument();
    expect(screen.getByLabelText("New Password")).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Show confirm password" })).toBeInTheDocument();
  });
});

describe("設定密碼頁不顯示帳號資料", () => {
  it("shows no name or Email on any of its screens", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    answerRedemptions(done("reset"));

    expect(document.body).not.toHaveTextContent("王小明");
    expect(document.body).not.toHaveTextContent("wang@example.com");
    expect(document.body).not.toHaveTextContent("@");
    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));
    await screen.findByText("密碼重設成功，請重新登入。");
    expect(document.body).not.toHaveTextContent("@");
  });
});

describe("設定密碼頁的橫幅與面板不顯示後端訊息 (frontend-i18n)", () => {
  it("shows the page's own sentences for a 503 on submit and a 400 on a later check", async () => {
    const user = userEvent.setup();
    await openForm("reset");
    answerRedemptions(failing(503, "DATABASE_UNAVAILABLE", "CANARY-backend-message"));
    await fill(user, STRONG, STRONG);
    await user.click(screen.getByRole("button", { name: "更新密碼" }));
    expect(await screen.findByText(NO_RESPONSE)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("CANARY-backend-message");
    cleanup();

    answerChecks(linkUnusableSaying("CANARY-link-message"));
    renderPage(linkUrl(LINK_VALUE));

    await unusablePanel();
    expect(document.body).not.toHaveTextContent("CANARY-link-message");
  });
});

describe("設定密碼頁的瀏覽器標題", () => {
  it("names the page 重設密碼 and follows the language", async () => {
    const user = userEvent.setup();
    await openForm("reset");

    expect(document.title).toBe("Label Suite — 重設密碼");
    await switchLanguage(user);
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Reset Password");
    });
  });

  it("keeps 重設密碼 while the check has had no response", async () => {
    answerChecks(unavailable503);

    renderPage(linkUrl(LINK_VALUE));

    await screen.findByText(NO_RESPONSE);
    expect(document.title).toBe("Label Suite — 重設密碼");
  });
});

/*
 * Q10 (tasks.md §9, design D10): the retry state's full acceptance. These
 * tests stay in this one block so they can be lifted out or adjusted on their
 * own once the maintainer has confirmed the artifact; 9.1 is ticked only then.
 */
describe("Q10 開頁檢查沒有回應時可以重試 (task 9.1, awaiting the maintainer's artifact)", () => {
  /** Waits for the retry state and returns the 「重試」 button. */
  async function retryButton(): Promise<HTMLElement> {
    return screen.findByRole("button", { name: "重試" });
  }

  it("檢查沒有回應時顯示重試: the reset title, the pending subtitle, the banner and 重試", async () => {
    answerChecks(unavailable503);

    renderPage(linkUrl(LINK_VALUE));

    const button = await retryButton();
    const region = await card();
    expect(within(region).getByRole("heading", { level: 1, name: "重設密碼" })).toBeInTheDocument();
    expect(within(region).getByText("連結尚未確認")).toBeInTheDocument();
    const banner = within(region).getByRole("alert");
    expect(banner).toHaveTextContent(NO_RESPONSE);
    expect(banner).toContainElement(button);
    expect(screen.queryByText(UNUSABLE)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("新密碼")).not.toBeInTheDocument();
  });

  it("treats a timeout as no response", async () => {
    const checks = answerChecks(never);
    // Before the mount, so the client's 15-second timeout runs on the fake clock.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    renderPage(linkUrl(LINK_VALUE));
    // The timeout starts when the request is sent, which under load can be
    // after the first advance; wait until the check has reached the handler.
    await vi.waitFor(() => {
      expect(checks.count()).toBe(1);
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(screen.getByRole("button", { name: "重試" })).toBeEnabled();
    expect(screen.getByText("連結尚未確認")).toBeInTheDocument();
  });

  it("重試後連結能用就顯示表單: resends the same body, disabled and named 載入中 meanwhile", async () => {
    const hold = gate();
    const checks = answerChecks(unavailable503, async () => {
      await hold.wait;
      return passwordLinkCheckResponse("reset");
    });
    renderPage(linkUrl(LINK_VALUE));
    const button = await retryButton();

    // Three presses inside one render: the synchronous flag lets one through.
    act(() => {
      button.click();
      button.click();
      button.click();
    });

    const busy = screen.getByRole("button", { name: "載入中" });
    expect(busy).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveFocus();
    await waitFor(() => {
      expect(checks.count()).toBe(2);
    });
    await act(async () => {
      hold.release();
      await hold.wait;
    });
    expect(await screen.findByLabelText("新密碼")).toBeInTheDocument();
    expect(checks.bodies).toEqual([checkBody(LINK_VALUE), checkBody(LINK_VALUE)]);
  });

  it("重試仍沒有回應時留在重試狀態: the button is usable again and focus stays on the banner", async () => {
    const user = userEvent.setup();
    const checks = answerChecks(() => HttpResponse.error());
    renderPage(linkUrl(LINK_VALUE));

    await user.click(await retryButton());

    await waitFor(() => {
      expect(checks.count()).toBe(2);
    });
    expect(await retryButton()).toBeEnabled();
    expect(within(await card()).getByText("連結尚未確認")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveFocus();
  });

  it("shows the unusable panel when the retry finds the link cannot be used", async () => {
    const user = userEvent.setup();
    answerChecks(unavailable503, linkUnusable);
    renderPage(linkUrl(LINK_VALUE));

    await user.click(await retryButton());

    await unusablePanel();
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
  });

  it("受邀者連結的重試狀態也用重設標題: the invitee copy only after the retry answers invite", async () => {
    const user = userEvent.setup();
    answerChecks(unavailable503, usable("invite"));
    renderPage(linkUrl(LINK_VALUE));

    await retryButton();
    expect(screen.getByRole("heading", { level: 1, name: "重設密碼" })).toBeInTheDocument();
    expect(document.title).toBe("Label Suite — 重設密碼");

    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByRole("heading", { level: 1, name: "設定密碼" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "設定密碼" })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 設定密碼");
    });
  });

  it("switches the retry state to English", async () => {
    const user = userEvent.setup();
    answerChecks(unavailable503);
    renderPage(linkUrl(LINK_VALUE));
    await retryButton();

    await switchLanguage(user);

    expect(await screen.findByRole("button", { name: "Try again" })).toBeEnabled();
    expect(screen.getByText("Link not yet confirmed")).toBeInTheDocument();
  });
});

/**
 * The Google link section (spec google-account-link, the screen half of
 * 「連結 Google 區塊顯示目前的連結狀態」「開始連結 Google 帳號」「連結 Google 前先
 * 在區塊內輸入現有密碼」「開始連結時驗證現有密碼」「在 Google 那一側取消時回到
 * 個人設定」「沒有連結的說明只顯示一次」; spec account-profile 「同時送出造成的
 * 寫入失敗顯示可重試的說明」 for the link; profile-settings task 12.1). Leaving
 * for Google is replaced, because jsdom cannot leave the page.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ProfileData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { goToExternalUrl } from "@/lib/external-navigation";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import {
  GOOGLE_LINK_AUTHORIZATIONS_URL,
  LINKED_WITH_PASSWORD_PROFILE,
  LINKED_WITHOUT_PASSWORD_PROFILE,
  SPEC_PROFILE,
  profileErrorBody,
  profileErrorResponse,
} from "@/test/profile-fixtures";

import { GoogleLinkSection } from "./google-link-section";
import type { ProfileNotice } from "../notice";

vi.mock("@/lib/external-navigation", () => ({ goToExternalUrl: vi.fn() }));

const PROFILE_PATH = "/account/profile";
/** What the user types as the current password: a made-up sample, not a real secret. */
const TYPED_CURRENT = "OldPass123";
/** A wrong current password the user types. */
const TYPED_WRONG = "WrongPass1";
const AUTHORIZATION_URL = "https://accounts.google.com/o/oauth2/v2/auth?state=link.abc";
const FAILED = "沒有連結 Google 帳號，請再試一次";
const UNAVAILABLE = "平台暫時沒有回應，請稍後再試。";
const CONSEQUENCE =
  "連結之後，所有裝置都要重新登入，而且本地密碼會被清掉——之後只能用 Google 登入，除非你回到「密碼設定」重新設一組。";

let notices: ProfileNotice[] = [];
let starts: unknown[] = [];

/** Answers the start of a link with `answer`, recording each body. */
function answerStarts(answer: () => Response = () => authorized()): void {
  server.use(
    http.post(GOOGLE_LINK_AUTHORIZATIONS_URL, async ({ request }) => {
      starts.push(await request.json());
      return answer();
    }),
  );
}

function authorized(): Response {
  return HttpResponse.json({
    success: true,
    code: "OK",
    message: "Success",
    data: { authorizationUrl: AUTHORIZATION_URL },
    timestamp: "2026-12-01T08:00:00.000Z",
    traceId: "5e6f7a8b-9c0d-4e1f-2a3b-4c5d6e7f8091",
  });
}

/** Renders the section at /account/profile with `state` as the router state. */
function renderSection(
  profile: ProfileData = SPEC_PROFILE,
  state: Record<string, unknown> | null = null,
): ReturnType<typeof createMemoryRouter> {
  const router = createMemoryRouter(
    [
      {
        path: PROFILE_PATH,
        element: (
          <GoogleLinkSection
            profile={profile}
            notify={(notice) => {
              notices.push(notice);
            }}
          />
        ),
      },
      { path: "/dashboard/dashboard", element: <p>dashboard</p> },
    ],
    { initialEntries: [{ pathname: PROFILE_PATH, state }] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider useTransitions={false} router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function region(): HTMLElement {
  return screen.getByRole("region", { name: "連結 Google 帳號" });
}

function linkButton(name = "連結 Google 帳號"): HTMLElement {
  return within(region()).getByRole("button", { name });
}

function confirmation(): HTMLElement {
  return screen.getByLabelText("現有密碼", { selector: "input" });
}

beforeEach(() => {
  notices = [];
  starts = [];
  vi.mocked(goToExternalUrl).mockClear();
});

describe("連結 Google 區塊顯示目前的連結狀態", () => {
  it("還沒連結時顯示連結入口: 尚未連結, the consequence and the button", () => {
    renderSection();

    expect(region()).toHaveTextContent("尚未連結");
    expect(region()).toHaveTextContent(CONSEQUENCE);
    expect(linkButton()).toBeInTheDocument();
    expect(within(region()).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("[01-04-S64] 沒有解除連結的入口: 已連結, the Email, 更換 Google 帳號 and the no-unlink line", () => {
    renderSection(LINKED_WITH_PASSWORD_PROFILE);

    expect(region()).toHaveTextContent("已連結");
    expect(region()).toHaveTextContent("ming.chen@gmail.com");
    expect(region()).toHaveTextContent("目前不提供解除連結。");
    expect(
      within(region())
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["更換 Google 帳號"]);
    expect(within(region()).queryByRole("button", { name: /解除/ })).not.toBeInTheDocument();
    expect(within(region()).queryByRole("button", { name: "連結 Google 帳號" })).toBeNull();
    expect(region()).not.toHaveTextContent("尚未連結");
  });

  it("has no control at all when linked without a local password", () => {
    renderSection(LINKED_WITHOUT_PASSWORD_PROFILE);

    expect(region()).toHaveTextContent("ming.chen@gmail.com");
    expect(region()).toHaveTextContent("目前不提供解除連結。");
    expect(within(region()).queryAllByRole("button")).toHaveLength(0);
  });

  it("[01-04-S72] 還沒記下 Google 帳號的 Email 時只顯示已連結: no Email, no empty line", () => {
    renderSection({ ...SPEC_PROFILE, googleLinked: true, googleEmail: null });

    expect(screen.getByText("已連結")).toBeInTheDocument();
    expect(screen.queryByTestId("google-account-email")).not.toBeInTheDocument();
    expect(region()).not.toHaveTextContent(/無資料|@/);
  });
});

describe("連結 Google 前先在區塊內輸入現有密碼", () => {
  it("[01-04-S92] 連結 Google 前要先輸入現有密碼: the field, the hint and two buttons, no request", async () => {
    const user = userEvent.setup();
    answerStarts();
    const router = renderSection();

    await user.click(linkButton());

    expect(confirmation()).toHaveAttribute("type", "password");
    expect(region()).toHaveTextContent("為了確認是你本人，連結前請輸入現有密碼");
    expect(linkButton("確認並前往 Google")).toBeDisabled();
    expect(linkButton("取消")).toBeEnabled();
    expect(starts).toEqual([]);
    expect(router.state.location.pathname).toBe(PROFILE_PATH);
  });

  it("[01-04-S95] 取消連結前的密碼確認: everything folds back, no request", async () => {
    const user = userEvent.setup();
    answerStarts();
    renderSection();
    await user.click(linkButton());
    await user.type(confirmation(), TYPED_CURRENT);

    await user.click(linkButton("取消"));

    expect(screen.queryByLabelText("現有密碼", { selector: "input" })).not.toBeInTheDocument();
    expect(region()).toHaveTextContent("尚未連結");
    expect(linkButton()).toBeInTheDocument();
    expect(starts).toEqual([]);
    await user.click(linkButton());
    expect(confirmation()).toHaveValue("");
  });

  it("[01-04-S96] 英文介面的連結前確認: the English label, hint and buttons", async () => {
    const user = userEvent.setup();
    renderSection();
    await changeInterfaceLanguage("en");

    await user.click(screen.getByRole("button", { name: "Link Google account" }));

    expect(screen.getByLabelText("Current password", { selector: "input" })).toBeInTheDocument();
    expect(
      screen.getByText("To confirm it's you, enter your current password before linking"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Confirm and continue to Google" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });
});

describe("開始連結時驗證現有密碼", () => {
  it("[01-04-S93] 現有密碼正確才前往 Google: one request with the password, the toast, a full-page leave", async () => {
    const user = userEvent.setup();
    answerStarts();
    renderSection();
    await user.click(linkButton());
    await user.type(confirmation(), TYPED_CURRENT);

    await user.click(linkButton("確認並前往 Google"));

    await waitFor(() => {
      expect(goToExternalUrl).toHaveBeenCalledWith(AUTHORIZATION_URL);
    });
    expect(starts).toEqual([{ currentPassword: TYPED_CURRENT }]);
    expect(notices).toEqual([{ variant: "info", message: "正在前往 Google 驗證…" }]);
    expect(within(region()).getByRole("button", { name: "載入中" })).toBeDisabled();
    expect(linkButton("取消")).toBeDisabled();
    expect(confirmation()).toBeDisabled();
  });

  it("sends the start once on a rapid double click", async () => {
    const user = userEvent.setup();
    answerStarts();
    renderSection();
    await user.click(linkButton());
    await user.type(confirmation(), TYPED_CURRENT);

    await user.dblClick(linkButton("確認並前往 Google"));

    await waitFor(() => {
      expect(goToExternalUrl).toHaveBeenCalledTimes(1);
    });
    expect(starts).toHaveLength(1);
  });

  it("[01-04-S94] 連結前現有密碼錯誤: the sentence under the field, still confirming", async () => {
    const user = userEvent.setup();
    answerStarts(() => profileErrorResponse("ACCOUNT_CURRENT_PASSWORD_INVALID", 400));
    renderSection();
    await user.click(linkButton());
    await user.type(confirmation(), TYPED_WRONG);

    await user.click(linkButton("確認並前往 Google"));

    expect(await within(region()).findByRole("alert")).toHaveTextContent("現有密碼錯誤");
    expect(confirmation()).toHaveAccessibleDescription(/現有密碼錯誤/);
    expect(confirmation()).toHaveValue(TYPED_WRONG);
    expect(linkButton("確認並前往 Google")).toBeEnabled();
    expect(goToExternalUrl).not.toHaveBeenCalled();
  });

  it("[01-04-S98] 被擋下時連結 Google 也擋: the pause sentence under the field, no leave", async () => {
    const user = userEvent.setup();
    answerStarts(() => profileErrorResponse("ACCOUNT_REAUTH_LIMITED", 429));
    renderSection();
    await user.click(linkButton());
    await user.type(confirmation(), TYPED_CURRENT);

    await user.click(linkButton("確認並前往 Google"));

    expect(await within(region()).findByRole("alert")).toHaveTextContent(
      "嘗試次數過多，請 30 分鐘後再試",
    );
    expect(confirmation()).toHaveValue(TYPED_CURRENT);
    expect(starts).toHaveLength(1);
    expect(goToExternalUrl).not.toHaveBeenCalled();
  });

  it("starts at once with an empty body for an account without a local password", async () => {
    const user = userEvent.setup();
    answerStarts();
    renderSection({ ...SPEC_PROFILE, hasPassword: false });

    await user.click(linkButton());

    await waitFor(() => {
      expect(goToExternalUrl).toHaveBeenCalledWith(AUTHORIZATION_URL);
    });
    expect(starts).toEqual([{}]);
    expect(screen.queryByLabelText("現有密碼", { selector: "input" })).not.toBeInTheDocument();
    expect(notices).toEqual([{ variant: "info", message: "正在前往 Google 驗證…" }]);
  });

  it.each([
    [
      "400 ACCOUNT_GOOGLE_LINK_FAILED",
      () => profileErrorResponse("ACCOUNT_GOOGLE_LINK_FAILED", 400),
      FAILED,
    ],
    [
      "409 ACCOUNT_GOOGLE_UNAVAILABLE",
      () => profileErrorResponse("ACCOUNT_GOOGLE_UNAVAILABLE", 409),
      FAILED,
    ],
    ["422", () => profileErrorResponse("VALIDATION_FAILED", 422), FAILED],
    ["503", () => profileErrorResponse("DATABASE_UNAVAILABLE", 503), UNAVAILABLE],
    ["a failed connection", () => HttpResponse.error(), UNAVAILABLE],
  ])("shows a start failure (%s) at the top of the section", async (_label, answer, sentence) => {
    const user = userEvent.setup();
    answerStarts(answer);
    renderSection();
    await user.click(linkButton());
    await user.type(confirmation(), TYPED_CURRENT);

    await user.click(linkButton("確認並前往 Google"));

    const banner = await within(region()).findByRole("alert");
    expect(banner).toHaveTextContent(sentence);
    expect(
      banner.compareDocumentPosition(confirmation()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(confirmation()).toHaveValue(TYPED_CURRENT);
    expect(goToExternalUrl).not.toHaveBeenCalled();
  });
});

describe("回程帶回的說明", () => {
  it("[01-04-S65] Google 那一側取消後回到個人設定: the banner at the top, still 尚未連結", () => {
    renderSection(SPEC_PROFILE, { googleLinkFailed: true });

    const banner = within(region()).getByRole("alert");
    expect(banner).toHaveTextContent(FAILED);
    expect(region()).toHaveTextContent("尚未連結");
    expect(banner).not.toHaveFocus();
  });

  it("英文介面的連結失敗說明", async () => {
    await changeInterfaceLanguage("en");
    renderSection(SPEC_PROFILE, { googleLinkFailed: true });

    expect(
      within(screen.getByRole("region", { name: "Link Google account" })).getByRole("alert"),
    ).toHaveTextContent("Your Google account was not linked. Please try again.");
  });

  it("[01-04-S104] 完成連結時帳號剛被改過: the no-response sentence at the top, still 尚未連結", () => {
    renderSection(SPEC_PROFILE, { googleLinkUnavailable: true });

    expect(within(region()).getByRole("alert")).toHaveTextContent(UNAVAILABLE);
    expect(region()).not.toHaveTextContent(FAILED);
    expect(region()).toHaveTextContent("尚未連結");
  });

  it("[01-04-S74] 再點連結入口時收起沒有連結的說明: the banner goes and the confirmation opens", async () => {
    const user = userEvent.setup();
    renderSection(SPEC_PROFILE, { googleLinkFailed: true });

    await user.click(linkButton());

    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
    expect(confirmation()).toBeInTheDocument();
    expect(linkButton("確認並前往 Google")).toBeInTheDocument();
  });

  it("[01-04-S75] 離開再回來不再顯示沒有連結的說明: the router state is cleared, gone after leaving", async () => {
    const router = renderSection(SPEC_PROFILE, { googleLinkFailed: true });
    expect(screen.getByText(FAILED)).toBeInTheDocument();

    await waitFor(() => {
      expect(router.state.location.state).toBeNull();
    });
    expect(router.state.location.pathname).toBe(PROFILE_PATH);
    await act(() => router.navigate("/dashboard/dashboard"));
    expect(await screen.findByText("dashboard")).toBeInTheDocument();
    await act(() => router.navigate(PROFILE_PATH));

    expect(await screen.findByRole("region", { name: "連結 Google 帳號" })).toBeInTheDocument();
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
  });

  it("keeps the banner through a language switch", async () => {
    renderSection(SPEC_PROFILE, { googleLinkFailed: true });

    await changeInterfaceLanguage("en");

    expect(
      await screen.findByText("Your Google account was not linked. Please try again."),
    ).toBeInTheDocument();
  });
});

describe("Google 連結的追蹤碼 (error-trace-id)", () => {
  it("[07-01-S74] 開始連結沒有回應附上追蹤碼 under the sentence", async () => {
    const user = userEvent.setup();
    answerStarts(() =>
      HttpResponse.json(
        { ...profileErrorBody("INTERNAL_ERROR"), traceId: "9c1d7e2a" },
        {
          status: 500,
        },
      ),
    );
    renderSection();
    await user.click(linkButton());
    await user.type(confirmation(), TYPED_CURRENT);

    await user.click(linkButton("確認並前往 Google"));

    const banner = await within(region()).findByRole("alert");
    expect(banner).toHaveTextContent(new RegExp(`^${UNAVAILABLE}追蹤碼：9c1d7e2a複製$`));
  });

  it("[07-01-S75] 開始連結斷線不附追蹤碼", async () => {
    const user = userEvent.setup();
    answerStarts(() => HttpResponse.error());
    renderSection();
    await user.click(linkButton());
    await user.type(confirmation(), TYPED_CURRENT);

    await user.click(linkButton("確認並前往 Google"));

    const banner = await within(region()).findByRole("alert");
    expect(banner).toHaveTextContent(new RegExp(`^${UNAVAILABLE}$`));
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });

  it("google.failed 不附追蹤碼", async () => {
    const user = userEvent.setup();
    answerStarts(() =>
      HttpResponse.json(
        { ...profileErrorBody("ACCOUNT_GOOGLE_LINK_FAILED"), traceId: "9c1d7e2a" },
        { status: 400 },
      ),
    );
    renderSection();
    await user.click(linkButton());
    await user.type(confirmation(), TYPED_CURRENT);

    await user.click(linkButton("確認並前往 Google"));

    expect(await within(region()).findByRole("alert")).toHaveTextContent(new RegExp(`^${FAILED}$`));
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });

  it("從 Google 回到個人設定: shows the trace id carried with the generic sentence", () => {
    renderSection(SPEC_PROFILE, { googleLinkUnavailable: true, traceId: "9c1d7e2a" });

    expect(within(region()).getByRole("alert")).toHaveTextContent(
      new RegExp(`^${UNAVAILABLE}追蹤碼：9c1d7e2a複製$`),
    );
  });

  it.each([
    ["markup", "<img src=x>"],
    ["7 characters", "abc1234"],
    ["a number", 12345678],
  ])("帶過去的追蹤碼格式不合時當作沒有 (%s)", (_label, traceId) => {
    renderSection(SPEC_PROFILE, { googleLinkUnavailable: true, traceId });

    const banner = within(region()).getByRole("alert");
    expect(banner).toHaveTextContent(new RegExp(`^${UNAVAILABLE}$`));
    expect(banner.querySelector("img")).toBeNull();
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });

  it("非通用說明帶來的追蹤碼不顯示", () => {
    renderSection(SPEC_PROFILE, { googleLinkFailed: true, traceId: "9c1d7e2a" });

    expect(within(region()).getByRole("alert")).toHaveTextContent(new RegExp(`^${FAILED}$`));
    expect(document.body).not.toHaveTextContent("9c1d7e2a");
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});

describe("locked (編輯個人資料與密碼被關掉)", () => {
  /** Renders the locked section; no query client or router is needed because it sends nothing. */
  function renderLocked(profile: ProfileData) {
    render(<GoogleLinkSection profile={profile} notify={() => undefined} locked />);
    return screen.getByRole("region", { name: "連結 Google 帳號" });
  }

  it("[01-04-S182] shows 已連結 and the Google Email as text, with no button", () => {
    const section = renderLocked(LINKED_WITH_PASSWORD_PROFILE);

    expect(section).toHaveTextContent("已連結");
    expect(within(section).getByText("ming.chen@gmail.com")).toBeInTheDocument();
    expect(within(section).queryByRole("button")).not.toBeInTheDocument();
  });

  it("[01-04-S203] drops the no-unlink line and the no-password hint", () => {
    const section = renderLocked({ ...LINKED_WITH_PASSWORD_PROFILE, hasPassword: false });

    expect(section).not.toHaveTextContent("目前不提供解除連結。");
    expect(section).not.toHaveTextContent("設定密碼後才能更換 Google 帳號");
    expect(section).not.toHaveTextContent("定期更新密碼");
  });

  it("shows only 尚未連結 when nothing is linked, without the consequence or the entry", () => {
    const section = renderLocked(SPEC_PROFILE);

    expect(section).toHaveTextContent("尚未連結");
    expect(section).not.toHaveTextContent(CONSEQUENCE);
    expect(within(section).queryByRole("button")).not.toBeInTheDocument();
  });

  it("draws no banner even when the callback page left a flag", () => {
    const section = renderLocked(SPEC_PROFILE);

    expect(within(section).queryByRole("alert")).not.toBeInTheDocument();
  });
});

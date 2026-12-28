/**
 * Changing the linked Google account from the profile page (spec
 * google-account-link, the screen half of 「連結 Google 區塊顯示目前的連結狀態」
 * for a linked account, 「更換 Google 帳號前先在區塊內輸入現有密碼」「開始更換時
 * 驗證現有密碼」 and the two one-time sentences the callback brings back;
 * google-account-change task 6.1). Leaving for Google is replaced, because
 * jsdom cannot leave the page.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useState } from "react";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useGetCurrentProfile } from "@/api/generated/label-suite";
import type { ProfileData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { goToExternalUrl } from "@/lib/external-navigation";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { heldVariables } from "@/test/mutation-variables";
import {
  CURRENT_PASSWORD_URL,
  CURRENT_PROFILE_URL,
  GOOGLE_LINK_AUTHORIZATIONS_URL,
  GOOGLE_LINK_CHANGE_AUTHORIZATIONS_URL,
  LINKED_UNRECORDED_PROFILE,
  LINKED_WITH_PASSWORD_PROFILE,
  LINKED_WITHOUT_PASSWORD_PROFILE,
  profileBody,
  profileErrorBody,
  profileErrorResponse,
} from "@/test/profile-fixtures";
import { SPEC_MEMBER } from "@/test/session-fixtures";

import { GoogleLinkSection } from "./google-link-section";
import type { ProfileNotice } from "../notice";
import { PasswordSection } from "../password-section";
import { profileQueryKey } from "../profile-query";

vi.mock("@/lib/external-navigation", () => ({ goToExternalUrl: vi.fn() }));

const PROFILE_PATH = "/account/profile";
/** What the user types as the current password: a made-up sample, not a real secret. */
const TYPED_CURRENT = "OldPass123";
/** A wrong current password the user types. */
const TYPED_WRONG = "WrongPass1";
/** A new password typed into the password section: a made-up sample. */
const TYPED_NEXT = "NewPass456";
const AUTHORIZATION_URL = "https://accounts.google.com/o/oauth2/v2/auth?state=change.abc";
const GOOGLE_EMAIL = "ming.chen@gmail.com";
const CHANGE = "更換 Google 帳號";
const NO_LOCAL_CREDENTIAL_HINT = "設定密碼後才能更換 Google 帳號";
const CHANGE_HINT = "為了確認是你本人，更換前請輸入現有密碼";
const CHANGE_FAILED = "沒有更換 Google 帳號，請再試一次";
const CHANGE_SAME = "沒有更換 Google 帳號，你選的是目前連結的帳號";
const UNAVAILABLE = "平台暫時沒有回應，請稍後再試。";

let notices: ProfileNotice[] = [];
let client = createQueryClient();
let changeStarts: unknown[] = [];
let linkStarts = 0;

/** Answers the start of a change with `answer`, recording each body; counts link starts. */
function answerChangeStarts(answer: () => Response = () => authorized()): void {
  server.use(
    http.post(GOOGLE_LINK_CHANGE_AUTHORIZATIONS_URL, async ({ request }) => {
      changeStarts.push(await request.json());
      return answer();
    }),
    http.post(GOOGLE_LINK_AUTHORIZATIONS_URL, () => {
      linkStarts += 1;
      return authorized();
    }),
  );
}

function authorized(): Response {
  return HttpResponse.json({
    success: true,
    code: "OK",
    message: "Success",
    data: { authorizationUrl: AUTHORIZATION_URL },
    timestamp: "2026-12-07T08:00:00.000Z",
    traceId: "5e6f7a8b-9c0d-4e1f-2a3b-4c5d6e7f8091",
  });
}

/** The password and Google sections fed by the real profile query, as on the page. */
function FromQuery() {
  const profile = useGetCurrentProfile(
    { "X-Expected-Account-Id": SPEC_MEMBER.id },
    {
      query: { queryKey: profileQueryKey(SPEC_MEMBER.id), staleTime: Number.POSITIVE_INFINITY },
    },
  );
  const [notify] = useState(() => (notice: ProfileNotice) => {
    notices.push(notice);
  });
  if (profile.data === undefined) return null;
  return (
    <>
      <PasswordSection hasPassword={profile.data.data.hasPassword} notify={notify} />
      <GoogleLinkSection profile={profile.data.data} notify={notify} />
    </>
  );
}

/** Renders the page's sections at /account/profile with `state` as the router state. */
function renderPage(
  profile: ProfileData = LINKED_WITH_PASSWORD_PROFILE,
  state: Record<string, unknown> | null = null,
): ReturnType<typeof createMemoryRouter> {
  client = createQueryClient();
  client.setQueryData(profileQueryKey(SPEC_MEMBER.id), profileBody(profile));
  const router = createMemoryRouter(
    [
      { path: PROFILE_PATH, element: <FromQuery /> },
      { path: "/dashboard/dashboard", element: <p>dashboard</p> },
    ],
    { initialEntries: [{ pathname: PROFILE_PATH, state }] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider useTransitions={false} router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function region(name = "連結 Google 帳號"): HTMLElement {
  return screen.getByRole("region", { name });
}

function button(name: string, within_: HTMLElement = region()): HTMLElement {
  return within(within_).getByRole("button", { name });
}

function currentPassword(name = "現有密碼"): HTMLElement {
  return within(region()).getByLabelText(name, { selector: "input" });
}

/** Opens the confirmation and types `password` into it. */
async function openAndType(
  user: ReturnType<typeof userEvent.setup>,
  password = TYPED_CURRENT,
): Promise<void> {
  await user.click(button(CHANGE));
  await user.type(currentPassword(), password);
}

beforeEach(() => {
  notices = [];
  changeStarts = [];
  linkStarts = 0;
  vi.mocked(goToExternalUrl).mockClear();
});

describe("已連結時的更換入口", () => {
  it("[01-04-S137] 英文介面的更換入口: Change Google account by the Email", async () => {
    await changeInterfaceLanguage("en");
    renderPage();

    const section = region("Link Google account");
    expect(section).toHaveTextContent(GOOGLE_EMAIL);
    expect(button("Change Google account", section)).toBeInTheDocument();
  });

  it("[01-04-S138] 沒有本地密碼時不能更換 Google 帳號: the hint under the Email, no button, not focusable", async () => {
    const user = userEvent.setup();
    renderPage(LINKED_WITHOUT_PASSWORD_PROFILE);

    const hint = within(region()).getByText(NO_LOCAL_CREDENTIAL_HINT);
    const email = within(region()).getByText(GOOGLE_EMAIL);
    expect(email.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(region()).queryByRole("button", { name: CHANGE })).toBeNull();
    expect(within(region()).queryByRole("link")).toBeNull();
    expect(hint).not.toHaveAttribute("tabindex");
    // Tab through the whole page: the hint never takes focus.
    for (let i = 0; i < 12; i += 1) {
      await user.tab();
      expect(hint).not.toHaveFocus();
    }
  });

  it("[01-04-S139] 英文介面沒有本地密碼時的更換提示", async () => {
    await changeInterfaceLanguage("en");
    renderPage(LINKED_WITHOUT_PASSWORD_PROFILE);

    expect(region("Link Google account")).toHaveTextContent(
      "Set a password to change your Google account",
    );
  });

  it("[01-04-S172] 只顯示已連結時更換入口在已連結旁", () => {
    renderPage(LINKED_UNRECORDED_PROFILE);

    const row = button(CHANGE).parentElement;
    expect(row).toHaveTextContent("已連結");
    expect(row).not.toHaveTextContent("目前不提供解除連結。");
    expect(region()).not.toHaveTextContent(/無資料|@/);
  });

  it("[01-04-S173] 只顯示已連結時設定密碼提示在已連結下方", () => {
    renderPage({ ...LINKED_WITHOUT_PASSWORD_PROFILE, googleEmail: null });

    const linked = within(region()).getByText("已連結");
    const hint = within(region()).getByText(NO_LOCAL_CREDENTIAL_HINT);
    expect(linked.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(region()).queryByRole("button", { name: CHANGE })).toBeNull();
  });

  it("[01-04-S141] 補設密碼後出現更換入口: the profile is read again, the button replaces the hint", async () => {
    const user = userEvent.setup();
    server.use(
      http.put(CURRENT_PASSWORD_URL, () => new HttpResponse(null, { status: 204 })),
      http.get(CURRENT_PROFILE_URL, () =>
        HttpResponse.json(profileBody(LINKED_WITH_PASSWORD_PROFILE)),
      ),
    );
    renderPage(LINKED_WITHOUT_PASSWORD_PROFILE);
    expect(region()).toHaveTextContent(NO_LOCAL_CREDENTIAL_HINT);

    await user.type(screen.getByLabelText("新密碼", { selector: "input" }), TYPED_NEXT);
    await user.type(screen.getByLabelText("確認新密碼", { selector: "input" }), TYPED_NEXT);
    await user.click(screen.getByRole("button", { name: "設定密碼" }));

    expect(await within(region()).findByRole("button", { name: CHANGE })).toBeInTheDocument();
    expect(region()).not.toHaveTextContent(NO_LOCAL_CREDENTIAL_HINT);
  });

  it("[01-04-S169] 個人設定不顯示連結與更換的紀錄: only the current Google Email and the controls", () => {
    renderPage();

    expect(region()).toHaveTextContent(
      new RegExp(
        `^連結 Google 帳號用 Google 帳號登入這個平台已連結${GOOGLE_EMAIL}${CHANGE}目前不提供解除連結。$`,
      ),
    );
  });
});

describe("更換 Google 帳號前先在區塊內輸入現有密碼", () => {
  it("[01-04-S136] 更換 Google 帳號前要先輸入現有密碼: the field, the change hint and two buttons, no request", async () => {
    const user = userEvent.setup();
    answerChangeStarts();
    const router = renderPage();

    await user.click(button(CHANGE));

    expect(currentPassword()).toHaveAttribute("type", "password");
    expect(currentPassword()).toHaveAccessibleDescription(CHANGE_HINT);
    expect(button("確認並前往 Google")).toBeDisabled();
    expect(button("取消")).toBeEnabled();
    expect(within(region()).queryByRole("button", { name: CHANGE })).toBeNull();
    expect(changeStarts).toEqual([]);
    expect(router.state.location.pathname).toBe(PROFILE_PATH);
  });

  it("leaves focus alone when the confirmation opens, as the link does", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(button(CHANGE));

    expect(currentPassword()).not.toHaveFocus();
    expect(currentPassword()).not.toHaveAttribute("autofocus");
  });

  it("[01-04-S144] 取消更換前的密碼確認: back to the Email and the button, no request", async () => {
    const user = userEvent.setup();
    answerChangeStarts();
    renderPage();
    await openAndType(user);

    await user.click(button("取消"));

    expect(within(region()).queryByLabelText("現有密碼", { selector: "input" })).toBeNull();
    expect(region()).toHaveTextContent(GOOGLE_EMAIL);
    expect(button(CHANGE)).toBeInTheDocument();
    expect(changeStarts).toEqual([]);
    expect(goToExternalUrl).not.toHaveBeenCalled();
  });

  it("[01-04-S167] 英文介面的更換前確認", async () => {
    const user = userEvent.setup();
    await changeInterfaceLanguage("en");
    renderPage();
    const section = region("Link Google account");

    await user.click(button("Change Google account", section));

    expect(
      within(section).getByLabelText("Current password", { selector: "input" }),
    ).toBeInTheDocument();
    expect(section).toHaveTextContent(
      "To confirm it's you, enter your current password before changing",
    );
    expect(button("Confirm and continue to Google", section)).toBeInTheDocument();
    expect(button("Cancel", section)).toBeInTheDocument();
  });
});

describe("開始更換時驗證現有密碼", () => {
  it("更換前現有密碼正確才前往 Google: one change request, the toast, a full-page leave", async () => {
    const user = userEvent.setup();
    answerChangeStarts();
    renderPage();
    await openAndType(user);

    await user.dblClick(button("確認並前往 Google"));

    await waitFor(() => {
      expect(goToExternalUrl).toHaveBeenCalledWith(AUTHORIZATION_URL);
    });
    expect(goToExternalUrl).toHaveBeenCalledTimes(1);
    expect(changeStarts).toEqual([{ currentPassword: TYPED_CURRENT }]);
    expect(linkStarts).toBe(0);
    expect(notices).toEqual([{ variant: "info", message: "正在前往 Google 驗證…" }]);
    expect(button("載入中")).toBeDisabled();
    expect(button("取消")).toBeDisabled();
    expect(currentPassword()).toBeDisabled();
  });

  it("[01-04-S142] 更換前現有密碼錯誤: the sentence under the field, no leave", async () => {
    const user = userEvent.setup();
    answerChangeStarts(() => profileErrorResponse("ACCOUNT_CURRENT_PASSWORD_INVALID", 400));
    renderPage();
    await openAndType(user, TYPED_WRONG);

    await user.click(button("確認並前往 Google"));

    expect(await within(region()).findByRole("alert")).toHaveTextContent("現有密碼錯誤");
    expect(currentPassword()).toHaveAccessibleDescription(/現有密碼錯誤/);
    expect(currentPassword()).toHaveValue(TYPED_WRONG);
    expect(region()).toHaveTextContent(GOOGLE_EMAIL);
    expect(goToExternalUrl).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(heldVariables(client)).toEqual([]);
    });
  });

  it("[01-04-S143] 被擋下時更換 Google 帳號也擋: the pause sentence under the field", async () => {
    const user = userEvent.setup();
    answerChangeStarts(() => profileErrorResponse("ACCOUNT_REAUTH_LIMITED", 429));
    renderPage();
    await openAndType(user);

    await user.click(button("確認並前往 Google"));

    expect(await within(region()).findByRole("alert")).toHaveTextContent(
      "嘗試次數過多，請 30 分鐘後再試",
    );
    expect(currentPassword()).toHaveValue(TYPED_CURRENT);
    expect(goToExternalUrl).not.toHaveBeenCalled();
  });

  it.each([
    [
      "400 ACCOUNT_GOOGLE_CHANGE_FAILED",
      () => profileErrorResponse("ACCOUNT_GOOGLE_CHANGE_FAILED", 400),
      CHANGE_FAILED,
    ],
    [
      "409 ACCOUNT_GOOGLE_UNAVAILABLE",
      () => profileErrorResponse("ACCOUNT_GOOGLE_UNAVAILABLE", 409),
      CHANGE_FAILED,
    ],
    ["422", () => profileErrorResponse("VALIDATION_FAILED", 422), CHANGE_FAILED],
    ["a failed connection", () => HttpResponse.error(), UNAVAILABLE],
  ])("shows a start failure (%s) at the top of the section", async (_label, answer, sentence) => {
    const user = userEvent.setup();
    answerChangeStarts(answer);
    renderPage();
    await openAndType(user);

    await user.click(button("確認並前往 Google"));

    const banner = await within(region()).findByRole("alert");
    expect(banner).toHaveTextContent(new RegExp(`^${sentence}$`));
    expect(
      banner.compareDocumentPosition(currentPassword()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(currentPassword()).toHaveValue(TYPED_CURRENT);
  });

  it("shows the no-response sentence with the trace id after a 500", async () => {
    const user = userEvent.setup();
    answerChangeStarts(() =>
      HttpResponse.json(
        { ...profileErrorBody("INTERNAL_ERROR"), traceId: "9c1d7e2a" },
        { status: 500 },
      ),
    );
    renderPage();
    await openAndType(user);

    await user.click(button("確認並前往 Google"));

    expect(await within(region()).findByRole("alert")).toHaveTextContent(
      new RegExp(`^${UNAVAILABLE}追蹤碼：9c1d7e2a複製$`),
    );
  });
});

describe("回程帶回的更換說明", () => {
  it("[01-04-S154] 選了目前連結的 Google 帳號: the info banner with role status, not an error", () => {
    renderPage(LINKED_WITH_PASSWORD_PROFILE, { googleChangeSame: true });

    const banner = within(region()).getByRole("status");
    expect(banner).toHaveTextContent(new RegExp(`^${CHANGE_SAME}$`));
    expect(banner).toHaveAttribute("data-variant", "info");
    expect(banner).not.toHaveFocus();
    expect(within(region()).queryByRole("alert")).toBeNull();
    expect(region()).toHaveTextContent(GOOGLE_EMAIL);
    expect(
      banner.compareDocumentPosition(button(CHANGE)) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("[01-04-S155] 英文介面選了目前連結的 Google 帳號", async () => {
    await changeInterfaceLanguage("en");
    renderPage(LINKED_WITH_PASSWORD_PROFILE, { googleChangeSame: true });

    expect(within(region("Link Google account")).getByRole("status")).toHaveTextContent(
      "Your Google account was not changed. You chose the account that's already linked.",
    );
  });

  it.each([
    "Google 那一側取消 (the callback sends the same flag)",
    "[01-04-S157] 更換時 Google 驗證不通過",
    "[01-04-S158] 更換時新的 Google 帳號已連在另一個帳號",
  ])("%s: the error banner at the top, still linked", () => {
    renderPage(LINKED_WITH_PASSWORD_PROFILE, { googleChangeFailed: true });

    const banner = within(region()).getByRole("alert");
    expect(banner).toHaveTextContent(new RegExp(`^${CHANGE_FAILED}$`));
    expect(banner).toHaveAttribute("data-variant", "error");
    expect(banner).not.toHaveFocus();
    expect(region()).toHaveTextContent(GOOGLE_EMAIL);
  });

  it("[01-04-S159] 英文介面的更換失敗說明", async () => {
    await changeInterfaceLanguage("en");
    renderPage(LINKED_WITH_PASSWORD_PROFILE, { googleChangeFailed: true });

    expect(within(region("Link Google account")).getByRole("alert")).toHaveTextContent(
      "Your Google account was not changed. Please try again.",
    );
  });

  it("does not show a trace id carried with either change sentence", () => {
    renderPage(LINKED_WITH_PASSWORD_PROFILE, { googleChangeFailed: true, traceId: "9c1d7e2a" });

    expect(document.body).not.toHaveTextContent("9c1d7e2a");
  });

  it("shows one banner at a time", () => {
    renderPage(LINKED_WITH_PASSWORD_PROFILE, { googleChangeFailed: true, googleChangeSame: true });

    const banners = [
      ...within(region()).queryAllByRole("alert"),
      ...within(region()).queryAllByRole("status"),
    ];
    expect(banners).toHaveLength(1);
  });

  it("[01-04-S161] 再點更換入口時收起沒有更換的說明", async () => {
    const user = userEvent.setup();
    renderPage(LINKED_WITH_PASSWORD_PROFILE, { googleChangeFailed: true });

    await user.click(button(CHANGE));

    expect(screen.queryByText(CHANGE_FAILED)).toBeNull();
    expect(currentPassword()).toBeInTheDocument();
  });

  it("folds the same-account sentence away when the change is opened again", async () => {
    const user = userEvent.setup();
    renderPage(LINKED_WITH_PASSWORD_PROFILE, { googleChangeSame: true });

    await user.click(button(CHANGE));

    expect(screen.queryByText(CHANGE_SAME)).toBeNull();
  });

  it("[01-04-S162] 離開再回來不再顯示沒有更換的說明: the router state is cleared", async () => {
    const router = renderPage(LINKED_WITH_PASSWORD_PROFILE, { googleChangeSame: true });
    expect(screen.getByText(CHANGE_SAME)).toBeInTheDocument();

    await waitFor(() => {
      expect(router.state.location.state).toBeNull();
    });
    await act(() => router.navigate("/dashboard/dashboard"));
    expect(await screen.findByText("dashboard")).toBeInTheDocument();
    await act(() => router.navigate(PROFILE_PATH));

    expect(await screen.findByRole("region", { name: "連結 Google 帳號" })).toBeInTheDocument();
    expect(screen.queryByText(CHANGE_SAME)).toBeNull();
  });

  it("[01-04-S157] 更換失敗說明重新整理後不再出現: the state is replaced with null", async () => {
    const router = renderPage(LINKED_WITH_PASSWORD_PROFILE, { googleChangeFailed: true });

    await waitFor(() => {
      expect(router.state.location.state).toBeNull();
    });
    expect(router.state.location.pathname).toBe(PROFILE_PATH);
    expect(screen.getByText(CHANGE_FAILED)).toBeInTheDocument();
  });
});

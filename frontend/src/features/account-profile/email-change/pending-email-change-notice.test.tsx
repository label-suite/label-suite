/**
 * The pending Email change under the Email row (spec account-email-change
 * 「Email 列顯示待驗證的變更」「重新寄送驗證信與六十秒冷卻」「沒有設定寄信服務時
 * 不開放自行換 Email」「每個帳號每小時送出加重新寄送最多五次」; ui-design.md
 * §畫面狀態 Email 列, §版面與控制項對照 區塊三; design decisions 12, 13). The
 * profile section is fed by the real profile query and the page's Email change
 * hook (email-change.test-helper); MSW answers the resend and the profile reads.
 */
import type { QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getGetCurrentProfileQueryKey } from "@/api/generated/label-suite";
import type { ProfileData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import {
  CURRENT_PROFILE_URL,
  EMAIL_CHANGE_RESENDS_URL,
  SPEC_PROFILE,
  pendingChangeBody,
  profileBody,
  profileErrorBody,
  profileErrorResponse,
  profileWithPending,
} from "@/test/profile-fixtures";
import { SPEC_MEMBER } from "@/test/session-fixtures";

import { profileQueryKey } from "../profile-query";
import { renderEmailChangePage } from "./email-change.test-helper";
import { PendingEmailChangeNotice } from "./pending-email-change-notice";
import type { ProfileNotice } from "../notice";

const PENDING_SENTENCE =
  "已寄送驗證信至 new@example.com，請前往信箱完成驗證。驗證前登入用的仍是目前的 Email。";
const NO_MAIL_HINT =
  "這個 Label Suite 還沒有設定寄信服務，無法寄出驗證信，所以暫時不能自行變更 Email。需要變更的話，請聯絡系統管理員。";
const TOO_MANY = "變更電子郵件的次數過多，請 1 小時後再試";
const UNAVAILABLE = "平台暫時沒有回應，請稍後再試。";

let notices: ProfileNotice[] = [];
let resends = 0;
let profileReads = 0;

/** Renders the page with `profile` already read; returns its cache. */
function renderSection(profile: ProfileData): QueryClient {
  const page = renderEmailChangePage(profile);
  notices = page.notices;
  return page.client;
}

/** Answers every profile read with `profile`, counting them. */
function answerProfile(profile: ProfileData): void {
  server.use(
    http.get(CURRENT_PROFILE_URL, () => {
      profileReads += 1;
      return HttpResponse.json(profileBody(profile));
    }),
  );
}

/** Answers every resend with `answer`, counting them. */
function answerResends(answer: () => Response): void {
  server.use(
    http.post(EMAIL_CHANGE_RESENDS_URL, () => {
      resends += 1;
      return answer();
    }),
  );
}

function resendButton(): HTMLElement {
  return screen.getByRole("button", { name: /重新寄送驗證信/ });
}

beforeEach(() => {
  notices = [];
  resends = 0;
  profileReads = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Email 列顯示待驗證的變更", () => {
  it("[01-04-S117] 待驗證的變更顯示在 Email 列下方: the sentence with the new Email in full, and a usable resend", () => {
    renderSection(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 0 }));

    const region = screen.getByRole("region", { name: "個人資料" });
    expect(within(region).getByRole("textbox", { name: "電子郵件（已遮蔽）" })).toHaveValue(
      "ms.***@gmail.com",
    );
    expect(within(region).getByText(PENDING_SENTENCE)).toBeInTheDocument();
    expect(resendButton()).toHaveTextContent("重新寄送驗證信");
    expect(resendButton()).toBeEnabled();
  });

  it("[01-04-S118] 英文介面的待驗證提示", async () => {
    await changeInterfaceLanguage("en");
    renderSection(profileWithPending());

    expect(
      screen.getByText(
        "A verification email was sent to new@example.com. Verify it to finish; until then you still sign in with your current email.",
      ),
    ).toBeInTheDocument();
  });

  it("[01-04-S119] 待驗證的變更過期後不再顯示: no sentence and no resend without a pending change", () => {
    renderSection(SPEC_PROFILE);

    expect(screen.queryByText(/已寄送驗證信至/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /重新寄送驗證信/ })).not.toBeInTheDocument();
  });

  it("[01-04-S126] 取消後不再顯示待驗證提示: the notice leaves as soon as the profile has no pending change", async () => {
    const client = renderSection(profileWithPending());
    expect(screen.getByText(PENDING_SENTENCE)).toBeInTheDocument();

    act(() => {
      client.setQueryData(profileQueryKey(SPEC_MEMBER.id), {
        data: SPEC_PROFILE,
        meta: { traceId: "t", timestamp: "y" },
      });
    });

    await waitFor(() => {
      expect(screen.queryByText(PENDING_SENTENCE)).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /重新寄送驗證信/ })).not.toBeInTheDocument();
  });

  it("does not put the sentence or the countdown in a live region", () => {
    renderSection(profileWithPending());

    const button = resendButton();
    expect(button.closest("[aria-live], [role=status], [role=alert]")).toBeNull();
    expect(screen.getByText(PENDING_SENTENCE).closest("[aria-live], [role=status]")).toBeNull();
  });
});

describe("重新寄送的冷卻倒數", () => {
  it("[01-04-S107] 冷卻中重新寄送按鈕顯示倒數: disabled at 40 seconds, 39 a second later", () => {
    vi.useFakeTimers();
    renderSection(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 40 }));

    expect(resendButton()).toHaveTextContent("重新寄送驗證信（40 秒）");
    expect(resendButton()).toBeDisabled();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(resendButton()).toHaveTextContent("重新寄送驗證信（39 秒）");
  });

  it("[01-04-S108] 倒數結束後按鈕恢復: back to 重新寄送驗證信 and usable", () => {
    vi.useFakeTimers();
    renderSection(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 1 }));
    expect(resendButton()).toHaveTextContent("重新寄送驗證信（1 秒）");

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(resendButton()).toHaveTextContent(/^重新寄送驗證信$/);
    expect(resendButton()).toBeEnabled();
  });

  it("[01-04-S109] 英文介面的冷卻按鈕: Resend verification email (40s), disabled", async () => {
    await changeInterfaceLanguage("en");
    vi.useFakeTimers();
    renderSection(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 40 }));

    const button = screen.getByRole("button", { name: /Resend verification email/ });
    expect(button).toHaveTextContent("Resend verification email (40s)");
    expect(button).toBeDisabled();
  });

  it("[01-04-S25] 冷卻時間內重新寄送: a click on the counting button sends nothing", async () => {
    answerResends(() => HttpResponse.json(pendingChangeBody(), { status: 201 }));
    const user = userEvent.setup();
    renderSection(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 40 }));

    await user.click(resendButton());

    expect(resends).toBe(0);
    expect(resendButton()).toBeDisabled();
  });

  it("restarts the countdown from the profile after a 429 ACCOUNT_EMAIL_CHANGE_COOLDOWN", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    answerResends(() => profileErrorResponse("ACCOUNT_EMAIL_CHANGE_COOLDOWN", 429));
    const refreshed = profileWithPending({
      email: "new@example.com",
      resendAvailableInSeconds: 35,
    });
    const owners: (string | null)[] = [];
    server.use(
      http.get(CURRENT_PROFILE_URL, ({ request }) => {
        owners.push(request.headers.get("X-Expected-Account-Id"));
        return HttpResponse.json(profileBody(refreshed));
      }),
    );
    const user = userEvent.setup();
    const client = renderSection(
      profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 0 }),
    );

    await user.click(resendButton());

    await waitFor(() => {
      expect(resendButton()).toHaveTextContent("重新寄送驗證信（35 秒）");
    });
    expect(resendButton()).toBeDisabled();
    expect(resends).toBe(1);
    const prefix = getGetCurrentProfileQueryKey();
    expect(owners).toEqual([SPEC_MEMBER.id]);
    expect(client.getQueryData([...prefix, SPEC_MEMBER.id])).toMatchObject({ data: refreshed });
    expect(client.getQueryData(prefix)).toBeUndefined();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("重新寄送的結果", () => {
  it("[01-04-S30] 冷卻結束後可以重新寄送: 201 shows 驗證信已重新寄送 and starts the 60 seconds at once", async () => {
    answerResends(() => HttpResponse.json(pendingChangeBody(), { status: 201 }));
    answerProfile(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 60 }));
    const user = userEvent.setup();
    renderSection(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 0 }));

    await user.click(resendButton());

    await waitFor(() => {
      expect(resendButton()).toHaveTextContent("重新寄送驗證信（60 秒）");
    });
    expect(resends).toBe(1);
    expect(notices).toEqual([{ variant: "success", message: "驗證信已重新寄送" }]);
    await waitFor(() => {
      expect(profileReads).toBe(1);
    });
  });

  it("[01-04-S121] 每小時第六次重新寄送被擋: the too-many sentence under the button, which is usable again", async () => {
    answerResends(() => profileErrorResponse("ACCOUNT_EMAIL_CHANGE_LIMITED", 429));
    const user = userEvent.setup();
    renderSection(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 0 }));

    await user.click(resendButton());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(TOO_MANY);
    expect(resendButton()).toBeEnabled();
    expect(resendButton().compareDocumentPosition(alert)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(notices).toEqual([]);
  });

  it("shows the no-response sentence under the button when the resend cannot be mailed", async () => {
    answerResends(() => profileErrorResponse("ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE", 503));
    const user = userEvent.setup();
    renderSection(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 0 }));

    await user.click(resendButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(UNAVAILABLE);
    expect(resendButton()).toBeEnabled();
  });

  it("reads the profile again after a 404 and drops the notice", async () => {
    answerResends(() => profileErrorResponse("ACCOUNT_EMAIL_CHANGE_NOT_FOUND", 404));
    answerProfile(SPEC_PROFILE);
    const user = userEvent.setup();
    renderSection(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 0 }));

    await user.click(resendButton());

    await waitFor(() => {
      expect(screen.queryByText(PENDING_SENTENCE)).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("沒有設定寄信服務時", () => {
  it("[01-04-S82] 沒有設定寄信服務時不能重新寄送: the notice stays, with the hint and no resend", () => {
    renderSection(
      profileWithPending(
        { email: "new@example.com", resendAvailableInSeconds: 0 },
        { ...SPEC_PROFILE, emailChangeAvailable: false },
      ),
    );

    expect(screen.getByText(PENDING_SENTENCE)).toBeInTheDocument();
    expect(screen.getByText(NO_MAIL_HINT)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /重新寄送驗證信/ })).not.toBeInTheDocument();
  });

  it("[01-04-S82] a 409 on resend reads the profile again and takes the resend away", async () => {
    answerResends(() => profileErrorResponse("ACCOUNT_EMAIL_CHANGE_UNAVAILABLE", 409));
    answerProfile(
      profileWithPending(
        { email: "new@example.com", resendAvailableInSeconds: 0 },
        { ...SPEC_PROFILE, emailChangeAvailable: false },
      ),
    );
    const user = userEvent.setup();
    renderSection(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 0 }));

    await user.click(resendButton());

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /重新寄送驗證信/ })).not.toBeInTheDocument();
    });
    expect(screen.getByText(PENDING_SENTENCE)).toBeInTheDocument();
    expect(screen.getByText(NO_MAIL_HINT)).toBeInTheDocument();
  });
});

describe("重新寄送失敗的追蹤碼 (error-trace-id)", () => {
  it("[07-01-S80] 通用說明附上追蹤碼; the button describes the sentence only", async () => {
    answerResends(() =>
      HttpResponse.json(
        { ...profileErrorBody("ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE"), traceId: "9c1d7e2a" },
        { status: 503 },
      ),
    );
    const user = userEvent.setup();
    renderSection(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 0 }));

    await user.click(resendButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      new RegExp(`^${UNAVAILABLE}追蹤碼：9c1d7e2a複製$`),
    );
    expect(resendButton()).toHaveAccessibleDescription(UNAVAILABLE);
  });

  it("太頻繁不附追蹤碼", async () => {
    answerResends(() =>
      HttpResponse.json(
        { ...profileErrorBody("ACCOUNT_EMAIL_CHANGE_LIMITED"), traceId: "9c1d7e2a" },
        { status: 429 },
      ),
    );
    const user = userEvent.setup();
    renderSection(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 0 }));

    await user.click(resendButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(new RegExp(`^${TOO_MANY}$`));
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });

  it("[07-01-S75] 斷線不附追蹤碼", async () => {
    answerResends(() => HttpResponse.error());
    const user = userEvent.setup();
    renderSection(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 0 }));

    await user.click(resendButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(new RegExp(`^${UNAVAILABLE}$`));
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});

describe("PendingEmailChangeNotice locked", () => {
  it("[01-04-S200] draws neither the sentence nor the resend", () => {
    const { container } = render(
      <PendingEmailChangeNotice
        email="new@example.com"
        canResend
        locked
        resend={{ seconds: 0, sending: false, error: undefined, traceId: null, run: vi.fn() }}
      />,
    );

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText(PENDING_SENTENCE)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重新寄送驗證信" })).not.toBeInTheDocument();
  });
});

/**
 * The 「驗證信已寄送」 state (spec account-email-change 「送出新 Email 後寄出驗證信」
 * 「同時只有一筆待驗證的變更」「重新寄送驗證信與六十秒冷卻」; ui-design.md §畫面狀態
 * 「驗證信已寄送」, §版面與控制項對照 區塊五; design decision 13). MSW answers the
 * submit, the resend and the profile reads; the session is counted to show the
 * submit leaves it alone.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import type { PendingEmailChangeData, ProfileData } from "@/api/generated/label-suite.schemas";
import { server } from "@/test/msw-server";
import {
  CURRENT_PROFILE_URL,
  EMAIL_CHANGE_RESENDS_URL,
  EMAIL_CHANGES_URL,
  SPEC_PROFILE,
  pendingChangeBody,
  profileBody,
  profileErrorResponse,
  profileWithPending,
} from "@/test/profile-fixtures";
import { CURRENT_SESSION_URL, SPEC_MEMBER, sessionBody } from "@/test/session-fixtures";

import { renderEmailChangePage } from "./email-change.test-helper";

const CURRENT = "OldPass123";

let submits = 0;
let resends = 0;
let profileReads = 0;
let sessionReads = 0;

/** Answers every submit with the pending change `answered`. */
function answerSubmits(answered: PendingEmailChangeData): void {
  server.use(
    http.post(EMAIL_CHANGES_URL, () => {
      submits += 1;
      return HttpResponse.json(pendingChangeBody(answered), { status: 201 });
    }),
  );
}

/** Answers every resend with `answer`. */
function answerResends(answer: () => Response): void {
  server.use(
    http.post(EMAIL_CHANGE_RESENDS_URL, () => {
      resends += 1;
      return answer();
    }),
  );
}

/** Answers every profile read with `profile`. */
function answerProfile(profile: ProfileData): void {
  server.use(
    http.get(CURRENT_PROFILE_URL, () => {
      profileReads += 1;
      return HttpResponse.json(profileBody(profile));
    }),
  );
}

/** Opens the input state, fills it and presses 下一步. */
async function submitNewEmail(user: UserEvent, email: string): Promise<void> {
  await user.click(screen.getByRole("button", { name: "變更電子郵件" }));
  await user.type(await screen.findByRole("textbox", { name: "新電子郵件" }), email);
  await user.type(screen.getByLabelText("現有密碼", { selector: "input" }), CURRENT);
  await user.click(screen.getByRole("button", { name: "下一步" }));
}

/** The sent card, once shown. */
async function sentCard(): Promise<HTMLElement> {
  const title = await screen.findByRole("heading", { name: "驗證信已寄送" });
  const card = title.closest("[data-slot=card]");
  if (!(card instanceof HTMLElement)) throw new Error("the sent title is not in a card");
  return card;
}

function resendButton(): HTMLElement {
  return screen.getByRole("button", { name: /重新寄送驗證信/ });
}

beforeEach(() => {
  submits = 0;
  resends = 0;
  profileReads = 0;
  sessionReads = 0;
  server.use(
    http.get(CURRENT_SESSION_URL, () => {
      sessionReads += 1;
      return HttpResponse.json(sessionBody(SPEC_MEMBER));
    }),
  );
});

describe("驗證信已寄送", () => {
  it("[01-04-S19] 換 Email 寄出驗證信: the sent card with the new Email, the hint and a 60-second resend", async () => {
    const pending = { email: "new@example.com", resendAvailableInSeconds: 60 };
    answerSubmits(pending);
    answerProfile(profileWithPending(pending));
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);

    await submitNewEmail(user, "New@Example.com");

    const card = await sentCard();
    const title = within(card).getByRole("heading", { name: "驗證信已寄送" });
    expect(title).toHaveFocus();
    // The prototype's sent card title: serif, the h2 size, 700, 1.8, 8px below (#1176).
    expect(title).toHaveClass(
      "font-heading",
      "text-(length:--text-h2)",
      "leading-(--leading-body-zh)",
      "font-bold",
      "mb-(--space-sm)",
    );
    expect(card).toHaveTextContent("已寄送驗證信至");
    expect(within(card).getByText("new@example.com").tagName).toBe("STRONG");
    expect(card).toHaveTextContent("請前往信箱完成驗證");
    expect(within(card).getByRole("button", { name: "返回個人設定" })).toBeEnabled();
    expect(resendButton()).toHaveTextContent("重新寄送驗證信（60 秒）");
    expect(resendButton()).toBeDisabled();
    expect(card.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    await waitFor(() => {
      expect(profileReads).toBe(1);
    });
    expect(sessionReads).toBe(0);
  });

  it("announces the title and the sentences once, keeping both buttons and the countdown out of every live region", async () => {
    const pending = { email: "new@example.com", resendAvailableInSeconds: 60 };
    answerSubmits(pending);
    answerProfile(profileWithPending(pending));
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);

    await submitNewEmail(user, "new@example.com");

    const card = await sentCard();
    const status = within(card).getByRole("status");
    expect(status).toContainElement(within(card).getByRole("heading", { name: "驗證信已寄送" }));
    expect(status).toHaveTextContent("已寄送驗證信至");
    expect(status).toHaveTextContent("new@example.com");
    expect(status).toHaveTextContent("請前往信箱完成驗證");
    expect(resendButton().closest("[aria-live],[role=status],[role=alert]")).toBeNull();
    expect(
      within(card)
        .getByRole("button", { name: "返回個人設定" })
        .closest("[aria-live],[role=status],[role=alert]"),
    ).toBeNull();
  });

  it("[01-04-S25] 冷卻時間內重新寄送: the counting button sends nothing", async () => {
    answerSubmits({ email: "new@example.com", resendAvailableInSeconds: 60 });
    answerProfile(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 60 }));
    answerResends(() => HttpResponse.json(pendingChangeBody(), { status: 201 }));
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await submitNewEmail(user, "new@example.com");
    await sentCard();

    await user.click(resendButton());

    expect(resends).toBe(0);
  });

  it("[01-04-S30] 冷卻結束後可以重新寄送: resend shows 驗證信已重新寄送 and counts 60 again", async () => {
    answerSubmits({ email: "new@example.com", resendAvailableInSeconds: 0 });
    answerProfile(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 0 }));
    answerResends(() => HttpResponse.json(pendingChangeBody(), { status: 201 }));
    const user = userEvent.setup();
    const page = renderEmailChangePage(SPEC_PROFILE);
    await submitNewEmail(user, "new@example.com");
    await sentCard();
    await waitFor(() => {
      expect(resendButton()).toBeEnabled();
    });
    const readsBefore = profileReads;

    await user.click(resendButton());

    await waitFor(() => {
      expect(resendButton()).toHaveTextContent("重新寄送驗證信（60 秒）");
    });
    expect(resends).toBe(1);
    expect(page.notices).toEqual([{ variant: "success", message: "驗證信已重新寄送" }]);
    await waitFor(() => {
      expect(profileReads).toBe(readsBefore + 1);
    });
  });

  it("shows the too-many sentence under the resend button and keeps the card", async () => {
    answerSubmits({ email: "new@example.com", resendAvailableInSeconds: 0 });
    answerProfile(profileWithPending({ email: "new@example.com", resendAvailableInSeconds: 0 }));
    answerResends(() => profileErrorResponse("ACCOUNT_EMAIL_CHANGE_LIMITED", 429));
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await submitNewEmail(user, "new@example.com");
    await sentCard();
    await waitFor(() => {
      expect(resendButton()).toBeEnabled();
    });

    await user.click(resendButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "變更電子郵件的次數過多，請 1 小時後再試",
    );
    expect(resendButton()).toBeEnabled();
  });

  it("back to the profile shows the pending notice with the same countdown", async () => {
    const pending = { email: "new@example.com", resendAvailableInSeconds: 60 };
    answerSubmits(pending);
    answerProfile(profileWithPending(pending));
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await submitNewEmail(user, "new@example.com");
    const card = await sentCard();

    await user.click(within(card).getByRole("button", { name: "返回個人設定" }));

    const region = await screen.findByRole("region", { name: "個人資料" });
    expect(
      within(region).getByText(
        "已寄送驗證信至 new@example.com，請前往信箱完成驗證。驗證前登入用的仍是目前的 Email。",
      ),
    ).toBeInTheDocument();
    expect(resendButton()).toHaveTextContent(/重新寄送驗證信（(60|59) 秒）/);
    expect(resendButton()).toBeDisabled();
    expect(screen.getByRole("button", { name: "變更電子郵件" })).toHaveFocus();
  });
});

describe("同時只有一筆待驗證的變更", () => {
  it("[01-04-S31] 送出第二個新 Email: the sent state and then the notice name the second address", async () => {
    const second = { email: "second@example.com", resendAvailableInSeconds: 60 };
    answerSubmits(second);
    answerProfile(profileWithPending(second));
    const user = userEvent.setup();
    renderEmailChangePage(
      profileWithPending({ email: "first@example.com", resendAvailableInSeconds: 0 }),
    );

    await submitNewEmail(user, "second@example.com");

    const card = await sentCard();
    expect(within(card).getByText("second@example.com")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "返回個人設定" }));
    expect(
      await screen.findByText(
        "已寄送驗證信至 second@example.com，請前往信箱完成驗證。驗證前登入用的仍是目前的 Email。",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/first@example\.com/)).not.toBeInTheDocument();
  });

  it("[01-04-S83] 送出另一個新 Email 不受冷卻限制: 變更 still opens and sends while the resend counts", async () => {
    answerSubmits({ email: "second@example.com", resendAvailableInSeconds: 60 });
    answerProfile(
      profileWithPending({ email: "second@example.com", resendAvailableInSeconds: 60 }),
    );
    const user = userEvent.setup();
    renderEmailChangePage(
      profileWithPending({ email: "first@example.com", resendAvailableInSeconds: 40 }),
    );
    expect(resendButton()).toBeDisabled();
    expect(screen.getByRole("button", { name: "變更電子郵件" })).not.toHaveAttribute(
      "aria-disabled",
    );

    await submitNewEmail(user, "second@example.com");

    await sentCard();
    expect(submits).toBe(1);
  });
});

/**
 * The 「變更電子郵件」 input state (spec account-email-change 「點「變更」進入輸入新
 * Email 的狀態」「送出新 Email 後寄出驗證信」「新 Email 已被使用時不建立變更」「有本地
 * 密碼時送出新 Email 先確認現有密碼」「每個帳號每小時送出加重新寄送最多五次」「寄不出
 * 驗證信時不建立變更並可重試」「沒有設定寄信服務時不開放自行換 Email」; ui-design.md
 * §畫面狀態「變更電子郵件」輸入狀態, §版面與控制項對照 區塊四, §響應式與無障礙).
 * MSW answers the submit and drives the screen states only.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import type { ProfileData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { heldVariables } from "@/test/mutation-variables";
import {
  CURRENT_PROFILE_URL,
  EMAIL_CHANGES_URL,
  SPEC_PROFILE,
  pendingChangeBody,
  profileBody,
  profileErrorBody,
  profileErrorResponse,
  type ProfileErrorCode,
} from "@/test/profile-fixtures";

import { renderEmailChangePage } from "./email-change.test-helper";

const CURRENT = "OldPass123";
const IN_USE = "這個電子郵件已被使用，請換一個";
const TOO_MANY = "變更電子郵件的次數過多，請 1 小時後再試";
const UNAVAILABLE = "平台暫時沒有回應，請稍後再試。";
const NO_MAIL_HINT =
  "這個 Label Suite 還沒有設定寄信服務，無法寄出驗證信，所以暫時不能自行變更 Email。需要變更的話，請聯絡系統管理員。";

/** A Google-only account: no local password. */
const GOOGLE_ONLY: ProfileData = {
  ...SPEC_PROFILE,
  hasPassword: false,
  googleLinked: true,
  googleEmail: "ms.chen@gmail.com",
};

let submits: unknown[] = [];
let profileReads = 0;

/** Answers every submit with `answer`, recording the bodies. */
function answerSubmits(answer: () => Response | Promise<Response>): void {
  server.use(
    http.post(EMAIL_CHANGES_URL, async ({ request }) => {
      submits.push(await request.json());
      return answer();
    }),
  );
}

/** Answers every submit with the error `code` and `status`. */
function failSubmits(code: ProfileErrorCode, status: number): void {
  answerSubmits(() => profileErrorResponse(code, status));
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

/** Opens the input state from the Email row. */
async function openInput(user: UserEvent): Promise<void> {
  await user.click(screen.getByRole("button", { name: "變更電子郵件" }));
  await screen.findByRole("heading", { level: 2, name: "變更電子郵件" });
}

function newEmailField(): HTMLElement {
  return screen.getByRole("textbox", { name: "新電子郵件" });
}

function currentPasswordField(): HTMLElement {
  return screen.getByLabelText("現有密碼", { selector: "input" });
}

function nextButton(): HTMLElement {
  return screen.getByRole("button", { name: "下一步" });
}

/** Fills both fields and presses 下一步. */
async function submitWith(user: UserEvent, email: string, password = CURRENT): Promise<void> {
  await user.type(newEmailField(), email);
  if (password !== "") await user.type(currentPasswordField(), password);
  await user.click(nextButton());
}

beforeEach(() => {
  submits = [];
  profileReads = 0;
});

describe("點「變更」進入輸入新 Email 的狀態", () => {
  it("[01-04-S17] 進入換 Email 的狀態: the input state with focus on the new Email, back returns focus to 變更", async () => {
    answerSubmits(() => HttpResponse.json(pendingChangeBody(), { status: 201 }));
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);

    await openInput(user);

    expect(screen.queryByRole("region", { name: "個人資料" })).not.toBeInTheDocument();
    expect(newEmailField()).toHaveFocus();
    expect(newEmailField()).toHaveAttribute("type", "email");
    expect(newEmailField()).toHaveAttribute("placeholder", "example@email.com");
    expect(screen.getByText("輸入新的電子郵件地址，系統將寄送驗證信至新信箱")).toBeInTheDocument();
    expect(nextButton()).toBeDisabled();
    const backs = screen.getAllByRole("button", { name: "返回個人設定" });
    expect(backs).toHaveLength(2);

    const [topBack] = backs;
    if (topBack === undefined) throw new Error("no back button");
    await user.click(topBack);

    expect(await screen.findByRole("region", { name: "個人資料" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "變更電子郵件" })).toHaveFocus();
    expect(submits).toEqual([]);
  });

  it("[01-04-S17] the secondary 返回個人設定 in the button row goes back too, forgetting what was typed", async () => {
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);
    await user.type(newEmailField(), "new@example.com");
    await user.type(currentPasswordField(), CURRENT);

    const row = nextButton().parentElement;
    if (row === null) throw new Error("no button row");
    await user.click(within(row).getByRole("button", { name: "返回個人設定" }));
    await openInput(user);

    expect(newEmailField()).toHaveValue("");
    expect(currentPasswordField()).toHaveValue("");
  });

  it("[01-04-S18] 格式不合法時下一步不能點: amy.example.com keeps 下一步 disabled and sends nothing", async () => {
    answerSubmits(() => HttpResponse.json(pendingChangeBody(), { status: 201 }));
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);

    await submitWith(user, "amy.example.com");

    expect(nextButton()).toBeDisabled();
    expect(submits).toEqual([]);
  });

  it("[01-04-S112] 換 Email 前要先輸入現有密碼: the field after the new Email with its hint; empty keeps 下一步 disabled", async () => {
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);

    const password = currentPasswordField();
    expect(newEmailField().compareDocumentPosition(password)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(password).toHaveAccessibleDescription("為了確認是你本人，變更前請輸入現有密碼");
    expect(password).toHaveAttribute("type", "password");
    await user.type(newEmailField(), "new@example.com");
    expect(nextButton()).toBeDisabled();
    await user.type(password, CURRENT);
    expect(nextButton()).toBeEnabled();
  });

  it("[01-04-S113] 英文介面的換 Email 現有密碼欄: Current password and its hint", async () => {
    await changeInterfaceLanguage("en");
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);

    await user.click(screen.getByRole("button", { name: "Change email" }));

    expect(await screen.findByRole("heading", { level: 2, name: "Change Email" })).toBeVisible();
    const password = screen.getByLabelText("Current password", { selector: "input" });
    expect(password).toHaveAccessibleDescription(
      "To confirm it's you, enter your current password before changing it",
    );
    expect(screen.getByRole("textbox", { name: "New Email" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getAllByRole("button", { name: "Back to Profile" })).toHaveLength(2);
  });

  it("[01-04-S116] 沒有本地密碼時換 Email 不問現有密碼: only the new Email field, 下一步 usable once it is valid", async () => {
    answerSubmits(() => HttpResponse.json(pendingChangeBody(), { status: 201 }));
    const user = userEvent.setup();
    renderEmailChangePage(GOOGLE_ONLY);
    await openInput(user);

    expect(screen.queryByLabelText("現有密碼", { selector: "input" })).not.toBeInTheDocument();
    expect(screen.queryByText("為了確認是你本人，變更前請輸入現有密碼")).not.toBeInTheDocument();
    await user.type(newEmailField(), "new@example.com");
    expect(nextButton()).toBeEnabled();
    await user.click(nextButton());

    await screen.findByText("驗證信已寄送");
    expect(submits).toEqual([{ newEmail: "new@example.com" }]);
  });
});

describe("送出新 Email", () => {
  it("[01-04-S19] sends the new Email and the current password, then shows the sent state", async () => {
    answerSubmits(() => HttpResponse.json(pendingChangeBody(), { status: 201 }));
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);

    await submitWith(user, "New@Example.com");

    expect(await screen.findByText("驗證信已寄送")).toBeInTheDocument();
    expect(submits).toEqual([{ newEmail: "New@Example.com", currentPassword: CURRENT }]);
  });

  it("disables both fields and 下一步 while sending, and sends once for a double press", async () => {
    answerSubmits(async () => {
      await delay(50);
      return HttpResponse.json(pendingChangeBody(), { status: 201 });
    });
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);
    await user.type(newEmailField(), "new@example.com");
    await user.type(currentPasswordField(), CURRENT);

    await user.dblClick(nextButton());

    const busy = screen.getByRole("button", { name: /載入中/ });
    expect(busy).toBeDisabled();
    expect(newEmailField()).toBeDisabled();
    expect(currentPasswordField()).toBeDisabled();
    await screen.findByText("驗證信已寄送");
    expect(submits).toHaveLength(1);
  });
});

describe("新 Email 已被使用時不建立變更", () => {
  it.each([
    ["[01-04-S20] 新 Email 已被使用", "taken@example.com"],
    ["[01-04-S84] 新 Email 與目前的相同", "Amy@Example.com"],
    ["[01-04-S105] 新 Email 已被使用的說明字面", "taken@example.com"],
  ])(
    "%s: the sentence under the new Email field, value kept, still the input state",
    async (_name, email) => {
      failSubmits("ACCOUNT_EMAIL_IN_USE", 409);
      const user = userEvent.setup();
      renderEmailChangePage(SPEC_PROFILE);
      await openInput(user);

      await submitWith(user, email);

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(IN_USE);
      expect(newEmailField()).toHaveAccessibleDescription(IN_USE);
      expect(newEmailField()).toHaveValue(email);
      expect(newEmailField()).toHaveFocus();
      expect(screen.getByRole("heading", { level: 2, name: "變更電子郵件" })).toBeInTheDocument();
    },
  );

  it("[01-04-S106] 英文介面的已被使用說明", async () => {
    await changeInterfaceLanguage("en");
    failSubmits("ACCOUNT_EMAIL_IN_USE", 409);
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await user.click(screen.getByRole("button", { name: "Change email" }));
    await user.type(await screen.findByRole("textbox", { name: "New Email" }), "taken@example.com");
    await user.type(screen.getByLabelText("Current password", { selector: "input" }), CURRENT);

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This email is already in use. Try a different one.",
    );
  });

  it("clears the sentence once the new Email is edited", async () => {
    failSubmits("ACCOUNT_EMAIL_IN_USE", 409);
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);
    await submitWith(user, "taken@example.com");
    await screen.findByRole("alert");

    await user.type(newEmailField(), "x");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the format sentence for a 422 the field check did not catch", async () => {
    failSubmits("VALIDATION_FAILED", 422);
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);

    await submitWith(user, "new@example.com");

    expect(await screen.findByRole("alert")).toHaveTextContent("請輸入有效的電子郵件格式");
  });
});

describe("有本地密碼時送出新 Email 先確認現有密碼", () => {
  it("[01-04-S114] 換 Email 時現有密碼錯誤: 現有密碼錯誤 under the current-password field", async () => {
    failSubmits("ACCOUNT_CURRENT_PASSWORD_INVALID", 400);
    const user = userEvent.setup();
    const { client } = renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);

    await submitWith(user, "new@example.com", "WrongPass1");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("現有密碼錯誤");
    expect(currentPasswordField()).toHaveAccessibleDescription(/現有密碼錯誤/);
    expect(currentPasswordField()).toHaveFocus();
    expect(newEmailField()).toHaveValue("new@example.com");
    await waitFor(() => {
      expect(heldVariables(client)).toEqual([]);
    });
  });

  it("[01-04-S115] 換 Email 的輸錯次數與改密碼合計: the pause sentence under the current-password field", async () => {
    failSubmits("ACCOUNT_REAUTH_LIMITED", 429);
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);

    await submitWith(user, "new@example.com");

    expect(await screen.findByRole("alert")).toHaveTextContent("嘗試次數過多，請 30 分鐘後再試");
    expect(currentPasswordField()).toHaveAccessibleDescription(/嘗試次數過多，請 30 分鐘後再試/);
  });
});

describe("每個帳號每小時送出加重新寄送最多五次", () => {
  it("[01-04-S120] 每小時第六次送出新 Email 被擋: the too-many sentence under the new Email field, value kept", async () => {
    failSubmits("ACCOUNT_EMAIL_CHANGE_LIMITED", 429);
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);

    await submitWith(user, "new@example.com");

    expect(await screen.findByRole("alert")).toHaveTextContent(TOO_MANY);
    expect(newEmailField()).toHaveAccessibleDescription(TOO_MANY);
    expect(newEmailField()).toHaveValue("new@example.com");
  });

  it("[01-04-S122] 英文介面的次數過多", async () => {
    await changeInterfaceLanguage("en");
    failSubmits("ACCOUNT_EMAIL_CHANGE_LIMITED", 429);
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await user.click(screen.getByRole("button", { name: "Change email" }));
    await user.type(await screen.findByRole("textbox", { name: "New Email" }), "new@example.com");
    await user.type(screen.getByLabelText("Current password", { selector: "input" }), CURRENT);

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many email change requests. Try again in an hour.",
    );
  });
});

describe("寄不出或沒有回應", () => {
  it.each([
    ["ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE", 503],
    ["ACCOUNT_UPDATE_CONFLICT", 409],
    ["INTERNAL_ERROR", 500],
  ] as const)(
    "[01-04-S29] 寄不出驗證信時可以重試 (%s): the block-level sentence, the field kept, no sent state",
    async (code, status) => {
      failSubmits(code, status);
      const user = userEvent.setup();
      renderEmailChangePage(SPEC_PROFILE);
      await openInput(user);

      await submitWith(user, "new@example.com");

      expect(await screen.findByRole("alert")).toHaveTextContent(UNAVAILABLE);
      expect(newEmailField()).toHaveValue("new@example.com");
      expect(screen.queryByText("驗證信已寄送")).not.toBeInTheDocument();
      expect(nextButton()).toBeEnabled();
    },
  );

  it("[01-04-S29] shows the same sentence when the connection fails", async () => {
    answerSubmits(() => HttpResponse.error());
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);

    await submitWith(user, "new@example.com");

    expect(await screen.findByRole("alert")).toHaveTextContent(UNAVAILABLE);
  });
});

describe("沒有設定寄信服務時不開放自行換 Email", () => {
  it.each([
    ["[01-04-S111] 開著頁面時寄信服務被拿掉"],
    ["[01-04-S27] 沒有設定寄信服務時繞過畫面送出"],
  ])(
    "%s: a 409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE reads the profile again and returns to the row with the hint",
    async () => {
      failSubmits("ACCOUNT_EMAIL_CHANGE_UNAVAILABLE", 409);
      answerProfile({ ...SPEC_PROFILE, emailChangeAvailable: false });
      const user = userEvent.setup();
      renderEmailChangePage(SPEC_PROFILE);
      await openInput(user);

      await submitWith(user, "new@example.com");

      const region = await screen.findByRole("region", { name: "個人資料" });
      await waitFor(() => {
        expect(within(region).getByText(NO_MAIL_HINT)).toBeInTheDocument();
      });
      expect(within(region).getByRole("button", { name: "變更電子郵件" })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(profileReads).toBeGreaterThanOrEqual(1);
    },
  );
});

describe("送出新 Email 失敗的追蹤碼 (error-trace-id)", () => {
  it("[07-01-S80] 通用說明附上追蹤碼 and keeps the field", async () => {
    answerSubmits(() =>
      HttpResponse.json(
        { ...profileErrorBody("INTERNAL_ERROR"), traceId: "9c1d7e2a" },
        {
          status: 500,
        },
      ),
    );
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);

    await submitWith(user, "new@example.com");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      new RegExp(`^${UNAVAILABLE}追蹤碼：9c1d7e2a複製$`),
    );
    expect(newEmailField()).toHaveValue("new@example.com");
  });

  it("removes the trace id line with the sentence when the new Email is edited", async () => {
    answerSubmits(() =>
      HttpResponse.json(
        { ...profileErrorBody("INTERNAL_ERROR"), traceId: "9c1d7e2a" },
        {
          status: 500,
        },
      ),
    );
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);
    await submitWith(user, "new@example.com");
    await screen.findByText("9c1d7e2a");

    await user.type(newEmailField(), "x");

    expect(screen.queryByText(/追蹤碼/)).toBeNull();
  });

  it("部署不開放時不附追蹤碼: a 409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE shows no trace id line", async () => {
    failSubmits("ACCOUNT_EMAIL_CHANGE_UNAVAILABLE", 409);
    answerProfile({ ...SPEC_PROFILE, emailChangeAvailable: false });
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);

    await submitWith(user, "new@example.com");

    const region = await screen.findByRole("region", { name: "個人資料" });
    await waitFor(() => {
      expect(within(region).getByText(NO_MAIL_HINT)).toBeInTheDocument();
    });
    expect(screen.queryByText(/追蹤碼/)).toBeNull();
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });

  it("[07-01-S75] 斷線不附追蹤碼", async () => {
    answerSubmits(() => HttpResponse.error());
    const user = userEvent.setup();
    renderEmailChangePage(SPEC_PROFILE);
    await openInput(user);

    await submitWith(user, "new@example.com");

    expect(await screen.findByRole("alert")).toHaveTextContent(new RegExp(`^${UNAVAILABLE}$`));
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});

/**
 * The password section (spec account-password-change, the screen half of every
 * Scenario; spec account-profile 「同時送出造成的寫入失敗顯示可重試的說明」 for
 * the password change; profile-settings task 11.1). MSW answers the PUT; the
 * toast slot belongs to the shell, so these tests read what the section asked
 * it to show.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";

import { useGetCurrentProfile } from "@/api/generated/label-suite";
import type { ProfileData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { heldVariables } from "@/test/mutation-variables";
import {
  CURRENT_PASSWORD_URL,
  CURRENT_PROFILE_URL,
  SPEC_PROFILE,
  profileBody,
  profileErrorBody,
  profileErrorResponse,
} from "@/test/profile-fixtures";
import { CURRENT_SESSION_URL } from "@/test/session-fixtures";
import { SPEC_MEMBER } from "@/test/session-fixtures";

import { profileQueryKey } from "./profile-query";
import type { ProfileNotice } from "./notice";
import { PasswordSection } from "./password-section";

const CURRENT = "OldPass123";
const NEXT = "NewPass456";
const UNAVAILABLE = "平台暫時沒有回應，請稍後再試。";
const WRONG = "現有密碼錯誤";
const LIMITED = "嘗試次數過多，請 30 分鐘後再試";

let notices: ProfileNotice[] = [];
let puts: unknown[] = [];
let sessionReads = 0;

/** Answers the PUTs with `answers` in order; the last one repeats. */
function answerPuts(...answers: (() => Response)[]): void {
  server.use(
    http.put(CURRENT_PASSWORD_URL, async ({ request }) => {
      puts.push(await request.json());
      const answer = answers[Math.min(puts.length - 1, answers.length - 1)];
      if (answer === undefined) throw new Error("no scripted answer");
      return answer();
    }),
  );
}

const noContent = () => new HttpResponse(null, { status: 204 });
const wrongCurrent = () => profileErrorResponse("ACCOUNT_CURRENT_PASSWORD_INVALID", 400);
const limited = () => profileErrorResponse("ACCOUNT_REAUTH_LIMITED", 429);

/** The section fed by the real profile query, as on the page. */
function FromQuery() {
  // Fresh until invalidated, so mounting does not read the profile again.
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
  return <PasswordSection hasPassword={profile.data.data.hasPassword} notify={notify} />;
}

/** Renders the section for a profile with or without a local password. */
function renderSection(profile: ProfileData = SPEC_PROFILE): QueryClient {
  const client = createQueryClient();
  client.setQueryData(profileQueryKey(SPEC_MEMBER.id), {
    data: profile,
    meta: { traceId: "t", timestamp: "x" },
  });
  render(
    <QueryClientProvider client={client}>
      <FromQuery />
    </QueryClientProvider>,
  );
  return client;
}

function field(name: "現有密碼" | "新密碼" | "確認新密碼"): HTMLElement {
  return screen.getByLabelText(name, { selector: "input" });
}

async function fill(
  user: ReturnType<typeof userEvent.setup>,
  values: { current?: string; next: string; confirm: string },
): Promise<void> {
  if (values.current !== undefined) await user.type(field("現有密碼"), values.current);
  await user.type(field("新密碼"), values.next);
  await user.type(field("確認新密碼"), values.confirm);
}

function submit(name = "修改密碼"): HTMLElement {
  return screen.getByRole("button", { name });
}

beforeEach(() => {
  notices = [];
  puts = [];
  sessionReads = 0;
  server.use(
    http.get(CURRENT_SESSION_URL, () => {
      sessionReads += 1;
      return HttpResponse.json({});
    }),
    // Every success reads the profile again; the stored one does not change here.
    http.get(CURRENT_PROFILE_URL, () => HttpResponse.json(profileBody(SPEC_PROFILE))),
  );
});

describe("主按鈕的版面與停用", () => {
  it("puts 修改密碼 at the right of the card on desktop widths, full width on phones", () => {
    renderSection();

    expect(submit().parentElement).toHaveClass("md:justify-end");
    expect(submit()).toHaveClass("w-full", "md:w-auto");
  });

  it("puts 設定密碼 at the right as well, and it is not disabled by the empty current field", () => {
    renderSection({ ...SPEC_PROFILE, hasPassword: false, googleLinked: true });

    expect(submit("設定密碼").parentElement).toHaveClass("md:justify-end");
    expect(submit("設定密碼")).toBeEnabled();
  });

  it("disables 修改密碼 while the current password is empty and enables it once typed", async () => {
    const user = userEvent.setup();
    renderSection();

    expect(submit()).toBeDisabled();
    await user.type(field("現有密碼"), CURRENT);
    expect(submit()).toBeEnabled();
  });
});

describe("密碼區塊依有無本地密碼顯示欄位", () => {
  it("有本地密碼時顯示三欄: three fields, 修改密碼, no banner", () => {
    renderSection();

    const region = screen.getByRole("region", { name: "密碼設定" });
    expect(field("現有密碼")).toBeInTheDocument();
    expect(field("新密碼")).toBeInTheDocument();
    expect(field("確認新密碼")).toBeInTheDocument();
    expect(within(region).getByRole("button", { name: "修改密碼" })).toBeInTheDocument();
    expect(region).not.toHaveTextContent("設定密碼後即可同時使用 Email / Password 登入");
    expect(region).toHaveTextContent("至少 8 個字元，含大寫英文、小寫英文與數字");
  });

  it("[01-04-S42] Google 帳號不顯示現有密碼欄: two fields, the info banner, 設定密碼", () => {
    renderSection({ ...SPEC_PROFILE, hasPassword: false, googleLinked: true });

    const region = screen.getByRole("region", { name: "密碼設定" });
    expect(screen.queryByLabelText("現有密碼", { selector: "input" })).not.toBeInTheDocument();
    expect(field("新密碼")).toBeInTheDocument();
    expect(field("確認新密碼")).toBeInTheDocument();
    expect(region).toHaveTextContent("設定密碼後即可同時使用 Email / Password 登入");
    expect(within(region).getByRole("button", { name: "設定密碼" })).toBeInTheDocument();
  });
});

describe("密碼欄預設遮住且可個別切換顯示", () => {
  it("[01-04-S44] 密碼欄預設都遮住: three password inputs", () => {
    renderSection();

    for (const name of ["現有密碼", "新密碼", "確認新密碼"] as const) {
      expect(field(name)).toHaveAttribute("type", "password");
    }
  });

  it("[01-04-S45] 切換單一密碼欄的顯示: only the new password shows, the name names the field", async () => {
    const user = userEvent.setup();
    renderSection();

    await user.click(screen.getByRole("button", { name: "顯示密碼（新密碼）" }));

    expect(field("新密碼")).toHaveAttribute("type", "text");
    expect(field("現有密碼")).toHaveAttribute("type", "password");
    expect(field("確認新密碼")).toHaveAttribute("type", "password");
    const toggle = screen.getByRole("button", { name: "隱藏密碼（新密碼）" });
    await user.click(toggle);
    expect(field("新密碼")).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "顯示密碼（新密碼）" })).toBeInTheDocument();
  });
});

describe("改密碼成功後保留目前這一台", () => {
  it("[01-04-S37] 改密碼成功只踢掉其他裝置: 204, 密碼修改成功, fields cleared, the session not asked again", async () => {
    const user = userEvent.setup();
    answerPuts(noContent);
    renderSection();

    await fill(user, { current: CURRENT, next: NEXT, confirm: NEXT });
    await user.click(submit());

    await waitFor(() => {
      expect(notices).toEqual([{ variant: "success", message: "密碼修改成功" }]);
    });
    expect(puts).toEqual([{ currentPassword: CURRENT, newPassword: NEXT }]);
    for (const name of ["現有密碼", "新密碼", "確認新密碼"] as const) {
      expect(field(name)).toHaveValue("");
    }
    expect(sessionReads).toBe(0);
  });
});

describe("改密碼取消待驗證的換 Email", () => {
  it("[01-04-S126] 取消後不再顯示待驗證提示: a password change reads the profile again", async () => {
    const user = userEvent.setup();
    answerPuts(noContent);
    let profileReads = 0;
    server.use(
      http.get(CURRENT_PROFILE_URL, () => {
        profileReads += 1;
        return HttpResponse.json(profileBody(SPEC_PROFILE));
      }),
    );
    renderSection({
      ...SPEC_PROFILE,
      pendingEmailChange: { email: "new@example.com", resendAvailableInSeconds: 0 },
    });

    await fill(user, { current: CURRENT, next: NEXT, confirm: NEXT });
    await user.click(submit());

    await waitFor(() => {
      expect(profileReads).toBe(1);
    });
    expect(sessionReads).toBe(0);
  });
});

describe("現有密碼錯誤時不換密碼且不鎖定", () => {
  it("keeps none of the sent passwords in the cache, refused or changed", async () => {
    const user = userEvent.setup();
    answerPuts(wrongCurrent, noContent);
    const client = renderSection();
    await fill(user, { current: "WrongPass1", next: NEXT, confirm: NEXT });

    await user.click(submit());
    await screen.findByRole("alert");
    await waitFor(() => {
      expect(heldVariables(client)).toEqual([]);
    });

    await user.click(submit());
    await waitFor(() => {
      expect(notices).toHaveLength(1);
    });
    await waitFor(() => {
      expect(heldVariables(client)).toEqual([]);
    });
  });

  it("[01-04-S38] 現有密碼錯誤: the sentence under the current field, the new ones kept", async () => {
    const user = userEvent.setup();
    answerPuts(wrongCurrent);
    renderSection();

    await fill(user, { current: "WrongPass1", next: NEXT, confirm: NEXT });
    await user.click(submit());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(WRONG);
    expect(field("現有密碼")).toHaveAccessibleDescription(WRONG);
    expect(field("現有密碼")).toHaveAttribute("aria-invalid", "true");
    expect(field("新密碼")).toHaveValue(NEXT);
    expect(field("確認新密碼")).toHaveValue(NEXT);
    expect(notices).toEqual([]);
  });

  it("[01-04-S39] 現有密碼連錯不鎖定: five tries, each shows only 現有密碼錯誤", async () => {
    const user = userEvent.setup();
    answerPuts(wrongCurrent);
    renderSection();
    await fill(user, { current: "WrongPass1", next: NEXT, confirm: NEXT });

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await user.click(submit());
      await waitFor(() => {
        expect(puts).toHaveLength(attempt);
      });
      const alerts = await screen.findAllByRole("alert");
      expect(alerts.map((alert) => alert.textContent)).toEqual([WRONG]);
    }
  });

  it("clears the current field's sentence once it is typed in", async () => {
    const user = userEvent.setup();
    answerPuts(wrongCurrent);
    renderSection();
    await fill(user, { current: "WrongPass1", next: NEXT, confirm: NEXT });
    await user.click(submit());
    await screen.findByRole("alert");

    await user.type(field("現有密碼"), "x");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps 修改密碼 disabled while the current password is empty", async () => {
    const user = userEvent.setup();
    answerPuts(noContent);
    renderSection();

    await fill(user, { next: NEXT, confirm: NEXT });

    expect(submit()).toBeDisabled();
    await user.type(field("現有密碼"), CURRENT);
    expect(submit()).toBeEnabled();
  });
});

describe("同一段登入狀態輸錯現有密碼十次後暫停三十分鐘", () => {
  it("[01-04-S97] 現有密碼合計輸錯十次被擋下: 429 shows the pause sentence, fields kept, no retry", async () => {
    const user = userEvent.setup();
    answerPuts(limited);
    renderSection();

    await fill(user, { current: CURRENT, next: NEXT, confirm: NEXT });
    await user.click(submit());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(LIMITED);
    expect(field("現有密碼")).toHaveAccessibleDescription(LIMITED);
    expect(field("現有密碼")).toHaveValue(CURRENT);
    expect(field("新密碼")).toHaveValue(NEXT);
    expect(field("確認新密碼")).toHaveValue(NEXT);
    expect(puts).toHaveLength(1);
  });

  it("[01-04-S103] 英文介面被擋下: the English pause sentence", async () => {
    const user = userEvent.setup();
    answerPuts(limited);
    renderSection();
    await changeInterfaceLanguage("en");

    await user.type(screen.getByLabelText("Current Password", { selector: "input" }), CURRENT);
    await user.type(screen.getByLabelText("New Password", { selector: "input" }), NEXT);
    await user.type(screen.getByLabelText("Confirm New Password", { selector: "input" }), NEXT);
    await user.click(screen.getByRole("button", { name: "Change Password" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many attempts. Try again in 30 minutes.",
    );
  });
});

describe("現有密碼的輸錯次數在輸對或暫停結束後重新計算", () => {
  it("[01-04-S101] 輸對一次就歸零: a 400 after a success shows only 現有密碼錯誤", async () => {
    const user = userEvent.setup();
    answerPuts(wrongCurrent, noContent, wrongCurrent);
    renderSection();

    await fill(user, { current: "WrongPass1", next: NEXT, confirm: NEXT });
    await user.click(submit());
    await screen.findByRole("alert");
    await user.clear(field("現有密碼"));
    await user.type(field("現有密碼"), CURRENT);
    await user.click(submit());
    await waitFor(() => {
      expect(notices).toHaveLength(1);
    });
    await fill(user, { current: "WrongPass1", next: NEXT, confirm: NEXT });
    await user.click(submit());

    const alerts = await screen.findAllByRole("alert");
    expect(alerts.map((alert) => alert.textContent)).toEqual([WRONG]);
  });

  it("[01-04-S102] 擋下三十分鐘後重新計算: a 400 after the pause shows 現有密碼錯誤, not the pause", async () => {
    const user = userEvent.setup();
    answerPuts(limited, wrongCurrent);
    renderSection();

    await fill(user, { current: "WrongPass1", next: NEXT, confirm: NEXT });
    await user.click(submit());
    expect(await screen.findByRole("alert")).toHaveTextContent(LIMITED);
    await user.click(submit());

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(WRONG);
    });
    expect(screen.queryByText(LIMITED)).not.toBeInTheDocument();
  });
});

describe("新密碼送出前檢查一致與組成規則", () => {
  it("[01-04-S40] 兩次新密碼不一致: the sentence under the confirmation, no PUT", async () => {
    const user = userEvent.setup();
    answerPuts(noContent);
    renderSection();

    await fill(user, { current: CURRENT, next: "NewPass456", confirm: "NewPass457" });
    await user.click(submit());

    expect(await screen.findByRole("alert")).toHaveTextContent("密碼不一致，請重新輸入");
    expect(field("確認新密碼")).toHaveAccessibleDescription("密碼不一致，請重新輸入");
    expect(field("確認新密碼")).toHaveFocus();
    expect(puts).toEqual([]);
  });

  it("[01-04-S41] 新密碼不合組成規則: the rule under the new password, no PUT", async () => {
    const user = userEvent.setup();
    answerPuts(noContent);
    renderSection();

    await fill(user, { current: CURRENT, next: "Abc123", confirm: "Abc123" });
    await user.click(submit());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "密碼須至少 8 個字元，含大寫英文、小寫英文與數字",
    );
    expect(field("新密碼")).toHaveFocus();
    expect(puts).toEqual([]);
  });

  it("shows the rule for a 422 on newPassword and 密碼更新失敗 for any other 422", async () => {
    const user = userEvent.setup();
    answerPuts(
      () =>
        HttpResponse.json(
          {
            ...profileErrorBody("VALIDATION_FAILED"),
            errors: [
              { field: "newPassword", location: "body", code: "password_policy", message: "x" },
            ],
          },
          { status: 422 },
        ),
      () => profileErrorResponse("VALIDATION_FAILED", 422),
    );
    renderSection();
    await fill(user, { current: CURRENT, next: NEXT, confirm: NEXT });

    await user.click(submit());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "密碼須至少 8 個字元，含大寫英文、小寫英文與數字",
    );
    await user.click(submit());
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("密碼更新失敗");
    });
  });
});

describe("沒有本地密碼的帳號補設一組密碼", () => {
  it("[01-04-S43] Google 帳號設定密碼: no currentPassword sent, 密碼設定成功, then three fields", async () => {
    const user = userEvent.setup();
    answerPuts(noContent);
    renderSection({ ...SPEC_PROFILE, hasPassword: false, googleLinked: true });
    server.use(
      http.get(CURRENT_PROFILE_URL, () =>
        HttpResponse.json(profileBody({ ...SPEC_PROFILE, hasPassword: true, googleLinked: true })),
      ),
    );

    await fill(user, { next: NEXT, confirm: NEXT });
    await user.click(submit("設定密碼"));

    await waitFor(() => {
      expect(notices).toEqual([{ variant: "success", message: "密碼設定成功" }]);
    });
    expect(puts).toEqual([{ newPassword: NEXT }]);
    expect(await screen.findByLabelText("現有密碼", { selector: "input" })).toBeInTheDocument();
    expect(submit()).toBeInTheDocument();
  });
});

describe("密碼區塊沒有回應或同時寫入衝突", () => {
  it.each([
    [
      "[01-04-S104] 同時送出造成的寫入失敗 (409)",
      () => profileErrorResponse("ACCOUNT_UPDATE_CONFLICT", 409),
    ],
    [
      "[01-04-S59] 送出後平台沒有回應 (503)",
      () => profileErrorResponse("DATABASE_UNAVAILABLE", 503),
    ],
    ["[01-04-S59] 送出後平台沒有回應 (connection)", () => HttpResponse.error()],
  ])("%s: the sentence in the section, all three fields kept", async (_label, answer) => {
    const user = userEvent.setup();
    answerPuts(answer);
    renderSection();

    await fill(user, { current: CURRENT, next: NEXT, confirm: NEXT });
    await user.click(submit());

    const region = screen.getByRole("region", { name: "密碼設定" });
    expect(await within(region).findByRole("alert")).toHaveTextContent(UNAVAILABLE);
    expect(field("現有密碼")).toHaveValue(CURRENT);
    expect(field("新密碼")).toHaveValue(NEXT);
    expect(field("確認新密碼")).toHaveValue(NEXT);
    expect(submit()).toBeEnabled();
    expect(notices).toEqual([]);
  });

  it("disables the section while sending and sends once on a double click", async () => {
    const user = userEvent.setup();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.put(CURRENT_PASSWORD_URL, async ({ request }) => {
        puts.push(await request.json());
        await held;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderSection();
    await fill(user, { current: CURRENT, next: NEXT, confirm: NEXT });

    await user.dblClick(submit());

    expect(await screen.findByRole("button", { name: "載入中" })).toBeDisabled();
    expect(field("新密碼")).toBeDisabled();
    release();
    await waitFor(() => {
      expect(notices).toHaveLength(1);
    });
    expect(puts).toHaveLength(1);
  });
});

describe("密碼區塊的追蹤碼 (error-trace-id)", () => {
  it("非 5xx 的失敗顯示通用說明時也附上追蹤碼: a 409 ACCOUNT_UPDATE_CONFLICT", async () => {
    const user = userEvent.setup();
    answerPuts(() =>
      HttpResponse.json(
        { ...profileErrorBody("ACCOUNT_UPDATE_CONFLICT"), traceId: "9c1d7e2a" },
        {
          status: 409,
        },
      ),
    );
    renderSection();
    await fill(user, { current: CURRENT, next: NEXT, confirm: NEXT });

    await user.click(submit());

    const region = screen.getByRole("region", { name: "密碼設定" });
    expect(await within(region).findByRole("alert")).toHaveTextContent(
      new RegExp(`^${UNAVAILABLE}追蹤碼：9c1d7e2a複製$`),
    );
  });

  it("password.failed 不附追蹤碼", async () => {
    const user = userEvent.setup();
    answerPuts(() =>
      HttpResponse.json(
        { ...profileErrorBody("VALIDATION_FAILED"), traceId: "9c1d7e2a" },
        {
          status: 422,
        },
      ),
    );
    renderSection();
    await fill(user, { current: CURRENT, next: NEXT, confirm: NEXT });

    await user.click(submit());

    expect(await screen.findByText("密碼更新失敗")).toBeInTheDocument();
    expect(screen.queryByText(/追蹤碼/)).toBeNull();
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });

  it("[07-01-S75] 斷線不附追蹤碼", async () => {
    const user = userEvent.setup();
    answerPuts(() => HttpResponse.error());
    renderSection();
    await fill(user, { current: CURRENT, next: NEXT, confirm: NEXT });

    await user.click(submit());

    expect(await screen.findByText(UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});

describe("locked (編輯個人資料與密碼被關掉)", () => {
  it.each([true, false])(
    "[01-04-S202] keeps only the title, with a local password: %s",
    (hasPassword) => {
      render(<PasswordSection hasPassword={hasPassword} notify={() => undefined} locked />);

      const region = screen.getByRole("region", { name: "密碼設定" });
      expect(within(region).getByRole("heading", { level: 2, name: "密碼設定" })).toBeVisible();
      expect(region.querySelector("input, button, form")).toBeNull();
      expect(within(region).queryByText("定期更新密碼以維護帳號安全")).not.toBeInTheDocument();
    },
  );

  it("[01-04-S203] never shows the set-password banner", () => {
    render(<PasswordSection hasPassword={false} notify={() => undefined} locked />);

    expect(
      screen.queryByText("設定密碼後即可同時使用 Email / Password 登入"),
    ).not.toBeInTheDocument();
  });
});

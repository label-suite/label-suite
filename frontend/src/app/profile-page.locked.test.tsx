/**
 * The profile settings page with 「編輯個人資料與密碼」 closed (spec account-profile 「編輯個人資料與
 * 密碼被關掉時個人設定頁鎖住四個區段」; profile-permission-narrowing task 6.1; ui-design §畫面狀態 鎖
 * 住的樣子). `canEdit: false` locks the four sections to plain values and a notice under the
 * header; preferences and notifications stay editable. The real router, guards and shell are
 * rendered; MSW answers `canEdit`, it never decides authorisation.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import {
  CURRENT_PROFILE_URL,
  LINKED_WITH_PASSWORD_PROFILE,
  SPEC_PROFILE,
  SPEC_PENDING_CHANGE,
  GOOGLE_LINKS_URL,
  profileBody,
  profileErrorResponse,
} from "@/test/profile-fixtures";
import {
  CURRENT_SESSION_URL,
  SAMPLE_ADMIN,
  authOptionsHandler,
  sessionBody,
} from "@/test/session-fixtures";
import type { ProfileData, SessionUserData } from "@/api/generated/label-suite.schemas";

import {
  LOCKED_NOTICE,
  PROFILE_PATH,
  currentPath,
  gate,
  openAt,
  pageHeading,
  profileWith,
} from "./profile-page.test-helper";

const SEEDER_ADMIN: SessionUserData = {
  avatarUrl: null,
  id: "7c3a4e5f-6d7b-4c8a-9e0f-1a2b3c4d5e6f",
  name: "Seeder Admin",
  email: "seeder@example.com",
  role: "super_admin",
};

/** The profile of the S182 Given: linked to Google, a local password, no contact filled in. */
const LINKED_PROFILE: ProfileData = {
  ...LINKED_WITH_PASSWORD_PROFILE,
  name: "陳小明",
  contactInfo: "",
};

/** The four sections that lock, by title; preferences and notifications are not among them. */
const LOCKED_SECTIONS = ["個人資料", "密碼設定", "連結 Google 帳號"];

/** Every control name inside `section`, or an empty list for a section of plain text. */
function controlsIn(section: HTMLElement): HTMLElement[] {
  return Array.from(
    section.querySelectorAll<HTMLElement>("input, textarea, select, button, a[href], [tabindex]"),
  );
}

describe("編輯權限關掉時四個區段被鎖住", () => {
  it("[01-04-S182] 編輯權限關掉時四個區段被鎖住: the notice, plain values, a bare password title", async () => {
    server.use(profileWith(false, LINKED_PROFILE));

    openAt(PROFILE_PATH);

    expect(await screen.findByText(LOCKED_NOTICE)).toBeInTheDocument();
    const info = screen.getByRole("region", { name: "個人資料" });
    expect(within(info).getByRole("definition", { name: "姓名" })).toHaveTextContent("陳小明");
    expect(within(info).getByRole("definition", { name: "聯絡方式" })).toHaveTextContent("—");
    expect(within(info).getByRole("definition", { name: "電子郵件（已遮蔽）" })).toHaveTextContent(
      "ms.***@gmail.com",
    );
    const google = screen.getByRole("region", { name: "連結 Google 帳號" });
    expect(google).toHaveTextContent("已連結");
    expect(google).toHaveTextContent("ming.chen@gmail.com");
    const password = screen.getByRole("region", { name: "密碼設定" });
    expect(password).toHaveTextContent(/^密碼設定$/);
    for (const title of LOCKED_SECTIONS) {
      const section = screen.getByRole("region", { name: title });
      expect(controlsIn(section)).toEqual([]);
    }
    expect(screen.queryByRole("button", { name: /儲存$/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((each) => each.textContent)).toEqual([
      "個人資料",
      "偏好設定",
      "密碼設定",
      "通知設定",
      "連結 Google 帳號",
    ]);
  });

  it("puts the notice between the header and the first section", async () => {
    server.use(profileWith(false));

    openAt(PROFILE_PATH);

    const notice = await screen.findByText(LOCKED_NOTICE);
    const heading = screen.getByRole("heading", { level: 1, name: "個人設定" });
    const first = screen.getByRole("region", { name: "個人資料" });
    expect(heading.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(notice.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(notice.closest("[data-variant='info']")).not.toBeNull();
  });

  it("[01-04-S183] 英文介面的鎖住說明: the English notice", async () => {
    await i18n.changeLanguage("en");
    server.use(profileWith(false));

    openAt(PROFILE_PATH);

    expect(
      await screen.findByText(
        "Your current permissions don't allow you to change your profile or password. Contact your platform operator to check the permission settings.",
      ),
    ).toBeInTheDocument();
  });

  it("[01-04-S184] 編輯權限關掉時照常改外觀模式: Dark is selected and the site turns dark", async () => {
    const user = userEvent.setup();
    server.use(profileWith(false));
    openAt(PROFILE_PATH);
    const group = await screen.findByRole("group", { name: "外觀" });

    await user.click(within(group).getByRole("button", { name: "深色" }));

    expect(within(group).getByRole("button", { name: "深色" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("keeps the notification switches and the save button live", async () => {
    server.use(profileWith(false));
    openAt(PROFILE_PATH);

    const region = await screen.findByRole("region", { name: "通知設定" });

    expect(within(region).getAllByRole("switch").length).toBeGreaterThan(0);
    expect(within(region).getByRole("button", { name: "儲存設定" })).toBeEnabled();
  });

  it("[01-04-S190] 切回頁籤時換成鎖住的呈現: the editable page turns into the locked one", async () => {
    const user = userEvent.setup();
    openAt(PROFILE_PATH);
    await screen.findByRole("textbox", { name: /姓名/ });
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await pageHeading("儀表板");
    server.use(profileWith(false));

    await user.click(screen.getByRole("link", { name: "前往個人設定" }));

    expect(await screen.findByText(LOCKED_NOTICE)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "變更電子郵件" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "修改密碼" })).not.toBeInTheDocument();
  });

  it("[01-04-S193] 編輯權限恢復後四個區段恢復可以改: the fields and buttons are back and the notice gone", async () => {
    const user = userEvent.setup();
    server.use(profileWith(false));
    openAt(PROFILE_PATH);
    await screen.findByText(LOCKED_NOTICE);
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await pageHeading("儀表板");
    server.use(profileWith(true));

    await user.click(screen.getByRole("link", { name: "前往個人設定" }));

    const info = await screen.findByRole("region", { name: "個人資料" });
    await within(info).findByRole("textbox", { name: /姓名/ });
    expect(within(info).getByRole("button", { name: "儲存" })).toBeInTheDocument();
    expect(within(info).getByRole("button", { name: "變更電子郵件" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "密碼設定" })).getByRole("button", {
        name: "修改密碼",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText(LOCKED_NOTICE)).not.toBeInTheDocument();
  });

  it("[01-04-S200] 編輯權限關掉時不顯示待驗證提示: no pending sentence and no resend under the Email", async () => {
    server.use(
      http.get(CURRENT_PROFILE_URL, () =>
        HttpResponse.json(
          profileBody({ ...SPEC_PROFILE, canEdit: false, pendingEmailChange: SPEC_PENDING_CHANGE }),
        ),
      ),
    );

    openAt(PROFILE_PATH);

    await screen.findByText(LOCKED_NOTICE);
    expect(screen.queryByText(/已寄送驗證信至/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /重新寄送驗證信/ })).not.toBeInTheDocument();
  });

  it("[01-04-S202] 鎖住時密碼設定只留標題: no field and no button, with or without a local password", async () => {
    server.use(profileWith(false, { ...LINKED_PROFILE, hasPassword: false }));

    openAt(PROFILE_PATH);

    await screen.findByText(LOCKED_NOTICE);
    const region = screen.getByRole("region", { name: "密碼設定" });
    expect(within(region).getByRole("heading", { level: 2, name: "密碼設定" })).toBeVisible();
    expect(controlsIn(region)).toEqual([]);
    expect(region.querySelector("input")).toBeNull();
  });

  it("[01-04-S203] 鎖住時不顯示三句提示: no mail line, no set-password line, no change hint, no no-unlink line", async () => {
    server.use(
      profileWith(false, {
        ...LINKED_PROFILE,
        hasPassword: false,
        emailChangeAvailable: false,
      }),
    );

    openAt(PROFILE_PATH);

    await screen.findByText(LOCKED_NOTICE);
    expect(screen.queryByText(/還沒有設定寄信服務/)).not.toBeInTheDocument();
    expect(
      screen.queryByText("設定密碼後即可同時使用 Email / Password 登入"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("設定密碼後才能更換 Google 帳號")).not.toBeInTheDocument();
    expect(screen.queryByText("目前不提供解除連結。")).not.toBeInTheDocument();
  });

  it.each([
    ["system administrator", SAMPLE_ADMIN],
    ["Seeder administrator", SEEDER_ADMIN],
  ])("[01-04-S206] 系統管理員與 Seeder 管理員的編輯權限也會被關掉: %s", async (_name, account) => {
    server.use(
      http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(account))),
      profileWith(false, LINKED_PROFILE),
    );

    openAt(PROFILE_PATH);

    expect(await screen.findByText(LOCKED_NOTICE)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "修改密碼" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "變更電子郵件" })).not.toBeInTheDocument();
  });

  it("讀到能不能編輯之前不畫可編輯的表單: only the skeleton until the profile answers, then the locked page", async () => {
    const answer = gate();
    server.use(
      http.get(CURRENT_PROFILE_URL, async () => {
        await answer.wait;
        return HttpResponse.json(profileBody({ ...SPEC_PROFILE, canEdit: false }));
      }),
    );
    let sawEditable = false;
    const observer = new MutationObserver(() => {
      if (document.querySelector("input[type='text'], input:not([type]), button[type='submit']")) {
        sawEditable = true;
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    openAt(PROFILE_PATH);

    const skeleton = await screen.findByTestId("profile-skeleton");
    expect(skeleton).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "儲存" })).not.toBeInTheDocument();
    answer.open();
    await screen.findByText(LOCKED_NOTICE);
    observer.disconnect();
    expect(sawEditable).toBe(false);
    await waitFor(() => {
      expect(screen.queryByTestId("profile-skeleton")).not.toBeInTheDocument();
    });
  });

  it("hides the Google section when the deployment has no Google sign-in, locked or not", async () => {
    server.use(
      profileWith(false),
      authOptionsHandler({ googleEnabled: false, selfRegistrationEnabled: true }),
    );

    openAt(PROFILE_PATH);

    await screen.findByText(LOCKED_NOTICE);
    expect(screen.queryByRole("region", { name: "連結 Google 帳號" })).not.toBeInTheDocument();
  });

  it("[01-04-S198] 前往 Google 時編輯權限被關掉: back on the locked page, not linked, with no sentence at all", async () => {
    server.use(
      http.post(GOOGLE_LINKS_URL, () => profileErrorResponse("PERMISSION_DENIED", 403)),
      profileWith(false),
    );

    openAt("/account/google/callback?code=c-9&state=link.r4nd0m");

    expect(await screen.findByText(LOCKED_NOTICE)).toBeInTheDocument();
    expect(currentPath()).toBe(PROFILE_PATH);
    const google = screen.getByRole("region", { name: "連結 Google 帳號" });
    expect(google).toHaveTextContent("尚未連結");
    expect(within(google).queryByRole("button")).not.toBeInTheDocument();
    expect(within(google).queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });
});

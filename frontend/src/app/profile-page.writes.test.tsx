/**
 * A write refused while the person stays on the profile page (spec account-profile 「停在個人設定頁時
 * 檢視被關掉，讀寫一律被擋並換成無權限畫面」, 「停在個人設定頁時編輯被關掉，送出被鎖區段後換成鎖住的
 * 樣子」; spec notification-preferences; profile-permission-narrowing task 6.2). The refusal only
 * reports: the page rechecks, keeps what it drew while it does, then swaps to the locked page, the
 * blocked screen or the retry banner. Every refused form drops its draft and shows no banner or
 * toast. MSW answers the endpoints; whether a cell is closed is the backend's business.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { server } from "@/test/msw-server";
import {
  CURRENT_PASSWORD_URL,
  CURRENT_PROFILE_URL,
  EMAIL_CHANGE_RESENDS_URL,
  EMAIL_CHANGES_URL,
  GOOGLE_LINK_AUTHORIZATIONS_URL,
  NOTIFICATION_PREFERENCES_URL,
  SPEC_PENDING_CHANGE,
  SPEC_PROFILE,
  preferencesBody,
  profileBody,
} from "@/test/profile-fixtures";

import {
  BLOCKED_TITLE,
  LOCKED_NOTICE,
  PROFILE_PATH,
  UNAVAILABLE,
  countingProfile,
  currentPath,
  denied,
  gate,
  openAt,
  profileWith,
} from "./profile-page.test-helper";

/** The page with its five sections drawn and editable. */
async function openEditable(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  openAt(PROFILE_PATH);
  await screen.findByRole("textbox", { name: /姓名/ });
  return user;
}

/** Answers the next write at `url` with 403 and counts how many reached it. */
function refuseWrite(method: "post" | "put" | "patch", url: string): { count: () => number } {
  let count = 0;
  const handler = http[method](url, () => {
    count += 1;
    return denied();
  });
  server.use(handler);
  return { count: () => count };
}

/** The tab and the toast slot show nothing of an error: no banner, no toast, no retry line. */
function expectNoErrorMessage(): void {
  expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
  expect(document.querySelector("[data-slot=toast]")).toBeNull();
}

/** Sets the profile read to answer 403 (the viewing cell closed) for every later read. */
function closeViewCell(): void {
  server.use(
    http.get(CURRENT_PROFILE_URL, () => denied()),
    http.get(NOTIFICATION_PREFERENCES_URL, () => denied()),
  );
}

describe("停在頁面時檢視被關掉後送出被擋", () => {
  it("[01-04-S195] 停在頁面時檢視權限被關掉後送出被擋: not saved, the blocked screen in the same tab, the page kept meanwhile", async () => {
    const user = await openEditable();
    await user.click(screen.getByRole("switch", { name: "標記員完成標記作業 — 站內通知" }));
    const put = refuseWrite("put", NOTIFICATION_PREFERENCES_URL);
    const recheck = gate();
    const profile = countingProfile(async () => {
      await recheck.wait;
      return denied();
    });
    server.use(
      profile.handler,
      http.get(NOTIFICATION_PREFERENCES_URL, () => denied()),
    );

    await user.click(screen.getByRole("button", { name: "儲存設定" }));

    await waitFor(() => {
      expect(profile.count()).toBe(1);
    });
    expect(put.count()).toBe(1);
    expect(screen.getByRole("region", { name: "通知設定" })).toBeInTheDocument();
    expect(screen.queryByTestId("profile-skeleton")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: BLOCKED_TITLE })).not.toBeInTheDocument();
    recheck.open();

    expect(await screen.findByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeVisible();
    expect(currentPath()).toBe(PROFILE_PATH);
    expect(screen.getByRole("tab", { name: "個人設定", selected: true })).toBeInTheDocument();
    expect(getWorkspaceTabsSnapshot().state.blockedIds).toHaveLength(1);
    expectNoErrorMessage();
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
  });

  it("[01-04-S196] 停在頁面時檢視權限被關掉側欄外觀切換照常: the sidebar switch still turns the site dark", async () => {
    const user = await openEditable();
    await user.click(screen.getByRole("switch", { name: "標記員完成標記作業 — 站內通知" }));
    refuseWrite("put", NOTIFICATION_PREFERENCES_URL);
    closeViewCell();
    await user.click(screen.getByRole("button", { name: "儲存設定" }));
    await screen.findByRole("heading", { level: 1, name: BLOCKED_TITLE });

    const [toggle] = screen.getAllByRole("button", { name: "切換為深色模式" });
    if (toggle === undefined) throw new Error("no theme switch");
    await user.click(toggle);

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
    });
  });

  it("兩格都關掉時停在頁面送出: the blocked screen, not the locked page, and the name is unchanged", async () => {
    const user = await openEditable();
    await user.clear(screen.getByRole("textbox", { name: /姓名/ }));
    await user.type(screen.getByRole("textbox", { name: /姓名/ }), "陳大明");
    const patch = refuseWrite("patch", CURRENT_PROFILE_URL);
    closeViewCell();

    await user.click(
      within(screen.getByRole("region", { name: "個人資料" })).getByRole("button", {
        name: "儲存",
      }),
    );

    expect(await screen.findByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeVisible();
    expect(patch.count()).toBe(1);
    expect(screen.queryByText(LOCKED_NOTICE)).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue("陳大明")).not.toBeInTheDocument();
  });

  it("鎖住之後檢視也被關掉，下一次儲存換成無權限畫面: the locked page stays until the recheck, no skeleton", async () => {
    server.use(profileWith(false));
    const user = userEvent.setup();
    openAt(PROFILE_PATH);
    await screen.findByText(LOCKED_NOTICE);
    await user.click(screen.getByRole("switch", { name: "標記員完成標記作業 — 站內通知" }));
    refuseWrite("put", NOTIFICATION_PREFERENCES_URL);
    const recheck = gate();
    const profile = countingProfile(async () => {
      await recheck.wait;
      return denied();
    });
    server.use(profile.handler);

    await user.click(screen.getByRole("button", { name: "儲存設定" }));

    await waitFor(() => {
      expect(profile.count()).toBe(1);
    });
    expect(screen.getByText(LOCKED_NOTICE)).toBeInTheDocument();
    expect(screen.queryByTestId("profile-skeleton")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: BLOCKED_TITLE })).not.toBeInTheDocument();
    recheck.open();

    expect(await screen.findByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeVisible();
    expect(screen.queryByText(LOCKED_NOTICE)).not.toBeInTheDocument();
  });
});

describe("停在頁面時編輯被關掉後送出被鎖區段", () => {
  it("編輯權限關掉時通知設定照常儲存: the saved toast while the page stays locked", async () => {
    server.use(profileWith(false));
    const user = userEvent.setup();
    openAt(PROFILE_PATH);
    await screen.findByText(LOCKED_NOTICE);
    await user.click(screen.getByRole("switch", { name: "標記員完成標記作業 — 站內通知" }));
    server.use(
      http.put(NOTIFICATION_PREFERENCES_URL, async ({ request }) => {
        const body: unknown = await request.json();
        return HttpResponse.json({ ...preferencesBody(), data: body });
      }),
    );

    await user.click(screen.getByRole("button", { name: "儲存設定" }));

    expect(await screen.findByText("通知設定已儲存")).toBeInTheDocument();
    expect(screen.getByText(LOCKED_NOTICE)).toBeInTheDocument();
  });

  it("[01-04-S197] 停在頁面時編輯權限被關掉後送出被鎖區段: kept while rechecking, then locked, draft gone, focus on the title", async () => {
    const user = await openEditable();
    const name = screen.getByRole("textbox", { name: /姓名/ });
    await user.clear(name);
    await user.type(name, "陳大明");
    const patch = refuseWrite("patch", CURRENT_PROFILE_URL);
    const recheck = gate();
    const profile = countingProfile(async () => {
      await recheck.wait;
      return HttpResponse.json(profileBody({ ...SPEC_PROFILE, canEdit: false }));
    });
    server.use(profile.handler);

    await user.click(
      within(screen.getByRole("region", { name: "個人資料" })).getByRole("button", {
        name: "儲存",
      }),
    );

    await waitFor(() => {
      expect(profile.count()).toBe(1);
    });
    expect(patch.count()).toBe(1);
    expect(screen.getByRole("region", { name: "個人資料" })).toBeInTheDocument();
    expect(screen.queryByTestId("profile-skeleton")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: BLOCKED_TITLE })).not.toBeInTheDocument();
    recheck.open();

    expect(await screen.findByText(LOCKED_NOTICE)).toBeInTheDocument();
    expect(screen.queryByDisplayValue("陳大明")).not.toBeInTheDocument();
    expect(screen.queryByText("陳大明")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "個人資料" })).getByRole("definition", {
        name: "姓名",
      }),
    ).toHaveTextContent("王小明");
    expectNoErrorMessage();
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1, name: "個人設定" })).toHaveFocus();
    });
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("停在換 Email 輸入狀態時編輯權限被關掉: back on the five sections, locked, no typed Email", async () => {
    const user = await openEditable();
    await user.click(screen.getByRole("button", { name: "變更電子郵件" }));
    await user.type(await screen.findByLabelText("新電子郵件"), "typed@example.com");
    await user.type(screen.getByLabelText("現有密碼", { selector: "input" }), "OldPass123");
    refuseWrite("post", EMAIL_CHANGES_URL);
    server.use(profileWith(false));

    await user.click(screen.getByRole("button", { name: "下一步" }));

    expect(await screen.findByText(LOCKED_NOTICE)).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(5);
    expect(screen.queryByLabelText("新電子郵件")).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue("typed@example.com")).not.toBeInTheDocument();
    expectNoErrorMessage();
  });

  it("停在頁面時兩格都被關掉後送出: the blocked screen replaces the page, not the locked page", async () => {
    const user = await openEditable();
    await user.type(screen.getByRole("textbox", { name: /聯絡方式/ }), "LINE: abc");
    refuseWrite("patch", CURRENT_PROFILE_URL);
    closeViewCell();

    await user.click(
      within(screen.getByRole("region", { name: "個人資料" })).getByRole("button", {
        name: "儲存",
      }),
    );

    expect(await screen.findByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeVisible();
    expect(screen.queryByText(LOCKED_NOTICE)).not.toBeInTheDocument();
  });

  it("鎖住之後通知設定照常可存: 200 and the saved toast while the page stays locked", async () => {
    const user = await openEditable();
    refuseWrite("patch", CURRENT_PROFILE_URL);
    server.use(profileWith(false));
    await user.click(
      within(screen.getByRole("region", { name: "個人資料" })).getByRole("button", {
        name: "儲存",
      }),
    );
    await screen.findByText(LOCKED_NOTICE);
    await user.click(screen.getByRole("switch", { name: "標記員完成標記作業 — 站內通知" }));
    server.use(
      http.put(NOTIFICATION_PREFERENCES_URL, async ({ request }) => {
        const body: unknown = await request.json();
        return HttpResponse.json({ ...preferencesBody(), data: body });
      }),
    );

    await user.click(screen.getByRole("button", { name: "儲存設定" }));

    expect(await screen.findByText("通知設定已儲存")).toBeInTheDocument();
    expect(screen.getByText(LOCKED_NOTICE)).toBeInTheDocument();
  });

  it("a refused password change drops the typed passwords and locks the page", async () => {
    const user = await openEditable();
    const section = screen.getByRole("region", { name: "密碼設定" });
    await user.type(
      within(section).getByLabelText("現有密碼", { selector: "input" }),
      "OldPass123",
    );
    await user.type(within(section).getByLabelText("新密碼", { selector: "input" }), "NewPass456");
    await user.type(
      within(section).getByLabelText("確認新密碼", { selector: "input" }),
      "NewPass456",
    );
    refuseWrite("put", CURRENT_PASSWORD_URL);
    server.use(profileWith(false));

    await user.click(within(section).getByRole("button", { name: "修改密碼" }));

    expect(await screen.findByText(LOCKED_NOTICE)).toBeInTheDocument();
    expect(document.querySelector("input[type='password']")).toBeNull();
    expectNoErrorMessage();
  });

  it("a refused Google link start folds the confirmation away and locks the page", async () => {
    const user = await openEditable();
    const section = screen.getByRole("region", { name: "連結 Google 帳號" });
    await user.click(within(section).getByRole("button", { name: "連結 Google 帳號" }));
    await user.type(
      within(section).getByLabelText("現有密碼", { selector: "input" }),
      "OldPass123",
    );
    refuseWrite("post", GOOGLE_LINK_AUTHORIZATIONS_URL);
    server.use(profileWith(false));

    await user.click(within(section).getByRole("button", { name: "確認並前往 Google" }));

    expect(await screen.findByText(LOCKED_NOTICE)).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "連結 Google 帳號" })).queryByRole("alert"),
    ).not.toBeInTheDocument();
    expectNoErrorMessage();
  });

  it("a refused resend of the verification mail locks the page without a sentence", async () => {
    const pending = { ...SPEC_PENDING_CHANGE, resendAvailableInSeconds: 0 };
    const profile = countingProfile((n) =>
      HttpResponse.json(
        profileBody({ ...SPEC_PROFILE, canEdit: n === 1, pendingEmailChange: pending }),
      ),
    );
    server.use(profile.handler);
    refuseWrite("post", EMAIL_CHANGE_RESENDS_URL);
    const user = userEvent.setup();
    openAt(PROFILE_PATH);

    await user.click(await screen.findByRole("button", { name: "重新寄送驗證信" }));

    expect(await screen.findByText(LOCKED_NOTICE)).toBeInTheDocument();
    expectNoErrorMessage();
    expect(screen.queryByText(/已寄送驗證信至/)).not.toBeInTheDocument();
  });
});

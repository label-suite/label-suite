/**
 * A profile page tab that is already open while 「檢視個人設定頁」 is closed (spec account-profile
 * 「已開著的個人設定頁籤在檢視被關掉後換成無權限畫面」, 「個人設定的無權限畫面不會自己變回去」,
 * 「停在個人設定頁時檢視被關掉，讀寫一律被擋並換成無權限畫面」,
 * 「個人設定頁只在進入、切回與被擋下後的重查時讀取」; profile-permission-narrowing task 5.1).
 * The page keeps the tab, draws the shared blocked screen and never turns it into the
 * 「平台暫時沒有回應」 banner; the recheck runs once. MSW answers the endpoints and only
 * drives screen states, never the authorisation itself.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { i18n } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import {
  CURRENT_PROFILE_URL,
  NOTIFICATION_PREFERENCES_URL,
  SPEC_PROFILE,
  preferencesBody,
  preferencesHandler,
  profileBody,
  profileErrorResponse,
} from "@/test/profile-fixtures";
import {
  CURRENT_SESSION_URL,
  SAMPLE_ADMIN,
  SPEC_MEMBER,
  sessionBody,
} from "@/test/session-fixtures";

import {
  BLOCKED_DESCRIPTION,
  BLOCKED_TITLE,
  DASHBOARD_PATH,
  LOCKED_NOTICE,
  PROFILE_PATH,
  UNAVAILABLE,
  VIEW_NOTICE,
  countingPreferences,
  countingProfile,
  countingSession,
  currentPath,
  denied,
  gate,
  openAt,
  pageHeading,
  profileWith,
  viewClosed,
} from "./profile-page.test-helper";

/** The tab names currently on the tab bar. */
function tabNames(): string[] {
  const list = screen.getByRole("tablist", { name: "工作頁籤" });
  return within(list)
    .getAllByRole("tab")
    .map((tab) => tab.textContent);
}

/** Opens the profile, leaves for the dashboard and closes the view cell behind it. */
async function openThenLeaveWithViewClosed(user: ReturnType<typeof userEvent.setup>) {
  openAt(PROFILE_PATH);
  await screen.findByRole("region", { name: "個人資料" });
  await user.click(screen.getByRole("link", { name: "儀表板" }));
  await pageHeading("儀表板");
  viewClosed();
}

/** The blocked screen's title, once it is drawn. */
async function blockedTitle(name = BLOCKED_TITLE): Promise<HTMLElement> {
  return screen.findByRole("heading", { level: 1, name });
}

describe("切回已開著的頁籤時顯示無權限畫面", () => {
  it("[01-04-S177] 切回已開著的頁籤時顯示無權限畫面: only the blocked screen, the tab stays", async () => {
    const user = userEvent.setup();
    await openThenLeaveWithViewClosed(user);

    await user.click(screen.getByRole("tab", { name: "個人設定" }));

    const title = await blockedTitle();
    expect(currentPath()).toBe(PROFILE_PATH);
    expect(screen.getByRole("tab", { name: "個人設定", selected: true })).toBeInTheDocument();
    const section = title.closest("section");
    expect(section).not.toBeNull();
    expect(screen.getByText(BLOCKED_DESCRIPTION)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "回儀表板" })).toHaveAttribute("href", DASHBOARD_PATH);
    expect(screen.queryByRole("heading", { level: 1, name: "個人設定" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "個人資料" })).not.toBeInTheDocument();
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue(SPEC_PROFILE.name)).not.toBeInTheDocument();
  });

  it("[01-04-S194] 已開著頁籤時點側欄切到無權限畫面: the same tab, no redirect and no notice", async () => {
    const user = userEvent.setup();
    await openThenLeaveWithViewClosed(user);
    const before = tabNames();

    await user.click(screen.getByRole("link", { name: "前往個人設定" }));

    await blockedTitle();
    expect(tabNames()).toEqual(before);
    expect(currentPath()).toBe(PROFILE_PATH);
    expect(screen.queryByText(VIEW_NOTICE)).not.toBeInTheDocument();
  });

  it("[01-04-S178] 個人設定的無權限畫面回儀表板: the link leads to the dashboard", async () => {
    const user = userEvent.setup();
    await openThenLeaveWithViewClosed(user);
    await user.click(screen.getByRole("tab", { name: "個人設定" }));
    await blockedTitle();

    await user.click(screen.getByRole("link", { name: "回儀表板" }));

    await pageHeading("儀表板");
    expect(currentPath()).toBe(DASHBOARD_PATH);
  });

  it("[01-04-S179] 英文介面的個人設定無權限畫面: the English title, description and link", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    openAt(PROFILE_PATH);
    await screen.findByRole("region", { name: "Profile" });
    await user.click(screen.getByRole("link", { name: "Dashboard" }));
    await pageHeading("Dashboard");
    viewClosed();

    await user.click(screen.getByRole("tab", { name: "Profile" }));

    await blockedTitle("Can't open profile settings");
    expect(
      screen.getByText(
        "Your current permissions don't allow access to this page. Contact your platform operator to check the permission settings.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Dashboard" })).toBeInTheDocument();
  });

  it("無權限不顯示成平台暫時沒有回應: no banner, no retry and no profile data", async () => {
    const user = userEvent.setup();
    await openThenLeaveWithViewClosed(user);

    await user.click(screen.getByRole("tab", { name: "個人設定" }));

    await blockedTitle();
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
    expect(screen.queryByText(SPEC_PROFILE.maskedEmail)).not.toBeInTheDocument();
  });

  it("keeps the previous content while the recheck runs and then drops it", async () => {
    const user = userEvent.setup();
    openAt(PROFILE_PATH);
    await screen.findByRole("region", { name: "個人資料" });
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await pageHeading("儀表板");
    const recheck = gate();
    const profile = countingProfile(async (n) => {
      if (n > 1) await recheck.wait;
      return denied();
    });
    server.use(
      profile.handler,
      http.get(NOTIFICATION_PREFERENCES_URL, () => denied()),
    );

    await user.click(screen.getByRole("tab", { name: "個人設定" }));

    await waitFor(() => {
      expect(profile.count()).toBe(2);
    });
    expect(screen.getByRole("region", { name: "個人資料" })).toBeInTheDocument();
    expect(screen.queryByTestId("profile-skeleton")).not.toBeInTheDocument();
    recheck.open();
    await blockedTitle();
    expect(screen.queryByRole("region", { name: "個人資料" })).not.toBeInTheDocument();
  });
});

describe("還沒讀完就切走再切回", () => {
  it("stays on the blocked screen: a tab left before its first result is no longer just opened", async () => {
    const user = userEvent.setup();
    const reading = gate();
    server.use(
      http.get(CURRENT_PROFILE_URL, async () => {
        await reading.wait;
        return denied();
      }),
    );
    openAt(DASHBOARD_PATH);
    await pageHeading("儀表板");
    await user.click(screen.getByRole("link", { name: "前往個人設定" }));
    expect(await screen.findByTestId("profile-skeleton")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "儀表板" }));
    await pageHeading("儀表板");
    viewClosed();
    reading.open();

    await user.click(screen.getByRole("tab", { name: "個人設定" }));

    await blockedTitle();
    expect(currentPath()).toBe(PROFILE_PATH);
    expect(tabNames()).toEqual(["儀表板", "個人設定"]);
    expect(screen.queryByText(VIEW_NOTICE)).not.toBeInTheDocument();
  });
});

describe("個人設定的無權限畫面不會自己變回去", () => {
  it("[01-04-S191] 檢視權限恢復後無權限畫面不自動變回去: focus returns and nothing is read", async () => {
    const user = userEvent.setup();
    await openThenLeaveWithViewClosed(user);
    await user.click(screen.getByRole("tab", { name: "個人設定" }));
    await blockedTitle();
    const profile = countingProfile(() => HttpResponse.json(profileBody(SPEC_PROFILE)));
    const preferences = countingPreferences(() => HttpResponse.json(preferencesBody()));
    server.use(profile.handler, preferences.handler);

    act(() => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.getByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeInTheDocument();
    expect(profile.count()).toBe(0);
    expect(preferences.count()).toBe(0);
  });

  it("[01-04-S192] 檢視權限恢復後切回頁籤照常顯示: the blocked screen until the read answers, no skeleton", async () => {
    const user = userEvent.setup();
    await openThenLeaveWithViewClosed(user);
    await user.click(screen.getByRole("tab", { name: "個人設定" }));
    await blockedTitle();
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await pageHeading("儀表板");
    const reread = gate();
    const profile = countingProfile(async () => {
      await reread.wait;
      return HttpResponse.json(profileBody(SPEC_PROFILE));
    });
    server.use(profile.handler);

    await user.click(screen.getByRole("tab", { name: "個人設定" }));

    await waitFor(() => {
      expect(profile.count()).toBe(1);
    });
    expect(screen.getByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeInTheDocument();
    expect(screen.queryByTestId("profile-skeleton")).not.toBeInTheDocument();
    expect(getWorkspaceTabsSnapshot().state.blockedIds).toHaveLength(1);
    reread.open();

    expect(await screen.findByRole("region", { name: "個人資料" })).toBeInTheDocument();
    await pageHeading();
    expect(getWorkspaceTabsSnapshot().state.blockedIds).toEqual([]);
    expect(screen.queryByRole("heading", { name: BLOCKED_TITLE })).not.toBeInTheDocument();
  });

  it("檢視權限仍關著時切回仍先顯示無權限畫面: blocked from the first frame, two profile reads", async () => {
    const user = userEvent.setup();
    await openThenLeaveWithViewClosed(user);
    await user.click(screen.getByRole("tab", { name: "個人設定" }));
    await blockedTitle();
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await pageHeading("儀表板");
    const reread = gate();
    const profile = countingProfile(async () => {
      await reread.wait;
      return denied();
    });
    server.use(profile.handler);

    await user.click(screen.getByRole("tab", { name: "個人設定" }));

    expect(screen.getByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeInTheDocument();
    expect(screen.queryByTestId("profile-skeleton")).not.toBeInTheDocument();
    reread.open();
    await waitFor(() => {
      expect(profile.count()).toBe(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeInTheDocument();
    expect(profile.count()).toBe(2);
    expect(screen.queryByTestId("profile-skeleton")).not.toBeInTheDocument();
  });

  it("切回時重新讀取沒有回應換成可重試的說明: 503 swaps to the banner and a retry reads only the profile", async () => {
    const user = userEvent.setup();
    await openThenLeaveWithViewClosed(user);
    await user.click(screen.getByRole("tab", { name: "個人設定" }));
    await blockedTitle();
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await pageHeading("儀表板");
    server.use(preferencesHandler());
    const session = countingSession();
    const reread = gate();
    const profile = countingProfile(async (n) => {
      if (n === 1) {
        await reread.wait;
        return profileErrorResponse("INTERNAL_ERROR", 503);
      }
      return HttpResponse.json(profileBody(SPEC_PROFILE));
    });
    server.use(session.handler, profile.handler);

    await user.click(screen.getByRole("tab", { name: "個人設定" }));

    expect(screen.getByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeInTheDocument();
    reread.open();
    expect(await screen.findByText(UNAVAILABLE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重試" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: BLOCKED_TITLE })).not.toBeInTheDocument();
    expect(getWorkspaceTabsSnapshot().state.blockedIds).toEqual([]);
    const sessionsBefore = session.count();

    await user.click(screen.getByRole("button", { name: "重試" }));

    await screen.findByRole("region", { name: "個人資料" });
    expect(profile.count()).toBe(2);
    expect(session.count()).toBe(sessionsBefore);
  });

  it("切回時重查的讀取連線失敗: the banner, then a retry goes through the recheck again", async () => {
    const user = userEvent.setup();
    await openThenLeaveWithViewClosed(user);
    await user.click(screen.getByRole("tab", { name: "個人設定" }));
    await blockedTitle();
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await pageHeading("儀表板");
    const session = countingSession();
    const profile = countingProfile((n) => {
      if (n === 1) return denied();
      if (n === 2) return HttpResponse.error();
      return denied();
    });
    server.use(session.handler, profile.handler);

    await user.click(screen.getByRole("tab", { name: "個人設定" }));

    expect(await screen.findByText(UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: BLOCKED_TITLE })).not.toBeInTheDocument();
    expect(getWorkspaceTabsSnapshot().state.blockedIds).toEqual([]);
    const sessionsBefore = session.count();
    const profilesBefore = profile.count();

    await user.click(screen.getByRole("button", { name: "重試" }));

    await blockedTitle();
    expect(session.count()).toBe(sessionsBefore + 1);
    expect(profile.count()).toBe(profilesBefore + 1);
  });

  it("shows the skeleton first after a blocked tab failed to reload", async () => {
    const user = userEvent.setup();
    await openThenLeaveWithViewClosed(user);
    await user.click(screen.getByRole("tab", { name: "個人設定" }));
    await blockedTitle();
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await pageHeading("儀表板");
    server.use(http.get(CURRENT_PROFILE_URL, () => profileErrorResponse("INTERNAL_ERROR", 503)));
    await user.click(screen.getByRole("tab", { name: "個人設定" }));
    await screen.findByText(UNAVAILABLE);
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await pageHeading("儀表板");
    const hold = gate();
    server.use(
      http.get(CURRENT_PROFILE_URL, async () => {
        await hold.wait;
        return HttpResponse.json(profileBody(SPEC_PROFILE));
      }),
    );

    await user.click(screen.getByRole("tab", { name: "個人設定" }));

    expect(await screen.findByTestId("profile-skeleton")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: BLOCKED_TITLE })).not.toBeInTheDocument();
    hold.open();
    await screen.findByRole("region", { name: "個人資料" });
  });
});

/** Lets a focus change, a reconnect or a late answer have its effect, if it had any. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 60));
}

describe("個人設定頁只在進入、切回與被擋下後的重查時讀取", () => {
  it("可編輯時視窗回焦不重讀: nothing is read and the edited name stays", async () => {
    const user = userEvent.setup();
    openAt(PROFILE_PATH);
    const region = await screen.findByRole("region", { name: "個人資料" });
    const name = within(region).getByRole("textbox", { name: /姓名/ });
    await user.clear(name);
    await user.type(name, "改了還沒存");
    const profile = countingProfile(() => HttpResponse.json(profileBody(SPEC_PROFILE)));
    const preferences = countingPreferences(() => HttpResponse.json(preferencesBody()));
    server.use(profile.handler, preferences.handler);

    act(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await settle();

    expect(profile.count()).toBe(0);
    expect(preferences.count()).toBe(0);
    expect(screen.getByRole("textbox", { name: /姓名/ })).toHaveValue("改了還沒存");
  });

  it("canEdit 為 false 的讀取回來後視窗回焦不重讀: nothing is read", async () => {
    server.use(profileWith(false));
    openAt(PROFILE_PATH);
    await pageHeading();
    await screen.findByRole("region", { name: "通知設定" });
    const profile = countingProfile(() => HttpResponse.json(profileBody(SPEC_PROFILE)));
    const preferences = countingPreferences(() => HttpResponse.json(preferencesBody()));
    server.use(profile.handler, preferences.handler);

    act(() => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await settle();

    expect(profile.count()).toBe(0);
    expect(preferences.count()).toBe(0);
    expect(screen.getByText(LOCKED_NOTICE)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("恢復連線時不重讀: offline then online sends no read", async () => {
    openAt(PROFILE_PATH);
    await screen.findByRole("region", { name: "個人資料" });
    const profile = countingProfile(() => HttpResponse.json(profileBody(SPEC_PROFILE)));
    const preferences = countingPreferences(() => HttpResponse.json(preferencesBody()));
    server.use(profile.handler, preferences.handler);

    act(() => {
      window.dispatchEvent(new Event("offline"));
      window.dispatchEvent(new Event("online"));
    });
    await settle();

    expect(profile.count()).toBe(0);
    expect(preferences.count()).toBe(0);
    expect(screen.getByRole("region", { name: "個人資料" })).toBeInTheDocument();
  });

  it("重查時平台沒有回應可以重試: the banner, then a retry rechecks and ends on the blocked screen", async () => {
    const user = userEvent.setup();
    await openThenLeaveWithViewClosed(user);
    const session = countingSession();
    const profile = countingProfile((n) => (n === 2 ? HttpResponse.error() : denied()));
    server.use(session.handler, profile.handler);

    await user.click(screen.getByRole("tab", { name: "個人設定" }));

    expect(await screen.findByText(UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: BLOCKED_TITLE })).not.toBeInTheDocument();
    const sessionsBefore = session.count();
    const profilesBefore = profile.count();

    await user.click(screen.getByRole("button", { name: "重試" }));

    await blockedTitle();
    expect(session.count()).toBe(sessionsBefore + 1);
    expect(profile.count()).toBe(profilesBefore + 1);
  });

  it("一般讀取失敗的重試只重新讀取: no extra session read", async () => {
    const user = userEvent.setup();
    const session = countingSession();
    const profile = countingProfile((n) =>
      n === 1 ? profileErrorResponse("INTERNAL_ERROR", 503) : HttpResponse.json(profileBody()),
    );
    server.use(session.handler, profile.handler);
    openAt(PROFILE_PATH);
    expect(await screen.findByText(UNAVAILABLE)).toBeInTheDocument();
    const sessionsBefore = session.count();

    await user.click(screen.getByRole("button", { name: "重試" }));

    await screen.findByRole("region", { name: "個人資料" });
    expect(profile.count()).toBe(2);
    expect(session.count()).toBe(sessionsBefore);
  });

  it("換帳號之前開始的重查晚回來時不影響新帳號: the old account's late 403 leaves the new account's page alone", async () => {
    let sessionUser = SPEC_MEMBER;
    const late = gate();
    let oldReads = 0;
    server.use(
      http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(sessionUser))),
      http.get(CURRENT_PROFILE_URL, async ({ request }) => {
        if (request.headers.get("X-Expected-Account-Id") !== SPEC_MEMBER.id) {
          return HttpResponse.json(profileBody({ ...SPEC_PROFILE, name: "新帳號的姓名" }));
        }
        oldReads += 1;
        if (oldReads === 1) {
          // The browser was signed in to another account elsewhere: the old account's read is refused.
          sessionUser = SAMPLE_ADMIN;
          return denied();
        }
        await late.wait;
        return denied();
      }),
    );
    openAt(PROFILE_PATH);

    expect(
      await screen.findByDisplayValue("新帳號的姓名", undefined, { timeout: 4000 }),
    ).toBeInTheDocument();
    late.open();
    await settle();

    expect(screen.getByDisplayValue("新帳號的姓名")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: BLOCKED_TITLE })).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue(SPEC_PROFILE.name)).not.toBeInTheDocument();
  });
});

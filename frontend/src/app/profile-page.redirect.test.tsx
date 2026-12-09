/**
 * A profile page tab that is newly opened while 「檢視個人設定頁」 is closed
 * (spec account-profile 「檢視個人設定頁被關掉時從側欄或網址進入被帶回儀表板」;
 * spec workspace-tabs 「頁面進不去時只移除這次到達才新開的頁籤」, 「重開剛關閉的頁籤進不去時也
 * 被移除」; spec app-shell-sidebar; profile-permission-narrowing task 5.1). The page waits for the
 * read and the one recheck, shows only the skeleton meanwhile, then replaces the location with
 * the dashboard and takes its own tab off the tab bar. MSW answers the endpoints; whether the
 * cell is really closed is the backend integration tests' business.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { i18n } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { CURRENT_SESSION_URL, SAMPLE_ADMIN, sessionBody } from "@/test/session-fixtures";
import type { SessionUserData } from "@/api/generated/label-suite.schemas";

import {
  DASHBOARD_PATH,
  LOCKED_NOTICE,
  PROFILE_PATH,
  VIEW_NOTICE,
  countingProfile,
  countingSession,
  currentPath,
  denied,
  gate,
  openAt,
  pageHeading,
  profileWith,
  viewClosed,
  watchProfileContent,
} from "./profile-page.test-helper";

const SEEDER_ADMIN: SessionUserData = {
  avatarUrl: null,
  id: "7c3a4e5f-6d7b-4c8a-9e0f-1a2b3c4d5e6f",
  name: "Seeder Admin",
  email: "seeder@example.com",
  role: "super_admin",
};

/** Opens the profile once, closes its tab and leaves the read cached (the S174 Given). */
async function openCloseAndKeepCache(user: ReturnType<typeof userEvent.setup>) {
  const opened = openAt(PROFILE_PATH);
  await screen.findByRole("region", { name: "個人資料" });
  await user.click(screen.getByRole("button", { name: "關閉 個人設定" }));
  await waitFor(() => {
    expect(screen.queryByRole("tab", { name: "個人設定" })).not.toBeInTheDocument();
  });
  return opened;
}

describe("檢視權限關掉時從側欄進入被帶回儀表板", () => {
  it("[01-04-S174] 檢視權限關掉時從側欄進入被帶回儀表板: skeleton only until both reads are back, then the dashboard with the notice", async () => {
    const user = userEvent.setup();
    await openCloseAndKeepCache(user);
    const first = gate();
    const second = gate();
    const profile = countingProfile(async (n) => {
      await (n === 1 ? first : second).wait;
      return denied();
    });
    server.use(profile.handler);
    const watch = watchProfileContent();

    await user.click(screen.getByRole("link", { name: "前往個人設定" }));

    await waitFor(() => {
      expect(profile.count()).toBe(1);
    });
    expect(screen.getByTestId("profile-skeleton")).toBeInTheDocument();
    expect(currentPath()).toBe(PROFILE_PATH);
    expect(watch.seen()).toBe(false);
    await act(async () => {
      first.open();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(profile.count()).toBe(2);
    });
    expect(currentPath()).toBe(PROFILE_PATH);
    expect(screen.getByTestId("profile-skeleton")).toBeInTheDocument();
    expect(watch.seen()).toBe(false);
    second.open();

    expect(await screen.findByText(VIEW_NOTICE)).toBeInTheDocument();
    expect(currentPath()).toBe(DASHBOARD_PATH);
    expect(watch.seen()).toBe(false);
    watch.stop();
    expect(screen.queryByRole("tab", { name: "個人設定" })).not.toBeInTheDocument();
  });

  it("[01-04-S180] 英文介面的無權限檢視個人設定: the English notice under the dashboard header", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    openAt(DASHBOARD_PATH);
    await pageHeading("Dashboard");
    viewClosed();

    await user.click(screen.getByRole("link", { name: "Profile" }));

    expect(await screen.findByText("No permission to view profile settings")).toBeInTheDocument();
    expect(currentPath()).toBe(DASHBOARD_PATH);
  });

  it("[01-04-S181] 檢視權限關掉時側欄照常顯示個人設定: the sidebar link stays and the theme switch works", async () => {
    const user = userEvent.setup();
    viewClosed();
    openAt(DASHBOARD_PATH);
    await pageHeading("儀表板");

    expect(screen.getByRole("link", { name: "前往個人設定" })).toBeInTheDocument();
    const [toggle] = screen.getAllByRole("button", { name: "切換為深色模式" });
    if (toggle === undefined) throw new Error("no theme switch");
    await user.click(toggle);

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
    });
  });

  it("[01-04-S187] 兩格都關掉時進不了這一頁: the dashboard with the notice, never the locked page", async () => {
    const user = userEvent.setup();
    openAt(DASHBOARD_PATH);
    await pageHeading("儀表板");
    viewClosed();

    await user.click(screen.getByRole("link", { name: "前往個人設定" }));

    expect(await screen.findByText(VIEW_NOTICE)).toBeInTheDocument();
    expect(currentPath()).toBe(DASHBOARD_PATH);
    expect(screen.queryByText(LOCKED_NOTICE)).not.toBeInTheDocument();
  });

  it.each([
    ["system administrator", SAMPLE_ADMIN],
    ["Seeder administrator", SEEDER_ADMIN],
  ])("[01-04-S188] 系統管理員與 Seeder 管理員的檢視權限也會被關掉: %s", async (_name, account) => {
    const user = userEvent.setup();
    server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(account))));
    openAt(DASHBOARD_PATH);
    await pageHeading("儀表板");
    viewClosed();

    await user.click(screen.getByRole("link", { name: "前往個人設定" }));

    expect(await screen.findByText(VIEW_NOTICE)).toBeInTheDocument();
    expect(currentPath()).toBe(DASHBOARD_PATH);
  });
});

describe("檢視權限關掉時直接開網址被帶回儀表板", () => {
  it("[01-04-S175] 直接開網址被帶回儀表板: waits for the read and the recheck, replacing the history entry", async () => {
    const first = gate();
    const second = gate();
    const profile = countingProfile(async (n) => {
      await (n === 1 ? first : second).wait;
      return denied();
    });
    server.use(profile.handler);
    const watch = watchProfileContent();

    openAt(PROFILE_PATH);

    await screen.findByTestId("profile-skeleton");
    await waitFor(() => {
      expect(profile.count()).toBe(1);
    });
    expect(currentPath()).toBe(PROFILE_PATH);
    first.open();
    await waitFor(() => {
      expect(profile.count()).toBe(2);
    });
    expect(currentPath()).toBe(PROFILE_PATH);
    expect(screen.getByTestId("profile-skeleton")).toBeInTheDocument();
    second.open();

    expect(await screen.findByText(VIEW_NOTICE)).toBeInTheDocument();
    expect(currentPath()).toBe(DASHBOARD_PATH);
    expect(watch.seen()).toBe(false);
    watch.stop();
  });

  it("新開頁籤被擋時，重查期間顯示骨架，結果是無權限才帶回儀表板: the recheck read is held back", async () => {
    const recheck = gate();
    const profile = countingProfile(async (n) => {
      if (n > 1) await recheck.wait;
      return denied();
    });
    server.use(profile.handler);

    openAt(PROFILE_PATH);

    await waitFor(() => {
      expect(profile.count()).toBe(2);
    });
    expect(screen.getByTestId("profile-skeleton")).toBeInTheDocument();
    expect(currentPath()).toBe(PROFILE_PATH);
    expect(screen.queryByRole("heading", { name: "無法開啟個人設定" })).not.toBeInTheDocument();
    recheck.open();
    await screen.findByText(VIEW_NOTICE);
    expect(currentPath()).toBe(DASHBOARD_PATH);
  });

  it("rechecks the session once and sends the profile twice before leaving", async () => {
    const session = countingSession();
    const profile = countingProfile(() => denied());
    server.use(session.handler, profile.handler);

    openAt(PROFILE_PATH);

    await screen.findByText(VIEW_NOTICE);
    expect(profile.count()).toBe(2);
    expect(session.count()).toBeGreaterThanOrEqual(2);
  });
});

describe("重開剛關閉的頁籤進不去時也被移除", () => {
  it("重開剛關閉的頁籤進不去時也被移除: skeleton only, back on the dashboard, a second reopen brings nothing", async () => {
    const user = userEvent.setup();
    openAt(PROFILE_PATH);
    await screen.findByRole("region", { name: "個人資料" });
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await pageHeading("儀表板");
    await user.click(screen.getByRole("button", { name: "關閉 個人設定" }));
    await waitFor(() => {
      expect(screen.queryByRole("tab", { name: "個人設定" })).not.toBeInTheDocument();
    });
    const first = gate();
    const second = gate();
    const profile = countingProfile(async (n) => {
      await (n === 1 ? first : second).wait;
      return denied();
    });
    server.use(profile.handler);
    const watch = watchProfileContent();

    await user.keyboard("{Alt>}{Shift>}t{/Shift}{/Alt}");

    await waitFor(() => {
      expect(profile.count()).toBe(1);
    });
    expect(screen.getByTestId("profile-skeleton")).toBeInTheDocument();
    first.open();
    await waitFor(() => {
      expect(profile.count()).toBe(2);
    });
    expect(watch.seen()).toBe(false);
    second.open();
    expect(await screen.findByText(VIEW_NOTICE)).toBeInTheDocument();
    expect(currentPath()).toBe(DASHBOARD_PATH);
    expect(watch.seen()).toBe(false);
    watch.stop();

    await user.keyboard("{Alt>}{Shift>}t{/Shift}{/Alt}");
    await pageHeading("儀表板");
    expect(screen.queryByRole("tab", { name: "個人設定" })).not.toBeInTheDocument();
    expect(profile.count()).toBe(2);
  });
});

describe("頁籤記號", () => {
  it("keeps the tab fresh while the recheck is open and removes it with no closed-list entry", async () => {
    const recheck = gate();
    const profile = countingProfile(async (n) => {
      if (n > 1) await recheck.wait;
      return denied();
    });
    server.use(profile.handler);
    openAt(PROFILE_PATH);
    await waitFor(() => {
      expect(profile.count()).toBe(2);
    });
    const { state } = getWorkspaceTabsSnapshot();
    expect(state.freshIds).toHaveLength(1);
    const profileTabId = state.activeId;

    recheck.open();
    await screen.findByText(VIEW_NOTICE);

    const after = getWorkspaceTabsSnapshot().state;
    expect(after.freshIds).not.toContain(profileTabId);
    expect(after.tabs.map((tab) => tab.id)).not.toContain(profileTabId);
    expect(after.recentlyClosed).toEqual([]);
    expect(
      within(screen.getByRole("tablist", { name: "工作頁籤" })).getAllByRole("tab"),
    ).toHaveLength(1);
  });

  it("shows the profile when the read succeeds and the tab is no longer fresh afterwards", async () => {
    server.use(profileWith(true));

    openAt(PROFILE_PATH);

    await screen.findByRole("region", { name: "個人資料" });
    await waitFor(() => {
      expect(getWorkspaceTabsSnapshot().state.freshIds).toEqual([]);
    });
  });
});

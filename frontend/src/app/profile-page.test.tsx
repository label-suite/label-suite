/**
 * The profile settings page as the user meets it (spec account-profile
 * 「個人設定頁依序顯示區塊」「未登入的人開個人設定頁被帶到登入頁」「資料載入中顯示
 * 五個區塊的骨架」「個人設定頁接上工作頁籤且不回報未儲存」; spec frontend-routing
 * 「個人設定頁的瀏覽器標題」; profile-settings task 9.1). The real router, the
 * guards and the signed-in shell are rendered, so the test lives in src/app/
 * (the only layer that may import the router); MSW answers the endpoints and
 * only drives the screen states, never the authorisation itself.
 */
import type { QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getGetAuthOptionsQueryKey,
  getGetCurrentProfileQueryKey,
  getGetCurrentSessionQueryKey,
} from "@/api/generated/label-suite";
import type { SessionUserData } from "@/api/generated/label-suite.schemas";
import { clearWorkspaceTabs, dismissToast } from "@/features/app-shell";
import { LANGUAGE_STORAGE_KEY, initI18n } from "@/lib/i18n";
import { isRecord } from "@/lib/type-guards";
import { server } from "@/test/msw-server";
import {
  CURRENT_PASSWORD_URL,
  CURRENT_PROFILE_URL,
  EMAIL_CHANGES_URL,
  NOTIFICATION_PREFERENCES_URL,
  SPEC_PROFILE,
  pendingChangeBody,
  profileWithPending,
  preferencesBody,
  preferencesHandler,
  profileBody,
  profileErrorBody,
  profileErrorResponse,
  profileHandler,
} from "@/test/profile-fixtures";
import {
  AUTH_OPTIONS_URL,
  CURRENT_SESSION_URL,
  SAMPLE_ADMIN,
  SESSION_REFRESH_URL,
  SPEC_MEMBER,
  accountErrorResponse,
  authOptionsHandler,
  sessionBody,
  sessionCreatedResponse,
  signedInHandler,
  signedOutHandlers,
} from "@/test/session-fixtures";

import { App } from "./app";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";

const PROFILE_PATH = "/account/profile";
const SECTION_TITLES = ["個人資料", "偏好設定", "密碼設定", "通知設定", "連結 Google 帳號"];
const UNAVAILABLE = "平台暫時沒有回應，請稍後再試。";

/** A Seeder administrator: the same system role as any administrator. */
const SEEDER_ADMIN: SessionUserData = {
  avatarUrl: null,
  id: "7c3a4e5f-6d7b-4c8a-9e0f-1a2b3c4d5e6f",
  name: "Seeder Admin",
  email: "seeder@example.com",
  role: "super_admin",
};

let router: AppRouter | undefined;
/** Unmounts the page the last openAt rendered. */
let unmountPage: () => void = () => undefined;

describe("private avatar account ownership", () => {
  it("binds the profile read and its cache to the signed-in account", async () => {
    let owner: string | null = null;
    server.use(
      http.get(CURRENT_PROFILE_URL, ({ request }) => {
        owner = request.headers.get("X-Expected-Account-Id");
        return HttpResponse.json(profileBody());
      }),
    );
    const client = createQueryClient();
    openAt(PROFILE_PATH, client);
    await screen.findByDisplayValue(SPEC_PROFILE.name);
    expect(owner).toBe(SPEC_MEMBER.id);
    expect(client.getQueryData([...getGetCurrentProfileQueryKey(), SPEC_MEMBER.id])).toMatchObject({
      data: SPEC_PROFILE,
    });
    expect(client.getQueryData(getGetCurrentProfileQueryKey())).toBeUndefined();
  });

  it("shares one download but releases only the profile's URL when leaving the page", async () => {
    const avatarUrl = "/api/v1/current-profile-avatar?v=" + "a".repeat(64);
    let reads = 0;
    server.use(
      signedInHandler({ ...SPEC_MEMBER, avatarUrl }),
      profileHandler({ ...SPEC_PROFILE, avatarUrl }),
      http.get(CURRENT_PROFILE_URL + "-avatar", () => {
        reads++;
        return new HttpResponse(Uint8Array.of(1), { headers: { "Content-Type": "image/png" } });
      }),
    );
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    try {
      const opened = openAt(PROFILE_PATH);
      const profile = await screen.findByTestId("avatar-preview");
      const sidebar = screen.getByRole("link", { name: "前往個人設定" });
      await waitFor(() => {
        expect(profile.querySelector("img")?.src).toMatch(/^blob:/);
      });
      const profileUrl = profile.querySelector("img")?.src;
      const sideUrl = sidebar.querySelector("img")?.src;
      expect(sideUrl).toMatch(/^blob:/);
      expect(profileUrl).not.toBe(sideUrl);
      expect(reads).toBe(1);
      await act(async () => {
        await opened.navigate("/dashboard/dashboard");
      });
      await waitFor(() => {
        expect(revoke).toHaveBeenCalledWith(profileUrl);
      });
      expect(sidebar.querySelector("img")?.src).toBe(sideUrl);
      expect(revoke).not.toHaveBeenCalledWith(sideUrl);
    } finally {
      revoke.mockRestore();
    }
  });

  it("keeps the saved avatar removal when an older profile read of the same account finishes", async () => {
    const avatarUrl = "/api/v1/current-profile-avatar?v=" + "a".repeat(64);
    const previous = { ...SPEC_PROFILE, avatarUrl };
    let saved = false;
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        HttpResponse.json(sessionBody({ ...SPEC_MEMBER, avatarUrl: saved ? null : avatarUrl })),
      ),
      profileHandler(previous),
      http.get(
        CURRENT_PROFILE_URL + "-avatar",
        () => new HttpResponse(Uint8Array.of(1), { headers: { "Content-Type": "image/png" } }),
      ),
      http.put(CURRENT_PROFILE_URL + "-avatar", () => {
        saved = true;
        return HttpResponse.json(profileBody(SPEC_PROFILE));
      }),
    );
    const client = createQueryClient();
    const key = [...getGetCurrentProfileQueryKey(), SPEC_MEMBER.id];
    const user = userEvent.setup();
    openAt(PROFILE_PATH, client);
    const profile = await screen.findByTestId("avatar-preview");
    const sidebar = screen.getByRole("link", { name: "前往個人設定" });
    await waitFor(() => {
      expect(profile.querySelector("img")).not.toBeNull();
      expect(sidebar.querySelector("img")).not.toBeNull();
    });

    let release = () => {};
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    let backgroundReadStarted = false;
    server.use(
      http.get(CURRENT_PROFILE_URL, async () => {
        backgroundReadStarted = true;
        await barrier;
        return HttpResponse.json(profileBody(previous));
      }),
    );
    const rereading = client.refetchQueries({ queryKey: key, exact: true });
    try {
      await waitFor(() => {
        expect(backgroundReadStarted).toBe(true);
      });
      await user.click(screen.getByRole("button", { name: "移除頭像" }));
      await user.click(screen.getByRole("button", { name: "儲存" }));
      await screen.findByText("儲存成功");
      await act(async () => {
        release();
        await rereading;
      });
      expect(client.getQueryData(key)).toMatchObject({ data: SPEC_PROFILE });
      expect(client.getQueryData(getGetCurrentSessionQueryKey())).toMatchObject({
        user: { id: SPEC_MEMBER.id, avatarUrl: null },
      });
      expect(profile.querySelector("img")).toBeNull();
      expect(sidebar.querySelector("img")).toBeNull();
    } finally {
      release();
    }
  });

  it("reads the new account's profile when a session recheck observes a different user", async () => {
    const client = createQueryClient();
    openAt(PROFILE_PATH, client);
    await screen.findByDisplayValue(SPEC_PROFILE.name);
    const b = { ...SPEC_PROFILE, name: "New member", contactInfo: "New contact" };
    server.use(signedInHandler(SAMPLE_ADMIN), profileHandler(b));
    await act(async () => {
      await client.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
    });
    expect(await screen.findByDisplayValue(b.name)).toBeInTheDocument();
    expect(screen.queryByDisplayValue(SPEC_PROFILE.name)).toBeNull();
    expect(client.getQueryData([...getGetCurrentProfileQueryKey(), SAMPLE_ADMIN.id])).toMatchObject(
      { data: b },
    );
  });

  it("rechecks a denied profile read once and keeps a genuine permission failure on screen", async () => {
    const user = userEvent.setup();
    let profiles = 0;
    let denyProfile = false;
    server.use(
      http.get(CURRENT_PROFILE_URL, () => {
        if (!denyProfile) return HttpResponse.json(profileBody());
        profiles++;
        return profileErrorResponse("PERMISSION_DENIED", 403);
      }),
    );
    const client = createQueryClient();
    openAt(PROFILE_PATH, client);
    await screen.findByRole("region", { name: "個人資料" });
    // The tab is already open: leave it and come back, as in 「未儲存的欄位不攔截換頁」.
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await pageHeading("儀表板");
    denyProfile = true;

    await user.click(screen.getByRole("link", { name: "前往個人設定" }));

    await screen.findByRole("heading", { level: 1, name: "無法開啟個人設定" });
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });
    expect(profiles).toBe(2);
    expect(screen.queryByRole("region", { name: "個人資料" })).toBeNull();
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
  });

  it("discards a delayed profile read when a different account opens the page", async () => {
    let resume = () => {};
    const delayed = new Promise<void>((ready) => {
      resume = ready;
    });
    let started = false;
    const next = { ...SPEC_PROFILE, name: "New account", contactInfo: "New account contact" };
    server.use(
      http.get(CURRENT_PROFILE_URL, async ({ request }) => {
        if (request.headers.get("X-Expected-Account-Id") === SAMPLE_ADMIN.id) {
          return HttpResponse.json(profileBody(next));
        }
        started = true;
        await delayed;
        return HttpResponse.json(profileBody(SPEC_PROFILE));
      }),
    );
    const client = createQueryClient();
    openAt(PROFILE_PATH, client);
    try {
      await waitFor(() => {
        expect(started).toBe(true);
      });
      server.use(signedInHandler(SAMPLE_ADMIN));
      await act(async () => {
        await client.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
      });
      await screen.findByDisplayValue(next.name);
      await act(async () => {
        resume();
        await delay(10);
      });
      expect(
        client.getQueryData([...getGetCurrentProfileQueryKey(), SPEC_MEMBER.id]),
      ).toBeUndefined();
      expect(
        client.getQueryData([...getGetCurrentProfileQueryKey(), SAMPLE_ADMIN.id]),
      ).toMatchObject({ data: next });
      expect(screen.queryByDisplayValue(SPEC_PROFILE.name)).toBeNull();
    } finally {
      resume();
    }
  });

  it.each(["success", "failure"])(
    "ignores an old account's delayed %s after the new session and profile are cached",
    async (outcome) => {
      let release = () => {};
      const barrier = new Promise<void>((resolve) => {
        release = resolve;
      });
      let entered = false;
      server.use(
        http.patch(CURRENT_PROFILE_URL, async () => {
          entered = true;
          await barrier;
          return outcome === "success"
            ? HttpResponse.json(profileBody({ ...SPEC_PROFILE, name: "Late A" }))
            : HttpResponse.error();
        }),
      );
      const client = createQueryClient();
      openAt(PROFILE_PATH, client);
      const region = await screen.findByRole("region", { name: "個人資料" });
      await userEvent.click(within(region).getByRole("button", { name: "儲存" }));
      await waitFor(() => {
        expect(entered).toBe(true);
      });
      const b = { ...SPEC_PROFILE, name: SAMPLE_ADMIN.name };
      const session = { kind: "signedIn", user: SAMPLE_ADMIN };
      const { traceId, timestamp } = profileBody(b);
      const response = { data: b, meta: { traceId, timestamp } };
      server.use(signedInHandler(SAMPLE_ADMIN), profileHandler(b));
      await act(async () => {
        client.setQueryData(getGetCurrentSessionQueryKey(), session);
        client.setQueryData([...getGetCurrentProfileQueryKey(), SAMPLE_ADMIN.id], response);
        release();
        await delay(10);
      });
      expect(client.getQueryData([...getGetCurrentProfileQueryKey(), SAMPLE_ADMIN.id])).toEqual(
        response,
      );
      expect(client.getQueryData(getGetCurrentSessionQueryKey())).toEqual(session);
      // The new account's tab re-reads and shows the skeleton until both reads settle.
      expect(await screen.findByDisplayValue(b.name)).toBeInTheDocument();
      expect(screen.queryByText("儲存成功")).toBeNull();
      expect(screen.queryByText(UNAVAILABLE)).toBeNull();
      expect(screen.queryByDisplayValue("Late A")).toBeNull();
    },
  );
});

/** Opens `path` in a fresh browser tab with a fresh cache, through the real router. */
function openAt(path: string, client: QueryClient = createQueryClient()): AppRouter {
  window.history.replaceState(null, "", path);
  router = createAppRouter();
  unmountPage = render(<App router={router} queryClient={client} />).unmount;
  return router;
}

/**
 * Closes the open page as a reload would: unmounts it through Testing Library
 * (so its cleanup still owns the container) and disposes its router.
 */
function closePage(): void {
  unmountPage();
  router?.dispose();
}

/** The page's h1, once the page has drawn it. */
async function pageHeading(name = "個人設定"): Promise<HTMLElement> {
  return screen.findByRole("heading", { level: 1, name });
}

/** The shell's language switch (the first one: the desktop sidebar's). */
function languageToggle(): HTMLElement {
  const [toggle] = screen.getAllByRole("button", { name: /切換語言/ });
  if (toggle === undefined) throw new Error("no language switch on the page");
  return toggle;
}

/** The titles of the page's sections, in the order they are drawn. */
function sectionTitles(): string[] {
  return screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
}

/** Every button and field name on the page body, in document order. */
function controlNames(): string[] {
  const main = screen.getByRole("main");
  return [
    ...within(main).queryAllByRole("button"),
    ...within(main).queryAllByRole("textbox"),
    ...within(main).queryAllByRole("switch"),
  ].map((element) => element.getAttribute("aria-label") ?? element.textContent);
}

beforeEach(() => {
  server.use(
    signedInHandler(SPEC_MEMBER),
    authOptionsHandler(),
    profileHandler(),
    preferencesHandler(),
  );
});

afterEach(() => {
  // The shell's one toast lives in a module-level store; a toast a test left
  // on show would otherwise appear in the next test's page.
  dismissToast();
  router?.dispose();
  router = undefined;
  document.title = "";
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  clearWorkspaceTabs();
});

describe("個人設定頁依序顯示區塊", () => {
  it("[01-04-S01] 頁面依序顯示五個區塊: one h1, the subtitle and five sections in order", async () => {
    openAt(PROFILE_PATH);

    await pageHeading();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByText("管理你的個人資料與帳號安全")).toBeInTheDocument();
    await waitFor(() => {
      expect(sectionTitles()).toEqual(SECTION_TITLES);
    });
    for (const title of SECTION_TITLES) {
      expect(screen.getByRole("region", { name: title }).tagName).toBe("SECTION");
    }
  });

  it("[01-04-S68] 沒有設定 Google 登入時不顯示連結區塊: four sections, no link button", async () => {
    server.use(authOptionsHandler({ googleEnabled: false, selfRegistrationEnabled: true }));

    openAt(PROFILE_PATH);

    await pageHeading();
    await waitFor(() => {
      expect(sectionTitles()).toEqual(SECTION_TITLES.slice(0, 4));
    });
    expect(screen.queryByRole("region", { name: "連結 Google 帳號" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "連結 Google 帳號" })).not.toBeInTheDocument();
  });

  it("三種系統角色看到同一個頁面: the same sections and controls for member and both admins", async () => {
    const seen: string[][] = [];
    for (const user of [SPEC_MEMBER, SAMPLE_ADMIN, SEEDER_ADMIN]) {
      server.use(signedInHandler(user));
      openAt(PROFILE_PATH);
      await pageHeading();
      await waitFor(() => {
        expect(sectionTitles()).toEqual(SECTION_TITLES);
      });
      seen.push([...sectionTitles(), ...controlNames()]);
      closePage();
    }

    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  });
});

describe("未登入的人開個人設定頁被帶到登入頁", () => {
  it("[01-04-S02] 未登入的人被帶到登入頁: replaced by /account/login, no section drawn", async () => {
    server.use(...signedOutHandlers());

    const opened = openAt(PROFILE_PATH);

    await waitFor(() => {
      expect(opened.state.location.pathname).toBe("/account/login");
    });
    expect(opened.state.location.search).toBe("");
    expect(opened.state.historyAction).toBe("REPLACE");
    expect(screen.queryByRole("heading", { name: "個人設定" })).not.toBeInTheDocument();
  });

  it("[01-04-S02] a 401 on the profile after a failed refresh ends on the sign-in page", async () => {
    // A signed-in browser holds this cookie; without it nobody counts as signed in.
    const cookie = vi.spyOn(document, "cookie", "get").mockReturnValue("__Host-ls_csrf=01-04-S02");
    let sessionAlive = true;
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        sessionAlive
          ? HttpResponse.json(sessionBody(SPEC_MEMBER))
          : accountErrorResponse("AUTH_REQUIRED", 401),
      ),
      http.get(CURRENT_PROFILE_URL, () => {
        sessionAlive = false;
        return profileErrorResponse("AUTH_REQUIRED", 401);
      }),
      http.post(SESSION_REFRESH_URL, () => accountErrorResponse("AUTH_REQUIRED", 401)),
    );

    const opened = openAt(PROFILE_PATH);

    await waitFor(() => {
      expect(opened.state.location.pathname).toBe("/account/login");
    });
    expect(screen.queryByRole("region", { name: "個人資料" })).not.toBeInTheDocument();
    cookie.mockRestore();
  });
});

describe("資料載入中顯示五個區塊的骨架", () => {
  it("[01-04-S03] 資料載入中顯示骨架: a busy container, five placeholders, no field or account data", async () => {
    const pending = async () => {
      await delay("infinite");
      return HttpResponse.error();
    };
    server.use(
      http.get(CURRENT_PROFILE_URL, pending),
      http.get(NOTIFICATION_PREFERENCES_URL, pending),
      http.get(AUTH_OPTIONS_URL, pending),
    );

    openAt(PROFILE_PATH);

    const skeleton = await screen.findByTestId("profile-skeleton");
    expect(skeleton).toHaveAttribute("aria-busy", "true");
    expect(within(skeleton).getAllByTestId("profile-skeleton-card")).toHaveLength(5);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(screen.getByRole("main")).not.toHaveTextContent(SPEC_PROFILE.maskedEmail);
    expect(screen.queryByRole("region", { name: "個人資料" })).not.toBeInTheDocument();
  });

  it("draws the Google placeholder until the deployment's options answer", async () => {
    server.use(
      http.get(AUTH_OPTIONS_URL, async () => {
        await delay("infinite");
        return HttpResponse.error();
      }),
    );

    openAt(PROFILE_PATH);

    const skeleton = await screen.findByTestId("profile-skeleton");
    expect(within(skeleton).getAllByTestId("profile-skeleton-card")).toHaveLength(5);
  });

  it("keeps the page skeleton until the first preferences read answers", async () => {
    const client = createQueryClient();
    let release: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(NOTIFICATION_PREFERENCES_URL, async () => {
        await pending;
        return HttpResponse.json(preferencesBody());
      }),
    );

    try {
      openAt(PROFILE_PATH, client);
      await waitFor(() => {
        expect(
          client.getQueryState([...getGetCurrentProfileQueryKey(), SPEC_MEMBER.id])?.status,
        ).toBe("success");
        expect(client.getQueryState(getGetAuthOptionsQueryKey())?.status).toBe("success");
      });

      const skeleton = screen.getByTestId("profile-skeleton");
      expect(within(skeleton).getAllByTestId("profile-skeleton-card")).toHaveLength(5);
      expect(screen.queryByRole("region", { name: "個人資料" })).not.toBeInTheDocument();
    } finally {
      release();
    }

    expect(await screen.findByRole("region", { name: "個人資料" })).toBeInTheDocument();
    expect(screen.queryByTestId("profile-skeleton")).not.toBeInTheDocument();
  });
});

describe("讀取失敗的橫幅與重試", () => {
  it("載入時平台沒有回應: the banner under the header, then Retry shows the sections", async () => {
    const user = userEvent.setup();
    let failing = true;
    server.use(
      http.get(CURRENT_PROFILE_URL, () =>
        failing ? HttpResponse.error() : HttpResponse.json(profileBody()),
      ),
    );

    openAt(PROFILE_PATH);

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(UNAVAILABLE);
    const heading = screen.getByRole("heading", { level: 1, name: "個人設定" });
    expect(heading.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("region", { name: "個人資料" })).not.toBeInTheDocument();

    failing = false;
    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByRole("region", { name: "個人資料" })).toBeInTheDocument();
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
  });

  it("shows the same banner for a 503", async () => {
    server.use(
      http.get(CURRENT_PROFILE_URL, () => profileErrorResponse("DATABASE_UNAVAILABLE", 503)),
    );

    openAt(PROFILE_PATH);

    expect(await screen.findByRole("alert")).toHaveTextContent(UNAVAILABLE);
    expect(screen.getByRole("button", { name: "重試" })).toBeInTheDocument();
  });
});

describe("a 401 while the sign-in is good", () => {
  const refused = () => profileErrorResponse("AUTH_REQUIRED", 401);

  beforeEach(() => {
    server.use(http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse(SPEC_MEMBER)));
  });

  it("on the profile shows the banner, and Retry reads it again", async () => {
    const user = userEvent.setup();
    server.use(http.get(CURRENT_PROFILE_URL, refused));
    openAt(PROFILE_PATH);

    expect(await screen.findByRole("alert")).toHaveTextContent(UNAVAILABLE);
    server.use(profileHandler());
    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByRole("region", { name: "個人資料" })).toBeInTheDocument();
  });

  it("on the preferences fails in its own section only", async () => {
    server.use(http.get(NOTIFICATION_PREFERENCES_URL, refused));
    openAt(PROFILE_PATH);

    const section = await screen.findByRole("region", { name: "通知設定" });
    expect(await within(section).findByRole("button", { name: "重試" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "個人資料" })).toBeInTheDocument();
  });

  it("in the recheck after a 403 is a failure with Retry, not the blocked page", async () => {
    let reads = 0;
    server.use(
      http.get(CURRENT_PROFILE_URL, () => {
        reads += 1;
        return reads === 1 ? profileErrorResponse("PERMISSION_DENIED", 403) : refused();
      }),
    );
    openAt(PROFILE_PATH);

    expect(await screen.findByRole("alert")).toHaveTextContent(UNAVAILABLE);
    expect(screen.getByRole("button", { name: "重試" })).toBeInTheDocument();
  });
});

describe("整頁載入失敗的追蹤碼 (error-trace-id)", () => {
  /** A 500 error envelope carrying `traceId`. */
  function traced(traceId: string): Response {
    return HttpResponse.json({ ...profileErrorBody("INTERNAL_ERROR"), traceId }, { status: 500 });
  }

  it("個人設定頁整頁載入失敗只顯示個人資料請求的追蹤碼", async () => {
    server.use(
      http.get(CURRENT_PROFILE_URL, () => traced("9c1d7e2a")),
      http.get(NOTIFICATION_PREFERENCES_URL, () => traced("7b6a5c4d")),
    );

    openAt(PROFILE_PATH);

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(UNAVAILABLE);
    expect(banner).toHaveTextContent("追蹤碼：9c1d7e2a");
    expect(screen.getByRole("button", { name: "重試" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "複製追蹤碼" })).toHaveLength(1);
    expect(document.body).not.toHaveTextContent("7b6a5c4d");
  });

  it("[07-01-S75] shows no trace id line when the profile read loses its connection", async () => {
    server.use(http.get(CURRENT_PROFILE_URL, () => HttpResponse.error()));

    openAt(PROFILE_PATH);

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(UNAVAILABLE);
    expect(screen.queryByText(/追蹤碼/)).toBeNull();
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});

describe("通知偏好讀不到時只影響通知設定區塊", () => {
  // Notification preferences spec: a local retry preserves the other forms' drafts.
  it.each([200, 503])(
    "keeps the profile draft during and after a retry returning %i",
    async (status) => {
      const user = userEvent.setup();
      let release: () => void = () => undefined;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      let requests = 0;
      server.use(
        http.get(NOTIFICATION_PREFERENCES_URL, async () => {
          requests += 1;
          if (requests === 1) return profileErrorResponse("DATABASE_UNAVAILABLE", 503);

          await pending;
          return status === 200
            ? HttpResponse.json(preferencesBody())
            : profileErrorResponse("DATABASE_UNAVAILABLE", 503);
        }),
      );

      const draft = "LINE: demo-contact";
      const addition = " (updated)";
      openAt(PROFILE_PATH);

      const notifications = within(await screen.findByRole("region", { name: "通知設定" }));
      expect(notifications.getByRole("alert")).toHaveTextContent(UNAVAILABLE);
      expect(notifications.getByText("為每個事件選擇接收通知的方式")).toBeInTheDocument();
      expect(notifications.queryByRole("switch")).not.toBeInTheDocument();
      expect(notifications.queryByRole("button", { name: "儲存設定" })).not.toBeInTheDocument();
      await user.type(screen.getByRole("textbox", { name: "聯絡方式" }), draft);

      try {
        await user.click(notifications.getByRole("button", { name: "重試" }));
        const busy = await waitFor(() => {
          const section = screen.getByRole("region", { name: "通知設定" });
          const pendingRows = section.querySelector('[aria-busy="true"]');
          expect(pendingRows).toBeInTheDocument();
          return pendingRows;
        });

        expect(busy?.querySelectorAll('[data-slot="skeleton"][aria-hidden="true"]')).toHaveLength(
          6,
        );
        expect(screen.queryByTestId("profile-skeleton")).not.toBeInTheDocument();
        expect(notifications.getByText("為每個事件選擇接收通知的方式")).toBeInTheDocument();
        expect(notifications.queryByRole("alert")).not.toBeInTheDocument();
        expect(notifications.queryByRole("button")).not.toBeInTheDocument();
        expect(notifications.queryByRole("switch")).not.toBeInTheDocument();

        const contact = screen.getByRole("textbox", { name: "聯絡方式" });
        expect(contact).toHaveValue(draft);
        await user.type(contact, addition);
        expect(contact).toHaveValue(draft + addition);
      } finally {
        release();
      }

      if (status === 200) {
        expect(await notifications.findAllByRole("rowheader")).toHaveLength(6);
        expect(notifications.getAllByRole("switch")).toHaveLength(12);
        expect(notifications.getByRole("button", { name: "儲存設定" })).toBeEnabled();
        expect(notifications.getAllByRole("button")).toHaveLength(1);
      } else {
        expect(await notifications.findByRole("alert")).toHaveTextContent(UNAVAILABLE);
        expect(notifications.getByRole("button", { name: "重試" })).toBeEnabled();
        expect(notifications.queryByRole("switch")).not.toBeInTheDocument();
      }
      expect(notifications.queryByRole("link")).not.toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "聯絡方式" })).toHaveValue(draft + addition);
    },
  );
});

describe("從 Google 回程頁回到個人設定", () => {
  it("[01-04-S65] Google 那一側取消後回到個人設定: the banner in the Google section, gone after a reload", async () => {
    const opened = openAt("/account/google/callback?error=access_denied&state=link.r4nd0m");

    const google = await screen.findByRole("region", { name: "連結 Google 帳號" });
    expect(opened.state.location.pathname).toBe(PROFILE_PATH);
    expect(within(google).getByRole("alert")).toHaveTextContent("沒有連結 Google 帳號，請再試一次");
    expect(google).toHaveTextContent("尚未連結");
    await waitFor(() => {
      expect(opened.state.location.state).toBeNull();
    });

    // A reload opens the same entry, whose router state is now empty.
    closePage();
    openAt(PROFILE_PATH);
    const again = await screen.findByRole("region", { name: "連結 Google 帳號" });
    expect(within(again).queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("個人設定頁的瀏覽器標題", () => {
  it("names the page and follows the language", async () => {
    const user = userEvent.setup();
    openAt(PROFILE_PATH);

    await pageHeading();
    expect(document.title).toBe("Label Suite — 個人設定");

    await user.click(languageToggle());

    await pageHeading("Profile Settings");
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Profile Settings");
    });
  });

  it("keeps the title while the profile is loading and after it failed", async () => {
    let answer: () => Promise<Response> = async () => {
      await delay("infinite");
      return HttpResponse.error();
    };
    server.use(http.get(CURRENT_PROFILE_URL, () => answer()));

    openAt(PROFILE_PATH);
    await screen.findByTestId("profile-skeleton");
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 個人設定");
    });

    closePage();
    document.title = "";
    answer = () => Promise.resolve(HttpResponse.error());
    openAt(PROFILE_PATH);
    await screen.findByRole("alert");
    expect(document.title).toBe("Label Suite — 個人設定");
  });
});

describe("個人設定頁的語言切換", () => {
  it("[01-04-S54] 切換語言整頁即時更新: titles, labels and buttons in English, typed values kept", async () => {
    const user = userEvent.setup();
    const opened = openAt(PROFILE_PATH);
    const region = await screen.findByRole("region", { name: "個人資料" });
    const name = within(region).getByRole("textbox", { name: /姓名/ });
    await user.clear(name);
    await user.type(name, "還沒存的名字");
    await user.type(within(region).getByRole("textbox", { name: "聯絡方式" }), "LINE: abc");

    await user.click(languageToggle());

    await pageHeading("Profile Settings");
    expect(sectionTitles()).toEqual([
      "Profile",
      "Preferences",
      "Password",
      "Notification settings",
      "Link Google account",
    ]);
    const english = screen.getByRole("region", { name: "Profile" });
    expect(within(english).getByRole("textbox", { name: /Name/ })).toHaveValue("還沒存的名字");
    expect(within(english).getByRole("textbox", { name: "Contact Info" })).toHaveValue("LINE: abc");
    expect(within(english).getByRole("textbox", { name: "Email (masked)" })).toBeInTheDocument();
    expect(within(english).getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(screen.getByText("Manage your profile and account security")).toBeInTheDocument();
    expect(
      within(screen.getByRole("group", { name: "Appearance" })).getByRole("button", {
        name: "Follow system",
      }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("table", { name: "Notification settings" }))
        .getAllByRole("rowheader")
        .map((cell) => within(cell).getByRole("paragraph").textContent),
    ).toEqual([
      "Annotator completes annotation",
      "Reviewer completes review",
      "Dry run completed",
      "All annotators complete formal annotation",
      "You are assigned an annotation list",
      "You are assigned a review list",
    ]);
    expect(screen.getByRole("button", { name: "Change Password" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save settings" })).toBeInTheDocument();
    expect(screen.getByLabelText("Current Password", { selector: "input" })).toBeInTheDocument();
    expect(opened.state.location.pathname).toBe(PROFILE_PATH);
    expect(screen.getByRole("region", { name: "Profile" })).toBe(region);
  });

  it("[01-04-S55] 切換語言後換頁再回來仍一致: English on the dashboard and back on the profile", async () => {
    const user = userEvent.setup();
    openAt(PROFILE_PATH);
    await pageHeading();

    await user.click(languageToggle());
    await pageHeading("Profile Settings");
    await user.click(screen.getByRole("link", { name: "Dashboard" }));

    await pageHeading("Dashboard");
    await user.click(screen.getByRole("link", { name: "Go to Profile" }));

    await pageHeading("Profile Settings");
    expect(await screen.findByRole("region", { name: "Profile" })).toBeInTheDocument();
  });

  it("[02-01-S83] 換頁再回來語言不變: dashboard in English, to the profile and back, then a reload", async () => {
    const user = userEvent.setup();
    const opened = openAt("/dashboard/dashboard");
    await pageHeading("儀表板");

    await user.click(languageToggle());
    await pageHeading("Dashboard");
    await user.click(screen.getByRole("link", { name: "Go to Profile" }));
    await pageHeading("Profile Settings");
    await user.click(screen.getByRole("link", { name: "Dashboard" }));
    await pageHeading("Dashboard");
    expect(opened.state.location.pathname).toBe("/dashboard/dashboard");

    // A reload: a new router and cache; the language comes back from storage.
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("en");
    closePage();
    initI18n();
    openAt("/dashboard/dashboard");
    await pageHeading("Dashboard");
  });
});

describe("儲存姓名後側欄跟著變", () => {
  it("[01-04-S05] 改姓名後側欄立刻更新: 儲存成功, same URL, the sidebar's name and initials change", async () => {
    const user = userEvent.setup();
    let stored = { ...SPEC_PROFILE };
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        HttpResponse.json(sessionBody({ ...SPEC_MEMBER, name: stored.name })),
      ),
      http.get(CURRENT_PROFILE_URL, () => HttpResponse.json(profileBody(stored))),
      http.patch(CURRENT_PROFILE_URL, async ({ request }) => {
        const body: unknown = await request.json();
        if (isRecord(body) && typeof body.name === "string") {
          stored = { ...stored, name: body.name };
        }
        return HttpResponse.json(profileBody(stored));
      }),
    );
    const opened = openAt(PROFILE_PATH);
    const region = await screen.findByRole("region", { name: "個人資料" });
    const profileLink = screen.getByRole("link", { name: "前往個人設定" });
    expect(profileLink).toHaveTextContent("王小明");
    const name = within(region).getByRole("textbox", { name: /姓名/ });

    await user.clear(name);
    await user.type(name, "王大明");
    await user.click(within(region).getByRole("button", { name: "儲存" }));

    expect(await screen.findByText("儲存成功")).toBeInTheDocument();
    await waitFor(() => {
      expect(profileLink).toHaveTextContent("王大明");
    });
    expect(opened.state.location.pathname).toBe(PROFILE_PATH);
    expect(screen.getByRole("region", { name: "個人資料" })).toBe(region);
  });

  it("整頁找不到完整 Email: only the masked string anywhere on the page", async () => {
    server.use(signedInHandler({ ...SPEC_MEMBER, email: "ms.chen@gmail.com" }));

    openAt(PROFILE_PATH);

    await screen.findByRole("region", { name: "個人資料" });
    expect(screen.getByRole("textbox", { name: "電子郵件（已遮蔽）" })).toHaveValue(
      "ms.***@gmail.com",
    );
    expect(document.body).not.toHaveTextContent("ms.chen@gmail.com");
    expect(screen.queryByDisplayValue("ms.chen@gmail.com")).not.toBeInTheDocument();
  });
});

describe("個人設定頁接上工作頁籤且不回報未儲存", () => {
  it("開啟個人設定頁有對應的頁籤: an active 個人設定 tab from the sidebar's profile link", async () => {
    const user = userEvent.setup();
    const opened = openAt("/dashboard/dashboard");
    await pageHeading("儀表板");

    await user.click(screen.getByRole("link", { name: "前往個人設定" }));

    await pageHeading();
    expect(opened.state.location.pathname).toBe(PROFILE_PATH);
    const tablist = screen.getByRole("tablist", { name: "工作頁籤" });
    expect(within(tablist).getByRole("tab", { selected: true })).toHaveTextContent("個人設定");
  });

  it("未儲存的欄位不攔截換頁: leaves for the dashboard at once with no prompt", async () => {
    const user = userEvent.setup();
    const opened = openAt(PROFILE_PATH);
    await pageHeading();
    const region = await screen.findByRole("region", { name: "個人資料" });
    const name = within(region).getByRole("textbox", { name: /姓名/ });
    await user.clear(name);
    await user.type(name, "沒存的名字");

    await user.click(screen.getByRole("link", { name: "儀表板" }));

    await pageHeading("儀表板");
    expect(opened.state.location.pathname).toBe("/dashboard/dashboard");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "前往個人設定" }));
    const back = await screen.findByRole("region", { name: "個人資料" });
    expect(within(back).getByRole("textbox", { name: /姓名/ })).toHaveValue(SPEC_PROFILE.name);
  });
});

describe("換 Email 在個人設定頁內切換畫面", () => {
  const PENDING =
    "已寄送驗證信至 new@example.com，請前往信箱完成驗證。驗證前登入用的仍是目前的 Email。";

  it("[01-04-S17] keeps the URL and the page heading through the input and sent states", async () => {
    server.use(
      http.post(EMAIL_CHANGES_URL, () => HttpResponse.json(pendingChangeBody(), { status: 201 })),
    );
    const user = userEvent.setup();
    const opened = openAt(PROFILE_PATH);
    await screen.findByRole("region", { name: "個人資料" });

    await user.click(screen.getByRole("button", { name: "變更電子郵件" }));

    expect(await screen.findByRole("heading", { level: 2, name: "變更電子郵件" })).toBeVisible();
    await pageHeading();
    expect(screen.queryByRole("region", { name: "密碼設定" })).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "新電子郵件" }), "new@example.com");
    await user.type(screen.getByLabelText("現有密碼", { selector: "input" }), "Secret123");
    await user.click(screen.getByRole("button", { name: "下一步" }));
    expect(await screen.findByRole("heading", { name: "驗證信已寄送" })).toBeVisible();
    expect(opened.state.location.pathname).toBe(PROFILE_PATH);
    expect(opened.state.location.search).toBe("");
  });

  it("[01-04-S123][01-04-S126] 改密碼後待驗證提示不重新整理就消失", async () => {
    let pending = true;
    server.use(
      http.get(CURRENT_PROFILE_URL, () =>
        HttpResponse.json(profileBody(pending ? profileWithPending() : SPEC_PROFILE)),
      ),
      http.put(CURRENT_PASSWORD_URL, () => {
        pending = false;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    openAt(PROFILE_PATH);
    expect(await screen.findByText(PENDING)).toBeInTheDocument();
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
    await user.click(within(section).getByRole("button", { name: "修改密碼" }));

    await waitFor(() => {
      expect(screen.queryByText(PENDING)).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /重新寄送驗證信/ })).not.toBeInTheDocument();
  });

  it("switches the three Email change states to English with the language toggle", async () => {
    server.use(
      http.get(CURRENT_PROFILE_URL, () => HttpResponse.json(profileBody(profileWithPending()))),
      http.post(EMAIL_CHANGES_URL, () => profileErrorResponse("ACCOUNT_EMAIL_IN_USE", 409)),
    );
    const user = userEvent.setup();
    openAt(PROFILE_PATH);
    await screen.findByText(PENDING);

    await user.click(languageToggle());
    await pageHeading("Profile Settings");
    expect(
      screen.getByText(
        "A verification email was sent to new@example.com. Verify it to finish; until then you still sign in with your current email.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Resend verification email \(\d+s\)/ }),
    ).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Change email" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Change Email" })).toBeVisible();
    expect(
      screen.getByText("Enter your new email address. We'll send a verification link to confirm."),
    ).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "New Email" }), "taken@example.com");
    await user.type(screen.getByLabelText("Current password", { selector: "input" }), "Secret123");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This email is already in use. Try a different one.",
    );
    expect(screen.getAllByRole("button", { name: "Back to Profile" })).toHaveLength(2);
  });

  it("names the sent state in English", async () => {
    server.use(
      http.post(EMAIL_CHANGES_URL, () => HttpResponse.json(pendingChangeBody(), { status: 201 })),
    );
    const user = userEvent.setup();
    openAt(PROFILE_PATH);
    await screen.findByRole("region", { name: "個人資料" });
    await user.click(languageToggle());
    await pageHeading("Profile Settings");

    await user.click(screen.getByRole("button", { name: "Change email" }));
    await user.type(await screen.findByRole("textbox", { name: "New Email" }), "new@example.com");
    await user.type(screen.getByLabelText("Current password", { selector: "input" }), "Secret123");
    await user.click(screen.getByRole("button", { name: "Next" }));

    const title = await screen.findByRole("heading", { name: "Verification Email Sent" });
    const card = title.closest("[data-slot=card]");
    if (!(card instanceof HTMLElement)) throw new Error("the sent title is not in a card");
    expect(card).toHaveTextContent("A verification link has been sent to");
    expect(card).toHaveTextContent("Click the link in your inbox to complete the email change.");
    expect(within(card).getByRole("button", { name: "Back to Profile" })).toBeEnabled();
    expect(
      within(card).getByRole("button", { name: "Resend verification email (60s)" }),
    ).toBeDisabled();
  });
});

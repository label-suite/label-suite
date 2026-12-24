/**
 * A sign-in that ends in the middle of the work (session-expired design D1 to
 * D4, D8; specs frontend-api-client, login-session, task-creation), through the
 * real router, guards and shell. Every page leads to the sign-in page, which
 * says why; a failure with a good sign-in stays on the page. MSW only plays the
 * platform: here the CSRF cookie's value stands for the session, and the
 * platform gives the reason to the first renewal only, as the real one does.
 */
import type { QueryClient } from "@tanstack/react-query";
import { act, configure, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetSessionEnd, sessionEndCode } from "@/api/session-end";
import { rememberSession } from "@/api/session-watch";
import {
  getGetAnnotationTaskQueryKey,
  getGetCurrentProfileQueryKey,
  getGetCurrentSessionQueryKey,
  getGetDashboardEntryAccessQueryKey,
  getGetRoleMatrixQueryKey,
  getGetTaskCreationOptionsQueryKey,
  getGetTaskQueryKey,
  getGetTaskRoleSummaryQueryKey,
} from "@/api/generated/label-suite";
import type { SessionUserData } from "@/api/generated/label-suite.schemas";
import {
  TASK_ID as ANNOTATION_TASK_ID,
  TASK_URL as ANNOTATION_TASK_URL,
  itemData,
  itemsPageHandler,
  taskData as annotationTaskData,
  taskDataHandler,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import { getToastSnapshot } from "@/features/app-shell/toast-store";
import {
  envelope,
  impactData,
  leaderRow,
  memberRow,
  memberUrl,
  overviewData,
} from "@/features/task-management/task-detail/members/member-fixtures.test-helper";
import { TASKS_URL } from "@/features/task-management/task-list/task-list-fixtures.test-helper";
import { finishAll } from "@/features/task-management/task-new/dataset/worker-stand-in.test-helper";
import {
  addDatasetFiles,
  setCategoryKeys,
  setInputTypeKey,
  setOutputTypeKeys,
  setStep,
  setTaskName,
} from "@/features/task-management/task-new/task-new-draft-store";
import { OPTIONS_URL } from "@/features/task-management/task-new/task-new-fixtures.test-helper";
import {
  classifyEverything,
  recordsFile,
} from "@/features/task-management/task-new/task-new-host.test-helper";
import { overviewHandler } from "@/features/task-management/task-detail/overview/overview-fixtures.test-helper";
import {
  datasetHandler,
  detailHandler,
  settingsData,
  settingsOptionsHandler,
  settingsUrl,
} from "@/features/task-management/task-detail/settings/settings-fixtures.test-helper";
import {
  TASK_ID,
  TASK_NAME,
  getTaskHandler,
  taskData,
  taskUrl,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { DASHBOARD_ENTRY_ACCESS_URL } from "@/test/dashboard-fixtures";
import { server } from "@/test/msw-server";
import { CURRENT_PROFILE_URL, preferencesHandler, profileHandler } from "@/test/profile-fixtures";
import { ROLE_MATRIX_URL, roleMatrixHandler } from "@/test/role-matrix-fixtures";
import {
  CURRENT_SESSION_URL,
  SAMPLE_ADMIN,
  SESSIONS_URL,
  SESSION_REFRESH_URL,
  SPEC_MEMBER,
  accountErrorResponse,
  sessionBody,
  sessionCreatedResponse,
} from "@/test/session-fixtures";
import { TASK_ROLE_SUMMARY_URL } from "@/test/task-role-fixtures";
import { USERS_URL, usersHandler } from "@/test/user-fixtures";

import { createQueryClient } from "./query-client";
import {
  DASHBOARD_PATH,
  LIST_PATH,
  currentPath,
  currentUrl,
  openAt,
  tabNames,
} from "./task-list-page.test-helper";
import { NEW_PATH, standIns, stepOne } from "./task-new-page.test-helper";

const LOGIN = "/account/login";
const DETAIL_URL = `/task-management/task-detail?task_id=${TASK_ID}`;
const SETTINGS_URL = `${DETAIL_URL}&tab=settings`;
const MEMBERS_URL = `${DETAIL_URL}&tab=member-management`;
const INVALID = "驗證失敗，請重新登入";
const LOAD_FAILED = "任務詳情載入失敗";
const HUA = memberRow({ name: "林小華" });

const OVERVIEW_READ = taskUrl() + "/task-overview";
const SETTINGS_READ = settingsUrl("task-settings-detail");
const MEMBERS_READ = memberUrl("task-member-overview");

/** Each test signs in to a session of its own; "" while the browser holds none. */
let session = "";
let sessions = 0;
/** How often the platform was asked who is signed in. */
let asked = 0;
let client: QueryClient;

const refused = () => accountErrorResponse("AUTH_REQUIRED", 401);

/** Somebody signs in on this browser. */
function newSession(): void {
  sessions += 1;
  session = `session-${String(sessions)}`;
}

/** The answer to who is signed in, counted. */
function sessionAnswers(answer: () => Response): void {
  server.use(
    http.get(CURRENT_SESSION_URL, () => {
      asked += 1;
      return answer();
    }),
  );
}

const signedIn = (user: SessionUserData = SPEC_MEMBER) => HttpResponse.json(sessionBody(user));

/** Every request to `urls` is refused, whatever its method. */
function refuse(urls: readonly string[]): { count: () => number } {
  let count = 0;
  server.use(
    ...urls.map((url) =>
      http.all(url, () => {
        count += 1;
        return refused();
      }),
    ),
  );
  return { count: () => count };
}

/**
 * The sign-in ends on the platform: `urls` and the question who is signed in
 * are refused. The first renewal hears why and loses the cookies; the ones
 * after it have nothing to renew.
 */
function endSignIn(
  urls: readonly string[],
  code: "ACCOUNT_SESSION_EXPIRED" | "ACCOUNT_SESSION_INVALID" = "ACCOUNT_SESSION_INVALID",
): { count: () => number } {
  const counted = refuse(urls);
  sessionAnswers(refused);
  server.use(
    http.post(SESSION_REFRESH_URL, () => {
      const first = session !== "";
      session = "";
      return first ? accountErrorResponse(code, 401) : refused();
    }),
  );
  asked = 0;
  return counted;
}

/** Everything the page drew from now on that says a request failed. */
function watchFailures(): () => string[] {
  const seen = new Set<string>();
  const words = /重試|載入失敗|無法開啟|無權限|沒有回應|沒辦法|失敗，請稍後/g;
  const look = () => {
    for (const word of document.body.textContent.match(words) ?? []) seen.add(word);
    const toast = getToastSnapshot();
    if (toast !== null) seen.add(`notice: ${toast.message}`);
  };
  const observer = new MutationObserver(look);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  return () => {
    look();
    observer.disconnect();
    return [...seen];
  };
}

/** On the sign-in page with `sentence`, or with no banner for null; the URL carries nothing. */
async function expectSignInPage(sentence: string | null): Promise<void> {
  await waitFor(() => {
    expect(currentUrl()).toBe(LOGIN);
  });
  await screen.findByRole("button", { name: "登入" });
  if (sentence === null) expect(screen.queryByRole("alert")).toBeNull();
  else expect(screen.getByRole("alert")).toHaveTextContent(sentence);
}

/** Lets everything that could still follow a failure have its turn. */
async function settle(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
}

/** Opens `url` signed in and waits for the task's page. */
async function openTask(url: string): Promise<UserEvent> {
  openAt(url, client);
  await screen.findByRole("heading", { level: 1, name: TASK_NAME });
  return userEvent.setup();
}

// A page of the shell loads its own code first; a busy machine takes its time.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20_000 });

beforeEach(() => {
  newSession();
  asked = 0;
  client = createQueryClient();
  vi.spyOn(document, "cookie", "get").mockImplementation(() =>
    session === "" ? "" : `__Host-ls_csrf=${session}`,
  );
  sessionAnswers(() => signedIn());
  server.use(
    getTaskHandler(taskData()).handler,
    overviewHandler().handler,
    detailHandler(settingsData()).handler,
    settingsOptionsHandler().handler,
    datasetHandler().handler,
    http.get(MEMBERS_READ, () => HttpResponse.json(envelope(overviewData([leaderRow(), HUA])))),
  );
});

afterEach(() => {
  forgetSessionEnd();
  rememberSession(null);
  vi.restoreAllMocks();
});

describe("the task detail", () => {
  it.each([
    { block: "the page", start: DETAIL_URL, urls: [taskUrl()], tab: "成員管理" },
    { block: "the overview", start: SETTINGS_URL, urls: [OVERVIEW_READ], tab: "概覽" },
    { block: "the settings", start: DETAIL_URL, urls: [SETTINGS_READ], tab: "設定" },
    { block: "the members", start: DETAIL_URL, urls: [MEMBERS_READ], tab: "成員管理" },
  ])("$block: a read leads to the sign-in page, which says why", async ({ start, urls, tab }) => {
    const user = await openTask(start);
    endSignIn(urls);
    const failures = watchFailures();

    await user.click(screen.getByRole("tab", { name: tab }));

    await expectSignInPage(INVALID);
    await settle();
    expect(failures()).toEqual([]);
    expect(asked).toBe(1);
  });

  it("three reads refused together ask once", async () => {
    const user = await openTask(DETAIL_URL);
    const reads = endSignIn([taskUrl(), SETTINGS_READ, settingsUrl("task-settings-options")]);
    const failures = watchFailures();

    await user.click(screen.getByRole("tab", { name: "設定" }));

    await expectSignInPage(INVALID);
    await settle();
    expect(failures()).toEqual([]);
    expect(asked).toBe(1);
    expect(reads.count()).toBeGreaterThanOrEqual(2);
  });

  it("disabling a member: the screen changes before the write fails", async () => {
    server.use(
      http.get(memberUrl(`task-membership-impacts/${HUA.id}`), () =>
        HttpResponse.json(envelope(impactData())),
      ),
    );
    const user = await openTask(MEMBERS_URL);
    await user.click(await screen.findByRole("button", { name: "停用林小華（標記員）" }));
    const confirm = await screen.findByRole("button", { name: "停用" });
    const writes = endSignIn([memberUrl(`task-membership-statuses/${HUA.id}`)]);
    const reads = refuse([MEMBERS_READ, taskUrl()]);
    const failures = watchFailures();
    // The write's failure is what the page would act on; its table has to be gone by then.
    const tableThen: boolean[] = [];
    client.getMutationCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "error") return;
      tableThen.push(screen.queryByText(/林小華/) !== null);
    });

    await user.click(confirm);

    await expectSignInPage(INVALID);
    await settle();
    expect(tableThen).toEqual([false]);
    expect(failures()).toEqual([]);
    expect(writes.count()).toBe(1);
    expect(reads.count()).toBe(0);
  });

  it("a read refused with a good sign-in fails on the page, asked once", async () => {
    const user = await openTask(DETAIL_URL);
    refuse([taskUrl()]);
    server.use(http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse(SPEC_MEMBER)));
    asked = 0;

    await user.click(screen.getByRole("tab", { name: "成員管理" }));

    expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /重試|重新載入/ })).toBeInTheDocument();
    await settle();
    expect(asked).toBe(1);
    expect(currentPath()).toBe("/task-management/task-detail");
  });

  it.each([
    ["403", () => accountErrorResponse("CSRF_FAILED", 403)],
    ["404", () => accountErrorResponse("ACCOUNT_LINK_UNUSABLE", 404)],
    ["503", () => accountErrorResponse("ACCOUNT_GOOGLE_UNAVAILABLE", 503)],
    ["a lost connection", () => HttpResponse.error()],
  ])("%s asks nothing and stays on the page", async (_, answer) => {
    const user = await openTask(DETAIL_URL);
    server.use(http.get(taskUrl(), answer));
    asked = 0;

    await user.click(screen.getByRole("tab", { name: "成員管理" }));

    expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument();
    await settle();
    expect(asked).toBe(0);
  });
});

describe("a failure of an earlier sign-in that arrives late", () => {
  it("neither asks nor moves the person who has signed in again, and keeps no reason", async () => {
    // A write: unlike a read, it is not cancelled when its page goes.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    let late = 0;
    server.use(
      http.get(memberUrl(`task-membership-impacts/${HUA.id}`), () =>
        HttpResponse.json(envelope(impactData())),
      ),
      http.put(memberUrl(`task-membership-statuses/${HUA.id}`), async () => {
        late += 1;
        await held;
        return refused();
      }),
    );
    const user = await openTask(MEMBERS_URL);
    await user.click(await screen.findByRole("button", { name: "停用林小華（標記員）" }));
    await user.click(await screen.findByRole("button", { name: "停用" }));
    await waitFor(() => {
      expect(late).toBe(1);
    });
    const write = client.getMutationCache().getAll().at(-1);
    endSignIn([taskUrl()]);
    await readAgain(getGetTaskQueryKey(TASK_ID));
    await expectSignInPage(INVALID);

    await signInAgain(user);
    asked = 0;
    let renewals = 0;
    server.use(
      http.post(SESSION_REFRESH_URL, () => {
        renewals += 1;
        return accountErrorResponse("ACCOUNT_SESSION_EXPIRED", 401);
      }),
    );
    release();

    // The late refusal did arrive and has been handed over; then whatever might still follow has its turn.
    await waitFor(() => {
      expect(write?.state.status).toBe("error");
    });
    await settle();
    expect(renewals).toBe(1);
    expect(asked).toBe(0);
    expect(currentPath()).not.toBe(LOGIN);
    expect(sessionEndCode()).toBeNull();
  });
});

/**
 * Signs in through the form and waits for the landing page, and for the two
 * questions who is signed in that belong to it: the sign-in's own, and the one
 * the shell asks when it arrives on a page. The second goes out only after the
 * page is drawn.
 */
async function signInAgain(user: UserEvent): Promise<void> {
  const before = asked;
  newSession();
  sessionAnswers(() => signedIn());
  server.use(http.post(SESSIONS_URL, () => sessionCreatedResponse(SPEC_MEMBER)));
  await user.type(screen.getByRole("textbox", { name: /電子郵件/ }), SPEC_MEMBER.email);
  await user.type(screen.getByLabelText("密碼", { selector: "input" }), "Password123");
  await user.click(screen.getByRole("button", { name: "登入" }));
  await screen.findByRole("heading", { level: 1, name: "儀表板" });
  await waitFor(() => {
    expect(asked).toBe(before + 2);
    expect(client.isFetching({ queryKey: getGetCurrentSessionQueryKey() })).toBe(0);
  });
}

describe("a renewal that keeps conflicting", () => {
  beforeEach(() => {
    server.use(
      http.post(SESSION_REFRESH_URL, () => accountErrorResponse("ACCOUNT_REFRESH_CONFLICT", 409)),
    );
  });

  it("leads to the sign-in page, without a sentence, when the sign-in is over", async () => {
    const user = await openTask(DETAIL_URL);
    refuse([taskUrl()]);
    sessionAnswers(refused);

    await user.click(screen.getByRole("tab", { name: "成員管理" }));

    await expectSignInPage(null);
  });

  it("stays on the page's own failure while the sign-in is good", async () => {
    const user = await openTask(DETAIL_URL);
    refuse([taskUrl()]);
    asked = 0;

    await user.click(screen.getByRole("tab", { name: "成員管理" }));

    expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument();
    await settle();
    expect(asked).toBe(1);
  });
});

/** Reads `queryKey` again, as the page does whenever it wants newer data. */
async function readAgain(queryKey: readonly unknown[]): Promise<void> {
  await act(() => {
    void client.invalidateQueries({ queryKey });
    return Promise.resolve();
  });
}

/** Fills New Task up to the step with 「建立任務」. */
async function fillNewTask(): Promise<void> {
  await stepOne();
  await act(async () => {
    setTaskName("機密任務");
    addDatasetFiles([recordsFile(100)]);
    await finishAll(standIns);
    setCategoryKeys(["classification"]);
    setOutputTypeKeys(["single_label"]);
    setInputTypeKey("single_item");
    classifyEverything();
    setStep("labelConfig");
    await finishAll(standIns);
    setStep("startup");
    setStep("guidelines");
  });
}

/** One page: how it is opened, and its next request once the sign-in is over. */
interface PageCase {
  page: string;
  url: string;
  /** Its h1. */
  title: string;
  user?: SessionUserData;
  refused: string;
  next: (user: UserEvent) => Promise<void>;
}

const ANNOTATION_LIST = `/annotation/annotation-list?task_id=${ANNOTATION_TASK_ID}&role=annotator&run_type=dry_run`;

const PAGES: PageCase[] = [
  {
    page: "the dashboard",
    url: DASHBOARD_PATH,
    title: "儀表板",
    refused: DASHBOARD_ENTRY_ACCESS_URL,
    next: () => readAgain(getGetDashboardEntryAccessQueryKey()),
  },
  {
    page: "the sidebar's task roles",
    url: DASHBOARD_PATH,
    title: "儀表板",
    refused: TASK_ROLE_SUMMARY_URL,
    next: () => readAgain(getGetTaskRoleSummaryQueryKey()),
  },
  {
    page: "the task list",
    url: LIST_PATH,
    title: "任務列表",
    refused: TASKS_URL,
    next: (user) => user.type(screen.getByRole("searchbox"), "任務"),
  },
  {
    page: "New Task's options",
    url: NEW_PATH,
    title: "新增任務",
    refused: OPTIONS_URL,
    next: () => readAgain(getGetTaskCreationOptionsQueryKey()),
  },
  {
    page: "the profile",
    url: "/account/profile",
    title: "個人設定",
    refused: CURRENT_PROFILE_URL,
    next: () => readAgain(getGetCurrentProfileQueryKey()),
  },
  {
    page: "user management",
    url: "/admin/user-management",
    title: "使用者管理",
    user: SAMPLE_ADMIN,
    refused: USERS_URL,
    next: (user) => user.type(screen.getByRole("searchbox"), "Mei"),
  },
  {
    page: "role settings",
    url: "/admin/role-settings",
    title: "角色設定",
    user: SAMPLE_ADMIN,
    refused: ROLE_MATRIX_URL,
    next: () => readAgain(getGetRoleMatrixQueryKey()),
  },
  {
    page: "the annotation list",
    url: ANNOTATION_LIST,
    title: "標記清單",
    refused: ANNOTATION_TASK_URL,
    next: () =>
      readAgain(
        getGetAnnotationTaskQueryKey(ANNOTATION_TASK_ID, "annotator", { runType: "dry_run" }),
      ),
  },
];

/** Opens `url` as `user` and waits for its h1 and for its first reads. */
async function openPage(url: string, title: string, as = SPEC_MEMBER): Promise<UserEvent> {
  sessionAnswers(() => signedIn(as));
  server.use(
    profileHandler(),
    preferencesHandler(),
    usersHandler(),
    roleMatrixHandler(),
    taskDataHandler(annotationTaskData()),
    itemsPageHandler({ items: [itemData()] }),
  );
  openAt(url, client);
  await screen.findByRole("heading", { level: 1, name: title });
  await waitFor(() => {
    expect(client.isFetching()).toBe(0);
  });
  return userEvent.setup();
}

describe("the other pages", () => {
  it.each(PAGES)(
    "$page: the next request leads to the sign-in page, which says why",
    async ({ url, title, user: as, refused: refusedUrl, next }) => {
      const user = await openPage(url, title, as);
      const requests = endSignIn([refusedUrl], "ACCOUNT_SESSION_EXPIRED");
      const failures = watchFailures();

      await next(user);

      await expectSignInPage("登入已過期，請重新登入");
      await settle();
      expect(failures()).toEqual([]);
      expect(requests.count()).toBeGreaterThan(0);
    },
  );

  it("creating a task: the sign-in page says why, without a notice, and it is sent once", async () => {
    const user = await openPage(NEW_PATH, "新增任務");
    await fillNewTask();
    const writes = endSignIn([TASKS_URL]);
    const failures = watchFailures();

    await user.click(await screen.findByRole("button", { name: "建立任務" }));

    await expectSignInPage(INVALID);
    await settle();
    expect(failures()).toEqual([]);
    expect(writes.count()).toBe(1);
  });

  it("saving the settings: the sign-in page says why, without a notice, and it is sent once", async () => {
    const user = await openTask(SETTINGS_URL);
    await user.click(await screen.findByRole("tab", { name: "抽樣設定" }));
    await user.click(await screen.findByRole("button", { name: "編輯抽樣設定" }));
    await user.clear(screen.getByLabelText("最少標記者數"));
    await user.type(screen.getByLabelText("最少標記者數"), "4");
    const writes = endSignIn([settingsUrl("task-sampling")]);
    const failures = watchFailures();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await expectSignInPage(INVALID);
    await settle();
    expect(failures()).toEqual([]);
    expect(writes.count()).toBe(1);
  });
});

describe("the platform does not answer who is signed in", () => {
  const down = () => accountErrorResponse("ACCOUNT_GOOGLE_UNAVAILABLE", 503);

  /** `url` stays refused and the question gets a 503, until the platform is back. */
  function unanswered(url: string): void {
    refuse([url]);
    sessionAnswers(down);
    server.use(http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse(SPEC_MEMBER)));
    asked = 0;
  }

  it("New Task keeps its tab and what was typed, and the next page opens as well", async () => {
    const user = await openPage(NEW_PATH, "新增任務");
    await user.type(await stepOne(), "情感分類");
    unanswered(OPTIONS_URL);

    await readAgain(getGetTaskCreationOptionsQueryKey());
    await waitFor(() => {
      expect(asked).toBe(1);
    });
    await settle();

    expect(currentPath()).toBe(NEW_PATH);
    expect(screen.getByRole("textbox", { name: "任務名稱" })).toHaveValue("情感分類");
    expect(tabNames()).toEqual(["新增任務"]);

    // The next page asks too, and still nobody answers.
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    expect(await screen.findByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
    await waitFor(() => {
      expect(asked).toBe(2);
    });
    await settle();
    expect(currentPath()).toBe(DASHBOARD_PATH);
    expect(tabNames()).toEqual(["新增任務", "儀表板"]);

    await user.click(screen.getByRole("tab", { name: "新增任務" }));
    expect(await stepOne()).toHaveValue("情感分類");
  });

  it("user management shows its failure with Retry, and keeps the search and the tab", async () => {
    const user = await openPage("/admin/user-management", "使用者管理", SAMPLE_ADMIN);
    unanswered(USERS_URL);

    await user.type(screen.getByRole("searchbox"), "Mei");

    expect(await screen.findByRole("button", { name: "重試" })).toBeEnabled();
    await settle();
    expect(currentPath()).toBe("/admin/user-management");
    expect(screen.getByRole("searchbox")).toHaveValue("Mei");
    expect(tabNames()).toEqual(["使用者管理"]);
  });
});

describe("the reason", () => {
  /** The task detail's sign-in ends and the sign-in page says so. */
  async function endOnTask(): Promise<UserEvent> {
    const user = await openTask(DETAIL_URL);
    endSignIn([taskUrl()]);
    await user.click(screen.getByRole("tab", { name: "成員管理" }));
    await expectSignInPage(INVALID);
    return user;
  }

  it("is not there for a tab whose cookies another tab has lost already", async () => {
    const user = await openTask(DETAIL_URL);
    endSignIn([taskUrl()]);
    session = "";

    await user.click(screen.getByRole("tab", { name: "成員管理" }));

    await expectSignInPage(null);
  });

  it("stays out of the URL, the history and the browser's storage", async () => {
    await endOnTask();

    const kept = JSON.stringify([
      window.location.href,
      window.history.state,
      ...[window.localStorage, window.sessionStorage].map((storage) => Object.entries(storage)),
    ]);
    expect(kept).not.toMatch(/SESSION_INVALID|sessionInvalid|驗證失敗/i);
    expect(window.location.search).toBe("");
  });

  it("does not come back when the person signs in again and then signs out", async () => {
    const user = await endOnTask();
    await signInAgain(user);
    server.use(http.delete(CURRENT_SESSION_URL, () => new HttpResponse(null, { status: 204 })));

    await user.click(screen.getByRole("button", { name: "登出" }));

    await expectSignInPage(null);
  });
});

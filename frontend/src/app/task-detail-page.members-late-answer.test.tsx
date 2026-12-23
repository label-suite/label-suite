/**
 * A member action whose answer comes after the person has gone (spec
 * task-invitations 「登出之後下一個人看不到」, applied to every action of member
 * management): signed out, or another account signed in from another browser tab.
 * Whoever is here by then hears nothing of it. Through the real router, guards
 * and shell; the CSRF cookie's value stands for the session.
 */
import { act, configure, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetSessionEnd } from "@/api/session-end";
import { rememberSession } from "@/api/session-watch";
import type { SessionUserData } from "@/api/generated/label-suite.schemas";
import { getToastSnapshot } from "@/features/app-shell/toast-store";
import {
  envelope,
  impactData,
  leaderRow,
  memberRow,
  memberUrl,
  overviewData,
  searchItem,
} from "@/features/task-management/task-detail/members/member-fixtures.test-helper";
import { taskData } from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { server } from "@/test/msw-server";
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

import { DETAIL_URL, answerTask, openAt } from "./task-detail-page.test-helper";

const MEMBERS_URL = `${DETAIL_URL}&tab=member-management`;
const OTHER: SessionUserData = { ...SAMPLE_ADMIN, role: "user", name: "帳號乙" };
const HUA = memberRow({ name: "林小華" });
const OFF = memberRow({ name: "吳大同", status: "disabled" });

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20_000 });

/** Who is signed in on this browser. */
let person: SessionUserData | null = null;
let sessions = 0;
/** Lets the held answer of the member action go. */
let release: () => void = () => undefined;
/** Whether the action reached the platform, and whether its answer left it. */
let write = { arrived: false, answered: false };

function signedInAs(who: SessionUserData): void {
  person = who;
  sessions += 1;
}

beforeEach(() => {
  signedInAs(SPEC_MEMBER);
  write = { arrived: false, answered: false };
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const held = (answer: () => Response) => async () => {
    write.arrived = true;
    await wait;
    write.answered = true;
    return answer();
  };
  vi.spyOn(document, "cookie", "get").mockImplementation(() =>
    person === null ? "" : `__Host-ls_csrf=session-${String(sessions)}`,
  );
  answerTask(taskData());
  const refused = () => accountErrorResponse("AUTH_REQUIRED", 401);
  server.use(
    http.get(CURRENT_SESSION_URL, () =>
      person === null ? refused() : HttpResponse.json(sessionBody(person)),
    ),
    http.post(SESSION_REFRESH_URL, refused),
    http.post(SESSIONS_URL, () => {
      signedInAs(OTHER);
      return sessionCreatedResponse(OTHER);
    }),
    http.delete(CURRENT_SESSION_URL, () => {
      person = null;
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(memberUrl("task-member-overview"), () =>
      HttpResponse.json(envelope(overviewData([leaderRow(), HUA, OFF]))),
    ),
    http.get(memberUrl(`task-membership-impacts/${HUA.id}`), () =>
      HttpResponse.json(envelope(impactData())),
    ),
    http.delete(
      memberUrl(`task-memberships/${HUA.id}`),
      held(() => new HttpResponse(null, { status: 204 })),
    ),
    http.get(memberUrl("task-member-search"), () =>
      HttpResponse.json(envelope({ items: [searchItem({ name: "陳小明" })] })),
    ),
    http.post(
      memberUrl("task-memberships"),
      held(() => HttpResponse.json(envelope(HUA), { status: 201 })),
    ),
    http.post(
      memberUrl("task-member-invitations"),
      held(() => HttpResponse.json(envelope(HUA), { status: 201 })),
    ),
    http.put(
      memberUrl("task-membership-statuses/:id"),
      held(() => HttpResponse.json(envelope(HUA))),
    ),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  forgetSessionEnd();
  rememberSession(null);
});

/** Presses `button`, and `confirm` in the confirmation that follows. */
async function confirmed(user: UserEvent, button: string, confirm: string): Promise<void> {
  await user.click(await screen.findByRole("button", { name: button }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: confirm }));
}

/** Signs out in the shell, and the other person signs in on the same page. */
async function signOutAndIn(user: UserEvent): Promise<void> {
  // An open confirmation covers the button; its request is out, so it is pressed all the same.
  act(() => {
    screen.getByRole("button", { name: "登出", hidden: true }).click();
  });
  await user.type(await screen.findByLabelText("電子郵件"), "other@example.com");
  await user.type(screen.getByLabelText("密碼"), "any-phrase");
  await user.click(screen.getByRole("button", { name: "登入" }));
  await screen.findByRole("heading", { level: 1, name: "儀表板" });
}

const ACTIONS: Array<[string, (user: UserEvent) => Promise<void>]> = [
  ["移除", (user) => confirmed(user, "移除林小華（標記員）", "移除")],
  ["停用", (user) => confirmed(user, "停用林小華（標記員）", "停用")],
  [
    "啟用",
    async (user) => {
      await user.click(await screen.findByRole("button", { name: "啟用吳大同（標記員）" }));
    },
  ],
  [
    "加入任務",
    async (user) => {
      await user.type(await screen.findByRole("searchbox", { name: "搜尋平台成員" }), "陳小明");
      await user.click(await screen.findByRole("button", { name: "以標記員加入陳小明" }));
    },
  ],
  [
    "寄送邀請",
    async (user) => {
      await user.type(
        await screen.findByRole("textbox", { name: "邀請的電子郵件" }),
        "new@example.com",
      );
      await user.click(screen.getByRole("button", { name: "寄送邀請" }));
    },
  ],
];

const CHANGES: Array<[string, (user: UserEvent) => Promise<void>]> = [
  ["a sign-out", signOutAndIn],
  [
    "a change of account",
    () => {
      signedInAs(OTHER);
      return Promise.resolve();
    },
  ],
];

describe.each(CHANGES)("a member action answered after %s", (_change, leave) => {
  it.each(ACTIONS)("%s: the next person hears nothing of it", async (_action, press) => {
    const user = userEvent.setup();
    openAt(MEMBERS_URL);
    await press(user);
    await waitFor(() => {
      expect(write.arrived).toBe(true);
    });

    await leave(user);
    release();
    await waitFor(() => {
      expect(write.answered).toBe(true);
    });
    // The next person is on the page, and what follows the answer had its turn.
    expect(await screen.findByText(OTHER.name)).toBeInTheDocument();
    await act(() => new Promise((resolve) => setTimeout(resolve, 150)));

    expect(getToastSnapshot()).toBeNull();
  });
});

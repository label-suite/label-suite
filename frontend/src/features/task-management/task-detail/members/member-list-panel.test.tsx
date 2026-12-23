/**
 * The member list's actions (spec task-members 「停用與移除前先試算影響並二次確認」
 * 「確認視窗的內文依角色、動作與試算結果」「最後一位啟用中的專案負責人不能停用或
 * 移除」; ui-design §成員操作的狀態; clarification Q5, Q13).
 */
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaskMemberData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import { TASK_ID } from "../task-detail-fixtures.test-helper";
import { settingsBody, settingsData, settingsUrl } from "../settings/settings-fixtures.test-helper";
import {
  envelope,
  impactData,
  leaderRow,
  memberError,
  memberRow,
  memberUrl,
  overviewData,
  renderMembers,
  reviewerRow,
} from "./member-fixtures.test-helper";
import { MemberListPanel } from "./member-list-panel";
import { useMemberActions } from "./use-member-actions";
import { useMemberList } from "./use-member-list";
import { useMemberListParams } from "./use-member-list-params";

function Panel({ rows, notify }: { rows: TaskMemberData[]; notify: () => void }) {
  const actions = useMemberActions(TASK_ID);
  const pages = useMemberListParams();
  return (
    <MemberListPanel
      taskId={TASK_ID}
      members={{ items: rows, total: rows.length, limit: 20, offset: 0, hasMore: false }}
      paging={false}
      pages={pages}
      canManageMembers
      invitationAvailable
      actions={actions}
      notify={notify}
      onAccessLoss={vi.fn()}
    />
  );
}

function setup(rows: TaskMemberData[]) {
  const notify = vi.fn();
  const view = renderMembers(<Panel rows={rows} notify={notify} />);
  return { ...view, notify };
}

/** The panel over a real overview read, so a refetch of the list shows as a request. */
function ReadingPanel({ notify }: { notify: () => void }) {
  const actions = useMemberActions(TASK_ID);
  const pages = useMemberListParams();
  const read = useMemberList(TASK_ID, pages);
  if (read.overview === null) return null;
  return (
    <MemberListPanel
      taskId={TASK_ID}
      members={read.overview.members}
      paging={false}
      pages={pages}
      canManageMembers
      invitationAvailable={read.overview.invitationAvailable}
      actions={actions}
      notify={notify}
      onAccessLoss={vi.fn()}
    />
  );
}

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

const HUA = memberRow({ name: "林小華" });

function impactHandler(answer: () => Response) {
  const asked = vi.fn();
  server.use(
    http.get(memberUrl(`task-membership-impacts/${HUA.id}`), () => {
      asked();
      return answer();
    }),
  );
  return asked;
}

describe("MemberListPanel", () => {
  it("checks the impact, then asks to disable and puts focus back on 停用 after 取消", async () => {
    impactHandler(() => HttpResponse.json(envelope(impactData())));
    const { user } = setup([leaderRow(), HUA]);
    const disable = screen.getByRole("button", { name: "停用林小華（標記員）" });

    await user.click(disable);

    const dialog = await screen.findByRole("alertdialog", { name: "停用林小華（標記員）？" });
    expect(dialog).not.toHaveTextContent("筆還沒送出的作業");
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => {
      expect(disable).toHaveFocus();
    });
  });

  it("disables after the confirmation, notifies and puts focus on the row's 移除", async () => {
    impactHandler(() => HttpResponse.json(envelope(impactData())));
    const sent: unknown[] = [];
    server.use(
      http.put(memberUrl(`task-membership-statuses/${HUA.id}`), async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(envelope({ ...HUA, status: "disabled" }));
      }),
    );
    const { user, notify } = setup([leaderRow(), HUA]);

    await user.click(screen.getByRole("button", { name: "停用林小華（標記員）" }));
    await user.click(await screen.findByRole("button", { name: "停用" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: "成員設定已更新" }));
    });
    expect(sent).toEqual([{ status: "disabled" }]);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "移除林小華（標記員）" })).toHaveFocus();
    });
  });

  it("does not open the dialog when the impact check fails", async () => {
    impactHandler(() => memberError(500, "INTERNAL_ERROR"));
    const { user, notify } = setup([leaderRow(), HUA]);

    await user.click(screen.getByRole("button", { name: "移除林小華（標記員）" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "error",
          message: "沒辦法確認這個操作的影響，請稍後再試。",
        }),
      );
    });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("warns with the stored minimum annotators when the annotators fall short", async () => {
    impactHandler(() => HttpResponse.json(envelope(impactData({ annotatorShortfall: true }))));
    const base = settingsData();
    server.use(
      http.get(settingsUrl("task-settings-detail"), () =>
        HttpResponse.json(
          settingsBody({ ...base, sampling: { ...base.sampling, minAnnotators: 3 } }),
        ),
      ),
    );
    const { user } = setup([leaderRow(), HUA]);

    await user.click(screen.getByRole("button", { name: "停用林小華（標記員）" }));

    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "停用後啟用中的標記員少於 3 位，之後發布會被擋下。",
    );
  });

  it("says a reviewer with nothing pending leaves the roster on removal", async () => {
    const mei = reviewerRow({ name: "林美華" });
    server.use(
      http.get(memberUrl(`task-membership-impacts/${mei.id}`), () =>
        HttpResponse.json(envelope(impactData())),
      ),
    );
    const { user } = setup([leaderRow(), mei]);

    await user.click(screen.getByRole("button", { name: "移除林美華（審核員）" }));

    const dialog = await screen.findByRole("alertdialog", { name: "移除林美華（審核員）？" });
    expect(dialog).toHaveTextContent("他會移出審核設定的名單。");
    expect(dialog).not.toHaveTextContent("筆待審會退回");
  });

  it("enables straight away", async () => {
    const off = memberRow({ name: "林小華", status: "disabled" });
    const asked = impactHandler(() => HttpResponse.json(envelope(impactData())));
    server.use(
      http.put(memberUrl(`task-membership-statuses/${off.id}`), () =>
        HttpResponse.json(envelope({ ...off, status: "active" })),
      ),
    );
    const { user, notify } = setup([leaderRow(), off]);

    await user.click(screen.getByRole("button", { name: "啟用林小華（標記員）" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: "成員設定已更新" }));
    });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(asked).not.toHaveBeenCalled();
  });

  it("words a refused action by code alone", async () => {
    impactHandler(() => HttpResponse.json(envelope(impactData())));
    server.use(
      http.delete(memberUrl(`task-memberships/${HUA.id}`), () => memberError(404, "NOT_FOUND")),
    );
    const { user, notify } = setup([leaderRow(), HUA]);

    await user.click(screen.getByRole("button", { name: "移除林小華（標記員）" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "移除" }),
    );

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "warning",
          message: "這位成員的狀態已經改變，清單已更新。",
        }),
      );
    });
    expect(document.body.textContent).not.toMatch(/CANARY-/);
  });

  it("never asks about the last active project leader", async () => {
    const asked = impactHandler(() => HttpResponse.json(envelope(impactData())));
    const { user } = setup([leaderRow({ name: "王小明" }), HUA]);

    await user.click(screen.getByRole("button", { name: "停用王小明（專案負責人）" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(asked).not.toHaveBeenCalled();
  });

  it("writes the page to mm_page", async () => {
    const { user } = renderMembers(
      <PagedPanel />,
      `/task-management/task-detail?task_id=${TASK_ID}&tab=member-management`,
    );

    await user.click(screen.getByRole("button", { name: "2" }));

    expect(await screen.findByText("共 25 筆 · 第 2 / 2 頁")).toBeInTheDocument();
  });

  it("sets its title in the shared card heading (#1176)", () => {
    setup([]);

    expect(screen.getByRole("heading", { level: 2, name: "目前成員清單" })).toHaveClass(
      "heading-card",
      "text-foreground",
    );
  });

  it("names the pagination 成員清單分頁, shows 每頁顯示 and counts one page when nobody is listed", () => {
    setup([]);

    const bar = screen.getByRole("navigation", { name: "成員清單分頁" });
    expect(within(bar).getByText("每頁顯示")).toBeVisible();
    expect(within(bar).getByText("共 0 筆 · 第 1 / 1 頁")).toBeVisible();
  });
});

const INVITED = memberRow({
  kind: "invitation",
  status: "invited",
  name: null,
  email: "new@example.com",
});
const RESEND_URL = memberUrl(`task-member-invitations/${INVITED.id}/task-member-invitation-mails`);

/** Renders the panel over a counted overview read and waits until the rows are there. */
async function reading(rows: () => TaskMemberData[], invitationAvailable = () => true) {
  const reads = vi.fn();
  server.use(
    http.get(memberUrl("task-member-overview"), () => {
      reads();
      return HttpResponse.json(
        envelope(overviewData(rows(), { invitationAvailable: invitationAvailable() })),
      );
    }),
  );
  const notify = vi.fn();
  const view = renderMembers(<ReadingPanel notify={notify} />);
  await screen.findByRole("table");
  return { ...view, notify, reads };
}

describe("MemberListPanel 重寄邀請", () => {
  const NAMES = { "zh-TW": /^重寄邀請給/, en: /^Resend invite to/ } as const;
  const SAYS = {
    sent: {
      "zh-TW": "邀請已重寄，先前的連結已失效",
      en: "Invitation resent. The previous link no longer works",
    },
    notSent: {
      "zh-TW": "邀請沒有寄出，請稍後再試。",
      en: "The invitation was not sent. Please try again later.",
    },
    changed: {
      "zh-TW": "這位成員的狀態已經改變，清單已更新。",
      en: "This member's status has changed. The list has been refreshed.",
    },
    failed: {
      "zh-TW": "操作失敗，請稍後再試。",
      en: "The action failed. Please try again later.",
    },
  } as const;
  const OUTCOMES = [
    [
      "201",
      "sent",
      "success",
      true,
      () => HttpResponse.json(envelope({ ...INVITED }), { status: 201 }),
    ],
    ["503", "notSent", "error", false, () => memberError(503, "TASK_MEMBER_INVITATION_NOT_SENT")],
    ["404", "changed", "warning", true, () => memberError(404, "NOT_FOUND")],
    ["500", "failed", "error", true, () => memberError(500, "INTERNAL_ERROR")],
  ] as const;

  describe.each(["zh-TW", "en"] as const)("重寄的結果各有一句 (%s)", (language) => {
    it.each(OUTCOMES)("%s", async (_status, said, variant, readAgain, answer) => {
      await changeInterfaceLanguage(language);
      server.use(http.post(RESEND_URL, answer));
      const { user, notify, reads } = await reading(() => [leaderRow(), INVITED]);
      const before = reads.mock.calls.length;
      const resend = screen.getByRole("button", { name: NAMES[language] });

      await user.click(resend);

      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      await waitFor(() => {
        expect(notify).toHaveBeenCalledExactlyOnceWith({
          variant,
          message: SAYS[said][language],
          placement: "bottom-end",
        });
      });
      await waitFor(() => {
        expect(reads.mock.calls.length).toBe(before + (readAgain ? 1 : 0));
      });
      if (said === "changed") {
        expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
      } else {
        expect(resend).toHaveFocus();
      }
      expect(resend).not.toHaveAttribute("aria-busy");
      expect(document.body.textContent).not.toMatch(/CANARY-/);
    });
  });

  it("sends one request for a double press, and waits with 移除 blocked", async () => {
    const sent = vi.fn();
    let release: () => void = () => undefined;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.post(RESEND_URL, async () => {
        sent();
        await wait;
        return HttpResponse.json(envelope(INVITED), { status: 201 });
      }),
    );
    const { user, notify } = await reading(() => [leaderRow(), INVITED]);
    const resend = screen.getByRole("button", { name: NAMES["zh-TW"] });

    await user.dblClick(resend);
    await user.keyboard("{Enter}");

    expect(resend).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "移除new@example.com（標記員）" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    release();
    await waitFor(() => {
      expect(notify).toHaveBeenCalledOnce();
    });
    expect(sent).toHaveBeenCalledOnce();
  });

  it("沒有寄信服務時不能重寄: sends nothing, and says why once the list was read again", async () => {
    let mail = true;
    const sent = vi.fn();
    server.use(
      http.post(RESEND_URL, () => {
        sent();
        mail = false;
        return memberError(409, "TASK_MEMBER_INVITATION_UNAVAILABLE");
      }),
    );
    const { user, notify } = await reading(
      () => [leaderRow(), INVITED],
      () => mail,
    );
    const resend = screen.getByRole("button", { name: NAMES["zh-TW"] });

    await user.click(resend);

    const reason = await screen.findByTestId("member-resend-no-mail");
    expect(reason).toHaveTextContent("這個平台沒有設定寄信服務，無法重寄邀請。");
    expect(resend).toHaveAttribute("aria-describedby", reason.id);
    expect(resend).toHaveFocus();
    expect(notify).toHaveBeenCalledExactlyOnceWith({
      variant: "error",
      message: "這個平台沒有設定寄信服務，無法重寄邀請。",
      placement: "bottom-end",
    });
    await user.click(resend);
    expect(sent).toHaveBeenCalledOnce();
  });

  it("同時重寄兩列互不影響: a change of page leaves the waiting row alone", async () => {
    const other = memberRow({ ...INVITED, id: "0f6c2d1a-0000-4000-8000-0000000000bb" });
    other.email = "other@example.com";
    const release: Record<string, () => void> = {};
    const sent: string[] = [];
    server.use(
      http.post(
        memberUrl("task-member-invitations/:id/task-member-invitation-mails"),
        async ({ params }) => {
          const id = String(params.id);
          sent.push(id);
          await new Promise<void>((resolve) => {
            release[id] = resolve;
          });
          return HttpResponse.json(envelope(INVITED), { status: 201 });
        },
      ),
    );
    const notify = vi.fn();
    const { user } = renderMembers(<PagedPanel rows={[INVITED, other]} notify={notify} />);
    const first = () => screen.getByRole("button", { name: "重寄邀請給new@example.com（標記員）" });
    const second = () =>
      screen.getByRole("button", { name: "重寄邀請給other@example.com（標記員）" });

    await user.click(first());
    await user.click(second());
    await user.click(screen.getByRole("button", { name: "2" }));
    await screen.findByText("共 25 筆 · 第 2 / 2 頁");
    expect(screen.queryByRole("button", { name: /^重寄邀請給/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "1" }));
    await screen.findByText("共 25 筆 · 第 1 / 2 頁");
    release[other.id]?.();

    await waitFor(() => {
      expect(second()).not.toHaveAttribute("aria-busy");
    });
    expect(first()).toHaveAttribute("aria-busy", "true");
    await user.click(first());
    release[INVITED.id]?.();
    await waitFor(() => {
      expect(first()).not.toHaveAttribute("aria-busy");
    });
    expect(sent).toEqual([INVITED.id, other.id]);
    expect(notify).toHaveBeenCalledTimes(2);
  });
});

describe("MemberListPanel 移除邀請", () => {
  const WORDS = {
    "zh-TW": {
      button: "移除new@example.com（標記員）",
      title: "移除new@example.com（標記員）？",
      body: "要移除寄給 new@example.com 的標記員邀請嗎？移除之後，信裡的連結就不能再用來加入這個任務。",
      cancel: "取消",
      remove: "移除",
      done: "成員設定已更新",
      heading: "目前成員清單",
    },
    en: {
      button: "Remove new@example.com (Annotator)",
      title: "Remove new@example.com (Annotator)?",
      body: "Remove the annotator invitation sent to new@example.com? The link in the email will no longer let them join this task.",
      cancel: "Cancel",
      remove: "Remove",
      done: "Member setting updated",
      heading: "Current members",
    },
  } as const;

  it.each([
    ["zh-TW", "invited"],
    ["zh-TW", "invitation_expired"],
    ["en", "invited"],
    ["en", "invitation_expired"],
  ] as const)(
    "[03-03-S422] 移除邀請有自己的確認句子 (%s, %s): no word about work, then the row is gone",
    async (language, status) => {
      await changeInterfaceLanguage(language);
      const words = WORDS[language];
      const invitation = { ...INVITED, status };
      let there = true;
      server.use(
        http.delete(memberUrl(`task-member-invitations/${invitation.id}`), () => {
          there = false;
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const { user, notify } = await reading(() =>
        there ? [leaderRow(), invitation] : [leaderRow()],
      );
      const trigger = screen.getByRole("button", { name: words.button });

      await user.click(trigger);
      const dialog = await screen.findByRole("alertdialog", { name: words.title });
      expect(dialog).toHaveAccessibleDescription(words.body);
      expect(within(dialog).queryByRole("note")).not.toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: words.cancel })).toHaveFocus();
      await user.click(within(dialog).getByRole("button", { name: words.cancel }));
      await waitFor(() => {
        expect(trigger).toHaveFocus();
      });
      expect(there).toBe(true);

      await user.click(trigger);
      await user.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", { name: words.remove }),
      );

      await waitFor(() => {
        expect(screen.queryByRole("button", { name: words.button })).not.toBeInTheDocument();
      });
      expect(notify).toHaveBeenCalledExactlyOnceWith({
        variant: "success",
        message: words.done,
        placement: "bottom-end",
      });
      expect(screen.getByRole("heading", { name: words.heading })).toHaveFocus();
    },
  );

  it("移除一筆剛被接受的邀請: a warning, the list again, and focus on its title", async () => {
    let accepted = false;
    server.use(
      http.delete(memberUrl(`task-member-invitations/${INVITED.id}`), () => {
        accepted = true;
        return memberError(404, "NOT_FOUND");
      }),
    );
    const { user, notify } = await reading(() =>
      accepted ? [leaderRow(), memberRow({ name: "林小華" })] : [leaderRow(), INVITED],
    );

    await user.click(screen.getByRole("button", { name: "移除new@example.com（標記員）" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "移除" }),
    );

    expect(await screen.findByRole("button", { name: "停用林小華（標記員）" })).toBeVisible();
    expect(notify).toHaveBeenCalledExactlyOnceWith({
      variant: "warning",
      message: "這位成員的狀態已經改變，清單已更新。",
      placement: "bottom-end",
    });
    expect(screen.getByRole("heading", { name: "目前成員清單" })).toHaveFocus();
  });

  it("goes back to 移除 after any other failure", async () => {
    server.use(
      http.delete(memberUrl(`task-member-invitations/${INVITED.id}`), () =>
        memberError(500, "INTERNAL_ERROR"),
      ),
    );
    const { user, notify } = await reading(() => [leaderRow(), INVITED]);
    const trigger = screen.getByRole("button", { name: "移除new@example.com（標記員）" });

    await user.click(trigger);
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "移除" }),
    );

    await waitFor(() => {
      expect(notify).toHaveBeenCalledExactlyOnceWith({
        variant: "error",
        message: "操作失敗，請稍後再試。",
        placement: "bottom-end",
      });
    });
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });
});

describe("MemberListPanel 500 and cancel", () => {
  const FAILURES = [
    [
      "zh-TW",
      "操作失敗，請稍後再試。",
      "停用林小華（標記員）",
      "停用",
      "移除林小華（標記員）",
      "移除",
    ],
    [
      "en",
      "The action failed. Please try again later.",
      /^Disable 林小華/,
      "Disable",
      /^Remove 林小華/,
      "Remove",
    ],
  ] as const;

  describe.each(FAILURES)(
    "%s",
    (language, sentence, disableName, disableConfirm, removeName, removeConfirm) => {
      /** Renders the panel over a counted overview read and waits until the rows are there. */
      async function ready() {
        await changeInterfaceLanguage(language);
        impactHandler(() => HttpResponse.json(envelope(impactData())));
        const reads = vi.fn();
        server.use(
          http.get(memberUrl("task-member-overview"), () => {
            reads();
            return HttpResponse.json(envelope(overviewData([leaderRow(), HUA])));
          }),
        );
        const notify = vi.fn();
        const view = renderMembers(<ReadingPanel notify={notify} />);
        await screen.findByRole("button", { name: removeName });
        return { ...view, notify, reads };
      }

      it(`[03-03-S412] a 500 on 停用 says the action failed, keeps the member and the focus (${language})`, async () => {
        server.use(
          http.put(memberUrl(`task-membership-statuses/${HUA.id}`), () =>
            memberError(500, "INTERNAL_ERROR"),
          ),
        );
        const { user, notify, reads } = await ready();
        const before = reads.mock.calls.length;
        const trigger = screen.getByRole("button", { name: disableName });

        await user.click(trigger);
        const dialog = await screen.findByRole("alertdialog");
        await user.click(within(dialog).getByRole("button", { name: disableConfirm }));

        await waitFor(() => {
          expect(notify).toHaveBeenCalledWith(
            expect.objectContaining({ variant: "error", message: sentence }),
          );
        });
        await waitFor(() => {
          expect(trigger).toHaveFocus();
        });
        expect(screen.getByRole("button", { name: removeName })).toBeVisible();
        expect(reads.mock.calls.length).toBe(before);
        expect(document.body.textContent).not.toMatch(/CANARY-/);
      });

      it(`[03-03-S412] a 500 on 移除 says the action failed, keeps the member and the focus (${language})`, async () => {
        server.use(
          http.delete(memberUrl(`task-memberships/${HUA.id}`), () =>
            memberError(500, "INTERNAL_ERROR"),
          ),
        );
        const { user, notify, reads } = await ready();
        const before = reads.mock.calls.length;
        const trigger = screen.getByRole("button", { name: removeName });

        await user.click(trigger);
        const dialog = await screen.findByRole("alertdialog");
        await user.click(within(dialog).getByRole("button", { name: removeConfirm }));

        await waitFor(() => {
          expect(notify).toHaveBeenCalledWith(
            expect.objectContaining({ variant: "error", message: sentence }),
          );
        });
        await waitFor(() => {
          expect(trigger).toHaveFocus();
        });
        expect(screen.getByRole("button", { name: disableName })).toBeVisible();
        expect(reads.mock.calls.length).toBe(before);
        expect(document.body.textContent).not.toMatch(/CANARY-/);
      });
    },
  );

  it("[03-03-S411] cancelling the disable confirmation sends no status or remove request", async () => {
    impactHandler(() => HttpResponse.json(envelope(impactData())));
    const sent = vi.fn();
    server.use(
      http.put(memberUrl(`task-membership-statuses/${HUA.id}`), () => {
        sent();
        return HttpResponse.json(envelope({ ...HUA, status: "disabled" }));
      }),
      http.delete(memberUrl(`task-memberships/${HUA.id}`), () => {
        sent();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user } = setup([leaderRow(), HUA]);

    await user.click(screen.getByRole("button", { name: "停用林小華（標記員）" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "取消" }));

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(sent).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "移除林小華（標記員）" })).toBeVisible();
  });
});

/** Two pages of members: `rows`, then a project leader. */
function PagedPanel({
  rows = [leaderRow()],
  notify = vi.fn(),
}: {
  rows?: TaskMemberData[];
  notify?: () => void;
}) {
  const actions = useMemberActions(TASK_ID);
  const pages = useMemberListParams();
  const items = pages.params.page === 1 ? rows : [leaderRow()];
  return (
    <MemberListPanel
      taskId={TASK_ID}
      members={{ items, total: 25, limit: 20, offset: 0, hasMore: true }}
      paging={false}
      pages={pages}
      canManageMembers
      invitationAvailable
      actions={actions}
      notify={notify}
      onAccessLoss={vi.fn()}
    />
  );
}

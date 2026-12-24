/**
 * The member list changing its page while a row's impact is being checked
 * (list-page-stays-mounted specs/task-detail 「換頁時放棄影響試算」): the panel
 * stays on screen, so the check of a person who is no longer shown is dropped.
 */
import { act, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import type { TaskMemberData } from "@/api/generated/label-suite.schemas";
import { server } from "@/test/msw-server";

import { TASK_ID } from "../task-detail-fixtures.test-helper";
import {
  envelope,
  impactData,
  memberError,
  memberRow,
  memberUrl,
  renderMembers,
} from "./member-fixtures.test-helper";
import { MemberListPanel } from "./member-list-panel";
import { useMemberActions } from "./use-member-actions";
import { useMemberListParams } from "./use-member-list-params";

const HUA = memberRow({ name: "林小華" });
const MEI = memberRow({ name: "陳美" });
const OFF = memberRow({ name: "吳大同", status: "disabled" });

interface PagedProps {
  first: TaskMemberData[];
  notify: () => void;
  onAccessLoss: () => void;
}

/** Two pages of members: `first`, then MEI. */
function Paged({ first, notify, onAccessLoss }: PagedProps) {
  const actions = useMemberActions(TASK_ID);
  const pages = useMemberListParams();
  const items = pages.params.page === 1 ? first : [MEI];
  return (
    <MemberListPanel
      taskId={TASK_ID}
      members={{ items, total: 21, limit: 20, offset: 0, hasMore: true }}
      paging={false}
      pages={pages}
      canManageMembers
      invitationAvailable
      actions={actions}
      notify={notify}
      onAccessLoss={onAccessLoss}
    />
  );
}

/** Answers a check or a write of `row` once the returned function is called. */
function heldAnswer(url: string, method: "get" | "put", answer: () => Response): () => void {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http[method](url, async () => {
      await wait;
      return answer();
    }),
  );
  return release;
}

function heldImpact(
  row: TaskMemberData,
  answer: () => Response = () => HttpResponse.json(envelope(impactData())),
): () => void {
  return heldAnswer(memberUrl(`task-membership-impacts/${row.id}`), "get", answer);
}

function setup(first: TaskMemberData[] = [HUA]) {
  const notify = vi.fn();
  const onAccessLoss = vi.fn();
  const view = renderMembers(<Paged first={first} notify={notify} onAccessLoss={onAccessLoss} />);
  const goToSecond = async () => {
    await view.user.click(screen.getByRole("button", { name: "2" }));
    await screen.findByText("陳美");
  };
  return { ...view, notify, onAccessLoss, goToSecond };
}

/** Lets an answer that was just released arrive. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

describe("換頁時放棄影響試算", () => {
  it("opens no dialog for the person left behind, and leaves the new page's check alone", async () => {
    const releaseHua = heldImpact(HUA);
    const releaseMei = heldImpact(MEI);
    const { user, notify, goToSecond } = setup();

    await user.click(screen.getByRole("button", { name: "停用林小華（標記員）" }));
    await goToSecond();
    const disable = screen.getByRole("button", { name: "停用陳美（標記員）" });
    expect(disable).not.toHaveAttribute("aria-busy", "true");
    await user.click(disable);
    expect(disable).toHaveAttribute("aria-busy", "true");

    releaseHua();
    await settle();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(disable).toHaveAttribute("aria-busy", "true");

    releaseMei();
    expect(
      await screen.findByRole("alertdialog", { name: "停用陳美（標記員）？" }),
    ).toBeInTheDocument();
    expect(notify).not.toHaveBeenCalled();
  });

  it("shows no loading on the row when the page comes back while the dropped check is out", async () => {
    const release = heldImpact(HUA);
    const { user, goToSecond } = setup();

    await user.click(screen.getByRole("button", { name: "停用林小華（標記員）" }));
    await goToSecond();
    await user.click(screen.getByRole("button", { name: "1" }));

    expect(await screen.findByRole("button", { name: "停用林小華（標記員）" })).not.toHaveAttribute(
      "aria-busy",
      "true",
    );
    release();
    await settle();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it.each([
    ["a failure is still told", 500, "INTERNAL_ERROR", 1, 0],
    ["a lost permission is still the page's", 403, "PERMISSION_DENIED", 0, 1],
  ] as const)("%s", async (_name, status, code, told, lost) => {
    const release = heldImpact(HUA, () => memberError(status, code));
    const { user, notify, onAccessLoss, goToSecond } = setup();

    await user.click(screen.getByRole("button", { name: "停用林小華（標記員）" }));
    await goToSecond();
    release();

    await waitFor(() => {
      expect([notify.mock.calls.length, onAccessLoss.mock.calls.length]).toEqual([told, lost]);
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("an 「啟用」 that is out goes on, and its end does not stop the new page's check", async () => {
    const releaseOff = heldAnswer(memberUrl(`task-membership-statuses/${OFF.id}`), "put", () =>
      HttpResponse.json(envelope({ ...OFF, status: "active" })),
    );
    heldImpact(MEI);
    const { user, notify, goToSecond } = setup([OFF]);

    await user.click(screen.getByRole("button", { name: "啟用吳大同（標記員）" }));
    await goToSecond();
    const disable = screen.getByRole("button", { name: "停用陳美（標記員）" });
    await user.click(disable);
    releaseOff();

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: "成員設定已更新" }));
    });
    expect(disable).toHaveAttribute("aria-busy", "true");
  });

  it("a dialog already open stays", async () => {
    const release = heldImpact(HUA);
    const { user } = setup();
    release();
    await user.click(screen.getByRole("button", { name: "停用林小華（標記員）" }));
    await screen.findByRole("alertdialog", { name: "停用林小華（標記員）？" });

    // The dialog covers the page bar; the page changes from outside, as Back would.
    act(() => {
      screen.getByRole("button", { name: "2", hidden: true }).click();
    });

    await screen.findByText("陳美");
    expect(screen.getByRole("alertdialog", { name: "停用林小華（標記員）？" })).toBeInTheDocument();
  });
});

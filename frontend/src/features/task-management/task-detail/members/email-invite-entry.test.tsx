/**
 * 「電子郵件邀請」 (spec task-invitations 「電子郵件邀請的畫面」; approved screen 8;
 * ui-design W6): the shape stops the send with the field's message, the
 * duplicate and not-sent messages go under the field by code, success clears
 * the field, and without a mail service the three controls are disabled.
 */
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { server } from "@/test/msw-server";

import { TASK_ID } from "../task-detail-fixtures.test-helper";
import { EmailInviteEntry } from "./email-invite-entry";
import {
  envelope,
  memberError,
  memberRow,
  memberUrl,
  renderMembers,
} from "./member-fixtures.test-helper";
import { useMemberActions } from "./use-member-actions";

function Entry({ available, notify }: { available: boolean; notify: () => void }) {
  const actions = useMemberActions(TASK_ID);
  return (
    <EmailInviteEntry
      available={available}
      actions={actions}
      notify={notify}
      onAccessLoss={vi.fn()}
    />
  );
}

function setup(available = true) {
  const notify = vi.fn();
  const view = renderMembers(<Entry available={available} notify={notify} />);
  return { ...view, notify };
}

function field() {
  return screen.getByLabelText("邀請的電子郵件");
}

function inviteHandler(answer: () => Response): unknown[] {
  const sent: unknown[] = [];
  server.use(
    http.post(memberUrl("task-member-invitations"), async ({ request }) => {
      sent.push(await request.json());
      return answer();
    }),
  );
  return sent;
}

describe("EmailInviteEntry", () => {
  it("stops a malformed Email under the field and sends nothing", async () => {
    const sent = inviteHandler(() => HttpResponse.json(envelope(memberRow()), { status: 201 }));
    const { user, notify } = setup();
    await user.type(field(), "abc");

    await user.click(screen.getByRole("button", { name: "寄送邀請" }));

    const error = screen.getByTestId("member-invite-error");
    expect(error).toHaveTextContent("請輸入有效的電子郵件");
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(field().getAttribute("aria-describedby")).toBe(error.id);
    expect(field()).toHaveFocus();
    expect(sent).toEqual([]);
    expect(notify).not.toHaveBeenCalled();

    await user.type(field(), "@example.com");
    expect(screen.queryByTestId("member-invite-error")).not.toBeInTheDocument();
  });

  it("words a duplicate under the field with the role, never the backend's message", async () => {
    inviteHandler(() => memberError(409, "TASK_MEMBER_DUPLICATE"));
    const { user } = setup();
    await user.selectOptions(
      screen.getByRole("combobox", { name: "要指派的任務角色" }),
      "reviewer",
    );
    await user.type(field(), "r@example.com");

    await user.click(screen.getByRole("button", { name: "寄送邀請" }));

    expect(await screen.findByTestId("member-invite-error")).toHaveTextContent(
      "這個電子郵件已經以審核員受邀或加入，不能重複邀請。",
    );
    expect(document.body.textContent).not.toMatch(/CANARY-/);
  });

  it("keeps what was typed when the mail was not sent", async () => {
    inviteHandler(() => memberError(503, "TASK_MEMBER_INVITATION_NOT_SENT"));
    const { user } = setup();
    await user.type(field(), "new@example.com");

    await user.click(screen.getByRole("button", { name: "寄送邀請" }));

    expect(await screen.findByTestId("member-invite-error")).toHaveTextContent(
      "邀請沒有寄出，請稍後再試。",
    );
    expect(field()).toHaveValue("new@example.com");
  });

  it("sends the trimmed Email and role, clears the field and notifies", async () => {
    const sent = inviteHandler(() =>
      HttpResponse.json(envelope(memberRow({ kind: "invitation", status: "invited" })), {
        status: 201,
      }),
    );
    const { user, notify } = setup();
    await user.type(field(), " new@example.com ");

    await user.click(screen.getByRole("button", { name: "寄送邀請" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "success",
          message: "邀請已寄出，等待對方接受後加入任務",
        }),
      );
    });
    expect(sent).toEqual([{ email: "new@example.com", taskRole: "annotator" }]);
    expect(field()).toHaveValue("");
  });

  it("disables the three controls without a mail service and says why", () => {
    setup(false);

    const note = screen.getByTestId("member-invite-no-mail");
    expect(note).toHaveTextContent(
      "這個平台沒有設定寄信服務，無法寄送邀請。請改用搜尋加入已有帳號的成員。",
    );
    expect(field()).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "要指派的任務角色" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "寄送邀請" })).toBeDisabled();
    expect(field().getAttribute("aria-describedby")).toBe(note.id);
  });

  it("drops the field's message once the role changes", async () => {
    inviteHandler(() => memberError(409, "TASK_MEMBER_DUPLICATE"));
    const { user } = setup();
    await user.type(field(), "r@example.com");
    await user.click(screen.getByRole("button", { name: "寄送邀請" }));
    expect(await screen.findByTestId("member-invite-error")).toBeInTheDocument();

    await user.selectOptions(
      screen.getByRole("combobox", { name: "要指派的任務角色" }),
      "reviewer",
    );

    expect(screen.queryByTestId("member-invite-error")).not.toBeInTheDocument();
    expect(field()).not.toHaveAttribute("aria-invalid");
  });
});

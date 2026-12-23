/**
 * Sending invitations again (invitation-expiry design D6; ui-design §按下「重寄
 * 邀請」; spec task-invitations 「重寄邀請的畫面」). Several rows can wait at once,
 * each until its own answer: the list's `pending` holds one row and is dropped
 * when the page changes, which would free a button whose mail is still on its
 * way and send it twice. The panel holds this hook, so a change of page leaves
 * the waiting rows alone.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import type { TaskMemberData } from "@/api/generated/label-suite.schemas";
import { sessionSignal } from "@/lib/session-signal";

import { MEMBER_CHANGED_KEY } from "./member-errors";
import { memberRowIds } from "./member-row-access";
import type { MemberActions } from "./use-member-actions";
import type { MemberReport } from "./use-member-report";

/** Props of {@link useInvitationResend}. */
export interface InvitationResendOptions {
  /** Sends one invitation again. */
  resend: MemberActions["resend"];
  /** Tells the result. */
  report: MemberReport;
  /** The id of the list's title, which takes focus when the row may be gone. */
  headingId: string;
}

/** What the list needs to send invitations again. */
export interface InvitationResend {
  /** The ids of the rows whose mail is on its way. */
  resending: ReadonlySet<string>;
  /** Sends `row`'s invitation again; does nothing while it is on its way. */
  onResend: (row: TaskMemberData) => void;
}

/** Whether focus is still on the button `id`, or on nothing: moving it then takes it from nobody. */
function focusIsFree(id: string): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || active.id === id;
}

/** Sends invitations again, any number of rows at once and each row once at a time. */
export function useInvitationResend({
  resend,
  report,
  headingId,
}: InvitationResendOptions): InvitationResend {
  const queryClient = useQueryClient();
  // Read synchronously, so a second press before the next drawing still sees the first.
  const out = useRef(new Set<string>());
  const [resending, setResending] = useState<ReadonlySet<string>>(new Set());

  const send = async (row: TaskMemberData) => {
    if (out.current.has(row.id)) return;
    const session = sessionSignal(queryClient);
    out.current.add(row.id);
    setResending(new Set(out.current));
    const result = await resend(row.id);
    out.current.delete(row.id);
    setResending(new Set(out.current));
    // Signed out meanwhile: the notice would greet whoever signs in next.
    if (session.aborted) return;
    report(result, row, "members.notices.resent");
    const changed = !result.ok && result.outcome.key === MEMBER_CHANGED_KEY;
    if (changed && focusIsFree(memberRowIds(row.id).resend)) {
      document.getElementById(headingId)?.focus();
    }
  };

  return { resending, onResend: (row) => void send(row) };
}

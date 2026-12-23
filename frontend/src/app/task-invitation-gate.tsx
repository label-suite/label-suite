/**
 * Handles the invitation link this browser tab was opened with, once, after the
 * sign-in and before any page is drawn (invitation-expiry system-design §連結怎麼
 * 撐過登入; design D5). Every way of signing in passes here on its way to the
 * dashboard, so there is no second place that sends a link.
 *
 * It says nothing itself: a link that had stopped working leaves a mark, and the
 * dashboard says so.
 */
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { getGetTaskRoleSummaryQueryKey } from "@/api/generated/label-suite";
import {
  PageBackdrop,
  acceptTaskInvitation,
  dropTaskInvitation,
  keepTaskInvitation,
  keptTaskInvitation,
  useSessionState,
  type TaskInvitationAnswer,
} from "@/features/auth";
import { markInvalidInvitation } from "@/lib/invalid-invitation";
import { sessionSignal } from "@/lib/session-signal";

/** The longest the page is held back, renewing the sign-in included. */
const LIMIT_MS = 5000;

/**
 * The sign-ins of this page load that have tried their link already. Coming
 * back to the gate in the same one tries nothing again; a new page load or a
 * new sign-in does.
 */
const tried = new WeakSet<AbortSignal>();

/** Whether the kept link is to be sent for `accountId` now. */
function hasLinkFor(client: QueryClient, accountId: string): boolean {
  const kept = keptTaskInvitation();
  if (kept === null) return false;
  return (
    kept.accountId === null || (kept.accountId === accountId && !tried.has(sessionSignal(client)))
  );
}

/**
 * The platform's answer, or `unanswered` as soon as the limit is over. The
 * limit covers the whole way, so it is not the request's own timeout, which
 * starts anew for a renewal of the sign-in and for the request sent again.
 */
async function answerWithinLimit(token: string): Promise<TaskInvitationAnswer> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<TaskInvitationAnswer>((resolve) => {
    timer = setTimeout(() => {
      resolve("unanswered");
      controller.abort();
    }, LIMIT_MS);
  });
  try {
    return await Promise.race([acceptTaskInvitation(token, controller.signal), limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** Sends the kept link for `accountId` and keeps what became of it. */
async function handleLink(client: QueryClient, accountId: string, token: string): Promise<void> {
  const session = sessionSignal(client);
  tried.add(session);
  // Whoever signs in next finds whose link it was.
  keepTaskInvitation(token, accountId);
  const answer = await answerWithinLimit(token);
  // The sign-in ended meanwhile: the answer is not for whoever is here now.
  if (session.aborted) return;
  if (answer !== "unanswered") dropTaskInvitation(token);
  if (answer === "invalid") markInvalidInvitation();
  // Joined, or joined without the answer reaching this page.
  void client.invalidateQueries({ queryKey: getGetTaskRoleSummaryQueryKey() });
}

/** Props of {@link TaskInvitationGate}. */
export interface TaskInvitationGateProps {
  /** What the signed-in person gets to see: the shell with its pages. */
  children: ReactNode;
}

/** Draws the page background until the link is handled, then `children`. Sits under RequireAuthRoute. */
export function TaskInvitationGate({ children }: TaskInvitationGateProps) {
  const session = useSessionState();
  const client = useQueryClient();
  const accountId = session.data?.kind === "signedIn" ? session.data.user.id : null;
  const [open, setOpen] = useState(() => accountId === null || !hasLinkFor(client, accountId));
  // StrictMode runs the effect twice; the link is sent once.
  const started = useRef(false);

  useEffect(() => {
    if (accountId === null || started.current) return;
    started.current = true;
    const kept = keptTaskInvitation();
    if (kept === null) return;
    if (kept.accountId !== null && kept.accountId !== accountId) {
      // Sent for somebody else in this browser tab: it is not this person's to use.
      dropTaskInvitation();
      return;
    }
    if (!hasLinkFor(client, accountId)) return;
    void handleLink(client, accountId, kept.token).then(() => {
      setOpen(true);
    });
  }, [accountId, client]);

  return open ? children : <PageBackdrop />;
}

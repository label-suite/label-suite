/**
 * The one "current session" query (login-auth-guard design D7, ui-design
 * §資料來源). Both route guards and the landing page read this cache entry,
 * keyed by the generated query key, so a page load sends one request.
 *
 * The query never fails: a refused or unanswered check resolves to "signed
 * out" with the sentence the sign-in page should show, so the guards only
 * ever branch on data. A 200 whose system role is not one the contract
 * defines also resolves to "signed out", with no sentence and without signing
 * out on the server (dashboard-shell design D11): every guard and the
 * dashboard then agree on one answer, so the page is redirected once instead
 * of bouncing between the sign-in page and the dashboard. Session lifetimes
 * are never computed here; the backend decides (spec 01-05 Q11).
 */
import { notifyManager, useQuery, type QueryClient } from "@tanstack/react-query";

import { isApiError, traceIdOf } from "@/api/api-error";
import { getCurrentSession, getGetCurrentSessionQueryKey } from "@/api/generated/label-suite";
import { SessionUserDataRole, type SessionUserData } from "@/api/generated/label-suite.schemas";
import { forgetSessionEnd, sessionEndCode } from "@/api/session-end";
import {
  currentSessionValue,
  isLeaving,
  isUnanswered,
  knownSession,
  leaveSession,
  rememberSession,
  sessionReplaced,
  watchSessionWith,
} from "@/api/session-watch";
import { announceAccountChange } from "@/lib/account-change";
import { clearListFocus } from "@/lib/list-focus";
import { endSession } from "@/lib/session-signal";

import { noticeForSessionError, type LoginNotice } from "./notice";
import { dropTaskInvitation } from "./task-invitation";

/** What the guards know about this browser's session. */
export type SessionState =
  | {
      /** A usable session exists. */
      kind: "signedIn";
      /** The signed-in account, as the backend returned it. */
      user: SessionUserData;
    }
  | {
      /** No usable session. */
      kind: "signedOut";
      /** The sentence the sign-in page shows, or null for a clean page. */
      notice: LoginNotice | null;
      /**
       * The failed check's trace id, kept only with the generic sentence
       * (error-trace-id design D5); null otherwise.
       */
      traceId: string | null;
    };

/** The cache key, shared with the generated client. */
export const sessionQueryKey = getGetCurrentSessionQueryKey();

const SYSTEM_ROLES: readonly unknown[] = Object.values(SessionUserDataRole);

/** Whether `role` is a system role the contract defines (`user`, `super_admin`). */
function isSystemRole(role: unknown): role is SessionUserDataRole {
  return SYSTEM_ROLES.includes(role);
}

/** Signed out with nothing to say: signed out on purpose, or nobody was signed in. */
const SIGNED_OUT: SessionState = { kind: "signedOut", notice: null, traceId: null };

/**
 * Asks the backend; maps every refusal or failure except a cancel, and a 200
 * with an unknown system role, to "signed out". One failure changes nothing:
 * no response when it is only asked again because a request failed
 * (session-expired design D4), since the sign-in may still be good.
 *
 * @param signal Cancels the question.
 * @param previous The answer the cache holds.
 */
async function fetchSessionState(
  signal: AbortSignal,
  previous: SessionState | undefined,
): Promise<SessionState> {
  // Taken before asking: a sign-in while the answer is on its way is noticed later.
  const session = currentSessionValue();
  const asked = knownSession();
  const endCode = sessionEndCode();
  try {
    const response = await getCurrentSession({ skipSessionWatch: true }, signal);
    const { user } = response.data;
    // The body is not validated at runtime, so the generated type cannot vouch for the role.
    const role: unknown = user.role;
    if (!isSystemRole(role)) {
      rememberSession(null);
      return SIGNED_OUT;
    }
    rememberSession(session);
    // A reason that became known while this answer was on its way is newer than the answer.
    if (sessionEndCode() === endCode) forgetSessionEnd();
    return { kind: "signedIn", user };
  } catch (error: unknown) {
    if (isApiError(error) && error.kind === "aborted") {
      throw error;
    }
    const notice = isLeaving(asked) ? null : noticeForSessionError(error, sessionEndCode());
    const noAnswer = notice === "unavailable";
    if (noAnswer && previous?.kind === "signedIn" && isUnanswered() && !sessionReplaced()) {
      return previous;
    }
    rememberSession(null);
    return {
      kind: "signedOut",
      notice,
      traceId: noAnswer ? traceIdOf(error) : null,
    };
  }
}

/**
 * The query options. The result stays fresh until something that changes the
 * session (sign-in, sign-out) refetches or replaces it, or the signed-in shell
 * refetches it on the next page (sidebar-nav design D6). Window focus never
 * refetches it: the sidebar must not change while the user stays put (Q11).
 */
export function sessionQueryOptions() {
  return {
    queryKey: sessionQueryKey,
    queryFn: async ({ signal, client }: { signal: AbortSignal; client: QueryClient }) => {
      const next = await fetchSessionState(
        signal,
        client.getQueryData<SessionState>(sessionQueryKey),
      );
      const previous = client.getQueryData<SessionState>(sessionQueryKey);
      if (previous?.kind !== "signedIn") return next;
      // The account decides, not the session: a person who signed in again in another
      // tab goes on here, and an answer to what was sent before is still theirs (07-02-S88).
      const changed = next.kind === "signedIn" && next.user.id !== previous.user.id;
      // Told first, so the pages let go of what they hold before its reads are dropped.
      if (changed) announceAccountChange();
      if (changed || next.kind === "signedOut") removeQueriesOtherThanSession(client);
      return next;
    },
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  };
}

/** Reads the shared session query. */
export function useSessionState() {
  return useQuery(sessionQueryOptions());
}

/**
 * Reads the session query's cached answer without ever asking the backend
 * (workspace-tabs design D10): an observer with the query disabled, on the
 * same key. AppRoot wraps every route, developer pages included, so it must
 * not add a request of its own; it only hears what the guards already know.
 */
export function useCachedSessionState(): SessionState | undefined {
  return useQuery({ ...sessionQueryOptions(), enabled: false }).data;
}

/**
 * Asks the backend again after a sign-in, or after anything else that changed
 * the session, and resolves once the cache holds the answer; the guards then
 * move the page on their own. A check already in flight is cancelled first:
 * the backend may have answered it before the change, and joining it would
 * keep that stale answer.
 */
export async function reloadSessionState(queryClient: QueryClient): Promise<SessionState> {
  await queryClient.cancelQueries({ queryKey: sessionQueryKey, exact: true });
  return queryClient.query({ ...sessionQueryOptions(), staleTime: 0 });
}

/**
 * Records that the sign-in page has shown the guard's sentence, so reopening
 * the page in the same visit does not show it again. Only a signed-out entry
 * with a sentence is touched; the reason is forgotten in any case.
 */
export function clearSessionNotice(queryClient: QueryClient): void {
  forgetSessionEnd();
  const current = queryClient.getQueryData<SessionState>(sessionQueryKey);
  if (current?.kind === "signedOut" && current.notice !== null) {
    queryClient.setQueryData(sessionQueryKey, SIGNED_OUT);
  }
}

/**
 * Forgets everything cached for the signed-in account and records "signed
 * out, no sentence", so the guard sends the page to sign-in without another
 * request (ui-design §畫面狀態 › 暫時落點：登出).
 */
export function markSignedOut(queryClient: QueryClient): void {
  leaveSession();
  rememberSession(null);
  forgetSessionEnd();
  // The next person in this browser tab must not use it. Only here, not with the
  // cached data: that also goes when a registration signs its new account in.
  dropTaskInvitation();
  removeQueriesOtherThanSession(queryClient);
  queryClient.setQueryData(sessionQueryKey, SIGNED_OUT);
}

/**
 * Drops every cached query except the session itself, and every mutation with
 * what it sent, so nothing of the account that was signed in stays behind
 * (sign-out; a verification link that signs a new account in, self-register
 * design D13). Its session ends first, so an answer still on its way is not
 * written afterwards. A focus request no list has taken yet goes too. A
 * request under way is not cancelled by this.
 */
export function removeQueriesOtherThanSession(queryClient: QueryClient): void {
  endSession(queryClient);
  queryClient.removeQueries({
    predicate: (query) => query.queryKey[0] !== sessionQueryKey[0],
  });
  queryClient.getMutationCache().clear();
  clearListFocus();
}

/**
 * Resolves once the screen shows the session query's answer: nothing asks any
 * more, and the notification of the last answer has been handed out. TanStack
 * Query notifies in a later timer, so the answer itself is there too early.
 */
async function sessionDrawn(queryClient: QueryClient): Promise<void> {
  const idle = () => (queryClient.getQueryState(sessionQueryKey)?.fetchStatus ?? "idle") === "idle";
  await new Promise<void>((resolve) => {
    if (idle()) {
      resolve();
      return;
    }
    const stop = queryClient.getQueryCache().subscribe(() => {
      if (!idle()) return;
      stop();
      resolve();
    });
  });
  await new Promise<void>((resolve) => {
    notifyManager.schedule(resolve);
  });
}

/**
 * Asks who is signed in whenever a request finds another session in the
 * browser than the one asked about, or stays refused (`api/session-watch.ts`);
 * the root registers it once. A cancelled question leaves the old answer in the
 * cache, so the same account counts only while the browser's session is the
 * one known.
 */
export function watchSession(queryClient: QueryClient): () => void {
  const cached = () => queryClient.getQueryData<SessionState>(sessionQueryKey);
  return watchSessionWith(
    async () => {
      const before = cached();
      await reloadSessionState(queryClient);
      await sessionDrawn(queryClient);
      const now = cached();
      const same =
        before?.kind === "signedIn" && now?.kind === "signedIn" && now.user.id === before.user.id;
      return same && !sessionReplaced();
    },
    () => sessionDrawn(queryClient),
  );
}

/**
 * The Google callback (ui-design §元件樹 › Google 回調; spec account-login E1,
 * E2; spec auth-guard 「Google 回程頁不經過守門」; profile-settings ui-design
 * §畫面狀態 Google 回程, design P-D5). No visible content: it hands Google's
 * `code` and `state` to the backend once and moves on, always replacing the
 * callback entry, so the URL with `code` and `state` never stays in the
 * history. The two values are passed to the backend only, never stored,
 * logged or shown.
 *
 * The page sits outside both guards and splits on the `state` prefix, which
 * is not a secret: `link.` finishes a Google link started from the profile
 * page, `change.` finishes a change of the linked Google account started there
 * (google-account-change api-contract §回程頁的分流); anything else is a
 * sign-in, which a signed-in visitor skips for the dashboard without sending
 * it.
 */
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useNavigate, useSearchParams, type NavigateFunction } from "react-router";

import { classifyRejection, isApiError, isAuthError, traceIdOf } from "@/api/api-error";
import {
  createGoogleLink,
  createGoogleLinkChange,
  createGoogleSession,
  getGetTaskRoleSummaryQueryKey,
} from "@/api/generated/label-suite";
import { PROFILE_HREF } from "@/lib/route-paths";
import { endSession } from "@/lib/session-signal";

import { noticeState, type LoginNotice } from "./notice";
import { LANDING_PATH, LOGIN_PATH } from "./paths";
import { PageBackdrop } from "./route-guards";
import { reloadSessionState, sessionQueryOptions } from "./session-query";
import { acceptTaskInvitation, takeStashedTaskInvitation } from "./task-invitation";

/** The `state` prefix of a link flow (api-contract §createGoogleLinkAuthorization). */
const LINK_STATE_PREFIX = "link.";

/** The `state` prefix of a change flow (api-contract §createGoogleLinkChangeAuthorization). */
const CHANGE_STATE_PREFIX = "change.";

/**
 * What a failed completion means for the sign-in page: E1 (the flow did not
 * pass) returns quietly, E2 (the account is rejected) shows the Google
 * sentence, anything else shows the retry sentence.
 */
function noticeForCompletionError(error: unknown): LoginNotice | null {
  if (isApiError(error) && error.code === "ACCOUNT_GOOGLE_FLOW_INVALID") {
    return null;
  }
  if (isApiError(error) && error.code === "ACCOUNT_GOOGLE_REJECTED") {
    return "googleRejected";
  }
  return "unavailable";
}

/**
 * The router state the profile page reads for a link that did not finish.
 * The generic sentence carries the failed request's trace id, and the key is
 * left out when there is none (error-trace-id design D5).
 */
function linkFlagFor(
  error: unknown,
): { googleLinkFailed: true } | { googleLinkUnavailable: true; traceId?: string } {
  if (
    isApiError(error) &&
    error.kind === "http" &&
    (error.status === 400 || error.status === 422)
  ) {
    return { googleLinkFailed: true };
  }
  const traceId = traceIdOf(error);
  return traceId === null
    ? { googleLinkUnavailable: true }
    : { googleLinkUnavailable: true, traceId };
}

/** The router state the profile page reads for a change that did not finish. */
type ChangeFlag =
  { googleChangeFailed: true } | { googleChangeSame: true } | ReturnType<typeof linkFlagFor>;

/**
 * Where a refused change sends its sentence: `400` and `422` say it did not
 * change, `409 ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED` that the linked one was
 * chosen, anything else is the generic sentence with its trace id.
 */
function changeFlagFor(error: unknown): ChangeFlag {
  if (
    isApiError(error) &&
    error.kind === "http" &&
    error.code === "ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED"
  ) {
    return { googleChangeSame: true };
  }
  if (
    isApiError(error) &&
    error.kind === "http" &&
    (error.status === 400 || error.status === 422)
  ) {
    return { googleChangeFailed: true };
  }
  return linkFlagFor(error);
}

/** Everything a branch needs to move on. */
interface Exit {
  /** The router's navigate. */
  navigate: NavigateFunction;
  /** The app's query cache. */
  queryClient: QueryClient;
}

/**
 * Back to the sign-in page, with its sentence or none, and the failed
 * request's trace id when the sentence is the generic one (design D5).
 */
function backToLogin(
  { navigate }: Exit,
  notice: LoginNotice | null,
  traceId: string | null = null,
): void {
  void navigate(LOGIN_PATH, {
    replace: true,
    state: notice === null ? null : noticeState(notice, notice === "unavailable" ? traceId : null),
  });
}

/**
 * Completes a sign-in, then lets the session decide where to go. A task
 * invitation the sign-in page stashed before leaving for Google is accepted
 * first, whatever its answer (task-members-settings design D10).
 */
async function completeSignIn(exit: Exit, code: string, state: string): Promise<void> {
  try {
    await createGoogleSession({ code, state });
  } catch (error: unknown) {
    backToLogin(exit, noticeForCompletionError(error), traceIdOf(error));
    return;
  }
  const session = await reloadSessionState(exit.queryClient);
  if (session.kind === "signedOut") {
    backToLogin(exit, session.notice ?? "unavailable", session.traceId);
    return;
  }
  const invitation = takeStashedTaskInvitation();
  if (invitation !== null) {
    await acceptTaskInvitation(invitation);
    await exit.queryClient.invalidateQueries({ queryKey: getGetTaskRoleSummaryQueryKey() });
  }
  void exit.navigate(LANDING_PATH, { replace: true });
}

/**
 * Finishes a link. A success signed every device out, this one included, so
 * every cached answer is dropped and the sign-in page opens with no sentence
 * (spec 01-04 §連結 Google 帳號 第 3 條). A failure returns to the profile page
 * with a one-time flag; a `401` the HTTP boundary could not recover goes to
 * sign-in once the session says so.
 *
 * A change (spec 01-04 §連結 Google 帳號 第 13、15、16 條) ends the same way,
 * with its own flags for a refusal. A `403 PERMISSION_DENIED` carries no flag.
 */
async function completeLink(
  exit: Exit,
  code: string,
  state: string,
  change: boolean,
): Promise<void> {
  try {
    if (change) await createGoogleLinkChange({ code, state });
    else await createGoogleLink({ code, state });
  } catch (error: unknown) {
    if (isAuthError(error)) {
      const session = await reloadSessionState(exit.queryClient);
      if (session.kind === "signedOut") {
        backToLogin(exit, session.notice, session.traceId);
        return;
      }
    }
    // The editing cell closed while the person was at Google: the profile page reads
    // `canEdit` and shows its locked page, so no flag and no sentence is carried
    // (spec 01-04-S198; profile-permission-narrowing design D13).
    const flag =
      classifyRejection(error) === "denied"
        ? null
        : change
          ? changeFlagFor(error)
          : linkFlagFor(error);
    void exit.navigate(PROFILE_HREF, { replace: true, state: flag });
    return;
  }
  endSession(exit.queryClient);
  exit.queryClient.clear();
  void exit.navigate(LOGIN_PATH, { replace: true });
}

/** Reads Google's answer from the URL and completes the sign-in or the link once. */
export function GoogleCallbackHandler() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const code = params.get("code");
  const state = params.get("state");
  const isChange = state?.startsWith(CHANGE_STATE_PREFIX) === true;
  // A link and a change both finish from the profile page.
  const isLink = isChange || state?.startsWith(LINK_STATE_PREFIX) === true;
  // Only a sign-in needs to know whether someone is already signed in.
  const session = useQuery({ ...sessionQueryOptions(), enabled: !isLink });
  const sessionKind = session.data?.kind;
  // StrictMode runs this effect twice on the same component; the flow cookie
  // for `state` works only once, so a second request would fail.
  const started = useRef(false);

  useEffect(() => {
    if (started.current || (!isLink && sessionKind === undefined)) {
      return;
    }
    started.current = true;
    const exit: Exit = { navigate, queryClient };
    const usable = !params.has("error") && code !== null && code !== "" && state !== null;

    if (isLink) {
      if (!usable) {
        void navigate(PROFILE_HREF, {
          replace: true,
          state: isChange ? { googleChangeFailed: true } : { googleLinkFailed: true },
        });
        return;
      }
      void completeLink(exit, code, state, isChange);
      return;
    }
    if (sessionKind === "signedIn") {
      void navigate(LANDING_PATH, { replace: true });
      return;
    }
    if (!usable || state === "") {
      backToLogin(exit, null);
      return;
    }
    void completeSignIn(exit, code, state);
  }, [code, isChange, isLink, navigate, params, queryClient, sessionKind, state]);

  return <PageBackdrop />;
}

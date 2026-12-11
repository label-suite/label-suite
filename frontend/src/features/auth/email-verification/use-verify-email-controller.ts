/**
 * The verification-link landing page's state and actions (self-register
 * design D12, D13; ui-design §資料來源, §送出結果對到畫面, §狀態放哪裡;
 * clarification Q11, D17).
 *
 * The token is read once from the URL fragment, the URL is replaced at once by
 * the bare landing path, and the token is kept only in this hook's memory: not
 * in the URL, storage or the query cache. It is sent once, StrictMode's second
 * mount included, and again only when the visitor presses 「重試」 after no
 * response. A reload finds no token, which is the same as a link without one.
 * The token is handed to the backend only, never shown or logged.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { isApiError, traceIdOf } from "@/api/api-error";
import { createRegistrationVerification } from "@/api/generated/label-suite";

import { readOneTimeLinkToken } from "../one-time-link-token";
import { LANDING_PATH, VERIFY_EMAIL_PATH } from "../paths";
import { reloadSessionState, removeQueriesOtherThanSession } from "../session-query";

/** What the landing page shows: still checking, or one of the three results. */
export type VerifyEmailOutcome = "pending" | "success" | "unusable" | "unavailable";

/** How long the success panel stays before the dashboard replaces it (prototype verify-email.html:509). */
export const SUCCESS_REDIRECT_DELAY_MS = 2000;

/** The backend's answer for an expired, used or superseded link (api-contract). */
const LINK_UNUSABLE = "ACCOUNT_LINK_UNUSABLE";

/** What the landing page renders from. */
export interface VerifyEmailController {
  /** The current result. */
  outcome: VerifyEmailOutcome;
  /**
   * The failed request's trace id while the outcome is `unavailable`, else
   * null. A retry keeps it on screen until the new result replaces both.
   */
  traceId: string | null;
  /** A retry is in flight: 「重試」 is disabled and shows progress. */
  retrying: boolean;
  /** Sends the same token again; does nothing while a retry is in flight. */
  retry: () => void;
}

/**
 * Which result a failed verification means: the link cannot be used (`400
 * ACCOUNT_LINK_UNUSABLE`, or a `422` from a token damaged on the way), or no
 * usable answer, which offers a retry rather than sending a person whose link
 * may still work back to register.
 */
function outcomeForError(error: unknown): VerifyEmailOutcome {
  if (isApiError(error) && error.kind === "http") {
    if (error.status === 422 || (error.status === 400 && error.code === LINK_UNUSABLE)) {
      return "unusable";
    }
  }
  return "unavailable";
}

/** A result and, for `unavailable`, the failed request's trace id. */
interface Shown {
  /** The result. */
  outcome: VerifyEmailOutcome;
  /** The trace id under the no-response sentence, or null. */
  traceId: string | null;
}

/** The landing page's state. */
export function useVerifyEmailController(): VerifyEmailController {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // The outcome and its trace id live in one value, replaced together.
  const [shown, setShown] = useState<Shown>({ outcome: "pending", traceId: null });
  const [retrying, setRetryingState] = useState(false);
  // Memory only: gone with the page, so a reload cannot resend it.
  const token = useRef<string | null>(null);
  const { outcome } = shown;
  // StrictMode runs the mount effect twice on the same component; the token is sent once.
  const started = useRef(false);
  // Read synchronously, so a second press before the re-render still sees the first.
  const retryingRef = useRef(false);

  const verify = useCallback(
    async (value: string): Promise<Shown> => {
      try {
        await createRegistrationVerification({ token: value });
      } catch (error: unknown) {
        const outcome = outcomeForError(error);
        return { outcome, traceId: outcome === "unavailable" ? traceIdOf(error) : null };
      }
      // The new account replaces whoever was signed in here (spec 01-02 Q15):
      // nothing of the previous account may stay in the cache.
      removeQueriesOtherThanSession(queryClient);
      // Whatever the recheck stores, the dashboard's guard reads it from the
      // cache; its answer does not change what this page shows.
      await reloadSessionState(queryClient).catch(() => null);
      return { outcome: "success", traceId: null };
    },
    [queryClient],
  );

  useEffect(() => {
    if (started.current) {
      return;
    }
    started.current = true;
    const value = readOneTimeLinkToken(location.hash);
    if (location.hash !== "" || location.search !== "") {
      void navigate(VERIFY_EMAIL_PATH, { replace: true });
    }
    if (value === null) {
      setShown({ outcome: "unusable", traceId: null });
      return;
    }
    token.current = value;
    void verify(value).then(setShown);
  }, [location.hash, location.search, navigate, verify]);

  useEffect(() => {
    if (outcome !== "success") {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      void navigate(LANDING_PATH, { replace: true });
    }, SUCCESS_REDIRECT_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [outcome, navigate]);

  const retry = useCallback(() => {
    const value = token.current;
    if (retryingRef.current || value === null) {
      return;
    }
    retryingRef.current = true;
    setRetryingState(true);
    void verify(value).then((next) => {
      retryingRef.current = false;
      setRetryingState(false);
      setShown(next);
    });
  }, [verify]);

  return { outcome, traceId: shown.traceId, retrying, retry };
}

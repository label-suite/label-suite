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
import { useLocation, useNavigate } from "react-router-dom";

import { isApiError } from "@/api/api-error";
import { createRegistrationVerification } from "@/api/generated/label-suite";

import { LANDING_PATH, VERIFY_EMAIL_PATH } from "./paths";
import { reloadSessionState, removeQueriesOtherThanSession } from "./session-query";

/** What the landing page shows: still checking, or one of the three results. */
export type VerifyEmailOutcome = "pending" | "success" | "unusable" | "unavailable";

/** The longest token sent, in characters, as the backend's request schema allows. */
export const MAX_TOKEN_LENGTH = 512;

/** How long the success panel stays before the dashboard replaces it (prototype verify-email.html:509). */
export const SUCCESS_REDIRECT_DELAY_MS = 2000;

/** The backend's answer for an expired, used or superseded link (api-contract). */
const LINK_UNUSABLE = "ACCOUNT_LINK_UNUSABLE";

/** What the landing page renders from. */
export interface VerifyEmailController {
  /** The current result. */
  outcome: VerifyEmailOutcome;
  /** A retry is in flight: 「重試」 is disabled and shows progress. */
  retrying: boolean;
  /** Sends the same token again; does nothing while a retry is in flight. */
  retry: () => void;
}

/** The fragment's `token`, or null when it is missing, empty or too long to send. */
function readToken(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/u, "")).get("token");
  if (token === null || token === "" || Array.from(token).length > MAX_TOKEN_LENGTH) {
    return null;
  }
  return token;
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

/** The landing page's state. */
export function useVerifyEmailController(): VerifyEmailController {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState<VerifyEmailOutcome>("pending");
  const [retrying, setRetryingState] = useState(false);
  // Memory only: gone with the page, so a reload cannot resend it.
  const token = useRef<string | null>(null);
  // StrictMode runs the mount effect twice on the same component; the token is sent once.
  const started = useRef(false);
  // Read synchronously, so a second press before the re-render still sees the first.
  const retryingRef = useRef(false);

  const verify = useCallback(
    async (value: string): Promise<VerifyEmailOutcome> => {
      try {
        await createRegistrationVerification({ token: value });
      } catch (error: unknown) {
        return outcomeForError(error);
      }
      // The new account replaces whoever was signed in here (spec 01-02 Q15):
      // nothing of the previous account may stay in the cache.
      removeQueriesOtherThanSession(queryClient);
      // Whatever the recheck stores, the dashboard's guard reads it from the
      // cache; its answer does not change what this page shows.
      await reloadSessionState(queryClient).catch(() => null);
      return "success";
    },
    [queryClient],
  );

  useEffect(() => {
    if (started.current) {
      return;
    }
    started.current = true;
    const value = readToken(location.hash);
    if (location.hash !== "" || location.search !== "") {
      navigate(VERIFY_EMAIL_PATH, { replace: true });
    }
    if (value === null) {
      setOutcome("unusable");
      return;
    }
    token.current = value;
    void verify(value).then(setOutcome);
  }, [location.hash, location.search, navigate, verify]);

  useEffect(() => {
    if (outcome !== "success") {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      navigate(LANDING_PATH, { replace: true });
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
      setOutcome(next);
    });
  }, [verify]);

  return { outcome, retrying, retry };
}

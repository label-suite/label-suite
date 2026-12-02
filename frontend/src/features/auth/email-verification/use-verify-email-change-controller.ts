/**
 * The Email-change link's landing page: its state and actions (email-change
 * ui-design §元件樹 › 落地頁, §資料來源; design decisions 6, 12; spec
 * account-email-change 「點有效的驗證連結換成新 Email」「落地頁檢查連結沒有回應時
 * 可以重試」).
 *
 * Built like the registration landing page's controller: the link value is
 * read once from the URL fragment, the URL is replaced at once by the bare
 * landing path, and the value is kept only in this hook's memory, never in
 * the URL, storage or the query cache. It is sent once, StrictMode's second
 * mount included, and again only when the visitor presses 「重試」 after no
 * response; a reload finds no value, the same as a link without one.
 *
 * A success draws no panel (spec 01-04 Q29): everything cached for the
 * account that was signed in here is dropped, the session is asked again, and
 * the page is replaced by the sign-in page. If this browser is still signed in
 * (as another account), the sign-in page's guard takes it on to the landing.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { isApiError } from "@/api/api-error";
import { createEmailChangeVerification } from "@/api/generated/label-suite";

import { readOneTimeLinkToken } from "../one-time-link-token";
import { LOGIN_PATH, VERIFY_EMAIL_CHANGE_PATH } from "../paths";
import { reloadSessionState, removeQueriesOtherThanSession } from "../session-query";

/** What the landing page shows: still checking, or one of the three results. */
export type VerifyEmailChangeOutcome = "pending" | "success" | "unusable" | "unavailable";

/** The backend's answer for a link that cannot be used, whatever the reason (api-contract). */
const LINK_UNUSABLE = "ACCOUNT_LINK_UNUSABLE";

/** What the landing page renders from. */
export interface VerifyEmailChangeController {
  /** The current result. */
  outcome: VerifyEmailChangeOutcome;
  /** A retry is in flight: 「重試」 is disabled and shows progress. */
  retrying: boolean;
  /** Sends the same link value again; does nothing while a retry is in flight. */
  retry: () => void;
}

/**
 * Which result a refused check means: the link cannot be used (`400
 * ACCOUNT_LINK_UNUSABLE`, or a `422` for a value damaged on the way), or no
 * usable answer (`409 ACCOUNT_UPDATE_CONFLICT`, a `5xx`, a network failure),
 * which offers a retry because the link still works.
 */
function outcomeForError(error: unknown): VerifyEmailChangeOutcome {
  if (isApiError(error) && error.kind === "http") {
    if (error.status === 422 || (error.status === 400 && error.code === LINK_UNUSABLE)) {
      return "unusable";
    }
  }
  return "unavailable";
}

/** The landing page's state. */
export function useVerifyEmailChangeController(): VerifyEmailChangeController {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState<VerifyEmailChangeOutcome>("pending");
  const [retrying, setRetrying] = useState(false);
  // Memory only: gone with the page, so a reload cannot resend it.
  const token = useRef<string | null>(null);
  // StrictMode runs the mount effect twice on the same component; the value is sent once.
  const started = useRef(false);
  // Read synchronously, so a second press before the re-render still sees the first.
  const retryingRef = useRef(false);

  const verify = useCallback(
    async (value: string): Promise<VerifyEmailChangeOutcome> => {
      try {
        await createEmailChangeVerification({ token: value });
      } catch (error: unknown) {
        return outcomeForError(error);
      }
      removeQueriesOtherThanSession(queryClient);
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
    const value = readOneTimeLinkToken(location.hash);
    if (location.hash !== "" || location.search !== "") {
      navigate(VERIFY_EMAIL_CHANGE_PATH, { replace: true });
    }
    if (value === null) {
      setOutcome("unusable");
      return;
    }
    token.current = value;
    void verify(value).then(setOutcome);
  }, [location.hash, location.search, navigate, verify]);

  useEffect(() => {
    if (outcome === "success") {
      navigate(LOGIN_PATH, { replace: true });
    }
  }, [outcome, navigate]);

  const retry = useCallback(() => {
    const value = token.current;
    if (retryingRef.current || value === null) {
      return;
    }
    retryingRef.current = true;
    setRetrying(true);
    void verify(value).then((next) => {
      retryingRef.current = false;
      setRetrying(false);
      setOutcome(next);
    });
  }, [verify]);

  return { outcome, retrying, retry };
}

/**
 * The resend of the pending Email change's link (spec account-email-change
 * 「重新寄送驗證信與六十秒冷卻」「每個帳號每小時送出加重新寄送最多五次」;
 * api-contract.md §createEmailChangeResend 錯誤; ui-design.md §資料來源; design
 * decision 13). It owns the cooldown, so the Email row's notice and the sent
 * state count the same seconds. A success starts the countdown from the
 * answer at once, shows the toast and makes the profile stale; a cooldown
 * refusal rereads the profile and counts from its seconds; a missing change or
 * a deployment without mail rereads the profile, whose notice then follows.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { isAccessLoss, isApiError, traceIdOf } from "@/api/api-error";
import {
  getGetCurrentProfileQueryKey,
  useCreateEmailChangeResend,
} from "@/api/generated/label-suite";
import type { PendingEmailChangeData } from "@/api/generated/label-suite.schemas";

import type { Notify } from "../notice";
import { profileQueryOptions } from "../profile-query";
import { useResendCountdown } from "./use-resend-countdown";

/** The sentence under the resend button. */
export type ResendError = "emailChange.error.tooMany" | "error.unavailable";

/** The resend button's state, shared by the notice and the sent state. */
export interface EmailChangeResend {
  /** Whole seconds until a resend is allowed; 0 when it is. */
  seconds: number;
  /** A resend is under way. */
  sending: boolean;
  /** The sentence under the button. */
  error: ResendError | undefined;
  /** The failed resend's trace id, only under `error.unavailable`; null otherwise. */
  traceId: string | null;
  /** Mails a new link; does nothing while counting down or sending. */
  run: () => void;
}

/** The resend plus what the page needs to drive it. */
export interface EmailChangeResendControl extends EmailChangeResend {
  /** Restarts the countdown from a submit's answer and clears the sentence. */
  restart: (seconds: number) => void;
}

/** What a refused resend means for the page. */
type ResendFailure = { error: ResendError } | { reread: "cooldown" | "gone" };

/** Maps a refused resend by code (api-contract.md §createEmailChangeResend 錯誤). */
function resendFailure(error: unknown): ResendFailure {
  if (isApiError(error) && error.kind === "http") {
    switch (error.code) {
      case "ACCOUNT_EMAIL_CHANGE_COOLDOWN":
        return { reread: "cooldown" };
      case "ACCOUNT_EMAIL_CHANGE_LIMITED":
        return { error: "emailChange.error.tooMany" };
      case "ACCOUNT_EMAIL_CHANGE_NOT_FOUND":
      case "ACCOUNT_EMAIL_CHANGE_UNAVAILABLE":
        return { reread: "gone" };
      default:
        break;
    }
  }
  return { error: "error.unavailable" };
}

/**
 * Holds the resend and its cooldown.
 *
 * @param owner The signed-in account used to refresh the profile after cooldown refusal.
 * @param pending The profile's pending change; a newer read restarts the countdown.
 * @param notify Shows the success toast.
 * @param onGone Called when the change is gone or cannot be mailed any more.
 * @param onAccessLoss Called when the resend was refused as lost access.
 */
export function useEmailChangeResend(
  owner: string | undefined,
  pending: PendingEmailChangeData | null | undefined,
  notify: Notify,
  onGone: () => void,
  onAccessLoss: () => void,
): EmailChangeResendControl {
  const { t } = useTranslation("profile");
  const queryClient = useQueryClient();
  const mutation = useCreateEmailChangeResend();
  const countdown = useResendCountdown(pending);
  // The sentence and its trace id live in one value, so one never outlives the other.
  const [failure, setFailure] = useState<{ error: ResendError; traceId: string | null }>();
  const sending = useRef(false);

  const rereadAndCount = async () => {
    if (!owner) return;
    const answer = await queryClient
      .query({ ...profileQueryOptions(owner), staleTime: 0 })
      .catch(() => null);
    countdown.start(answer?.data.pendingEmailChange?.resendAvailableInSeconds ?? 0);
  };

  const onError = (failed: unknown) => {
    if (isAccessLoss(failed)) {
      // No sentence: the page rechecks and swaps screens.
      setFailure(undefined);
      onAccessLoss();
      return;
    }
    const refusal = resendFailure(failed);
    if ("error" in refusal) {
      setFailure({
        error: refusal.error,
        traceId: refusal.error === "error.unavailable" ? traceIdOf(failed) : null,
      });
    } else if (refusal.reread === "cooldown") {
      void rereadAndCount();
    } else {
      void queryClient.invalidateQueries({ queryKey: getGetCurrentProfileQueryKey() });
      onGone();
    }
  };

  const run = () => {
    if (sending.current || countdown.seconds > 0) return;
    sending.current = true;
    setFailure(undefined);
    mutation.mutate(
      { data: {} },
      {
        onSuccess: (response) => {
          countdown.start(response.data.resendAvailableInSeconds);
          notify({ variant: "success", message: t("emailChange.resent") });
          void queryClient.invalidateQueries({ queryKey: getGetCurrentProfileQueryKey() });
        },
        onError,
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  };

  return {
    seconds: countdown.seconds,
    sending: mutation.isPending,
    error: failure?.error,
    traceId: failure?.traceId ?? null,
    run,
    restart: (seconds) => {
      countdown.start(seconds);
      setFailure(undefined);
    },
  };
}

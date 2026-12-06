/**
 * Starting a Google link from the profile page (spec google-account-link
 * 「開始連結 Google 帳號」「連結 Google 前先在區塊內輸入現有密碼」「開始連結時
 * 驗證現有密碼」; ui-design.md §畫面狀態 Google 連結前確認狀態, §API 錯誤對應).
 * With a local password the entry only opens the confirmation; the start is
 * sent from there with the current password. Without one it is sent at once
 * with an empty body. A success shows the info toast and leaves the whole page
 * for Google, so the buttons stay disabled until the page is gone. A wrong
 * password or the pause shows under the field; anything else at the top of
 * the section.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { isApiError, isAuthError, traceIdOf } from "@/api/api-error";
import {
  getGetCurrentSessionQueryKey,
  useCreateGoogleLinkAuthorization,
} from "@/api/generated/label-suite";
import type { GoogleLinkAuthorizationRequest } from "@/api/generated/label-suite.schemas";
import { goToExternalUrl } from "@/lib/external-navigation";

import type { Notify } from "../notice";
import { useGoogleLinkNotice, type GoogleLinkNotice } from "./use-google-link-notice";
import type { CurrentCredentialError } from "../use-password-form";

/** Where the link stands on this page. */
export type GoogleLinkStep = "idle" | "confirming" | "submitting";

/** What the section draws and wires up. */
export interface GoogleLink {
  /** Where the link stands. */
  step: GoogleLinkStep;
  /** The sentence at the top of the section. */
  notice: GoogleLinkNotice | null;
  /** The failed request's trace id under the generic sentence, or null. */
  traceId: string | null;
  /** The current password typed in the confirmation. */
  password: string;
  /** The sentence under the confirmation's field. */
  passwordError: CurrentCredentialError | undefined;
  /** 「連結 Google 帳號」: opens the confirmation, or starts at once without a local password. */
  open: () => void;
  /** Takes a new current password and clears its sentence. */
  changePassword: (value: string) => void;
  /** 「確認並前往 Google」. */
  confirm: () => void;
  /** 「取消」: folds the confirmation away and forgets what was typed. */
  cancel: () => void;
}

/** Maps a failed start to where its sentence goes. */
function failureOf(error: unknown): { field?: CurrentCredentialError; notice?: GoogleLinkNotice } {
  if (isApiError(error) && error.kind === "http") {
    if (error.code === "ACCOUNT_CURRENT_PASSWORD_INVALID")
      return { field: "password.wrongCurrent" };
    if (error.code === "ACCOUNT_REAUTH_LIMITED") return { field: "reauth.limited" };
    if (error.status !== null && error.status < 500) return { notice: "failed" };
  }
  return { notice: "unavailable" };
}

/**
 * Holds the link's step and sends the start.
 *
 * @param hasPassword Whether the account has a local password to confirm first.
 * @param notify Shows the info toast before leaving for Google.
 */
export function useGoogleLink(hasPassword: boolean, notify: Notify): GoogleLink {
  const { t } = useTranslation("profile");
  const queryClient = useQueryClient();
  const mutation = useCreateGoogleLinkAuthorization();
  const { notice, traceId, setNotice } = useGoogleLinkNotice();
  const [step, setStep] = useState<GoogleLinkStep>("idle");
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<CurrentCredentialError>();
  const sending = useRef(false);

  const start = (data: GoogleLinkAuthorizationRequest, back: GoogleLinkStep) => {
    if (sending.current) return;
    sending.current = true;
    setStep("submitting");
    setPasswordError(undefined);
    mutation.mutate(
      { data },
      {
        onSuccess: (result) => {
          notify({ variant: "info", message: t("google.linking") });
          goToExternalUrl(result.data.authorizationUrl);
        },
        onError: (error) => {
          sending.current = false;
          if (isAuthError(error)) {
            void queryClient.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
          }
          const failure = failureOf(error);
          setPasswordError(failure.field);
          setNotice(
            failure.notice === undefined
              ? null
              : {
                  notice: failure.notice,
                  traceId: failure.notice === "unavailable" ? traceIdOf(error) : null,
                },
          );
          setStep(back);
        },
      },
    );
  };

  return {
    step,
    notice,
    traceId,
    password,
    passwordError,
    open: () => {
      setNotice(null);
      if (hasPassword) setStep("confirming");
      else start({}, "idle");
    },
    changePassword: (value) => {
      setPassword(value);
      setPasswordError(undefined);
    },
    confirm: () => {
      if (password !== "") start({ currentPassword: password }, "confirming");
    },
    cancel: () => {
      setStep("idle");
      setPassword("");
      setPasswordError(undefined);
    },
  };
}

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
 *
 * On a linked account with a local password the same steps change the linked
 * Google account instead (google-account-change design D14): the start goes to
 * `createGoogleLinkChangeAuthorization`, and a refused start that is not the
 * field's says 「沒有更換 Google 帳號，請再試一次」.
 */
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { isAccessLoss, isApiError, traceIdOf } from "@/api/api-error";
import {
  useCreateGoogleLinkAuthorization,
  useCreateGoogleLinkChangeAuthorization,
} from "@/api/generated/label-suite";
import type { GoogleAuthorizationData } from "@/api/generated/label-suite.schemas";
import { goToExternalUrl } from "@/lib/external-navigation";

import { useReportAccessLoss } from "../access-loss-report";
import type { Notify } from "../notice";
import { useGoogleLinkNotice, type GoogleLinkNotice } from "./use-google-link-notice";
import type { CurrentCredentialError } from "../use-password-form";

/** Where the link stands on this page. */
export type GoogleLinkStep = "idle" | "confirming" | "submitting";

/** Whether the section links a first Google account or changes the linked one. */
export type GoogleLinkPurpose = "link" | "change";

/** What the account looks like to the section. */
export interface GoogleLinkAccount {
  /** Whether the account has a local password to confirm first. */
  hasPassword: boolean;
  /** Whether a Google account is already linked, which makes the purpose a change. */
  googleLinked: boolean;
}

/** What the section draws and wires up. */
export interface GoogleLink {
  /** Where the link stands. */
  step: GoogleLinkStep;
  /** Linking a first Google account or changing the linked one. */
  purpose: GoogleLinkPurpose;
  /** The sentence at the top of the section. */
  notice: GoogleLinkNotice | null;
  /** The failed request's trace id under the generic sentence, or null. */
  traceId: string | null;
  /** The current password typed in the confirmation. */
  password: string;
  /** The sentence under the confirmation's field. */
  passwordError: CurrentCredentialError | undefined;
  /** 「連結 Google 帳號」 or 「更換 Google 帳號」: opens the confirmation, or links at once without a local password. */
  open: () => void;
  /** Takes a new current password and clears its sentence. */
  changePassword: (value: string) => void;
  /** 「確認並前往 Google」. */
  confirm: () => void;
  /** 「取消」: folds the confirmation away and forgets what was typed. */
  cancel: () => void;
}

/** Maps a failed start to where its sentence goes. */
function failureOf(
  error: unknown,
  purpose: GoogleLinkPurpose,
): { field?: CurrentCredentialError; notice?: GoogleLinkNotice } {
  if (isApiError(error) && error.kind === "http") {
    if (error.code === "ACCOUNT_CURRENT_PASSWORD_INVALID")
      return { field: "password.wrongCurrent" };
    if (error.code === "ACCOUNT_REAUTH_LIMITED") return { field: "reauth.limited" };
    if (error.status !== null && error.status < 500) {
      return { notice: purpose === "change" ? "changeFailed" : "failed" };
    }
  }
  return { notice: "unavailable" };
}

/** The two starts, neither kept once it is answered: the requests hold the typed password. */
function useStarts() {
  const linkMutation = useCreateGoogleLinkAuthorization({ mutation: { gcTime: 0 } });
  const changeMutation = useCreateGoogleLinkChangeAuthorization({ mutation: { gcTime: 0 } });
  const forget = () => {
    linkMutation.reset();
    changeMutation.reset();
  };
  return { linkMutation, changeMutation, forget };
}

/**
 * Holds the link's step and sends the start.
 *
 * @param account Whether the account has a local password and a linked Google account.
 * @param notify Shows the info toast before leaving for Google.
 */
export function useGoogleLink(
  { hasPassword, googleLinked }: GoogleLinkAccount,
  notify: Notify,
): GoogleLink {
  const { t } = useTranslation("profile");
  const reportAccessLoss = useReportAccessLoss();
  const { linkMutation, changeMutation, forget } = useStarts();
  const purpose: GoogleLinkPurpose = googleLinked ? "change" : "link";
  const { notice, traceId, setNotice } = useGoogleLinkNotice();
  const [step, setStep] = useState<GoogleLinkStep>("idle");
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<CurrentCredentialError>();
  const sending = useRef(false);
  const cancel = () => {
    setStep("idle");
    setPassword("");
    setPasswordError(undefined);
  };

  /** Sends the start; `currentPassword` is left out only for a link without a local password. */
  const start = (currentPassword: string | undefined, back: GoogleLinkStep) => {
    if (sending.current) return;
    sending.current = true;
    setStep("submitting");
    setPasswordError(undefined);
    const callbacks = {
      onSuccess: (result: { data: GoogleAuthorizationData }) => {
        notify({ variant: "info", message: t("google.linking") });
        goToExternalUrl(result.data.authorizationUrl);
      },
      onError: (error: unknown) => {
        sending.current = false;
        if (isAccessLoss(error)) {
          // The page rechecks and swaps screens; the confirmation folds away and no sentence is shown.
          cancel();
          setNotice(null);
          reportAccessLoss();
          return;
        }
        const failure = failureOf(error, purpose);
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
      onSettled: forget,
    };
    if (currentPassword === undefined) {
      linkMutation.mutate({ data: {} }, callbacks);
    } else if (purpose === "change") {
      changeMutation.mutate({ data: { currentPassword } }, callbacks);
    } else {
      linkMutation.mutate({ data: { currentPassword } }, callbacks);
    }
  };

  return {
    step,
    purpose,
    notice,
    traceId,
    password,
    passwordError,
    open: () => {
      setNotice(null);
      if (hasPassword) setStep("confirming");
      else if (purpose === "link") start(undefined, "idle");
    },
    changePassword: (value) => {
      setPassword(value);
      setPasswordError(undefined);
    },
    confirm: () => {
      if (password !== "") start(password, "confirming");
    },
    cancel,
  };
}

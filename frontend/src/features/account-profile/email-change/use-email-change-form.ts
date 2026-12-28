/**
 * The 「變更電子郵件」 input state's form (spec account-email-change 「點「變更」
 * 進入輸入新 Email 的狀態」「新 Email 已被使用時不建立變更」「有本地密碼時送出新
 * Email 先確認現有密碼」「寄不出驗證信時不建立變更並可重試」; api-contract.md
 * §createEmailChange 錯誤; ui-design.md §畫面狀態 輸入狀態, §狀態管理). 下一步
 * waits for a valid Email and, with a local password, a typed one. A refused
 * submit keeps both values and puts its sentence by code under the field it
 * concerns, then focuses that field; anything unanswered is one card-level
 * sentence. A deployment without mail rereads the profile and hands back to
 * the page. A success makes the profile stale but never the session: this
 * device stays signed in until the link is used.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type RefObject, type SubmitEvent } from "react";

import { isAccessLoss, isApiError, traceIdOf } from "@/api/api-error";
import { getGetCurrentProfileQueryKey, useCreateEmailChange } from "@/api/generated/label-suite";
import type {
  EmailChangeRequest,
  PendingEmailChangeData,
} from "@/api/generated/label-suite.schemas";
import { emailAccepted } from "@/lib/email-policy";
import { useUnsentContent } from "@/lib/unsent-content";

import type { CurrentCredentialError } from "../use-password-form";

/** The sentence under the new Email field. */
export type NewEmailError =
  "emailChange.error.invalid" | "emailChange.error.inUse" | "emailChange.error.tooMany";

/** The sentence for the whole input card. */
export type EmailChangeBlockError = "error.unavailable";

/** The input state's two fields. */
export interface EmailChangeValues {
  /** The new Email as typed. */
  newEmail: string;
  /** The current password; unused when the account has none. */
  currentPassword: string;
}

/** What the input state draws and wires up. */
export interface EmailChangeForm {
  /** The values as typed. */
  values: EmailChangeValues;
  /** The new Email field's sentence. */
  newEmailError: NewEmailError | undefined;
  /** The current-password field's sentence. */
  passwordError: CurrentCredentialError | undefined;
  /** The card's sentence. */
  blockError: EmailChangeBlockError | undefined;
  /** The failed submit's trace id under the card's sentence, or null. */
  blockTraceId: string | null;
  /** A submit is under way: the fields and 下一步 are natively disabled. */
  submitting: boolean;
  /** 下一步 may be pressed. */
  canSubmit: boolean;
  /** The new Email field, for focus. */
  newEmailRef: RefObject<HTMLInputElement | null>;
  /** The current-password field, for focus. */
  passwordRef: RefObject<HTMLInputElement | null>;
  /** Takes a new value for `field` and clears its sentence and the card's. */
  change: (field: keyof EmailChangeValues, value: string) => void;
  /** Sends the new Email. */
  submit: (event: SubmitEvent<HTMLFormElement>) => void;
}

/** The form plus what the page needs to drive it. */
export interface EmailChangeFormControl extends EmailChangeForm {
  /** Forgets the typed values and every sentence. */
  reset: () => void;
}

/** What the page does after a submit. */
export interface EmailChangeFormHandlers {
  /** The link was mailed; `pending` is the answer. */
  onSent: (pending: PendingEmailChangeData) => void;
  /** The deployment cannot mail any more. */
  onUnavailable: () => void;
  /** The submit was refused as lost access: back to the profile and report it to the page. */
  onAccessLoss: () => void;
}

const EMPTY: EmailChangeValues = { newEmail: "", currentPassword: "" };

/** Where a refused submit's sentence goes. */
interface SubmitFailure {
  /** Under the new Email field. */
  newEmail?: NewEmailError;
  /** Under the current-password field. */
  currentCredential?: CurrentCredentialError;
  /** For the whole card. */
  block?: EmailChangeBlockError;
  /** The failed submit's trace id, kept with `block` only. */
  traceId?: string | null;
  /** The deployment has no mail service. */
  unavailable?: boolean;
}

/** Maps a refused submit by code and status (api-contract.md §createEmailChange 錯誤). */
function submitFailure(error: unknown): SubmitFailure {
  if (isApiError(error) && error.kind === "http") {
    switch (error.code) {
      case "ACCOUNT_EMAIL_CHANGE_UNAVAILABLE":
        return { unavailable: true };
      case "ACCOUNT_EMAIL_IN_USE":
        return { newEmail: "emailChange.error.inUse" };
      case "ACCOUNT_EMAIL_CHANGE_LIMITED":
        return { newEmail: "emailChange.error.tooMany" };
      case "ACCOUNT_CURRENT_PASSWORD_INVALID":
        return { currentCredential: "password.wrongCurrent" };
      case "ACCOUNT_REAUTH_LIMITED":
        return { currentCredential: "reauth.limited" };
      default:
        if (error.status === 422) return { newEmail: "emailChange.error.invalid" };
    }
  }
  return { block: "error.unavailable", traceId: traceIdOf(error) };
}

/** Drops `field`'s sentence and the card's, keeping the other field's. */
function withoutSentenceOf(field: keyof EmailChangeValues, failure: SubmitFailure): SubmitFailure {
  return field === "newEmail"
    ? { currentCredential: failure.currentCredential }
    : { newEmail: failure.newEmail };
}

/** The field whose sentence a refused submit puts up takes focus once it is usable again. */
function focusTarget(
  found: SubmitFailure,
  newEmail: RefObject<HTMLInputElement | null>,
  password: RefObject<HTMLInputElement | null>,
): RefObject<HTMLInputElement | null> | null {
  if (found.newEmail !== undefined) return newEmail;
  return found.currentCredential === undefined ? null : password;
}

/** What is sent; the password only for an account that has one. */
function requestOf(values: EmailChangeValues, hasPassword: boolean): EmailChangeRequest {
  const newEmail = values.newEmail.trim();
  return hasPassword ? { newEmail, currentPassword: values.currentPassword } : { newEmail };
}

/** The request; it is not kept once it is answered, since it holds the typed password. */
function useRequest({ newEmail, currentPassword }: EmailChangeValues) {
  const unsent = useUnsentContent(newEmail !== "" || currentPassword !== "");
  const mutation = useCreateEmailChange({
    mutation: { gcTime: 0 },
    request: { onSent: unsent.onSent },
  });
  const forget = () => {
    unsent.onSettled();
    mutation.reset();
  };
  return { mutation, forget };
}

/**
 * Holds the input state's fields and sends them.
 *
 * @param hasPassword Whether the account has a local password to confirm.
 * @param handlers What the page does after a success or a deployment without mail.
 */
export function useEmailChangeForm(
  hasPassword: boolean,
  handlers: EmailChangeFormHandlers,
): EmailChangeFormControl {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<EmailChangeValues>(EMPTY);
  const { mutation, forget } = useRequest(values);
  const [failure, setFailure] = useState<SubmitFailure>({});
  const sending = useRef(false);
  const newEmailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  // The fields are disabled while sending: the refused one takes focus after.
  const focusAfter = useRef<RefObject<HTMLInputElement | null> | null>(null);
  const submitting = mutation.isPending;

  useEffect(() => {
    if (submitting || focusAfter.current === null) return;
    focusAfter.current.current?.focus();
    focusAfter.current = null;
  }, [submitting, failure]);

  const canSubmit =
    emailAccepted(values.newEmail) && (!hasPassword || values.currentPassword !== "");

  const reset = () => {
    setValues(EMPTY);
    setFailure({});
  };

  const onError = (error: unknown) => {
    if (isAccessLoss(error)) {
      // The typed values go and no sentence is shown; the page rechecks and swaps screens.
      reset();
      handlers.onAccessLoss();
      return;
    }
    const found = submitFailure(error);
    if (found.unavailable === true) {
      void queryClient.invalidateQueries({ queryKey: getGetCurrentProfileQueryKey() });
      handlers.onUnavailable();
      return;
    }
    setFailure(found);
    focusAfter.current = focusTarget(found, newEmailRef, passwordRef);
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current || !canSubmit) return;
    sending.current = true;
    setFailure({});
    mutation.mutate(
      { data: requestOf(values, hasPassword) },
      {
        onSuccess: (response) => {
          void queryClient.invalidateQueries({ queryKey: getGetCurrentProfileQueryKey() });
          handlers.onSent(response.data);
        },
        onError,
        onSettled: () => {
          sending.current = false;
          forget();
        },
      },
    );
  };

  return {
    values,
    newEmailError: failure.newEmail,
    passwordError: failure.currentCredential,
    blockError: failure.block,
    blockTraceId: failure.traceId ?? null,
    submitting,
    canSubmit,
    newEmailRef,
    passwordRef,
    change: (field, value) => {
      setValues((current) => ({ ...current, [field]: value }));
      setFailure((current) => withoutSentenceOf(field, current));
    },
    submit,
    reset,
  };
}

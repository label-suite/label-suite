/**
 * The password section's form (spec account-password-change; ui-design.md
 * §畫面狀態 密碼設定, §API 錯誤對應). The new password and its confirmation are
 * checked before sending; the current password is judged by the backend. A
 * success clears every field and shows its toast, and the profile is read
 * again: a first password adds the current field, and either one cancels a
 * pending Email change, whose notice must go (spec 01-04-S126); the session is
 * never asked again, because this device stays signed in. Failures keep every
 * field: a wrong current password or the reauthentication pause under the
 * current field, anything unanswered in the section.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type RefObject, type SubmitEvent } from "react";
import { useTranslation } from "react-i18next";

import { isApiError, isAuthError } from "@/api/api-error";
import {
  getGetCurrentProfileQueryKey,
  getGetCurrentSessionQueryKey,
  useUpdateCurrentPassword,
} from "@/api/generated/label-suite";

import type { Notify } from "./notice";
import { checkNewPassword, type PasswordErrors } from "./password-rules";

/** The sentence under the current-password field, from the backend's answer. */
export type CurrentCredentialError = "password.wrongCurrent" | "reauth.limited";

/** The sentence for the whole section. */
export type CredentialSectionError = "error.unavailable" | "password.failed";

/** The three field values. */
export interface PasswordValues {
  /** The current password; unused when the account has none. */
  current: string;
  /** The new password. */
  next: string;
  /** The confirmation. */
  confirm: string;
}

/** What the section draws and wires up. */
export interface PasswordForm {
  /** The values as typed. */
  values: PasswordValues;
  /** The new-password fields' sentences. */
  errors: PasswordErrors;
  /** The current field's sentence. */
  currentError: CurrentCredentialError | undefined;
  /** The section's sentence. */
  sectionError: CredentialSectionError | undefined;
  /** A save is under way. */
  submitting: boolean;
  /** The new-password field, for focus. */
  nextRef: RefObject<HTMLInputElement | null>;
  /** The confirmation field, for focus. */
  confirmRef: RefObject<HTMLInputElement | null>;
  /** Takes a new value for `field` and clears that field's sentence. */
  change: (field: keyof PasswordValues, value: string) => void;
  /** Checks and sends. */
  submit: (event: SubmitEvent<HTMLFormElement>) => void;
}

const EMPTY: PasswordValues = { current: "", next: "", confirm: "" };

/** Maps a failed save to where its sentence goes. */
function sentenceFor(error: unknown): {
  current?: CurrentCredentialError;
  next?: PasswordErrors["next"];
  section?: CredentialSectionError;
} {
  if (isApiError(error) && error.kind === "http") {
    if (error.code === "ACCOUNT_CURRENT_PASSWORD_INVALID")
      return { current: "password.wrongCurrent" };
    if (error.code === "ACCOUNT_REAUTH_LIMITED") return { current: "reauth.limited" };
    if (error.status === 422) {
      const onNewPassword = error.fieldErrors?.some((detail) => detail.field === "newPassword");
      return onNewPassword === true ? { next: "password.weak" } : { section: "password.failed" };
    }
  }
  return { section: "error.unavailable" };
}

/**
 * Holds the section's fields and sends them.
 *
 * @param hasPassword Whether the account has a local password (three fields) or not (two).
 * @param notify Shows the success toast.
 */
export function usePasswordForm(hasPassword: boolean, notify: Notify): PasswordForm {
  const { t } = useTranslation("profile");
  const queryClient = useQueryClient();
  const mutation = useUpdateCurrentPassword();
  const [values, setValues] = useState<PasswordValues>(EMPTY);
  const [errors, setErrors] = useState<PasswordErrors>({});
  const [currentError, setCurrentError] = useState<CurrentCredentialError>();
  const [sectionError, setSectionError] = useState<CredentialSectionError>();
  const sending = useRef(false);
  const nextRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  const onSuccess = () => {
    setValues(EMPTY);
    notify({
      variant: "success",
      message: hasPassword ? t("password.changed") : t("password.setDone"),
    });
    // Both cancel a pending Email change, whose notice must go, and a first
    // password adds the current field, so the profile is read again.
    void queryClient.invalidateQueries({ queryKey: getGetCurrentProfileQueryKey() });
  };

  const onError = (error: unknown) => {
    if (isAuthError(error)) {
      void queryClient.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
    }
    const sentence = sentenceFor(error);
    setCurrentError(sentence.current);
    setSectionError(sentence.section);
    if (sentence.next !== undefined) setErrors({ next: sentence.next });
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current) return;
    const found = checkNewPassword(values.next, values.confirm);
    setErrors(found);
    if (found.next !== undefined || found.confirm !== undefined) {
      (found.next === undefined ? confirmRef : nextRef).current?.focus();
      return;
    }
    sending.current = true;
    setCurrentError(undefined);
    setSectionError(undefined);
    const data = hasPassword
      ? { currentPassword: values.current, newPassword: values.next }
      : { newPassword: values.next };
    mutation.mutate(
      { data },
      {
        onSuccess,
        onError,
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  };

  return {
    values,
    errors,
    currentError,
    sectionError,
    submitting: mutation.isPending,
    nextRef,
    confirmRef,
    change: (field, value) => {
      setValues((current) => ({ ...current, [field]: value }));
      if (field === "current") setCurrentError(undefined);
      else setErrors((current) => ({ ...current, [field]: undefined }));
    },
    submit,
  };
}

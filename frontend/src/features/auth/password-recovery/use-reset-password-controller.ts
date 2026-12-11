/**
 * The set-password page's state and actions, for reset links and invitee
 * links alike (reset-password ui-design §資料來源, §送出結果對到畫面,
 * §狀態放哪裡; design D10, D13; clarification D11, D20, D21, D24).
 *
 * The link value is read once from the URL fragment (only its `token`), the
 * URL is replaced at once by the bare page path, and the value is kept only in
 * this hook's memory: not in the URL, storage or the query cache. It is
 * checked once, StrictMode's second mount included, without using the link;
 * again only when the visitor presses 「重試」 after no response; and finally
 * sent with the new password. A reload finds no value, which is the same as a
 * link without one. The value goes to the backend only, never shown or logged.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useLocation, useNavigate } from "react-router";

import { isApiError, traceIdOf } from "@/api/api-error";
import { createPasswordLinkCheck, createPasswordLinkRedemption } from "@/api/generated/label-suite";
import type { PasswordLinkCheckDataPurpose } from "@/api/generated/label-suite.schemas";

import { readOneTimeLinkToken } from "../one-time-link-token";
import { RESET_PASSWORD_PATH } from "../paths";
import {
  NO_SET_PASSWORD_ERRORS,
  checkSetPassword,
  firstSetPasswordError,
  type SetPasswordErrors,
  type SetPasswordField,
  type SetPasswordValues,
} from "./set-password-rules";

/**
 * The page's results: still checking, the form, the "link cannot be used"
 * panel, the no-response retry state, or the success panel.
 */
export const resetPasswordOutcomeValues = [
  "checking",
  "ready",
  "unusable",
  "unavailable",
  "success",
] as const;

/** What the page shows. */
export type ResetPasswordOutcome = (typeof resetPasswordOutcomeValues)[number];

/** The backend's answer for an expired, used or superseded link (api-contract). */
const LINK_UNUSABLE = "ACCOUNT_LINK_UNUSABLE";

const EMPTY_VALUES: SetPasswordValues = { newPassword: "", confirmPassword: "" };

/** What the set-password page renders from. */
export interface ResetPasswordController {
  /** The current result. */
  outcome: ResetPasswordOutcome;
  /** The purpose the backend last answered with; null before any usable answer. */
  purpose: PasswordLinkCheckDataPurpose | null;
  /** The typed values; kept after a failure. */
  values: SetPasswordValues;
  /** Each field's sentence, or null. */
  errors: SetPasswordErrors;
  /** The banner over the form shows the no-response sentence. */
  unavailable: boolean;
  /** The failed request's trace id under that sentence, or null. */
  traceId: string | null;
  /** The failed check's trace id under the retry panel's sentence, or null. */
  checkTraceId: string | null;
  /** A new password is in flight: the whole page is frozen. */
  submitting: boolean;
  /** A re-check is in flight: 「重試」 is disabled and shows progress. */
  retrying: boolean;
  /**
   * The form was replaced by a submit's answer (success, or the link failing
   * on submit): focus goes to the card's title. Results of the check take no focus.
   */
  replacedBySubmit: boolean;
  /** Types into a field: clears that field's sentence and the banner (UXC-05). */
  change: (field: SetPasswordField, value: string) => void;
  /**
   * Checks both fields and, when they pass, sends the link value and the new password once.
   *
   * @returns The first field with a problem, for the form to focus, or null.
   */
  submit: () => SetPasswordField | null;
  /** Checks the same link value again; does nothing while a re-check is in flight. */
  retry: () => void;
  /** The language switched: field sentences and the banner go away; panels stay. */
  languageChanged: () => void;
}

/** A check's result: the outcome, and the purpose when the link is usable. */
interface CheckResult {
  /** What the page shows next. */
  outcome: "ready" | "unusable" | "unavailable";
  /** The answered purpose, for `ready` only. */
  purpose: PasswordLinkCheckDataPurpose | null;
  /** The failed check's trace id, for `unavailable` only. */
  traceId: string | null;
}

/** Whether a failure means the link cannot be used (`400 ACCOUNT_LINK_UNUSABLE`). */
function isLinkUnusable(error: unknown): boolean {
  return (
    isApiError(error) &&
    error.kind === "http" &&
    error.status === 400 &&
    error.code === LINK_UNUSABLE
  );
}

/** Whether a failure is a `422` envelope. */
function isValidationRefusal(error: unknown): boolean {
  return isApiError(error) && error.kind === "http" && error.status === 422;
}

/**
 * Checks `value` without using the link. A `422` means a value damaged on the
 * way, so it counts as unusable too; anything else without a usable answer is
 * "no response", which offers a retry rather than sending a person whose link
 * may still work to request a new one (ui-design UQ-3).
 */
async function checkLink(value: string): Promise<CheckResult> {
  try {
    const response = await createPasswordLinkCheck({ token: value });
    return { outcome: "ready", purpose: response.data.purpose, traceId: null };
  } catch (error: unknown) {
    if (isLinkUnusable(error) || isValidationRefusal(error)) {
      return { outcome: "unusable", purpose: null, traceId: null };
    }
    return { outcome: "unavailable", purpose: null, traceId: traceIdOf(error) };
  }
}

/** The link check's part of the page: the outcome, the purpose, the value in memory and 「重試」. */
interface LinkCheckState {
  /** The current result. */
  outcome: ResetPasswordOutcome;
  /** The failed check's trace id while the outcome is `unavailable`, else null. */
  traceId: string | null;
  /** Moves to another result (the submit's answers). */
  setOutcome: (next: ResetPasswordOutcome) => void;
  /** The purpose the backend last answered with. */
  purpose: PasswordLinkCheckDataPurpose | null;
  /** Records the purpose a redemption answered with. */
  setPurpose: (next: PasswordLinkCheckDataPurpose) => void;
  /** A re-check is in flight. */
  retrying: boolean;
  /** Checks the same value again. */
  retry: () => void;
  /** The link value, kept in memory only; null when the URL had none. */
  linkValue: RefObject<string | null>;
}

/**
 * Reads the link value once, clears the URL, and checks the value once
 * (StrictMode included); 「重試」 checks the same value again.
 */
function useLinkCheck(): LinkCheckState {
  const location = useLocation();
  const navigate = useNavigate();
  // The outcome and its trace id live in one value, so the id never outlives the retry state.
  const [shown, setShown] = useState<{ outcome: ResetPasswordOutcome; traceId: string | null }>({
    outcome: "checking",
    traceId: null,
  });
  const setOutcome = useCallback((next: ResetPasswordOutcome) => {
    setShown({ outcome: next, traceId: null });
  }, []);
  const [purpose, setPurpose] = useState<PasswordLinkCheckDataPurpose | null>(null);
  const [retrying, setRetryingState] = useState(false);
  // Memory only: gone with the page, so a reload cannot resend it.
  const linkValue = useRef<string | null>(null);
  // StrictMode runs the mount effect twice on the same component; the value is checked once.
  const started = useRef(false);
  // Read synchronously, so a second press before the re-render still sees the first.
  const retryingRef = useRef(false);

  const applyCheck = useCallback((result: CheckResult) => {
    setPurpose(result.purpose);
    setShown({ outcome: result.outcome, traceId: result.traceId });
  }, []);

  useEffect(() => {
    if (started.current) {
      return;
    }
    started.current = true;
    const value = readOneTimeLinkToken(location.hash);
    if (location.hash !== "" || location.search !== "") {
      void navigate(RESET_PASSWORD_PATH, { replace: true });
    }
    if (value === null) {
      setOutcome("unusable");
      return;
    }
    linkValue.current = value;
    void checkLink(value).then(applyCheck);
  }, [location.hash, location.search, navigate, applyCheck, setOutcome]);

  const retry = useCallback(() => {
    const value = linkValue.current;
    if (retryingRef.current || value === null) {
      return;
    }
    retryingRef.current = true;
    setRetryingState(true);
    void checkLink(value).then((result) => {
      retryingRef.current = false;
      setRetryingState(false);
      applyCheck(result);
    });
  }, [applyCheck]);

  return {
    outcome: shown.outcome,
    traceId: shown.traceId,
    setOutcome,
    purpose,
    setPurpose,
    retrying,
    retry,
    linkValue,
  };
}

/** The form's part of the page: values, sentences and the banner. */
interface FormState {
  /** The typed values. */
  values: SetPasswordValues;
  /** Each field's sentence. */
  errors: SetPasswordErrors;
  /** Replaces every field's sentence. */
  setErrors: (next: SetPasswordErrors) => void;
  /** The no-response banner with its trace id, or null when it is hidden. */
  banner: UnavailableBanner | null;
  /** Shows the banner with a failure's trace id, or hides it with null. */
  setBanner: (next: UnavailableBanner | null) => void;
  /** Types into a field. */
  change: (field: SetPasswordField, value: string) => void;
  /** Clears the sentences and the banner after a language switch. */
  languageChanged: () => void;
}

/** The no-response banner: shown with the failed request's trace id, if any. */
interface UnavailableBanner {
  /** The trace id drawn under the sentence, or null. */
  traceId: string | null;
}

/** The two fields, their sentences and the banner. */
function useFormState(): FormState {
  const [values, setValues] = useState(EMPTY_VALUES);
  const [errors, setErrors] = useState(NO_SET_PASSWORD_ERRORS);
  // The sentence and its trace id live in one value, so one never outlives the other.
  const [banner, setBanner] = useState<UnavailableBanner | null>(null);

  const change = (field: SetPasswordField, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: null }));
    setBanner(null);
  };

  const languageChanged = () => {
    setErrors(NO_SET_PASSWORD_ERRORS);
    setBanner(null);
  };

  return { values, errors, setErrors, banner, setBanner, change, languageChanged };
}

/** The set-password page's state. */
export function useResetPasswordController(): ResetPasswordController {
  const link = useLinkCheck();
  const form = useFormState();
  const [submitting, setSubmittingState] = useState(false);
  const [replacedBySubmit, setReplacedBySubmit] = useState(false);
  // Read synchronously, so a second press before the re-render still sees the first.
  const submittingRef = useRef(false);

  const setSubmitting = (next: boolean) => {
    submittingRef.current = next;
    setSubmittingState(next);
  };

  const redeem = async (value: string, snapshot: SetPasswordValues) => {
    try {
      const response = await createPasswordLinkRedemption({
        token: value,
        password: snapshot.newPassword,
      });
      link.setPurpose(response.data.purpose);
      link.setOutcome("success");
      setReplacedBySubmit(true);
    } catch (error: unknown) {
      if (isLinkUnusable(error)) {
        // Used or superseded between the check and now: never show success (spec 01-03 §卡控機制).
        link.setOutcome("unusable");
        setReplacedBySubmit(true);
      } else if (isValidationRefusal(error)) {
        // The form's own sentences, never the backend's message. When the form
        // accepts what the backend refused, the two sides disagree and no field
        // sentence fits, so the no-response banner shows instead (ui-design).
        const recheck = checkSetPassword(snapshot);
        if (firstSetPasswordError(recheck) === null) {
          form.setBanner({ traceId: traceIdOf(error) });
        } else {
          form.setErrors(recheck);
        }
      } else {
        form.setBanner({ traceId: traceIdOf(error) });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const submit = (): SetPasswordField | null => {
    const value = link.linkValue.current;
    if (submittingRef.current || link.outcome !== "ready" || value === null) {
      return null;
    }
    form.setBanner(null);
    const nextErrors = checkSetPassword(form.values);
    form.setErrors(nextErrors);
    const invalid = firstSetPasswordError(nextErrors);
    if (invalid !== null) {
      return invalid;
    }
    setSubmitting(true);
    void redeem(value, form.values);
    return null;
  };

  return {
    outcome: link.outcome,
    purpose: link.purpose,
    values: form.values,
    errors: form.errors,
    unavailable: form.banner !== null,
    traceId: form.banner?.traceId ?? null,
    checkTraceId: link.traceId,
    submitting,
    retrying: link.retrying,
    replacedBySubmit,
    change: form.change,
    submit,
    retry: link.retry,
    languageChanged: form.languageChanged,
  };
}

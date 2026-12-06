/**
 * The register page's local state and actions (self-register ui-design
 * §狀態放哪裡, §畫面狀態 › 表單與送出, §送出結果對到畫面; design D13). Field
 * values, field errors, the banner, the "in flight" flag and the sent Email
 * live here and go away with the page; the deployment's options are the shared
 * query.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { isApiError, traceIdOf } from "@/api/api-error";
import { createRegistration, getGetAuthOptionsQueryKey } from "@/api/generated/label-suite";

import {
  checkRegistration,
  NO_REGISTER_ERRORS,
  registerFieldValues,
  type RegisterErrors,
  type RegisterField,
  type RegisterValues,
} from "./register-rules";

/** The backend's answer when the deployment has no mail service (api-contract). */
const REGISTRATION_UNAVAILABLE = "ACCOUNT_REGISTRATION_UNAVAILABLE";

const EMPTY_VALUES: RegisterValues = { name: "", email: "", password: "", confirmPassword: "" };

/** What the register page renders from. */
export interface RegisterController {
  /** The typed values; kept after a failure. */
  values: RegisterValues;
  /** Each field's sentence, or null. */
  errors: RegisterErrors;
  /** Whether the banner shows the no-response sentence. */
  unavailable: boolean;
  /** The failed registration's trace id under that sentence, or null. */
  traceId: string | null;
  /** A registration is in flight: only the submit button is disabled. */
  submitting: boolean;
  /** The Email as it was when the accepted form was sent, or null before that. */
  sentEmail: string | null;
  /** The backend refused because the deployment has no mail service: show the closed notice. */
  closedBySubmit: boolean;
  /** Types into a field: clears that field's error and the banner (UXC-05). */
  change: (field: RegisterField, value: string) => void;
  /**
   * Checks the four fields and, when they pass, sends one registration.
   *
   * @returns The first field with a problem, for the form to focus, or null.
   */
  submit: () => RegisterField | null;
  /** The language switched: field errors and the banner go away; the sent notice stays. */
  languageChanged: () => void;
}

/** The first field, in form order, that has a sentence. */
function firstInvalid(errors: RegisterErrors): RegisterField | null {
  return registerFieldValues.find((field) => errors[field] !== null) ?? null;
}

/** The no-response banner: shown with the failed request's trace id, if any. */
interface UnavailableBanner {
  /** The trace id drawn under the sentence, or null. */
  traceId: string | null;
}

/** The register page's state. */
export function useRegisterController(): RegisterController {
  const queryClient = useQueryClient();
  const [values, setValues] = useState(EMPTY_VALUES);
  const [errors, setErrors] = useState(NO_REGISTER_ERRORS);
  // The sentence and its trace id live in one value, so one never outlives the other.
  const [banner, setBanner] = useState<UnavailableBanner | null>(null);
  const [submitting, setSubmittingState] = useState(false);
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [closedBySubmit, setClosedBySubmit] = useState(false);
  // Read synchronously, so a second click before the re-render still sees the first.
  const submittingRef = useRef(false);

  const setSubmitting = (next: boolean) => {
    submittingRef.current = next;
    setSubmittingState(next);
  };

  const register = async (snapshot: RegisterValues) => {
    const email = snapshot.email.trim();
    try {
      await createRegistration({ name: snapshot.name.trim(), email, password: snapshot.password });
      setSentEmail(email);
    } catch (error: unknown) {
      if (isApiError(error) && error.status === 409 && error.code === REGISTRATION_UNAVAILABLE) {
        setClosedBySubmit(true);
        void queryClient.invalidateQueries({ queryKey: getGetAuthOptionsQueryKey() });
      } else {
        // Everything else, a 422 included, gets the retry sentence and never the
        // backend's message: the form sends only values its own check accepts,
        // so a 422 means the two sides disagree and no field sentence fits.
        setBanner({ traceId: traceIdOf(error) });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const submit = (): RegisterField | null => {
    if (submittingRef.current || sentEmail !== null) {
      return null;
    }
    setBanner(null);
    const nextErrors = checkRegistration(values);
    setErrors(nextErrors);
    const invalid = firstInvalid(nextErrors);
    if (invalid !== null) {
      return invalid;
    }
    setSubmitting(true);
    void register(values);
    return null;
  };

  const change = (field: RegisterField, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: null }));
    setBanner(null);
  };

  const languageChanged = () => {
    setErrors(NO_REGISTER_ERRORS);
    setBanner(null);
  };

  return {
    values,
    errors,
    unavailable: banner !== null,
    traceId: banner?.traceId ?? null,
    submitting,
    sentEmail,
    closedBySubmit,
    change,
    submit,
    languageChanged,
  };
}

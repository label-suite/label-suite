/**
 * The forgot-password page's local state and actions (reset-password
 * ui-design §狀態放哪裡, §畫面狀態 › 申請頁, §送出結果對到畫面; design D13).
 * The Email, its error, the banner, the "in flight" flag and the sent flag
 * live here and go away with the page: reopening the page is a blank form.
 */
import { useRef, useState } from "react";

import { createPasswordResetRequest } from "@/api/generated/label-suite";

/** What the forgot-password page renders from. */
export interface ForgotPasswordController {
  /** The typed Email; kept after a failure. */
  email: string;
  /** The Email was empty on submit: the field shows 「請輸入電子郵件」. */
  missing: boolean;
  /** The banner shows the no-response sentence. */
  unavailable: boolean;
  /** A request is in flight: the whole page is frozen. */
  submitting: boolean;
  /** The request was accepted: the success panel replaces the form. */
  sent: boolean;
  /** Types into the Email: clears its error and the banner, without checking again. */
  change: (value: string) => void;
  /**
   * Checks that the Email is filled and, when it is, sends one request.
   *
   * @returns Whether the Email was refused, for the form to focus it.
   */
  submit: () => boolean;
  /** The language switched: the field error and the banner go away; the success panel stays. */
  languageChanged: () => void;
}

/** The forgot-password page's state. */
export function useForgotPasswordController(): ForgotPasswordController {
  const [email, setEmail] = useState("");
  const [missing, setMissing] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [submitting, setSubmittingState] = useState(false);
  const [sent, setSent] = useState(false);
  // Read synchronously, so a second submit before the re-render still sees the first.
  const submittingRef = useRef(false);

  const setSubmitting = (next: boolean) => {
    submittingRef.current = next;
    setSubmittingState(next);
  };

  const request = async (value: string) => {
    try {
      await createPasswordResetRequest({ email: value });
      // Every accepted answer is the same screen: the answer says nothing about
      // the account, and the page must not read anything into it (spec 01-03 Q5, Q8).
      setSent(true);
    } catch {
      // A 422 included (clarification D12): the page sends any filled value, so
      // a refusal means the two sides disagree, and no field sentence fits. The
      // backend's message is never shown.
      setUnavailable(true);
    } finally {
      setSubmitting(false);
    }
  };

  const submit = (): boolean => {
    if (submittingRef.current || sent) {
      return false;
    }
    setUnavailable(false);
    const value = email.trim();
    if (value === "") {
      setMissing(true);
      return true;
    }
    setMissing(false);
    setSubmitting(true);
    void request(value);
    return false;
  };

  const change = (value: string) => {
    setEmail(value);
    setMissing(false);
    setUnavailable(false);
  };

  const languageChanged = () => {
    setMissing(false);
    setUnavailable(false);
  };

  return { email, missing, unavailable, submitting, sent, change, submit, languageChanged };
}

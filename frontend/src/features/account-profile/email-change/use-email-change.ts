/**
 * The profile page's Email change (spec account-email-change; ui-design.md
 * §頁面與路由, §狀態管理, §響應式與無障礙; design decisions 12, 13).
 *
 * The page owns which screen shows: the profile, the 「變更電子郵件」 input
 * state or the 「驗證信已寄送」 state. It is UI state only, never in the URL, so
 * a reload returns to the profile and the Email row's pending notice takes
 * over. The resend and its cooldown live in one place
 * (useEmailChangeResend), so the sent state and the notice count the same
 * seconds. Focus follows the screen: the new Email field on the input state,
 * the sent card's title on the sent state (the card takes it itself), and
 * 「變更」 on the way back.
 */
import { useEffect, useRef, useState, type RefObject } from "react";

import type { ProfileData } from "@/api/generated/label-suite.schemas";

import type { Notify } from "../notice";
import { useEmailChangeForm, type EmailChangeForm } from "./use-email-change-form";
import { useEmailChangeResend, type EmailChangeResend } from "./use-email-change-resend";

/** Which screen the profile page shows. */
export type EmailChangeView = "profile" | "emailChange" | "emailSent";

/** Everything the page and its Email screens need. */
export interface EmailChangeController {
  /** Which screen shows. */
  view: EmailChangeView;
  /** 「變更」: switches to the input state, unless the deployment cannot mail. */
  open: () => void;
  /** 「返回個人設定」: back to the profile, focus on 「變更」, the typed values dropped. */
  back: () => void;
  /** The Email row's 「變更」, for focus on the way back. */
  changeButtonRef: RefObject<HTMLButtonElement | null>;
  /** The new Email the sent state names, in full, as the backend answered it. */
  sentEmail: string;
  /** The input state. */
  form: EmailChangeForm;
  /** The resend button. */
  resend: EmailChangeResend;
}

/**
 * Holds the page's Email change.
 *
 * @param owner The signed-in account whose profile supplies the pending change.
 * @param profile The caller's profile once read: its pending change seeds the
 *   countdown, `hasPassword` decides whether the current password is asked and
 *   `emailChangeAvailable` whether 「變更」 opens anything.
 * @param notify Shows the resend's success toast.
 * @param reportAccessLoss Tells the page a write was refused as lost access, so it rechecks.
 */
export function useEmailChange(
  owner: string | undefined,
  profile: ProfileData | undefined,
  notify: Notify,
  reportAccessLoss: () => void = () => undefined,
): EmailChangeController {
  const [view, setView] = useState<EmailChangeView>("profile");
  const [sentEmail, setSentEmail] = useState("");
  const focusChangeOnReturn = useRef(false);
  const changeButtonRef = useRef<HTMLButtonElement>(null);

  const backToProfile = () => {
    focusChangeOnReturn.current = true;
    setView("profile");
  };

  const resend = useEmailChangeResend(
    owner,
    profile?.pendingEmailChange,
    notify,
    () => {
      if (view === "emailSent") backToProfile();
    },
    () => {
      if (view === "emailSent") backToProfile();
      reportAccessLoss();
    },
  );
  const form = useEmailChangeForm(profile?.hasPassword === true, {
    onSent: (pending) => {
      resend.restart(pending.resendAvailableInSeconds);
      setSentEmail(pending.email);
      form.reset();
      setView("emailSent");
    },
    onUnavailable: () => {
      form.reset();
      backToProfile();
    },
    onAccessLoss: () => {
      backToProfile();
      reportAccessLoss();
    },
  });

  const { newEmailRef } = form;
  useEffect(() => {
    if (view === "emailChange") {
      newEmailRef.current?.focus();
    } else if (view === "profile" && focusChangeOnReturn.current) {
      focusChangeOnReturn.current = false;
      changeButtonRef.current?.focus();
    }
  }, [view, newEmailRef]);

  return {
    view,
    open: () => {
      if (profile?.emailChangeAvailable !== true) return;
      form.reset();
      setView("emailChange");
    },
    back: () => {
      form.reset();
      backToProfile();
    },
    changeButtonRef,
    sentEmail,
    form,
    resend,
  };
}

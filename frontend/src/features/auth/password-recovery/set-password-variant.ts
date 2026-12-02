/**
 * Which copy the set-password page uses (reset-password design D13,
 * clarification D24; ui-design UQ-1, §i18n 字串). The link in the mail never
 * says what it is for, so the page learns it only from a usable check's (or
 * the redemption's) `purpose`. While checking, with no response, or when the
 * link cannot be used, the page does not know and must not hint at it, so it
 * always uses the reset copy.
 */
import type { PasswordLinkCheckDataPurpose } from "@/api/generated/label-suite.schemas";

import type { ResetPasswordOutcome } from "./use-reset-password-controller";

/** The two copies of the page, named after the link's purpose they are for. */
export type SetPasswordVariant = PasswordLinkCheckDataPurpose;

/** The `auth` keys of the words that differ between the two copies. */
export interface SetPasswordCopy {
  /** The page name in the browser title. */
  pageName: `${"resetPassword" | "setPassword"}.pageName`;
  /** The card region's accessible name. */
  region: `${"resetPassword" | "setPassword"}.region`;
  /** The card's title. */
  title: `${"resetPassword" | "setPassword"}.title`;
  /** The subtitle over the form. */
  subtitle: `${"resetPassword" | "setPassword"}.subtitle`;
  /** The subtitle over the success panel. */
  subtitleDone: `${"resetPassword" | "setPassword"}.subtitleDone`;
  /** The submit button. */
  submit: `${"resetPassword" | "setPassword"}.submit`;
  /** The success panel's sentence. */
  success: `${"resetPassword" | "setPassword"}.success`;
}

const RESET_COPY: SetPasswordCopy = {
  pageName: "resetPassword.pageName",
  region: "resetPassword.region",
  title: "resetPassword.title",
  subtitle: "resetPassword.subtitle",
  subtitleDone: "resetPassword.subtitleDone",
  submit: "resetPassword.submit",
  success: "resetPassword.success",
};

const INVITE_COPY: SetPasswordCopy = {
  pageName: "setPassword.pageName",
  region: "setPassword.region",
  title: "setPassword.title",
  subtitle: "setPassword.subtitle",
  subtitleDone: "setPassword.subtitleDone",
  submit: "setPassword.submit",
  success: "setPassword.success",
};

/**
 * The copy for a result: the invitee's only once the link was found usable
 * (`ready`, and the `success` after it) and the answer said `invite`.
 *
 * @param outcome The page's current result.
 * @param purpose The purpose the backend last answered with, or null before any answer.
 */
export function setPasswordVariant(
  outcome: ResetPasswordOutcome,
  purpose: PasswordLinkCheckDataPurpose | null,
): SetPasswordVariant {
  if ((outcome === "ready" || outcome === "success") && purpose === "invite") {
    return "invite";
  }
  return "reset";
}

/** The keys of a copy; keys, not words, so a language switch only redraws. */
export function setPasswordCopy(variant: SetPasswordVariant): SetPasswordCopy {
  return variant === "invite" ? INVITE_COPY : RESET_COPY;
}

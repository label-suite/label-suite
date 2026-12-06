/**
 * The success toasts of the page's writes (user-management ui-design §提示文字;
 * §文案 TS-*, DS-*): which variant, which title and which supporting line.
 * No toast ever carries a set-password link (§卡控機制 第 11 條).
 */
import type { CreatedUserDataSetupMail } from "@/api/generated/label-suite.schemas";

import type { AdminNotice } from "../notice";
import type { Translate } from "./user-error-notice";

/** Account created: mail sent (TS-01, TS-02), or no mail service (TS-03, TS-04, info). */
export function createdNotice(setupMail: CreatedUserDataSetupMail, t: Translate): AdminNotice {
  return setupMail === "sent"
    ? { variant: "success", message: t("toast.created"), description: t("toast.createdMailSent") }
    : {
        variant: "info",
        message: t("toast.createdNoMail"),
        description: t("toast.createdNoMailDetail"),
      };
}

/** Account saved (TS-05), with TS-06 when an active invitee's Email changed. */
export function updatedNotice(inviteEmailChanged: boolean, t: Translate): AdminNotice {
  return inviteEmailChanged
    ? {
        variant: "success",
        message: t("toast.updated"),
        description: t("toast.updatedInviteEmail"),
      }
    : { variant: "success", message: t("toast.updated") };
}

/** Disabled (DS-04, DS-05) or enabled (DS-07 with the name). */
export function statusNotice(
  operation: "disable" | "enable",
  name: string,
  t: Translate,
): AdminNotice {
  return operation === "disable"
    ? {
        variant: "success",
        message: t("toast.disabled"),
        description: t("toast.disabledDetail", { name }),
      }
    : { variant: "success", message: t("toast.enabled"), description: name };
}

/** Account deleted (DL-07): a title only; the 204 has no body to describe. */
export function deletedNotice(t: Translate): AdminNotice {
  return { variant: "success", message: t("toast.deleted") };
}

/** Mail resent: sent (TS-07 with the address), or no mail service (TS-08, TS-09, info). */
export function resentNotice(
  setupMail: CreatedUserDataSetupMail,
  email: string,
  t: Translate,
): AdminNotice {
  return setupMail === "sent"
    ? { variant: "success", message: t("toast.resent"), description: email }
    : {
        variant: "info",
        message: t("toast.resentNoMail"),
        description: t("toast.resentNoMailDetail"),
      };
}

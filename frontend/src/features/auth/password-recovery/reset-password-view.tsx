import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { AuthCard } from "../auth-card";
import { AuthLayout } from "../auth-layout";
import { FormErrorBanner } from "../form-error-banner";
import { OneTimeLinkRetryPanel } from "../one-time-link-retry-panel";
import { OneTimeLinkUnusablePanel } from "../one-time-link-unusable-panel";
import { LOGIN_PATH, RESET_REQUEST_PATH } from "../paths";
import { SetPasswordForm } from "./set-password-form";
import { SetPasswordPendingPanel } from "./set-password-pending-panel";
import { setPasswordCopy, setPasswordVariant, type SetPasswordCopy } from "./set-password-variant";
import { StatePanel } from "../state-panel";
import {
  useResetPasswordController,
  type ResetPasswordOutcome,
} from "./use-reset-password-controller";

/**
 * The subtitle key per result: none while checking; the copy's own over the
 * form and the success panel; the reset page's for the two link states, which
 * do not know the link's purpose (clarification D24).
 */
function subtitleKey(outcome: ResetPasswordOutcome, copy: SetPasswordCopy) {
  switch (outcome) {
    case "checking":
      return null;
    case "ready":
      return copy.subtitle;
    case "success":
      return copy.subtitleDone;
    case "unusable":
      return "resetPassword.subtitleInvalid";
    case "unavailable":
      return "resetPassword.subtitlePending";
  }
}

/**
 * The set-password page's content, for reset links and invitee links alike
 * (reset-password ui-design §元件樹 › 重設頁, §畫面狀態, §無障礙與鍵盤; design
 * D10, D13). A skeleton while the link is checked, then the form, the "link
 * cannot be used" panel or the retry banner; the success panel after a
 * password is set. The invitee copy shows only once an answer said the link
 * is an invitation. A check's result takes no focus; a submit's does: the
 * banner when there is no response, the card's title when a panel replaces
 * the form.
 */
export function ResetPasswordView() {
  const { t } = useTranslation("auth");
  const controller = useResetPasswordController();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const bannerRef = useRef<HTMLDivElement>(null);
  const variant = setPasswordVariant(controller.outcome, controller.purpose);
  const copy = setPasswordCopy(variant);

  const documentTitle = t("documentTitle", { ns: "common", page: t(copy.pageName) });
  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  useEffect(() => {
    if (controller.replacedBySubmit) {
      titleRef.current?.focus();
    }
  }, [controller.replacedBySubmit]);

  useEffect(() => {
    if (controller.unavailable) {
      bannerRef.current?.focus();
    }
  }, [controller.unavailable]);

  const subtitle = subtitleKey(controller.outcome, copy);

  return (
    <AuthLayout frozen={controller.submitting} onLanguageChange={controller.languageChanged}>
      <AuthCard
        label={t(copy.region)}
        title={t(copy.title)}
        subtitle={subtitle === null ? undefined : t(subtitle)}
        titleRef={titleRef}
      >
        {controller.outcome === "checking" ? <SetPasswordPendingPanel /> : null}
        {controller.outcome === "ready" ? (
          <>
            <FormErrorBanner
              ref={bannerRef}
              sentence={controller.unavailable ? "resetPassword.error.unavailable" : null}
              traceId={controller.traceId}
            />
            <SetPasswordForm controller={controller} submitKey={copy.submit} />
          </>
        ) : null}
        {controller.outcome === "success" ? (
          <StatePanel
            variant="success"
            title={t(copy.success)}
            // Only a reset says every device is signed out (spec 01-03 Q4, Q16).
            description={variant === "reset" ? t("resetPassword.successAllDevices") : undefined}
            action={{ label: t("resetPassword.goToLogin"), to: LOGIN_PATH }}
          />
        ) : null}
        {controller.outcome === "unusable" ? (
          <OneTimeLinkUnusablePanel
            actionLabel={t("resetPassword.requestNewLink")}
            actionTo={RESET_REQUEST_PATH}
            actionTestId="reapply-link"
          />
        ) : null}
        {controller.outcome === "unavailable" ? (
          <OneTimeLinkRetryPanel
            sentence="resetPassword.error.unavailable"
            traceId={controller.checkTraceId}
            retrying={controller.retrying}
            onRetry={controller.retry}
          />
        ) : null}
      </AuthCard>
    </AuthLayout>
  );
}

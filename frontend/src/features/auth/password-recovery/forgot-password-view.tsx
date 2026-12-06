import { ArrowLeft } from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { AuthCard } from "../auth-card";
import { AuthLayout } from "../auth-layout";
import { ForgotPasswordForm } from "./forgot-password-form";
import { FormErrorBanner } from "../form-error-banner";
import { LOGIN_PATH } from "../paths";
import { StatePanel } from "../state-panel";
import { useForgotPasswordController } from "./use-forgot-password-controller";

/**
 * The forgot-password page's content (reset-password ui-design §元件樹 ›
 * 申請頁, §畫面狀態 › 申請頁, §無障礙與鍵盤). The form until a request is
 * accepted, then one success panel whatever the Email was; the whole page is
 * frozen while a request is in flight. Focus is placed for each outcome,
 * because the button it was on has been disabled: the banner when there is no
 * response, the card's title when the panel replaces the form.
 */
export function ForgotPasswordView() {
  const { t } = useTranslation("auth");
  const controller = useForgotPasswordController();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const bannerRef = useRef<HTMLDivElement>(null);

  const documentTitle = t("documentTitle", { ns: "common", page: t("forgotPassword.pageName") });
  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  useEffect(() => {
    if (controller.sent) {
      titleRef.current?.focus();
    }
  }, [controller.sent]);

  useEffect(() => {
    if (controller.unavailable) {
      bannerRef.current?.focus();
    }
  }, [controller.unavailable]);

  return (
    <AuthLayout frozen={controller.submitting} onLanguageChange={controller.languageChanged}>
      <AuthCard
        label={t("forgotPassword.region")}
        title={t("forgotPassword.title")}
        subtitle={controller.sent ? t("forgotPassword.subtitleSent") : t("forgotPassword.subtitle")}
        titleRef={titleRef}
      >
        {controller.sent ? (
          <StatePanel
            variant="success"
            title={t("forgotPassword.sent")}
            action={{ label: t("forgotPassword.backToLogin"), to: LOGIN_PATH, icon: ArrowLeft }}
          />
        ) : (
          <>
            <FormErrorBanner
              ref={bannerRef}
              sentence={controller.unavailable ? "forgotPassword.error.unavailable" : null}
              traceId={controller.traceId}
            />
            <ForgotPasswordForm controller={controller} />
          </>
        )}
      </AuthCard>
    </AuthLayout>
  );
}

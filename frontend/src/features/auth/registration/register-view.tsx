import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { useGetAuthOptions } from "@/api/generated/label-suite";

import { AuthCard } from "../auth-card";
import { AuthLayout } from "../auth-layout";
import { FormErrorBanner } from "../form-error-banner";
import { RegisterCardSkeleton } from "./register-card-skeleton";
import { RegisterForm } from "./register-form";
import { RegisterSentNotice } from "./register-sent-notice";
import { RegistrationClosedNotice } from "./registration-closed-notice";
import { useRegisterController } from "./use-register-controller";

/**
 * The register page's content (self-register ui-design §元件樹 › 註冊頁,
 * §畫面狀態). The deployment's options decide between the form and the closed
 * notice; until they arrive the card is a skeleton. If they cannot be read
 * the form is shown and the submit's answer decides (clarification Q10): a
 * refusal for "no mail service" swaps in the closed notice and moves focus to
 * its title.
 */
export function RegisterView() {
  const { t } = useTranslation("auth");
  const controller = useRegisterController();
  const options = useGetAuthOptions({ query: { staleTime: Number.POSITIVE_INFINITY } });
  const titleRef = useRef<HTMLHeadingElement>(null);

  const documentTitle = t("documentTitle", { ns: "common", page: t("register.pageName") });
  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  useEffect(() => {
    if (controller.closedBySubmit) {
      titleRef.current?.focus();
    }
  }, [controller.closedBySubmit]);

  const closed = controller.closedBySubmit || options.data?.data.selfRegistrationEnabled === false;

  return (
    <AuthLayout onLanguageChange={controller.languageChanged}>
      {closed ? (
        <AuthCard
          label={t("register.region")}
          title={t("register.closed.title")}
          titleRef={titleRef}
        >
          <RegistrationClosedNotice />
        </AuthCard>
      ) : options.isPending ? (
        <RegisterCardSkeleton />
      ) : (
        <AuthCard
          label={t("register.region")}
          title={controller.sentEmail === null ? t("register.title") : t("register.sent.title")}
          subtitle={controller.sentEmail === null ? t("register.subtitle") : undefined}
        >
          <FormErrorBanner
            sentence={controller.unavailable ? "register.error.unavailable" : null}
            traceId={controller.traceId}
            testId="error-banner"
          />
          {controller.sentEmail === null ? null : (
            <RegisterSentNotice email={controller.sentEmail} />
          )}
          <RegisterForm controller={controller} />
        </AuthCard>
      )}
    </AuthLayout>
  );
}

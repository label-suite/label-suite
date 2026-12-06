import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { AuthCard } from "../auth-card";
import { AuthLayout } from "../auth-layout";
import { OneTimeLinkRetryPanel } from "../one-time-link-retry-panel";
import { OneTimeLinkUnusablePanel } from "../one-time-link-unusable-panel";
import { LANDING_PATH, REGISTER_PATH } from "../paths";
import { StatePanel } from "../state-panel";
import { useVerifyEmailController, type VerifyEmailOutcome } from "./use-verify-email-controller";
import { VerifyPendingPanel } from "./verify-pending-panel";

/** The subtitle key per result; still checking shows none (ui-design §畫面狀態). */
const SUBTITLE = {
  pending: null,
  success: "verifyEmail.subtitleValid",
  unusable: "verifyEmail.subtitleError",
  unavailable: "verifyEmail.subtitlePending",
} as const satisfies Record<VerifyEmailOutcome, string | null>;

/**
 * The verification-link landing page's content (self-register ui-design
 * §元件樹 › 驗證連結落地頁, §畫面狀態). The card keeps the title 「完成註冊」
 * throughout; its content is a skeleton while the link is checked, then the
 * success panel, the "link cannot be used" panel, or the retry banner. A new
 * result is announced by its panel's role and takes no focus.
 */
export function VerifyEmailView() {
  const { t } = useTranslation("auth");
  const controller = useVerifyEmailController();

  const documentTitle = t("documentTitle", { ns: "common", page: t("verifyEmail.pageName") });
  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  const subtitleKey = SUBTITLE[controller.outcome];

  return (
    <AuthLayout>
      <AuthCard
        label={t("verifyEmail.region")}
        title={t("verifyEmail.title")}
        subtitle={subtitleKey === null ? undefined : t(subtitleKey)}
      >
        {controller.outcome === "pending" ? <VerifyPendingPanel /> : null}
        {controller.outcome === "success" ? (
          <StatePanel
            variant="success"
            title={t("verifyEmail.success")}
            description={t("verifyEmail.successHint")}
            action={{ label: t("verifyEmail.dashboardLink"), to: LANDING_PATH, replace: true }}
          />
        ) : null}
        {controller.outcome === "unusable" ? (
          <OneTimeLinkUnusablePanel
            actionLabel={t("verifyEmail.reregister")}
            actionTo={REGISTER_PATH}
            actionTestId="reregister-link"
          />
        ) : null}
        {controller.outcome === "unavailable" ? (
          <OneTimeLinkRetryPanel
            sentence="verifyEmail.unavailable"
            traceId={controller.traceId}
            retrying={controller.retrying}
            onRetry={controller.retry}
          />
        ) : null}
      </AuthCard>
    </AuthLayout>
  );
}

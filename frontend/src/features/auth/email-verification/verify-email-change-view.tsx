import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { PROFILE_HREF } from "@/lib/route-paths";

import { AuthCard } from "../auth-card";
import { AuthLayout } from "../auth-layout";
import { OneTimeLinkRetryPanel } from "../one-time-link-retry-panel";
import { OneTimeLinkUnusablePanel } from "../one-time-link-unusable-panel";
import { LOGIN_PATH } from "../paths";
import { useSessionState } from "../session-query";
import {
  useVerifyEmailChangeController,
  type VerifyEmailChangeOutcome,
} from "./use-verify-email-change-controller";
import { VerifyPendingPanel } from "./verify-pending-panel";

/** The subtitle key per result; checking and leaving show none (ui-design §畫面狀態). */
const SUBTITLE = {
  pending: null,
  success: null,
  unusable: "verifyEmail.subtitleError",
  unavailable: "verifyEmail.subtitlePending",
} as const satisfies Record<VerifyEmailChangeOutcome, string | null>;

/**
 * The Email-change link's landing page content (email-change ui-design §元件樹
 * › 落地頁, §版面與控制項對照 區塊六; spec 01-04 §換 Email 第 8、9 條, Q24, Q44).
 * The card keeps the title 「變更電子郵件」 throughout; its content is the
 * skeleton while the link is checked (and while the page leaves for sign-in
 * after a success), the "link cannot be used" panel, or the retry banner. The
 * panel's button follows whether this browser is signed in: 「回個人設定」 to
 * the profile page, or 「前往登入」 to the sign-in page, both as ordinary
 * navigations. A result is announced by its panel's role and takes no focus.
 */
export function VerifyEmailChangeView() {
  const { t } = useTranslation("auth");
  const controller = useVerifyEmailChangeController();
  const session = useSessionState();

  const documentTitle = t("documentTitle", {
    ns: "common",
    page: t("verifyEmailChange.pageName"),
  });
  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  // The panel's button depends on the session; until it has answered, the skeleton stays.
  const signedIn = session.data === undefined ? null : session.data.kind === "signedIn";
  const unusable = controller.outcome === "unusable" && signedIn !== null;
  const unavailable = controller.outcome === "unavailable";
  const subtitleKey = unusable || unavailable ? SUBTITLE[controller.outcome] : null;

  return (
    <AuthLayout>
      <AuthCard
        label={t("verifyEmailChange.region")}
        title={t("verifyEmailChange.title")}
        subtitle={subtitleKey === null ? undefined : t(subtitleKey)}
      >
        {unusable || unavailable ? null : <VerifyPendingPanel />}
        {unusable ? (
          <OneTimeLinkUnusablePanel
            actionLabel={
              signedIn ? t("verifyEmailChange.backToProfile") : t("verifyEmailChange.goToSignIn")
            }
            actionTo={signedIn ? PROFILE_HREF : LOGIN_PATH}
          />
        ) : null}
        {unavailable ? (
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

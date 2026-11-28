import { RefreshCw } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { FormErrorBanner } from "./form-error-banner";

/** Props of {@link VerifyRetryPanel}. */
export interface VerifyRetryPanelProps {
  /** A retry is in flight: 「重試」 is natively disabled and shows a spinner. */
  retrying: boolean;
  /** Sends the same token again. */
  onRetry: () => void;
}

/**
 * The landing page's "no response" state (self-register ui-design §元件樹 ›
 * 驗證連結落地頁 `VerifyRetryPanel`, §畫面狀態「沒有回應（重試）」「重試中」;
 * clarification Q11; the maintainer-approved artifact): the error banner with
 * the shared sentence and 「重試」 as its small secondary action, led by
 * RefreshCw. Pressing it moves focus to the banner first, because the button
 * it was on becomes disabled; the focus stays there if there is still no
 * response.
 */
export function VerifyRetryPanel({ retrying, onRetry }: VerifyRetryPanelProps) {
  const { t } = useTranslation("auth");
  const bannerRef = useRef<HTMLDivElement>(null);

  const retry = () => {
    bannerRef.current?.focus();
    onRetry();
  };

  return (
    <FormErrorBanner
      ref={bannerRef}
      sentence="verifyEmail.unavailable"
      action={{ label: t("verifyEmail.retry"), icon: RefreshCw, busy: retrying, onClick: retry }}
    />
  );
}

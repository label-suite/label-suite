import { RefreshCw } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { FormErrorBanner, type FormErrorSentence } from "./form-error-banner";

/** Props of {@link OneTimeLinkRetryPanel}. */
export interface OneTimeLinkRetryPanelProps {
  /** The banner's sentence, chosen by the page (a key, never the backend's message). */
  sentence: FormErrorSentence;
  /** The failed request's trace id, passed to the banner as is; omitted or null draws nothing. */
  traceId?: string | null;
  /** A retry is in flight: 「重試」 is natively disabled and shows a spinner. */
  retrying: boolean;
  /** Sends the same link value again. */
  onRetry: () => void;
}

/**
 * A one-time link page's "no response" state (self-register clarification
 * Q11; reset-password design D13, ui-design UQ-3): the error banner with the
 * page's sentence, the failed request's trace id line when there is one,
 * and 「重試」 as its small secondary action, led by
 * RefreshCw. Pressing it moves focus to the banner first, because the button
 * it was on becomes disabled; the focus stays there if there is still no
 * response. The verification-link landing page and the set-password page
 * share it.
 */
export function OneTimeLinkRetryPanel({
  sentence,
  traceId = null,
  retrying,
  onRetry,
}: OneTimeLinkRetryPanelProps) {
  const { t } = useTranslation("auth");
  const bannerRef = useRef<HTMLDivElement>(null);

  const retry = () => {
    bannerRef.current?.focus();
    onRetry();
  };

  return (
    <FormErrorBanner
      ref={bannerRef}
      sentence={sentence}
      traceId={traceId}
      action={{ label: t("verifyEmail.retry"), icon: RefreshCw, busy: retrying, onClick: retry }}
    />
  );
}

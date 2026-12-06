import { CircleAlert, LoaderCircle, type LucideIcon } from "lucide-react";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import { TraceIdLine } from "@/components/trace-id-line";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import type { LoginNotice } from "./notice";

/**
 * The `auth` keys the banner may show. Typing the sentence as a key, not as a
 * string, keeps the backend's `message` out of it (self-register clarification D16).
 */
export type FormErrorSentence =
  | `login.error.${LoginNotice}`
  | "register.error.unavailable"
  | "verifyEmail.unavailable"
  | "forgotPassword.error.unavailable"
  | "resetPassword.error.unavailable";

/** The one secondary action a banner may carry (the one-time link pages' 「重試」, design D12). */
export interface FormErrorBannerAction {
  /** The visible text, already translated. */
  label: string;
  /** The decorative leading icon; replaced by a spinner while `busy`. */
  icon: LucideIcon;
  /** The action is running: the button is natively disabled and named 「載入中」. */
  busy: boolean;
  /** Runs the action. */
  onClick: () => void;
}

/** Props of {@link FormErrorBanner}. */
export interface FormErrorBannerProps {
  /** The sentence to show; nothing is rendered without one. */
  sentence: FormErrorSentence | null;
  /**
   * The failed request's trace id, drawn as a line under the sentence and
   * above the action (error-trace-id design D4); omitted or null draws nothing.
   */
  traceId?: string | null;
  /** One secondary action inside the banner, below the sentence and the trace id line. */
  action?: FormErrorBannerAction;
  /** The prototype's data-testid, where the page's prototype gives one. */
  testId?: string;
  /** Lets the page move focus to the banner; given a ref, it stays out of the tab order. */
  ref?: Ref<HTMLDivElement>;
}

/**
 * The account pages' error banner (design/system Alert Banner, error): an
 * icon and one sentence from the `auth` namespace, announced when it appears,
 * the failed request's trace id line when there is one, and at most one
 * secondary action. Never shows the backend's message, the typed Email or any
 * account detail.
 */
export function FormErrorBanner({
  sentence,
  traceId = null,
  action,
  testId,
  ref,
}: FormErrorBannerProps) {
  const { t } = useTranslation("auth");
  if (sentence === null) {
    return null;
  }
  return (
    <Alert
      ref={ref}
      tabIndex={ref === undefined ? undefined : -1}
      variant="error"
      aria-live="assertive"
      data-testid={testId}
      className="rounded-(--radius-md) outline-none focus-visible:ring-[3px] focus-visible:ring-error/50"
    >
      <CircleAlert aria-hidden="true" />
      <AlertDescription>
        {t(sentence)}
        {traceId === null ? null : <TraceIdLine traceId={traceId} />}
        {action === undefined ? null : <BannerAction action={action} />}
      </AlertDescription>
    </Alert>
  );
}

/** Props of {@link BannerAction}. */
interface BannerActionProps {
  /** The action to draw. */
  action: FormErrorBannerAction;
}

/**
 * The banner's small secondary button: white with the error colours, not the
 * call-to-action look (self-register ui-design §元件與 design token).
 */
function BannerAction({ action }: BannerActionProps) {
  const { t } = useTranslation("auth");
  const Icon = action.busy ? LoaderCircle : action.icon;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={action.busy}
      aria-label={action.busy ? t("loading") : undefined}
      onClick={action.onClick}
      className="mt-(--space-xs) rounded-(--radius-md) border-error-border bg-card text-error hover:border-error hover:bg-error-bg hover:text-error focus-visible:ring-error/50"
    >
      <Icon
        aria-hidden="true"
        className={action.busy ? "animate-spin motion-reduce:animate-none" : undefined}
      />
      {action.label}
    </Button>
  );
}

import { Mail } from "lucide-react";
import { useEffect, useRef } from "react";
import { Trans } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";

/** Props of {@link RegisterSentNotice}. */
export interface RegisterSentNoticeProps {
  /** The Email the accepted form was sent with, shown as text. */
  email: string;
}

/**
 * "Verification email sent" (design/system Alert Banner, success; spec 01-02
 * §驗證信已寄出). The same words whether or not the Email already has an
 * account. It takes focus when it appears, because the submit button it
 * replaces is gone (ui-design §無障礙與鍵盤); it stays out of the tab order.
 * The Email is escaped before Trans parses the sentence, so markup in it is
 * shown as text, never as elements.
 */
export function RegisterSentNotice({ email }: RegisterSentNoticeProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    <Alert
      ref={ref}
      tabIndex={-1}
      role="status"
      variant="success"
      aria-live="polite"
      data-testid="success-banner"
      className="rounded-(--radius-md) outline-none focus-visible:ring-[3px] focus-visible:ring-success/50"
    >
      <Mail aria-hidden="true" />
      <AlertDescription className="wrap-anywhere">
        <p>
          <Trans
            ns="auth"
            i18nKey="register.sent.body"
            values={{ email }}
            components={{ strong: <strong /> }}
            tOptions={{ interpolation: { escapeValue: true } }}
          />
        </p>
        <p>
          <Trans ns="auth" i18nKey="register.sent.spam" />
        </p>
      </AlertDescription>
    </Alert>
  );
}

import { Mail } from "lucide-react";
import { useId, useRef, type SubmitEvent } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { BackToLoginLink } from "./back-to-login-link";
import { FieldError } from "@/components/field-error";
import type { ForgotPasswordController } from "./use-forgot-password-controller";

/** Props of {@link ForgotPasswordForm}. */
export interface ForgotPasswordFormProps {
  /** The page's state and actions. */
  controller: ForgotPasswordController;
}

/**
 * The one-field request form (spec 01-03 §申請重設密碼). The browser's own
 * validation is off and the Email's shape is not checked: on submit only an
 * empty value is refused, and the field then takes focus. While a request is
 * in flight every control is disabled and the link does nothing.
 */
export function ForgotPasswordForm({ controller }: ForgotPasswordFormProps) {
  const { t } = useTranslation("auth");
  const id = useId();
  const errorId = `${id}-error`;
  const inputRef = useRef<HTMLInputElement>(null);
  const frozen = controller.submitting;

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (controller.submit()) {
      inputRef.current?.focus();
    }
  };

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-(--space-md)">
      <div className="flex flex-col gap-(--space-sm)">
        <Label htmlFor={id}>{t("forgotPassword.email")}</Label>
        <div className="relative">
          <Mail
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={inputRef}
            id={id}
            type="email"
            autoComplete="email"
            data-testid="email-input"
            placeholder={t("forgotPassword.emailPlaceholder")}
            value={controller.email}
            disabled={frozen}
            aria-invalid={controller.missing ? true : undefined}
            aria-describedby={controller.missing ? errorId : undefined}
            onChange={(event) => {
              controller.change(event.target.value);
            }}
            className="pl-10"
          />
        </div>
        <FieldError id={errorId} testId="email-error" show={controller.missing}>
          {t("forgotPassword.error.emailRequired")}
        </FieldError>
      </div>
      <Button
        type="submit"
        variant="cta"
        data-testid="send-reset-btn"
        loading={frozen}
        disabled={frozen}
        className="mt-(--space-xs) w-full rounded-(--radius-md) text-(length:--text-body) focus-visible:ring-cta/50"
      >
        {frozen ? <span className="sr-only">{t("loading")}</span> : t("forgotPassword.submit")}
      </Button>
      <BackToLoginLink label={t("forgotPassword.backToLogin")} frozen={frozen} />
    </form>
  );
}

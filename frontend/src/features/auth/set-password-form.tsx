import { useId, useRef, type RefObject, type SubmitEvent } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

import { BackToLoginLink } from "./back-to-login-link";
import { FieldError } from "./field-error";
import { PasswordInput } from "@/components/password-input";
import { setPasswordErrorKey, type SetPasswordField } from "./set-password-rules";
import type { SetPasswordCopy } from "./set-password-variant";
import type { ResetPasswordController } from "./use-reset-password-controller";

/** Props of {@link SetPasswordForm}. */
export interface SetPasswordFormProps {
  /** The page's state and actions. */
  controller: ResetPasswordController;
  /** The submit button's key: 「更新密碼」 for a reset link, 「設定密碼」 for an invitee's. */
  submitKey: SetPasswordCopy["submit"];
}

/** Per field: the prototype's data-testid prefix, its label and its toggle's names. */
const FIELD_LOOK = {
  newPassword: {
    testId: "new-password",
    label: "resetPassword.newPassword",
    // Left out: PasswordInput's own 「顯示密碼／隱藏密碼」.
    toggle: null,
  },
  confirmPassword: {
    testId: "confirm-password",
    label: "resetPassword.confirmPassword",
    // Named apart from the first field (clarification D22).
    toggle: { show: "register.showConfirmPassword", hide: "register.hideConfirmPassword" },
  },
} as const;

/**
 * The two-field set-password form (spec 01-03 §設定新密碼). The browser's own
 * validation is off; the checks run on submit only, every field with a
 * problem shows its own sentence, then the first one takes focus. Both fields
 * lead with Lock (clarification D23) and toggle apart. While a request is in
 * flight every control is disabled and 「返回登入」 does nothing.
 */
export function SetPasswordForm({ controller, submitKey }: SetPasswordFormProps) {
  const { t } = useTranslation("auth");
  const refs: Record<SetPasswordField, RefObject<HTMLInputElement | null>> = {
    newPassword: useRef<HTMLInputElement>(null),
    confirmPassword: useRef<HTMLInputElement>(null),
  };
  const frozen = controller.submitting;

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const invalid = controller.submit();
    if (invalid !== null) {
      refs[invalid].current?.focus();
    }
  };

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-(--space-md)">
      <SecretField field="newPassword" inputRef={refs.newPassword} controller={controller} />
      <SecretField
        field="confirmPassword"
        inputRef={refs.confirmPassword}
        controller={controller}
      />
      <Button
        type="submit"
        variant="cta"
        data-testid="update-password-btn"
        loading={frozen}
        disabled={frozen}
        className="mt-(--space-xs) w-full rounded-(--radius-md) text-(length:--text-body) focus-visible:ring-cta/50"
      >
        {frozen ? <span className="sr-only">{t("loading")}</span> : t(submitKey)}
      </Button>
      <BackToLoginLink label={t("resetPassword.backToLogin")} frozen={frozen} />
    </form>
  );
}

/** Props of {@link SecretField}. */
interface SecretFieldProps {
  /** Which of the two fields this is. */
  field: SetPasswordField;
  /** The input, for focus after a refused submit. */
  inputRef: RefObject<HTMLInputElement | null>;
  /** The page's state and actions. */
  controller: ResetPasswordController;
}

/**
 * One password field: label, Lock, its own show/hide toggle, the new
 * password's always-shown rule (described together with its sentence) and
 * the field's sentence.
 */
function SecretField({ field, inputRef, controller }: SecretFieldProps) {
  const { t } = useTranslation("auth");
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const look = FIELD_LOOK[field];
  const error = controller.errors[field];
  const withHint = field === "newPassword";
  const describedBy = [withHint ? hintId : null, error === null ? null : errorId]
    .filter((part) => part !== null)
    .join(" ");

  return (
    <div className="flex flex-col gap-(--space-sm)">
      <Label htmlFor={id}>{t(look.label)}</Label>
      <PasswordInput
        ref={inputRef}
        id={id}
        autoComplete="new-password"
        data-testid={`${look.testId}-input`}
        placeholder={t("resetPassword.passwordPlaceholder")}
        value={controller.values[field]}
        disabled={controller.submitting}
        showLabel={look.toggle === null ? undefined : t(look.toggle.show)}
        hideLabel={look.toggle === null ? undefined : t(look.toggle.hide)}
        aria-invalid={error === null ? undefined : true}
        aria-describedby={describedBy === "" ? undefined : describedBy}
        onChange={(event) => {
          controller.change(field, event.target.value);
        }}
      />
      {withHint ? (
        <span id={hintId} className="text-(length:--text-label) text-muted-foreground">
          {t("register.passwordHint")}
        </span>
      ) : null}
      <FieldError id={errorId} testId={`${look.testId}-error`} show={error !== null}>
        {error === null ? "" : t(setPasswordErrorKey(error))}
      </FieldError>
    </div>
  );
}

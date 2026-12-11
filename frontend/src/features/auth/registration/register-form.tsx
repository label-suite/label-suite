import { LockKeyhole, Mail, User, type LucideIcon } from "lucide-react";
import { useId, useRef, type RefObject, type SubmitEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { FieldError } from "@/components/field-error";
import { PasswordInput } from "@/components/password-input";
import { LOGIN_PATH } from "../paths";
import type { RegisterField } from "./register-rules";
import type { RegisterController } from "./use-register-controller";

/** Props of {@link RegisterForm}. */
export interface RegisterFormProps {
  /** The page's state and actions. */
  controller: RegisterController;
}

/**
 * The prototype's data-testid prefix of a field (`name-input`,
 * `confirm-password-error`, ...): the field's name in kebab case.
 */
function testIdOf(field: RegisterField): string {
  return field.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/** The i18n keys of each hidden field's show/hide toggle names. */
const TOGGLE_LABEL_KEYS = {
  password: { show: "register.showPassword", hide: "register.hidePassword" },
  confirmPassword: { show: "register.showConfirmPassword", hide: "register.hideConfirmPassword" },
} as const;

/**
 * The four-field register form (spec 01-02 §填寫與送出). The browser's own
 * validation is off; the checks run on submit only and every field with a
 * problem shows its own sentence, then the first one takes focus. While a
 * request is in flight only the button is disabled; once the form is accepted
 * the fields are disabled and the button is gone.
 */
export function RegisterForm({ controller }: RegisterFormProps) {
  const { t } = useTranslation("auth");
  const refs: Record<RegisterField, RefObject<HTMLInputElement | null>> = {
    name: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
    password: useRef<HTMLInputElement>(null),
    confirmPassword: useRef<HTMLInputElement>(null),
  };
  const sent = controller.sentEmail !== null;

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const invalid = controller.submit();
    if (invalid !== null) {
      refs[invalid].current?.focus();
    }
  };

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-(--space-md)">
      <TextField
        field="name"
        type="text"
        icon={User}
        autoComplete="name"
        inputRef={refs.name}
        controller={controller}
      />
      <TextField
        field="email"
        type="email"
        icon={Mail}
        autoComplete="email"
        inputRef={refs.email}
        controller={controller}
      />
      <SecretField field="password" inputRef={refs.password} controller={controller} />
      <SecretField
        field="confirmPassword"
        inputRef={refs.confirmPassword}
        controller={controller}
      />
      {sent ? null : (
        <Button
          type="submit"
          variant="cta"
          data-testid="submit-btn"
          loading={controller.submitting}
          disabled={controller.submitting}
          className="mt-(--space-xs) w-full rounded-(--radius-md) text-(length:--text-body) focus-visible:ring-cta/50"
        >
          {controller.submitting ? (
            <span className="sr-only">{t("loading")}</span>
          ) : (
            t("register.submit")
          )}
        </Button>
      )}
      <p className="text-center text-(length:--text-caption) text-muted-foreground">
        <span>{t("register.loginPrompt")}</span>{" "}
        <Link
          to={LOGIN_PATH}
          data-testid="login-link"
          className="rounded-(--radius-sm) font-medium text-primary outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {t("register.login")}
        </Link>
      </p>
    </form>
  );
}

/** Props shared by the two field components. */
interface FieldProps {
  /** Which of the four fields this is. */
  field: RegisterField;
  /** The input, for focus after a refused submit. */
  inputRef: RefObject<HTMLInputElement | null>;
  /** The page's state and actions. */
  controller: RegisterController;
}

/** Props of {@link TextField}. */
interface TextFieldProps extends FieldProps {
  /** The input type. */
  type: "text" | "email";
  /** The decorative leading icon. */
  icon: LucideIcon;
  /** The autofill hint. */
  autoComplete: string;
}

/** The name or Email field: label, leading icon, input and its sentence. */
function TextField({
  field,
  type,
  icon: Icon,
  autoComplete,
  inputRef,
  controller,
}: TextFieldProps) {
  const { t } = useTranslation("auth");
  const id = useId();
  const errorId = `${id}-error`;
  const error = controller.errors[field];

  return (
    <div className="flex flex-col gap-(--space-sm)">
      <Label htmlFor={id}>{t(`register.${field}`)}</Label>
      <div className="relative">
        <Icon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          ref={inputRef}
          id={id}
          type={type}
          autoComplete={autoComplete}
          data-testid={`${testIdOf(field)}-input`}
          placeholder={t(`register.${field}Placeholder`)}
          value={controller.values[field]}
          disabled={controller.sentEmail !== null}
          aria-invalid={error === null ? undefined : true}
          aria-describedby={error === null ? undefined : errorId}
          onChange={(event) => {
            controller.change(field, event.target.value);
          }}
          className="pl-10"
        />
      </div>
      <FieldError id={errorId} testId={`${testIdOf(field)}-error`} show={error !== null}>
        {error === null ? "" : t(`register.error.${error}`)}
      </FieldError>
    </div>
  );
}

/**
 * The password or confirmation field: its own show/hide toggle with its own
 * names, the password's always-shown rule, and its sentence.
 */
function SecretField({ field, inputRef, controller }: FieldProps) {
  const { t } = useTranslation("auth");
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const error = controller.errors[field];
  const isPassword = field === "password";
  const toggleKeys = isPassword ? TOGGLE_LABEL_KEYS.password : TOGGLE_LABEL_KEYS.confirmPassword;
  const describedBy = [isPassword ? hintId : null, error === null ? null : errorId]
    .filter((part) => part !== null)
    .join(" ");

  return (
    <div className="flex flex-col gap-(--space-sm)">
      <Label htmlFor={id}>{t(`register.${field}`)}</Label>
      <PasswordInput
        ref={inputRef}
        id={id}
        autoComplete="new-password"
        data-testid={`${testIdOf(field)}-input`}
        placeholder={t(`register.${field}Placeholder`)}
        value={controller.values[field]}
        disabled={controller.sentEmail !== null}
        showLabel={t(toggleKeys.show)}
        hideLabel={t(toggleKeys.hide)}
        icon={isPassword ? undefined : LockKeyhole}
        aria-invalid={error === null ? undefined : true}
        aria-describedby={describedBy === "" ? undefined : describedBy}
        onChange={(event) => {
          controller.change(field, event.target.value);
        }}
      />
      {isPassword ? (
        <span id={hintId} className="text-(length:--text-label) text-muted-foreground">
          {t("register.passwordHint")}
        </span>
      ) : null}
      <FieldError id={errorId} testId={`${testIdOf(field)}-error`} show={error !== null}>
        {error === null ? "" : t(`register.error.${error}`)}
      </FieldError>
    </div>
  );
}

import { useId } from "react";
import { useTranslation } from "react-i18next";

import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { FieldMessage } from "../field-message";
import { SubmitButton } from "../submit-button";
import type { EmailChangeForm as EmailChangeFormState } from "./use-email-change-form";

/** Props of {@link EmailChangeForm}. */
export interface EmailChangeFormProps {
  /** Whether the account has a local password: the current-password field is asked. */
  hasPassword: boolean;
  /** The input state's values, sentences and actions. */
  form: EmailChangeFormState;
  /** 「返回個人設定」 in the button row. */
  onBack: () => void;
}

/**
 * The 「變更電子郵件」 form (spec account-email-change; ui-design.md §版面與控制項
 * 對照 區塊四; approved artifact B): 「新電子郵件」, then, with a local password,
 * 「現有密碼」 with its hint under it, then the row 「返回個人設定」 and
 * 「下一步」. 下一步 waits for a valid Email and, with a local password, a typed
 * one. While sending, the fields and 下一步 are natively disabled. Each
 * sentence sits under its field; a block-level one under the fields.
 */
export function EmailChangeForm({ hasPassword, form, onBack }: EmailChangeFormProps) {
  const { t } = useTranslation("profile");
  const ids = { email: useId(), password: useId(), hint: useId(), block: useId() };
  const emailError = form.newEmailError === undefined ? undefined : t(form.newEmailError);
  const passwordError = form.passwordError === undefined ? undefined : t(form.passwordError);
  const passwordLabel = t("emailChange.currentPassword");
  const passwordDescribed = [ids.hint, passwordError === undefined ? "" : `${ids.password}-error`]
    .filter(Boolean)
    .join(" ");

  return (
    <form noValidate onSubmit={form.submit} className="flex flex-col gap-(--space-md)">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.email}>{t("emailChange.newEmail")}</Label>
        <Input
          ref={form.newEmailRef}
          id={ids.email}
          type="email"
          autoComplete="email"
          placeholder={t("emailChange.newEmailPlaceholder")}
          value={form.values.newEmail}
          disabled={form.submitting}
          aria-invalid={emailError === undefined ? undefined : true}
          aria-describedby={emailError === undefined ? undefined : `${ids.email}-error`}
          onChange={(event) => {
            form.change("newEmail", event.target.value);
          }}
        />
        <FieldMessage id={`${ids.email}-error`} message={emailError} />
      </div>
      {hasPassword ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.password}>{passwordLabel}</Label>
          <PasswordInput
            ref={form.passwordRef}
            id={ids.password}
            autoComplete="current-password"
            value={form.values.currentPassword}
            disabled={form.submitting}
            showLabel={t("password.toggleLabel", {
              action: t("password.show"),
              field: passwordLabel,
            })}
            hideLabel={t("password.toggleLabel", {
              action: t("password.hide"),
              field: passwordLabel,
            })}
            aria-invalid={passwordError === undefined ? undefined : true}
            aria-describedby={passwordDescribed}
            onChange={(event) => {
              form.change("currentPassword", event.target.value);
            }}
          />
          <p id={ids.hint} className="text-(length:--text-label) text-muted-foreground">
            {t("emailChange.currentPasswordHint")}
          </p>
          <FieldMessage id={`${ids.password}-error`} message={passwordError} />
        </div>
      ) : null}
      <FieldMessage
        id={ids.block}
        message={form.blockError === undefined ? undefined : t(form.blockError)}
        traceId={form.blockTraceId}
      />
      <div className="flex flex-col gap-(--space-sm) md:flex-row">
        <Button
          type="button"
          variant="outline"
          onClick={onBack}
          className="w-full font-semibold md:w-auto"
        >
          {t("emailChange.back")}
        </Button>
        <SubmitButton submitting={form.submitting} disabled={!form.canSubmit}>
          {t("emailChange.next")}
        </SubmitButton>
      </div>
    </form>
  );
}

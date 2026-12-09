import { Info } from "lucide-react";
import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";

import { PasswordInput } from "@/components/password-input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";

import { FieldMessage } from "./field-message";
import type { Notify } from "./notice";
import { ProfileSectionCard } from "./profile-section-card";
import { SubmitButton } from "./submit-button";
import { usePasswordForm, type PasswordValues } from "./use-password-form";

/** Props of {@link PasswordSection}. */
export interface PasswordSectionProps {
  /** Whether the account has a local password: three fields, or two and the info banner. */
  hasPassword: boolean;
  /** Shows a toast in the shell. */
  notify: Notify;
  /** The editing cell is closed: only the section title stays (ui-design §畫面狀態 鎖住的樣子). */
  locked?: boolean;
}

/** Props of {@link PasswordField}. */
interface PasswordFieldProps {
  /** Which value the field holds. */
  field: keyof PasswordValues;
  /** The visible label, also the toggle's field name. */
  label: string;
  /** The value as typed. */
  value: string;
  /** The sentence under the field, if any. */
  error: string | undefined;
  /** An always-shown hint under the field. */
  hint?: string;
  /** The browser's autofill hint. */
  autoComplete: "current-password" | "new-password";
  /** The section is sending. */
  disabled: boolean;
  /** Takes a new value. */
  onChange: (field: keyof PasswordValues, value: string) => void;
  /** The input element, for focus. */
  inputRef?: Ref<HTMLInputElement>;
}

/** One password field with its label, toggle, hint and sentence. */
function PasswordField({
  field,
  label,
  value,
  error,
  hint,
  autoComplete,
  disabled,
  onChange,
  inputRef,
}: PasswordFieldProps) {
  const { t } = useTranslation("profile");
  const id = useId();
  const described = [
    hint === undefined ? "" : `${id}-hint`,
    error === undefined ? "" : `${id}-error`,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <PasswordInput
        ref={inputRef}
        id={id}
        autoComplete={autoComplete}
        value={value}
        disabled={disabled}
        showLabel={t("password.toggleLabel", { action: t("password.show"), field: label })}
        hideLabel={t("password.toggleLabel", { action: t("password.hide"), field: label })}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={described === "" ? undefined : described}
        onChange={(event) => {
          onChange(field, event.target.value);
        }}
      />
      {hint === undefined ? null : (
        <p id={`${id}-hint`} className="text-(length:--text-label) text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldMessage id={`${id}-error`} message={error} />
    </div>
  );
}

/**
 * The password section (ui-design.md §元件樹 PasswordSection): with a local
 * password, the current, new and confirmation fields and 「修改密碼」; without
 * one, the info banner, the two new-password fields and 「設定密碼」. Every
 * field is masked by default and toggles on its own.
 */
export function PasswordSection({ hasPassword, notify, locked = false }: PasswordSectionProps) {
  const { t } = useTranslation("profile");
  if (locked) return <ProfileSectionCard id="password-section" title={t("password.title")} />;
  return <EditablePasswordSection hasPassword={hasPassword} notify={notify} />;
}

/** The editable password section: the form and its draft. */
function EditablePasswordSection({ hasPassword, notify }: PasswordSectionProps) {
  const { t } = useTranslation("profile");
  const form = usePasswordForm(hasPassword, notify);
  const alertId = useId();
  const say = (key: string | undefined) => (key === undefined ? undefined : t(key));

  return (
    <ProfileSectionCard
      id="password-section"
      title={t("password.title")}
      description={t("password.desc")}
    >
      <form noValidate onSubmit={form.submit} className="flex flex-col gap-(--space-md)">
        {hasPassword ? null : (
          <Alert variant="info" role="note">
            <Info aria-hidden="true" />
            <AlertDescription>{t("password.ssoBanner")}</AlertDescription>
          </Alert>
        )}
        {hasPassword ? (
          <PasswordField
            field="current"
            label={t("password.current")}
            value={form.values.current}
            error={say(form.currentError)}
            autoComplete="current-password"
            disabled={form.submitting}
            onChange={form.change}
          />
        ) : null}
        <PasswordField
          field="next"
          label={t("password.new")}
          value={form.values.next}
          error={say(form.errors.next)}
          hint={t("password.newHint")}
          autoComplete="new-password"
          disabled={form.submitting}
          onChange={form.change}
          inputRef={form.nextRef}
        />
        <PasswordField
          field="confirm"
          label={t("password.confirm")}
          value={form.values.confirm}
          error={say(form.errors.confirm)}
          autoComplete="new-password"
          disabled={form.submitting}
          onChange={form.change}
          inputRef={form.confirmRef}
        />
        <FieldMessage id={alertId} message={say(form.sectionError)} traceId={form.sectionTraceId} />
        <div className="flex flex-col md:flex-row md:justify-end">
          <SubmitButton
            submitting={form.submitting}
            disabled={hasPassword && form.values.current === ""}
          >
            {hasPassword ? t("password.change") : t("password.set")}
          </SubmitButton>
        </div>
      </form>
    </ProfileSectionCard>
  );
}

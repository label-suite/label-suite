import { useId } from "react";
import { useTranslation } from "react-i18next";

import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

import { FieldMessage } from "../field-message";
import { SubmitButton } from "../submit-button";
import type { GoogleLink, GoogleLinkPurpose } from "./use-google-link";

/** Props of {@link GoogleLinkConfirmation}. */
export interface GoogleLinkConfirmationProps {
  /** The link's state and actions. */
  link: GoogleLink;
  /** Linking a first Google account or changing the linked one; only the hint differs. */
  purpose: GoogleLinkPurpose;
}

/**
 * The current-password check before linking (ui-design.md §元件樹
 * GoogleLinkConfirmation; spec 01-04 Q37): the same password field as the
 * password section, its hint, 「確認並前往 Google」 (disabled while the field
 * is empty) and 「取消」. While the start is sent, all three are natively
 * disabled. A wrong password or the pause shows under the field. A change
 * uses the same field and buttons with its own hint (spec 01-04 §連結 Google
 * 帳號 第 11 條).
 */
export function GoogleLinkConfirmation({ link, purpose }: GoogleLinkConfirmationProps) {
  const { t } = useTranslation("profile");
  const id = useId();
  const submitting = link.step === "submitting";
  const label = t("google.currentPassword");
  const error = link.passwordError === undefined ? undefined : t(link.passwordError);
  const described = [`${id}-hint`, error === undefined ? "" : `${id}-error`]
    .filter(Boolean)
    .join(" ");

  return (
    <form
      noValidate
      className="flex flex-col gap-(--space-md)"
      onSubmit={(event) => {
        event.preventDefault();
        link.confirm();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>{label}</Label>
        <PasswordInput
          id={id}
          autoComplete="current-password"
          value={link.password}
          disabled={submitting}
          showLabel={t("password.toggleLabel", { action: t("password.show"), field: label })}
          hideLabel={t("password.toggleLabel", { action: t("password.hide"), field: label })}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={described}
          onChange={(event) => {
            link.changePassword(event.target.value);
          }}
        />
        <p id={`${id}-hint`} className="text-(length:--text-label) text-muted-foreground">
          {purpose === "change" ? t("google.changeConfirmHint") : t("google.confirmHint")}
        </p>
        <FieldMessage id={`${id}-error`} message={error} />
      </div>
      <div className="flex flex-col gap-(--space-sm) md:flex-row">
        <SubmitButton submitting={submitting} disabled={link.password === ""}>
          {t("google.confirm")}
        </SubmitButton>
        <Button
          type="button"
          variant="outline"
          disabled={submitting}
          onClick={link.cancel}
          className="w-full md:w-auto"
        >
          {t("google.cancel")}
        </Button>
      </div>
    </form>
  );
}

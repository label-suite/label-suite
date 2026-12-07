import { useId, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { ManagedUserDataRole } from "@/api/generated/label-suite.schemas";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/list-toolbar";

import { readRole, type UserFormValues } from "./user-form-rules";

const ROLE_VALUES: readonly ManagedUserDataRole[] = Object.values(ManagedUserDataRole);

/** Props of {@link UserFormFields}. */
export interface UserFormFieldsProps {
  /** Adding a new account: placeholders, hints and the 「請選擇系統角色」 option. */
  adding: boolean;
  /** The values as typed. */
  values: UserFormValues;
  /** Replaces the values. */
  onChange: (values: UserFormValues) => void;
  /** The name field, focused when the dialog opens. */
  nameRef: RefObject<HTMLInputElement | null>;
}

/**
 * The three fields of the user form (spec 06-01 §資料欄位; ui-design §元件樹
 * UserFormDialog): name, Email and system role, each with its label and a
 * required star hidden from assistive technology; required is `aria-required`.
 * Adding shows the two hints and starts the role on 「請選擇系統角色」 (E-7);
 * editing has neither. No field has a `maxlength`.
 */
export function UserFormFields({ adding, values, onChange, nameRef }: UserFormFieldsProps) {
  const { t } = useTranslation("admin");
  const ids = useId();
  const hint = (key: string) => (adding ? t(key) : undefined);

  return (
    <>
      <FormField id={`${ids}-name`} label={t("form.name")}>
        <Input
          ref={nameRef}
          id={`${ids}-name`}
          autoComplete="name"
          aria-required="true"
          placeholder={hint("form.namePlaceholder")}
          value={values.name}
          onChange={(event) => {
            onChange({ ...values, name: event.target.value });
          }}
        />
      </FormField>
      <FormField id={`${ids}-email`} label={t("form.email")} hint={hint("form.emailHint")}>
        <Input
          id={`${ids}-email`}
          type="email"
          autoComplete="email"
          aria-required="true"
          placeholder={hint("form.emailPlaceholder")}
          aria-describedby={adding ? `${ids}-email-hint` : undefined}
          value={values.email}
          onChange={(event) => {
            onChange({ ...values, email: event.target.value });
          }}
        />
      </FormField>
      <FormField id={`${ids}-role`} label={t("form.role")} hint={hint("form.roleHint")}>
        <NativeSelect
          id={`${ids}-role`}
          aria-required="true"
          wrapperClassName="flex w-full"
          aria-describedby={adding ? `${ids}-role-hint` : undefined}
          value={values.role}
          onChange={(event) => {
            onChange({ ...values, role: readRole(event.target.value) });
          }}
        >
          {adding ? <option value="">{t("form.rolePlaceholder")}</option> : null}
          {ROLE_VALUES.map((value) => (
            <option key={value} value={value}>
              {t(`roles.${value}`)}
            </option>
          ))}
        </NativeSelect>
      </FormField>
    </>
  );
}

/** Props of {@link FormField}. */
interface FormFieldProps {
  /** The control's id, which the label points at; the hint's id adds `-hint`. */
  id: string;
  /** The visible label; a required star follows it. */
  label: string;
  /** A line under the control, tied to it by aria-describedby. */
  hint?: string;
  /** The control. */
  children: ReactNode;
}

/** One labelled field with its required star and optional hint. */
function FormField({ id, label, hint, children }: FormFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="gap-0.5 text-(length:--text-meta) font-semibold">
        {label}
        <span aria-hidden="true" className="text-error">
          *
        </span>
      </Label>
      {children}
      {hint === undefined ? null : (
        <p id={`${id}-hint`} className="text-(length:--text-label) text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Props of {@link ReadOnlyList}. */
export interface ReadOnlyListProps {
  /** The {@link ReadOnlyField} rows, in the order they show. */
  children: ReactNode;
}

/** The description list that holds the locked values of one section. */
export function ReadOnlyList({ children }: ReadOnlyListProps) {
  return <dl className="flex flex-col gap-(--space-md)">{children}</dl>;
}

/** Props of {@link ReadOnlyField}. */
export interface ReadOnlyFieldProps {
  /** The label, which also names the value for assistive technology. */
  label: string;
  /** The value as stored; empty shows a dash, the mark of a field that was never filled in. */
  value: string;
}

/**
 * One value of a locked section (profile-permission-narrowing ui-design §元件樹
 * ReadOnlyField): the label and its value as plain text in a description list.
 * It is not an input, even a disabled one, and takes no focus. An empty value
 * reads 「—」 (spec 03-03 Q3: a dash is a field with no value).
 */
export function ReadOnlyField({ label, value }: ReadOnlyFieldProps) {
  const { t } = useTranslation("profile");
  const labelId = useId();

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt id={labelId} className="text-(length:--text-label) font-medium text-muted-foreground">
        {label}
      </dt>
      <dd
        aria-labelledby={labelId}
        className="text-(length:--text-body) wrap-anywhere text-foreground"
      >
        {value === "" ? t("locked.empty") : value}
      </dd>
    </div>
  );
}

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type {
  TaskCreationOptionsData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";
import { formatLocalDateTime } from "@/lib/date";

/** Props of {@link SettingsRow}. */
export interface SettingsRowProps {
  /** The row's label. */
  label: ReactNode;
  /** True draws the red required star with 「必填」 for screen readers. */
  required?: boolean;
  /** The value. */
  children: ReactNode;
}

/**
 * One row of a section's definition list (prototype `.kv-dl`; ui-design W16):
 * the label in a fixed column on the left, the value on the right, wrapping
 * in its own column, a muted line below.
 */
export function SettingsRow({ label, required = false, children }: SettingsRowProps) {
  const { t } = useTranslation("taskDetail");
  return (
    <div
      data-testid="settings-row"
      className="grid grid-cols-[minmax(0,160px)_minmax(0,1fr)] border-b border-muted pb-(--space-sm)"
    >
      <dt
        data-testid="settings-row-label"
        className="pr-(--space-md) text-(length:--text-label) font-semibold tracking-wide text-muted-foreground uppercase"
      >
        {label}
        {required ? (
          <>
            <span aria-hidden="true" className="ml-0.5 text-error">
              *
            </span>
            <span className="sr-only">{t("settings.required")}</span>
          </>
        ) : null}
      </dt>
      <dd
        data-testid="settings-row-value"
        className="min-w-0 text-(length:--text-caption) [overflow-wrap:anywhere] text-foreground"
      >
        {children}
      </dd>
    </div>
  );
}

/** Props of {@link SettingsRows}. */
export interface SettingsRowsProps {
  /** The rows. */
  children: ReactNode;
}

/** A section's definition list. */
export function SettingsRows({ children }: SettingsRowsProps) {
  return <dl className="flex flex-col gap-(--space-sm)">{children}</dl>;
}

/** The names of `keys` in the options, in order; an unknown key shows as itself. */
function namesOf(keys: readonly string[], names: ReadonlyMap<string, string>): string[] {
  return keys.map((key) => names.get(key) ?? key);
}

/** The three choices' names, from the settings options only (Hard Rule 5). */
function choiceNames(
  detail: Pick<TaskSettingsDetailData, "categories" | "inputType" | "outputTypes">,
  options: TaskCreationOptionsData,
): { categories: string[]; inputType: string | null; outputTypes: string[] } {
  const categories = new Map(options.categories.map((category) => [category.key, category.name]));
  const outputs = new Map(
    options.categories.flatMap((category) =>
      category.outputTypes.map((type) => [type.key, type.name] as const),
    ),
  );
  const input = options.inputTypes.find((type) => type.key === detail.inputType);
  return {
    categories: namesOf(detail.categories, categories),
    inputType: detail.inputType === "" ? null : (input?.name ?? detail.inputType),
    outputTypes: namesOf(detail.outputTypes, outputs),
  };
}

/** Props of {@link BasicInfoView}. */
export interface BasicInfoViewProps {
  /** The stored settings. */
  detail: TaskSettingsDetailData;
  /** The settings options, for the choices' names. */
  options: TaskCreationOptionsData;
}

/**
 * The basics in view (ui-design §元件樹 BasicInfoView; spec 03-03 §基本資料
 * 第 1–3 條; W9, W10): six rows in a fixed order, the first three with the red
 * required star. The task type writes the three choices by their option
 * names; the dataset writes only its total, with a thousands comma and no
 * file name, or 「—」 for a draft without one (S93); a deleted creator is named by the short code; times are local `YYYY-MM-DD HH:mm`.
 */
export function BasicInfoView({ detail, options }: BasicInfoViewProps) {
  const { t, i18n } = useTranslation("taskDetail");
  const empty = t("settings.empty");
  const names = choiceNames(detail, options);
  const join = (list: readonly string[]) =>
    list.length === 0 ? empty : list.join(t("settings.basic.nameSeparator"));
  const creator =
    detail.createdBy.name ??
    t("settings.basic.deletedUser", { code: detail.createdBy.deletedCode ?? "" });
  const { totalItemCount: total } = detail;
  const dataset =
    total === null
      ? empty
      : t("settings.basic.datasetTotal", {
          n: new Intl.NumberFormat(i18n.language).format(total),
        });

  return (
    <SettingsRows>
      <SettingsRow label={t("settings.basic.rows.name")} required>
        {detail.name}
      </SettingsRow>
      <SettingsRow label={t("settings.basic.rows.taskType")} required>
        {t("settings.basic.taskType", {
          categories: join(names.categories),
          inputType: names.inputType ?? empty,
          outputTypes: join(names.outputTypes),
        })}
      </SettingsRow>
      <SettingsRow label={t("settings.basic.rows.dataset")} required>
        {dataset}
      </SettingsRow>
      <SettingsRow label={t("settings.basic.rows.createdBy")}>{creator}</SettingsRow>
      <SettingsRow label={t("settings.basic.rows.createdAt")}>
        {formatLocalDateTime(detail.createdAt)}
      </SettingsRow>
      <SettingsRow label={t("settings.basic.rows.updatedAt")}>
        {formatLocalDateTime(detail.updatedAt)}
      </SettingsRow>
    </SettingsRows>
  );
}

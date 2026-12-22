import { useId } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";
import { Input } from "@/components/ui/input";

import { formatThreshold, type AgreementRow } from "./agreement-rows";
import { SamplingFieldLabel } from "./sampling-field-label";
import { thresholdFieldId } from "./sampling-form";
import { SamplingResetTag } from "./sampling-view";

/** Props of {@link ThresholdField}. */
interface ThresholdFieldProps {
  /** The output type the threshold is for. */
  row: AgreementRow;
  /** Its default threshold, shown while the field is empty. */
  defaultThreshold: number;
  /** The threshold as typed. */
  value: string;
  /** True when it is not a number from 0 to 1. */
  wrong: boolean;
  /** While the save is out. */
  saving: boolean;
  /** Called with the threshold as typed. */
  onChange: (text: string) => void;
}

/** 「目標門檻」 of one output type: its label, the field, its message and the reset tag. */
function ThresholdField({
  row,
  defaultThreshold,
  value,
  wrong,
  saving,
  onChange,
}: ThresholdFieldProps) {
  const { t } = useTranslation("taskDetail");
  const id = thresholdFieldId(row.outputType);
  const errorId = `${id}-error`;
  return (
    <div className="flex min-w-0 flex-col gap-(--space-sm)">
      <SamplingFieldLabel htmlFor={id}>{t("settings.sampling.thresholdLabel")}</SamplingFieldLabel>
      <Input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        value={value}
        placeholder={formatThreshold(defaultThreshold)}
        readOnly={saving}
        aria-label={t("settings.sampling.thresholdName", { type: row.typeName })}
        aria-invalid={wrong ? true : undefined}
        aria-describedby={wrong ? errorId : undefined}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <FieldError id={errorId} testId="threshold-error" show={wrong}>
        {t("settings.sampling.thresholdError", { type: row.typeName })}
      </FieldError>
      {row.wasReset ? (
        <span>
          <SamplingResetTag shown />
        </span>
      ) : null}
    </div>
  );
}

/** Props of {@link AgreementGroup}. */
interface AgreementGroupProps extends Omit<ThresholdFieldProps, "defaultThreshold"> {
  /** The output type's default threshold, or null when it takes no target. */
  defaultThreshold: number | null;
}

/** One output type: its title, its read-only metric and, with a default, its field. */
function AgreementGroup({ row, defaultThreshold, ...field }: AgreementGroupProps) {
  const { t } = useTranslation("taskDetail");
  const titleId = useId();
  return (
    <div role="group" aria-labelledby={titleId} className="flex min-w-0 flex-col gap-(--space-xs)">
      <div className="flex flex-col gap-(--space-md)">
        <SamplingFieldLabel asChild>
          <p id={titleId} data-testid="iaa-metric-title">
            {t("settings.sampling.metricTitle", { type: row.typeName })}
          </p>
        </SamplingFieldLabel>
        <p
          data-testid="iaa-metric-name"
          className="text-(length:--text-meta) [overflow-wrap:anywhere] text-muted-foreground"
        >
          {row.metricName ?? t("settings.sampling.noMetric")}
        </p>
      </div>
      {defaultThreshold === null ? null : (
        <ThresholdField row={row} defaultThreshold={defaultThreshold} {...field} />
      )}
    </div>
  );
}

/** Props of {@link AgreementThresholdFields}. */
export interface AgreementThresholdFieldsProps {
  /** The task's output types, in order. */
  rows: readonly AgreementRow[];
  /** Each output type's target threshold as typed. */
  values: Readonly<Record<string, string>>;
  /** The output types whose threshold is wrong. */
  errors: readonly string[];
  /** While the save is out. */
  saving: boolean;
  /** Called with an output type and its threshold as typed. */
  onChange: (outputType: string, text: string) => void;
}

/**
 * The metrics and target thresholds of the sampling editor (ui-design §元件樹
 * AgreementThresholdFields; spec task-settings 「只有登錄過預設門檻的輸出類型能填
 * 目標門檻」): one group per output type, two in a row from 768px. The metric
 * is text, never a control. Only an output type with a registered default gets
 * a field; what is typed stays as it is until 「儲存」 checks it.
 */
export function AgreementThresholdFields({
  rows,
  values,
  errors,
  saving,
  onChange,
}: AgreementThresholdFieldsProps) {
  return (
    <div className="grid grid-cols-1 items-start gap-(--space-sm) md:grid-cols-2">
      {rows.map((row) => (
        <AgreementGroup
          key={row.outputType}
          row={row}
          defaultThreshold={row.defaultThreshold}
          value={values[row.outputType] ?? ""}
          wrong={errors.includes(row.outputType)}
          saving={saving}
          onChange={(text) => {
            onChange(row.outputType, text);
          }}
        />
      ))}
    </div>
  );
}

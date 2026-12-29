import { useState } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { ToggleRow } from "../../../task-new/toggle-row";
import { IsolationOffDialog } from "./isolation-off-dialog";
import type { AgreementRow } from "./agreement-rows";
import { AgreementThresholdFields } from "./agreement-threshold-fields";
import { SamplingFieldLabel } from "./sampling-field-label";
import {
  SAMPLING_FIELD_IDS,
  isSingleAnnotator,
  type SamplingErrors,
  type SamplingValues,
} from "./sampling-form";
import { SamplingResetTag } from "./sampling-view";
import { SingleAnnotatorNote } from "./single-annotator-note";

/** Props of {@link SamplingEditor}. */
export interface SamplingEditorProps {
  /** The values as edited. */
  draft: SamplingValues;
  /** The fields' messages after the last 「儲存」. */
  errors: SamplingErrors;
  /** The task's output types with their metrics, in order. */
  rows: readonly AgreementRow[];
  /** True while the sample count was reset and not saved since. */
  resetShown: boolean;
  /** While the save is out. */
  saving: boolean;
  /** Called with the next values; a changed field drops its own message. */
  onChange: (draft: SamplingValues, errors: SamplingErrors) => void;
}

const HELP_ID = `${SAMPLING_FIELD_IDS.samplingValue}-help`;
const SINGLE_ANNOTATOR_NOTE_ID = `${SAMPLING_FIELD_IDS.minAnnotators}-note`;
const ERROR_IDS = {
  samplingValue: `${SAMPLING_FIELD_IDS.samplingValue}-error`,
  minAnnotators: `${SAMPLING_FIELD_IDS.minAnnotators}-error`,
} as const;

/** Props of {@link SampleCountField}. */
interface SampleCountFieldProps {
  /** The count as typed. */
  value: string;
  /** Its message, or null. */
  error: SamplingErrors["samplingValue"];
  /** True while the sample count was reset and not saved since. */
  resetShown: boolean;
  /** While the save is out. */
  saving: boolean;
  /** Called with the count as typed. */
  onChange: (value: string) => void;
}

/** 「每回合抽樣筆數」: its 「?」 bubble, the field, its message and the reset tag. */
function SampleCountField({ value, error, resetShown, saving, onChange }: SampleCountFieldProps) {
  const { t } = useTranslation("taskDetail");
  const message =
    error === "outOfRange"
      ? t("settings.sampling.samplingOutOfRange")
      : t("settings.sampling.samplingInvalid");
  return (
    <div className="flex min-w-0 flex-col gap-(--space-sm)">
      <div className="flex items-center gap-(--space-sm)">
        <span className="flex items-center">
          <SamplingFieldLabel htmlFor={SAMPLING_FIELD_IDS.samplingValue}>
            {t("startup.samplingLabel", { ns: "taskNew" })}
          </SamplingFieldLabel>
          <span
            aria-hidden="true"
            className="ml-0.5 text-(length:--text-label) leading-normal text-error"
          >
            *
          </span>
        </span>
        <Tooltip>
          <TooltipTrigger aria-label={t("startup.samplingHelp", { ns: "taskNew" })}>
            ?
          </TooltipTrigger>
          <TooltipContent>{t("settings.sampling.samplingHelpText")}</TooltipContent>
        </Tooltip>
      </div>
      <Input
        id={SAMPLING_FIELD_IDS.samplingValue}
        inputMode="numeric"
        value={value}
        readOnly={saving}
        aria-required="true"
        aria-invalid={error === null ? undefined : true}
        aria-describedby={error === null ? HELP_ID : `${HELP_ID} ${ERROR_IDS.samplingValue}`}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <span id={HELP_ID} className="sr-only">
        {t("settings.sampling.samplingHelpText")}
      </span>
      <FieldError id={ERROR_IDS.samplingValue} testId="sampling-error" show={error !== null}>
        {message}
      </FieldError>
      {resetShown ? (
        <span>
          <SamplingResetTag shown />
        </span>
      ) : null}
    </div>
  );
}

/** Props of {@link MinAnnotatorsField}. */
interface MinAnnotatorsFieldProps {
  /** The minimum as typed. */
  value: string;
  /** True when it is below 1 or not a whole number. */
  wrong: boolean;
  /** While the save is out. */
  saving: boolean;
  /** Called with the minimum as typed. */
  onChange: (value: string) => void;
}

/**
 * 「最少標記者數」, the note while it is 1, and its message; never both. The live
 * region is always there, so the note is heard when it appears, and takes no
 * room while it is empty.
 */
function MinAnnotatorsField({ value, wrong, saving, onChange }: MinAnnotatorsFieldProps) {
  const { t } = useTranslation("taskDetail");
  const single = !wrong && isSingleAnnotator(value);
  const noteId = single ? SINGLE_ANNOTATOR_NOTE_ID : undefined;
  return (
    <div className="flex min-w-0 flex-col gap-(--space-sm)">
      <SamplingFieldLabel htmlFor={SAMPLING_FIELD_IDS.minAnnotators}>
        {t("settings.sampling.minAnnotatorsLabel")}
      </SamplingFieldLabel>
      <div>
        <Input
          id={SAMPLING_FIELD_IDS.minAnnotators}
          inputMode="numeric"
          value={value}
          readOnly={saving}
          aria-invalid={wrong ? true : undefined}
          aria-describedby={wrong ? ERROR_IDS.minAnnotators : noteId}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
        <div role="status" className="not-empty:pt-(--space-xs)">
          {single ? <SingleAnnotatorNote id={SINGLE_ANNOTATOR_NOTE_ID} /> : null}
        </div>
      </div>
      <FieldError id={ERROR_IDS.minAnnotators} testId="min-annotators-error" show={wrong}>
        {t("settings.sampling.minAnnotatorsError")}
      </FieldError>
    </div>
  );
}

/**
 * The sampling section's editor (ui-design §元件樹 SamplingEditor, §關掉資料隔離;
 * spec task-settings 「抽樣設定的編輯」「在抽樣設定關掉資料隔離先在畫面上確認」):
 * the sample count and the minimum annotators side by side from 768px, typed
 * directly, the count's rule in the 「?」 bubble only; below them each output
 * type's metric and target threshold, then the isolation switch. Turning isolation off keeps the switch on and asks first; turning it
 * back on does not ask. While it is off the risk line shows under it.
 */
export function SamplingEditor({
  draft,
  errors,
  rows,
  resetShown,
  saving,
  onChange,
}: SamplingEditorProps) {
  const { t } = useTranslation("taskDetail");
  const [asking, setAsking] = useState(false);

  return (
    <div className="flex flex-col gap-(--space-md)">
      <div className="grid grid-cols-1 items-start gap-(--space-sm) md:grid-cols-2">
        <SampleCountField
          value={draft.samplingValue}
          error={errors.samplingValue}
          resetShown={resetShown}
          saving={saving}
          onChange={(value) => {
            onChange({ ...draft, samplingValue: value }, { ...errors, samplingValue: null });
          }}
        />
        <MinAnnotatorsField
          value={draft.minAnnotators}
          wrong={errors.minAnnotators}
          saving={saving}
          onChange={(value) => {
            onChange({ ...draft, minAnnotators: value }, { ...errors, minAnnotators: false });
          }}
        />
      </div>
      <AgreementThresholdFields
        rows={rows}
        values={draft.thresholds}
        errors={errors.thresholds}
        saving={saving}
        onChange={(outputType, text) => {
          onChange(
            { ...draft, thresholds: { ...draft.thresholds, [outputType]: text } },
            { ...errors, thresholds: errors.thresholds.filter((each) => each !== outputType) },
          );
        }}
      />
      <ToggleRow
        id={SAMPLING_FIELD_IDS.isolation}
        plain
        title={t("settings.sampling.isolationToggle")}
        description={t("settings.sampling.isolationToggleDescription")}
        checked={draft.isolationEnabled}
        disabled={saving}
        onCheckedChange={(checked) => {
          if (checked) onChange({ ...draft, isolationEnabled: true }, errors);
          else setAsking(true);
        }}
      />
      {draft.isolationEnabled ? null : (
        <Alert variant="warning" data-testid="isolation-risk">
          <AlertDescription>{t("settings.sampling.isolationRisk")}</AlertDescription>
        </Alert>
      )}
      <IsolationOffDialog
        open={asking}
        returnFocusId={SAMPLING_FIELD_IDS.isolation}
        onCancel={() => {
          setAsking(false);
        }}
        onConfirm={() => {
          setAsking(false);
          onChange({ ...draft, isolationEnabled: false }, errors);
        }}
      />
    </div>
  );
}

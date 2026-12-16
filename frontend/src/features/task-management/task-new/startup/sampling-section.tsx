import { useId } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import type { StepThreeCondition } from "../draft-conditions";
import { ToggleRow } from "../toggle-row";
import { useSamplingMessage } from "./use-sampling-message";

/** Props of {@link SamplingSection}. */
export interface SamplingSectionProps {
  /** The sample count as typed. */
  samplingRaw: string;
  /** Step three's condition: the check, the total and the largest count allowed. */
  condition: StepThreeCondition;
  /** Whether data isolation is on. */
  isolationEnabled: boolean;
  /** Called with the count exactly as typed. */
  onSamplingChange: (raw: string) => void;
  /** Called with data isolation's new state; nothing is asked first (Q9). */
  onIsolationChange: (enabled: boolean) => void;
}

/**
 * The 「抽樣設定」 box (ui-design §第三步「啟動設定」, §響應式與 a11y): the label
 * 「每回合抽樣筆數」 with its 「?」 range bubble, a full-width number field
 * showing the count as typed, its message right below it as soon as the count
 * does not pass (Q3, E9), and the plain data isolation row. No percentage,
 * bar or legend (S186). The range is also in the field's description, since
 * the bubble's own copy exists only while it shows.
 */
export function SamplingSection({
  samplingRaw,
  condition,
  isolationEnabled,
  onSamplingChange,
  onIsolationChange,
}: SamplingSectionProps) {
  const { t } = useTranslation("taskNew");
  const titleId = useId();
  const fieldId = useId();
  const rangeId = useId();
  const errorId = useId();
  const isolationId = useId();
  const message = useSamplingMessage(condition);
  const range = t("startup.samplingRange", { max: condition.max, total: condition.total });

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-(--space-md) rounded-(--radius-md) border border-border bg-surface-subtle p-(--space-md)"
    >
      <h3 id={titleId} className="text-(length:--text-caption) font-bold text-foreground">
        {t("startup.section")}
      </h3>
      <div className="flex flex-col gap-(--space-xs)">
        <div className="flex items-center gap-(--space-sm)">
          <Label htmlFor={fieldId} className="text-(length:--text-label) text-foreground">
            {t("startup.samplingLabel")}
          </Label>
          <Tooltip>
            <TooltipTrigger aria-label={t("startup.samplingHelp")}>?</TooltipTrigger>
            <TooltipContent>{range}</TooltipContent>
          </Tooltip>
        </div>
        <Input
          id={fieldId}
          type="number"
          inputMode="numeric"
          min={1}
          max={condition.max}
          value={samplingRaw}
          aria-invalid={message === null ? undefined : true}
          aria-describedby={message === null ? rangeId : `${rangeId} ${errorId}`}
          onChange={(event) => {
            onSamplingChange(event.target.value);
          }}
        />
        <span id={rangeId} className="sr-only">
          {range}
        </span>
        <FieldError id={errorId} testId="sampling-error" show={message !== null}>
          {message ?? ""}
        </FieldError>
      </div>
      <ToggleRow
        id={isolationId}
        plain
        title={t("startup.isolation")}
        description={t("startup.isolationDescription")}
        checked={isolationEnabled}
        onCheckedChange={onIsolationChange}
      />
    </section>
  );
}

import { type ComponentProps, useState } from "react";
import { useTranslation } from "react-i18next";

import { dimensionSettings } from "@/components/answer-controls/answer-settings";
import { regressionColor } from "@/components/answer-controls/entity-palette";
import { RegressionSlider } from "@/components/answer-controls/regression-slider";
import { ColorDot } from "@/components/ui/color-dot";
import { EmptyCompact } from "@/components/ui/empty";

import type { OutputPreviewProps } from "./output-preview-props";
import { prefilledNumbers } from "./prefill-values";

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Props of {@link TrialSlider}. */
interface TrialSliderProps extends Omit<
  ComponentProps<typeof RegressionSlider>,
  "value" | "onChange"
> {
  /** Where the trial starts, the prefilled value; null starts in the middle. */
  initial: number | null;
}

/** A slider with its trial value, never written to the settings. */
function TrialSlider({ initial, ...props }: TrialSliderProps) {
  const [value, setValue] = useState(
    initial === null ? null : Math.min(props.max, Math.max(props.min, initial)),
  );
  return <RegressionSlider {...props} value={value} onChange={setValue} />;
}

/**
 * The single and multi dimension previews (ui-design §八種預覽互動「單維度」
 * 「多維度」): per dimension its name after a dot in its data colour, then the
 * slider row. Colour only helps: names, values and bounds are all text. No
 * dimension at all shows 「請先新增維度」, never a blank (S146). A slider
 * starts at the prefilled value: the one number, or the value under its
 * dimension's name (S133).
 */
export function DimensionPreview(props: OutputPreviewProps) {
  const { t } = useTranslation("taskNew");
  const dimensions = dimensionSettings(props.type.declaration.fields, props.type.settings);
  const prefilled = prefilledNumbers(props.prefill?.value);
  if (dimensions.length === 0)
    return <EmptyCompact>{t("labelConfig.preview.noDimensions")}</EmptyCompact>;

  return (
    <div data-testid="multi-dim-control" className="flex flex-col gap-(--space-md)">
      {dimensions.map((dimension, index) => {
        const name =
          typeof dimension.name === "string" && dimension.name.trim() !== ""
            ? dimension.name
            : t("labelConfig.preview.unnamed");
        const { min, max, step } = dimension;
        const usable = isNumber(min) && isNumber(max) && isNumber(step) && min < max && step > 0;
        return (
          <div key={index} className="flex flex-col gap-1.5">
            <span className="flex items-center gap-1.75 text-(length:--text-meta) leading-(--leading-body-zh) font-semibold wrap-anywhere text-foreground">
              <ColorDot
                color={regressionColor(index)}
                className="size-2.25 rounded-full border-0"
              />
              {name}
            </span>
            {usable ? (
              <TrialSlider
                key={`${String(min)}-${String(max)}`}
                name={name}
                min={min}
                max={max}
                step={step}
                color={regressionColor(index)}
                initial={prefilled.single ?? prefilled.byName.get(name) ?? null}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

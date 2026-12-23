import { useTranslation } from "react-i18next";

import { ColorDot } from "@/components/ui/color-dot";
import { EmptyCompact } from "@/components/ui/empty";

import { regressionColor } from "@/components/answer-controls/entity-palette";
import type { OutputPreviewProps } from "./output-preview-props";
import { prefilledNumbers } from "./prefill-values";
import { RegressionSlider } from "./regression-slider";

/** One dimension as the preview reads it. */
interface Dimension {
  /** Its name; "" when unnamed. */
  name: unknown;
  /** Its lower bound. */
  min: unknown;
  /** Its upper bound. */
  max: unknown;
  /** Its step. */
  step: unknown;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The dimensions of a `dimension` field (four flat keys) or a `dimension_list` field. */
function dimensionsOf(props: OutputPreviewProps): Dimension[] {
  const { settings, declaration } = props.type;
  return declaration.fields.flatMap((field): Dimension[] => {
    if (field.kind === "dimension") {
      const keys = field.dimensionKeys;
      return [
        {
          name: settings[keys.name],
          min: settings[keys.min],
          max: settings[keys.max],
          step: settings[keys.step],
        },
      ];
    }
    if (field.kind !== "dimension_list") return [];
    const list = settings[field.key];
    return Array.isArray(list)
      ? list
          .filter(isRecord)
          .map((item) => ({ name: item.name, min: item.min, max: item.max, step: item.step }))
      : [];
  });
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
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
  const dimensions = dimensionsOf(props);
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
              <RegressionSlider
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

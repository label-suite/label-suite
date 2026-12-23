import { useState } from "react";
import { useTranslation } from "react-i18next";

import { dimensionSettings } from "@/components/answer-controls/answer-settings";
import { usableRange } from "@/components/answer-controls/dimension-range";
import { ScoreControl, type ScoreDimension } from "@/components/answer-controls/score-control";
import { EmptyCompact } from "@/components/ui/empty";

import type { OutputPreviewProps } from "./output-preview-props";
import { prefilledNumbers } from "./prefill-values";

/** One dimension's trial value and the range it was given in. */
interface Trial {
  /** The range as text; null while no slider can be drawn. */
  range: string | null;
  /** The value; null in the middle. */
  value: number | null;
}

/**
 * The trial values, one for each dimension: a dimension whose range changes
 * starts again, at its prefilled value or in the middle.
 */
function useTrials(
  dimensions: readonly ScoreDimension[],
  startOf: (dimension: ScoreDimension) => number | null,
) {
  const next = (held: readonly Trial[]): Trial[] =>
    dimensions.map((dimension, index) => {
      const bounds = usableRange(dimension);
      const range = bounds === null ? null : `${String(bounds.min)}-${String(bounds.max)}`;
      const known = held[index];
      if (known?.range === range) return known;
      const start = startOf(dimension);
      const value =
        bounds === null || start === null
          ? null
          : Math.min(bounds.max, Math.max(bounds.min, start));
      return { range, value };
    });
  const [held, setHeld] = useState(() => next([]));
  const trials = next(held);
  if (trials.length !== held.length || trials.some((trial, i) => trial !== held[i])) {
    setHeld(trials);
  }
  return {
    values: trials.map((trial) => trial.value),
    onChange: (index: number, value: number) => {
      setHeld((current) => current.map((trial, i) => (i === index ? { ...trial, value } : trial)));
    },
  };
}

/**
 * The single and multi dimension previews (ui-design §八種預覽互動「單維度」
 * 「多維度」). No dimension at all shows 「請先新增維度」, never a blank (S146).
 * A slider starts at the prefilled value: the one number, or the value under
 * its dimension's name (S133).
 */
export function DimensionPreview(props: OutputPreviewProps) {
  const { t } = useTranslation("taskNew");
  const prefilled = prefilledNumbers(props.prefill?.value);
  const dimensions = dimensionSettings(props.type.declaration.fields, props.type.settings).map(
    ({ name, ...range }): ScoreDimension => ({
      ...range,
      name:
        typeof name === "string" && name.trim() !== "" ? name : t("labelConfig.preview.unnamed"),
    }),
  );
  const trials = useTrials(
    dimensions,
    ({ name }) => prefilled.single ?? prefilled.byName.get(name) ?? null,
  );
  if (dimensions.length === 0)
    return <EmptyCompact>{t("labelConfig.preview.noDimensions")}</EmptyCompact>;

  return <ScoreControl dimensions={dimensions} values={trials.values} onChange={trials.onChange} />;
}

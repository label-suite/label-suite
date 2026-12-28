import { ColorDot } from "@/components/ui/color-dot";

import type { DimensionSetting } from "./answer-settings";
import { usableRange } from "./dimension-range";
import { regressionColor } from "./entity-palette";
import { RegressionSlider } from "./regression-slider";

/** One dimension to score. */
export interface ScoreDimension extends Omit<DimensionSetting, "name"> {
  /** Its name as shown, never blank. */
  name: string;
}

/** Props of {@link ScoreControl}. */
export interface ScoreControlProps {
  /** The dimensions, in order. */
  dimensions: readonly ScoreDimension[];
  /** Each dimension's score, in the same order; null for none yet. */
  values: readonly (number | null)[];
  /** The score of the dimension at `index` was changed. */
  onChange: (index: number, value: number) => void;
  /** Said beside a dimension without a score, 「尚未評分」; absent for nothing. */
  unscored?: string;
  /** The scores are not to be given: a dash for each and empty number boxes. */
  cleared?: boolean;
  /** What is wrong with the score each dimension came with; null for nothing. */
  errors?: readonly (string | null)[];
  /** Only to be looked at: it can be read and selected, and nothing can be changed. */
  readOnly?: boolean;
}

/**
 * One score for each dimension (ui-design §八種預覽互動「單維度」「多維度」): its
 * name after a dot in its data colour, then the slider row. Colour only helps:
 * names, values and bounds are all text.
 */
export function ScoreControl({
  dimensions,
  values,
  onChange,
  unscored,
  cleared,
  errors = [],
  readOnly,
}: ScoreControlProps) {
  return (
    <div data-testid="multi-dim-control" className="flex flex-col gap-(--space-md)">
      {dimensions.map((dimension, index) => {
        const range = usableRange(dimension);
        return (
          <div key={index} className="flex flex-col gap-1.5">
            <span className="flex items-center gap-1.75 text-(length:--text-meta) leading-(--leading-body-zh) font-semibold wrap-anywhere text-foreground">
              <ColorDot
                color={regressionColor(index)}
                className="size-2.25 rounded-full border-0"
              />
              {dimension.name}
            </span>
            {range === null ? null : (
              <RegressionSlider
                key={`${String(range.min)}-${String(range.max)}`}
                name={dimension.name}
                {...range}
                color={regressionColor(index)}
                value={values[index] ?? null}
                unscored={unscored}
                cleared={cleared}
                error={errors[index]}
                readOnly={readOnly}
                onChange={(value) => {
                  onChange(index, value);
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

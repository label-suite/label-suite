/**
 * The shared controls the way the previews use them, for the tests written
 * against the previews: the slider keeps its trial value, and a text that
 * could not be brought back is replaced by the previews' notice.
 */
import { useState, type ComponentProps } from "react";

import { RegressionSlider as SharedSlider } from "@/components/answer-controls/regression-slider";
import { SpanSources as SharedSources } from "@/components/answer-controls/span-sources";

import { OmittedSource } from "./span-parts";

/** Props of {@link RegressionSlider}. */
interface RegressionSliderProps extends Omit<
  ComponentProps<typeof SharedSlider>,
  "value" | "onChange"
> {
  /** Where the trial starts. */
  initial: number;
}

/** The slider with its own trial value. */
export function RegressionSlider({ initial, ...props }: RegressionSliderProps) {
  const [value, setValue] = useState<number | null>(initial);
  return <SharedSlider {...props} value={value} onChange={setValue} />;
}

/** The texts with the previews' notice for one left out. */
export function SpanSources(props: ComponentProps<typeof SharedSources>) {
  return <SharedSources omitted={<OmittedSource />} {...props} />;
}

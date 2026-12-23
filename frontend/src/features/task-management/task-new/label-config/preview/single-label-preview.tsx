import { useState } from "react";

import { SingleChoiceControl } from "@/components/answer-controls/single-choice-control";

import type { OutputPreviewProps } from "./output-preview-props";
import { prefilledText } from "./prefill-values";
import { labelOptions } from "./preview-source";

/**
 * The single label preview (ui-design §八種預覽互動「單一標籤」): the choice is
 * trial state only, never written to settings. It starts on the prefilled
 * value when that is one of the options (S131).
 */
export function SingleLabelPreview(props: OutputPreviewProps) {
  const options = labelOptions(props);
  const [chosen, setChosen] = useState<string | null>(() => {
    const prefilled = prefilledText(props.prefill?.value);
    return options.some((label) => label.name === prefilled) ? prefilled : null;
  });
  return (
    <SingleChoiceControl
      label={props.type.name}
      options={options}
      value={chosen}
      onChange={setChosen}
    />
  );
}

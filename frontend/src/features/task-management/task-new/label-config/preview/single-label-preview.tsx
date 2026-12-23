import { useState } from "react";

import { AnswerChip } from "@/components/answer-controls/answer-chip";
import { paintColor } from "@/components/answer-controls/entity-palette";

import type { OutputPreviewProps } from "./output-preview-props";
import { prefilledText } from "./prefill-values";
import { labelOptions } from "./preview-source";

/**
 * The single label preview (ui-design §八種預覽互動「單一標籤」): a row of large
 * chips with a round mark; one at most is chosen, and pressing the chosen
 * one clears it. The choice is trial state only, never written to settings.
 * It starts on the prefilled value when that is one of the options (S131).
 */
export function SingleLabelPreview(props: OutputPreviewProps) {
  const options = labelOptions(props);
  const [chosen, setChosen] = useState<string | null>(() => {
    const prefilled = prefilledText(props.prefill?.value);
    return options.some((label) => label.name === prefilled) ? prefilled : null;
  });
  return (
    <div role="group" aria-label={props.type.name} className="flex flex-wrap gap-(--space-sm)">
      {options.map((label) => (
        <AnswerChip
          key={label.name}
          color={paintColor(label.color)}
          pressed={chosen === label.name}
          radio
          large
          onClick={() => {
            setChosen(chosen === label.name ? null : label.name);
          }}
        >
          {label.name}
        </AnswerChip>
      ))}
    </div>
  );
}

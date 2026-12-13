import { useState } from "react";

import { paintColor } from "../entity-palette";
import { AnswerChip } from "./answer-chip";
import type { OutputPreviewProps } from "./output-preview-props";
import { labelOptions } from "./preview-source";

/**
 * The single label preview (ui-design §八種預覽互動「單一標籤」): a row of large
 * chips with a round mark; one at most is chosen, and pressing the chosen
 * one clears it. The choice is trial state only, never written to settings.
 */
export function SingleLabelPreview(props: OutputPreviewProps) {
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <div role="group" aria-label={props.type.name} className="flex flex-wrap gap-(--space-sm)">
      {labelOptions(props).map((label) => (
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

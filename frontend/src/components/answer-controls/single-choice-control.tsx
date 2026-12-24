import { AnswerChip } from "./answer-chip";
import { paintColor } from "./entity-palette";

/** Props of {@link SingleChoiceControl}. */
export interface SingleChoiceControlProps {
  /** The group's accessible name, the output type's. */
  label: string;
  /** The labels to choose from, with their stored colours. */
  options: readonly { name: string; color: string | null }[];
  /** The chosen label's name; null for none. */
  value: string | null;
  /** Another label was chosen; null when the chosen one was pressed again. */
  onChange: (value: string | null) => void;
}

/**
 * One label at most (ui-design §八種預覽互動「單一標籤」): a row of large chips
 * with a round mark; pressing the chosen one clears it.
 */
export function SingleChoiceControl({ label, options, value, onChange }: SingleChoiceControlProps) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-(--space-sm)">
      {options.map((option) => (
        <AnswerChip
          key={option.name}
          color={paintColor(option.color)}
          pressed={value === option.name}
          radio
          large
          onClick={() => {
            onChange(value === option.name ? null : option.name);
          }}
        >
          {option.name}
        </AnswerChip>
      ))}
    </div>
  );
}

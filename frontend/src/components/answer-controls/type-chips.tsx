import { AnswerChip } from "./answer-chip";
import { ControlHeading, type ControlHeadingLevel } from "./control-heading";
import { paintColor } from "./entity-palette";
import { TAKES_SELECTION } from "./finger-selection";

/** Props of {@link TypeChips}. */
export interface TypeChipsProps {
  /** The row's heading. */
  title: string;
  /** The types with their stored colours. */
  labels: readonly { name: string; color: string | null }[];
  /** Whether a type is active. */
  pressed: (name: string) => boolean;
  /** A type was pressed. */
  onPress: (name: string) => void;
  /** The chips' data-testid. */
  testId?: string;
  /** The level of its small headings; 5 when absent. */
  headingLevel?: ControlHeadingLevel;
}

/** A span preview's heading and its row of type chips. */
export function TypeChips({
  title,
  labels,
  pressed,
  onPress,
  testId,
  headingLevel = 5,
}: TypeChipsProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <ControlHeading level={headingLevel}>{title}</ControlHeading>
      <div {...TAKES_SELECTION} className="flex flex-wrap gap-(--space-sm)">
        {labels.map((label) => (
          <AnswerChip
            key={label.name}
            color={paintColor(label.color)}
            pressed={pressed(label.name)}
            testId={testId}
            onClick={() => {
              onPress(label.name);
            }}
          >
            {label.name}
          </AnswerChip>
        ))}
      </div>
    </div>
  );
}

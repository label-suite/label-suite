import { AnswerChip } from "./answer-chip";
import { paintColor } from "./entity-palette";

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
}

/** A span preview's heading and its row of type chips. */
export function TypeChips({ title, labels, pressed, onPress, testId }: TypeChipsProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <h5 className="text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground">
        {title}
      </h5>
      <div className="flex flex-wrap gap-(--space-sm)">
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

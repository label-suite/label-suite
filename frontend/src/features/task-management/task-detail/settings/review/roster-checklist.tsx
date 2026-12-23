import type { ReactNode } from "react";

/** One choice of a {@link RosterChecklist}. */
export interface RosterChoice {
  /** The membership id. */
  id: string;
  /** The name shown. */
  label: string;
}

/** Props of {@link RosterChecklist}. */
export interface RosterChecklistProps {
  /** The fieldset's id; each box's id derives from it. */
  id: string;
  /** The legend: 「審核員」 or 「仲裁者」. */
  legend: string;
  /** The choices, in order. */
  choices: readonly RosterChoice[];
  /** The ids ticked. */
  checked: readonly string[];
  /** What to show instead of boxes when there is no choice. */
  empty: ReactNode;
  /** Ids of lines that describe the list, such as its error. */
  describedBy?: string;
  /** While the save is out. */
  disabled: boolean;
  /** Called when a box is ticked or unticked. */
  onToggle: (id: string, on: boolean) => void;
}

/**
 * One tick list of the review settings (ui-design §元件樹 RosterChecklist;
 * prototype `.review-mode-inline`): a fieldset named by its legend, one
 * native checkbox per person wrapping across the line, the primary colour as
 * the tick. `components/ui` has no Checkbox, so the native one is used.
 */
export function RosterChecklist({
  id,
  legend,
  choices,
  checked,
  empty,
  describedBy,
  disabled,
  onToggle,
}: RosterChecklistProps) {
  return (
    <fieldset
      id={id}
      aria-describedby={describedBy}
      className="flex min-w-0 flex-col gap-(--space-sm)"
    >
      <legend className="mb-(--space-sm) text-(length:--text-label) font-semibold text-foreground">
        {legend}
      </legend>
      {choices.length === 0 ? (
        empty
      ) : (
        <ul className="flex flex-wrap gap-x-(--space-md) gap-y-(--space-sm)">
          {choices.map((choice) => (
            <li key={choice.id}>
              <label className="inline-flex items-center gap-(--space-xs) text-(length:--text-meta) text-foreground">
                <input
                  type="checkbox"
                  id={`${id}-${choice.id}`}
                  className="size-4 accent-primary dark:scheme-dark"
                  checked={checked.includes(choice.id)}
                  disabled={disabled}
                  onChange={(event) => {
                    onToggle(choice.id, event.target.checked);
                  }}
                />
                {choice.label}
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

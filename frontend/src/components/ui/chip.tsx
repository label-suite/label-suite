import * as React from "react";
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";

import { cn } from "@/lib/utils";

/*
 * The select chip group (design/system chip.md, the `.task-type-chip` pill;
 * task-new-basics design D8) on the radix-ui ToggleGroup already in the
 * dependencies. Two selection modes:
 *
 * - `multiple`: a `role="group"`, each chip a `role="checkbox"` with
 *   `aria-checked` and a square check box. Each chip is its own Tab stop, as
 *   native checkboxes are.
 * - `single`: a `role="radiogroup"`, each chip a `role="radio"` with
 *   `aria-checked` and a round dot. The group is one Tab stop; the arrow keys
 *   move to and select the next chip (the radio keyboard contract chip.md
 *   lists as a gap, G-05 / G-11). Pressing the selected radio keeps it.
 *
 * The group is named by its title through `aria-labelledby`. The look follows
 * ui-design §design token 對應「選取 chip」 through the mapping layer only:
 * default `--border` / `--card` / `--foreground`; hover and selected
 * `--ring` (the prototype's primary) border, `--accent` background and
 * `--primary` text; selected also bolds the text and fills the mark with
 * `--ring`. A focus outline is added (G-05), drawn like the Switch's. Only
 * token or scale widths are used: the chip and its mark have a 1px outline
 * (the prototype's 1.5px has no width token) and the check box the 4px
 * `--radius-sm` corner (the prototype's 3px has none). Reduced motion drops
 * the fade.
 */

/** The selection modes a chip group declares (spec component-gallery). */
export const chipSelectionValues = ["single", "multiple"] as const;

export type ChipSelection = (typeof chipSelectionValues)[number];

/** What a chip reads from its group. */
interface ChipGroupContextValue {
  /** The group's selection mode. */
  selection: ChipSelection;
  /** The selected values. */
  selected: readonly string[];
  /** Called by a single-mode chip that took focus from an arrow key. */
  onArrowFocus: (value: string) => void;
  /** Set by a single-mode chip's arrow keydown, read by the chip that gets focus next. */
  arrowPending: React.RefObject<boolean>;
}

const ChipGroupContext = React.createContext<ChipGroupContextValue | null>(null);

/** Props shared by both selection modes. */
interface ChipGroupBaseProps {
  /** The id of the group's visible title, which names the group. */
  "aria-labelledby": string;
  /** The id of a message about the group, such as a field error below it. */
  "aria-describedby"?: string;
  /** The {@link Chip}s. */
  children: React.ReactNode;
  /** Extra classes for the wrapping row. */
  className?: string;
}

/** Props of a single-selection {@link ChipGroup}. */
export interface ChipGroupSingleProps extends ChipGroupBaseProps {
  /** One chip at most is selected; arrow keys select. */
  selection: "single";
  /** The selected value, or null when none is. */
  value: string | null;
  /** Called with the newly selected value. */
  onValueChange: (value: string) => void;
}

/** Props of a multiple-selection {@link ChipGroup}. */
export interface ChipGroupMultipleProps extends ChipGroupBaseProps {
  /** Any number of chips may be selected. */
  selection: "multiple";
  /** The selected values. */
  value: readonly string[];
  /** Called with the full new list of selected values. */
  onValueChange: (value: string[]) => void;
}

/** Props of {@link ChipGroup}: one of the two selection modes. */
export type ChipGroupProps = ChipGroupSingleProps | ChipGroupMultipleProps;

const GROUP_CLASSES = "flex flex-wrap gap-(--space-sm)";

/** Arrow keys move focus within a single-mode group (radix roving focus). */
const ARROW_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

/** A controlled group of select chips. */
export function ChipGroup(props: ChipGroupProps) {
  const { selection, children, className } = props;
  const labelledBy = props["aria-labelledby"];
  const describedBy = props["aria-describedby"];
  const arrowPending = React.useRef(false);
  const selected: readonly string[] =
    props.selection === "single" ? (props.value === null ? [] : [props.value]) : props.value;

  const selectSingle = (value: string) => {
    // Radix reports "" when the selected radio is pressed again; a radio stays on.
    if (props.selection === "single" && value !== "") props.onValueChange(value);
  };
  const context: ChipGroupContextValue = {
    selection,
    selected,
    onArrowFocus: selectSingle,
    arrowPending,
  };

  return (
    <ChipGroupContext value={context}>
      {props.selection === "single" ? (
        <ToggleGroupPrimitive.Root
          type="single"
          data-slot="chip-group"
          data-selection="single"
          aria-labelledby={labelledBy}
          aria-describedby={describedBy}
          value={props.value ?? ""}
          onValueChange={selectSingle}
          className={cn(GROUP_CLASSES, className)}
        >
          {children}
        </ToggleGroupPrimitive.Root>
      ) : (
        <ToggleGroupPrimitive.Root
          type="multiple"
          role="group"
          rovingFocus={false}
          data-slot="chip-group"
          data-selection="multiple"
          aria-labelledby={labelledBy}
          aria-describedby={describedBy}
          value={[...props.value]}
          onValueChange={props.onValueChange}
          className={cn(GROUP_CLASSES, className)}
        >
          {children}
        </ToggleGroupPrimitive.Root>
      )}
    </ChipGroupContext>
  );
}

/** Props of {@link Chip}. */
export interface ChipProps {
  /** The value this chip stands for. */
  value: string;
  /** The visible name; also the chip's accessible name. */
  children: React.ReactNode;
  /** Extra classes for the chip. */
  className?: string;
}

const CHIP_CLASSES =
  "group/chip inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-(length:--text-caption) font-medium text-foreground transition-colors duration-(--dur-fast) outline-none select-none hover:border-ring hover:bg-accent hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid motion-reduce:transition-none data-[state=on]:border-ring data-[state=on]:bg-accent data-[state=on]:font-semibold data-[state=on]:text-primary";

const MARK_CLASSES =
  "inline-flex size-3.5 shrink-0 items-center justify-center border border-current group-data-[state=on]/chip:border-ring group-data-[state=on]/chip:bg-ring";

/** One select chip: a checkbox in a multiple group, a radio in a single one. */
export function Chip({ value, children, className }: ChipProps) {
  const group = React.useContext(ChipGroupContext);
  if (group === null) {
    throw new Error("Chip must be rendered inside a ChipGroup");
  }
  const single = group.selection === "single";
  const checked = group.selected.includes(value);

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (single && ARROW_KEYS.has(event.key)) group.arrowPending.current = true;
  };
  const onFocus = () => {
    if (!group.arrowPending.current) return;
    group.arrowPending.current = false;
    group.onArrowFocus(value);
  };

  return (
    <ToggleGroupPrimitive.Item
      value={value}
      data-slot="chip"
      role={single ? "radio" : "checkbox"}
      aria-checked={checked}
      aria-pressed={undefined}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      className={cn(CHIP_CLASSES, className)}
    >
      <span
        aria-hidden="true"
        data-slot="chip-mark"
        data-shape={single ? "dot" : "check"}
        className={cn(MARK_CLASSES, single ? "rounded-full" : "rounded-(--radius-sm)")}
      >
        {single ? (
          <span className="hidden size-1.5 rounded-full bg-primary-foreground group-data-[state=on]/chip:block" />
        ) : (
          <span className="hidden h-1.25 w-2 translate-x-px -translate-y-px -rotate-45 border-b-2 border-l-2 border-primary-foreground group-data-[state=on]/chip:block" />
        )}
      </span>
      {children}
    </ToggleGroupPrimitive.Item>
  );
}

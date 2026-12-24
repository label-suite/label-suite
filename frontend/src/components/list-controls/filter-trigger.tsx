import { ChevronDown, X, type LucideIcon } from "lucide-react";
import type { ComponentProps, Ref } from "react";

import { PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** How a filter button can be cleared. */
export interface FilterRemoval {
  /** What the × is called. */
  name: string;
  /** The × was pressed. */
  onRemove: () => void;
}

/** Props of {@link FilterTrigger}. */
export interface FilterTriggerProps {
  /** The words on the button. */
  text: string;
  /** Its accessible name. */
  name: string;
  /** What opens, for `aria-haspopup`; a group of checkboxes has no word for it. */
  popup?: "listbox" | "dialog";
  /** There is nothing to open: it looks it and says so, and keeps its place in the Tab order. */
  disabled?: boolean;
  /** Something is chosen: the button is tinted, and this is the × joined to it. */
  removal?: FilterRemoval;
  /** An icon before the words. */
  icon?: LucideIcon;
  /** The `data-slot` of the button. */
  slot?: string;
  /** The button. */
  triggerRef: Ref<HTMLButtonElement>;
  /** The ×. */
  removeRef?: Ref<HTMLButtonElement>;
}

/** Keyboard focus: the ring of the prototype, above the neighbour it is joined to. */
const FOCUS =
  "outline-none focus-visible:relative focus-visible:z-(--z-raised) focus-visible:ring-[3px] focus-visible:ring-ring/45";

const RESTING =
  "border-input bg-card text-muted-foreground hover:border-foreground hover:text-foreground focus-visible:border-ring aria-expanded:border-foreground aria-expanded:text-foreground";
const CHOSEN =
  "rounded-r-none border-ring border-r-primary-border bg-accent font-medium text-primary";
const NOTHING_TO_OPEN = "border-border bg-muted text-muted-foreground";

/** A filter's or the sort menu's button, with the × of a chosen value joined to it (03-01 §篩選按鈕). */
export function FilterTrigger({
  text,
  name,
  popup,
  disabled = false,
  removal,
  icon: Icon,
  slot = "filter-trigger",
  triggerRef,
  removeRef,
}: FilterTriggerProps) {
  const chosen = removal !== undefined;
  // Radix always says "dialog"; an attribute that is given, even undefined, wins over that.
  const said: Pick<ComponentProps<"button">, "aria-haspopup"> = { "aria-haspopup": popup };
  return (
    <>
      <PopoverTrigger
        ref={triggerRef}
        data-slot={slot}
        data-set={chosen}
        aria-label={name}
        aria-disabled={disabled ? true : undefined}
        // Safari gives a button pressed with the mouse no focus, and a press may close the panel.
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
        }}
        {...said}
        className={cn(
          "inline-flex h-9 min-w-0 cursor-pointer items-center gap-1.5 rounded-(--radius-md) border pr-2.5 pl-3 text-(length:--text-caption) whitespace-nowrap transition-colors duration-(--dur-fast) motion-reduce:transition-none max-md:h-11 [&_svg]:size-3.5 [&_svg]:shrink-0",
          FOCUS,
          chosen ? CHOSEN : disabled ? NOTHING_TO_OPEN : RESTING,
          disabled && "cursor-not-allowed",
        )}
      >
        {Icon === undefined ? null : <Icon aria-hidden="true" />}
        <span className="truncate">{text}</span>
        <ChevronDown aria-hidden="true" />
      </PopoverTrigger>
      {removal === undefined ? null : (
        <button
          ref={removeRef}
          type="button"
          data-slot="filter-remove"
          aria-label={removal.name}
          onClick={removal.onRemove}
          className={cn(
            "inline-flex h-9 w-7.5 shrink-0 cursor-pointer items-center justify-center rounded-r-(--radius-md) border border-l-0 border-ring bg-accent text-(length:--text-caption) text-primary hover:bg-ring hover:text-primary-foreground max-md:h-11 max-md:w-10 max-md:text-(length:--text-body)",
            FOCUS,
          )}
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      )}
    </>
  );
}

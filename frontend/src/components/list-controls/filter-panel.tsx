import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { Popover, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { FilterTrigger, type FilterTriggerProps } from "./filter-trigger";

/** Props of {@link FilterPanel}. */
export interface FilterPanelProps {
  /** The button, and the × when something is chosen. */
  trigger: Omit<FilterTriggerProps, "triggerRef" | "removeRef" | "popup">;
  /** What the panel is: one of several options, a group of checkboxes, or a calendar. */
  role: "listbox" | "group" | "dialog";
  /** The panel's name. */
  label: string;
  /** Classes of the panel. */
  className?: string;
  /** Classes of the button and the × together. */
  wrapperClassName?: string;
  /** The panel's content; `close` shuts the panel and puts the focus on the button. */
  children: (close: () => void) => ReactNode;
}

/** Keeps the panel under its button: above it there is never room. It may still move sideways. */
const EDGES = { top: 10_000, right: 16, bottom: 16, left: 16 };

/** Whether this Tab leaves the panel: always from options, and from a calendar's first or last stop. */
function leaves(event: KeyboardEvent<HTMLDivElement>, role: FilterPanelProps["role"]): boolean {
  if (role !== "dialog") return true;
  const stops = [...event.currentTarget.querySelectorAll('button:not([tabindex="-1"])')];
  return document.activeElement === stops.at(event.shiftKey ? 0 : -1);
}

/** The chosen option, or the calendar's day. */
const CHOSEN = '[aria-selected="true"], [aria-checked="true"], [tabindex="0"]';

/** Puts the focus in a panel that has just opened: on what is chosen, or else on the first option. */
function focusFirst(panel: HTMLElement): void {
  const chosen = panel.querySelector<HTMLElement>(CHOSEN);
  // The panel is not in its place yet, so the page must not scroll to it; the panel itself does.
  (chosen ?? panel.querySelector("button"))?.focus({ preventScroll: true });
  if (chosen !== null) panel.scrollTop = chosen.offsetTop - panel.clientHeight / 2;
}

/** Every way out of the panel has put the focus where it belongs already. */
function leaveFocus(event: Event): void {
  event.preventDefault();
}

/**
 * A button and the panel under it, on the Popover primitive (list-controls
 * design D2). What differs from the primitive is passed in here, so the other
 * popovers stay as they are: the panel's role, where the focus goes on opening,
 * and that Tab leaves the panel instead of going round in it. To leave, the
 * focus first goes to a button of the control, and the browser walks on from
 * there. For options that is the button itself. A calendar stands behind the ×
 * in the page's order: walking on does not stop at the × again, and walking
 * back ends on it, or on the button when nothing is chosen.
 */
export function FilterPanel({
  trigger,
  role,
  label,
  className,
  wrapperClassName,
  children,
}: FilterPanelProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const remove = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const disabled = trigger.disabled === true;

  const close = useCallback(() => {
    button.current?.focus();
    setOpen(false);
  }, []);

  useEffect(() => {
    // The options went away under an open panel.
    if (open && disabled) close();
  }, [open, disabled, close]);

  const leaveWithTab = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab" || !leaves(event, role)) return;
    const beside = role === "dialog" ? remove.current : null;
    (beside ?? button.current)?.focus();
    // Going back from a calendar, that is the stop before it already.
    if (role === "dialog" && event.shiftKey) event.preventDefault();
    setOpen(false);
  };

  const { removal } = trigger;
  return (
    <div data-slot="filter" className={cn("inline-flex max-w-full", wrapperClassName)}>
      <Popover
        open={open && !disabled}
        onOpenChange={(next) => {
          if (!disabled) setOpen(next);
        }}
      >
        <FilterTrigger
          {...trigger}
          popup={role === "group" ? undefined : role}
          removal={
            removal && {
              ...removal,
              onRemove: () => {
                close();
                removal.onRemove();
              },
            }
          }
          triggerRef={button}
          removeRef={remove}
        />
        <PopoverContent
          ref={panel}
          role={role}
          aria-label={label}
          align="start"
          sideOffset={6}
          collisionPadding={EDGES}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            if (panel.current !== null) focusFirst(panel.current);
          }}
          onCloseAutoFocus={leaveFocus}
          onEscapeKeyDown={() => {
            button.current?.focus();
          }}
          onKeyDown={leaveWithTab}
          className={cn(
            "max-h-95 w-max max-w-[calc(100vw-32px)] min-w-50 overflow-y-auto rounded-(--radius-md) p-1.5 text-(length:--text-caption) text-foreground shadow-(--shadow-lg)",
            className,
          )}
        >
          {children(close)}
        </PopoverContent>
      </Popover>
    </div>
  );
}

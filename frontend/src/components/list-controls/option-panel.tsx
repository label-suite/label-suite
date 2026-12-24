import { Check } from "lucide-react";
import { useLayoutEffect, useRef, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";

/** One option of a filter. */
export interface FilterOption<T extends string = string> {
  /** Its value. */
  value: T;
  /** Its words, in the interface language. */
  label: string;
}

/** Props of {@link OptionPanel}. */
export interface OptionPanelProps<T extends string> {
  /** The options, in order. */
  options: readonly FilterOption<T>[];
  /** Whether an option is chosen. */
  isChosen: (value: T) => boolean;
  /** An option was picked, a chosen one too. */
  onPick: (value: T) => void;
  /** Several can be chosen: each is a checkbox. */
  several?: boolean;
}

/** Moves the focus with the up and down keys, round at both ends. */
function moveWithArrows(event: KeyboardEvent<HTMLDivElement>): void {
  const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
  if (step === 0) return;
  event.preventDefault();
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>("button")];
  const at = all.findIndex((each) => each === document.activeElement);
  all.at((at + step) % all.length)?.focus();
}

/** The square before one of several options: filled with a tick when it is chosen. */
function TickBox() {
  return (
    <span
      data-slot="filter-check"
      className="inline-flex size-4.5 shrink-0 items-center justify-center rounded-(--radius-sm) border border-input text-transparent group-aria-checked/option:border-ring group-aria-checked/option:bg-ring group-aria-checked/option:text-primary-foreground"
    >
      <Check aria-hidden="true" className="size-3.5" />
    </span>
  );
}

/** The options of a filter or of the sort menu: one Tab stop, walked with the arrows. */
export function OptionPanel<T extends string>({
  options,
  isChosen,
  onPick,
  several = false,
}: OptionPanelProps<T>) {
  const list = useRef<HTMLDivElement>(null);
  const focused = useRef<T | null>(null);

  useLayoutEffect(() => {
    // The option with the focus went away: the focus would be lost with it.
    if (focused.current === null || options.some(({ value }) => value === focused.current)) return;
    list.current?.querySelector("button")?.focus();
  }, [options]);

  return (
    <div ref={list} role="presentation" onKeyDown={moveWithArrows}>
      {options.map(({ value, label }) => {
        const chosen = isChosen(value);
        return (
          <button
            key={value}
            type="button"
            role={several ? "checkbox" : "option"}
            aria-selected={several ? undefined : chosen}
            aria-checked={several ? chosen : undefined}
            tabIndex={-1}
            onFocus={() => {
              focused.current = value;
            }}
            onClick={() => {
              onPick(value);
            }}
            className="group/option flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-(--radius-sm) px-2.5 py-1.5 text-left leading-(--leading-normal) outline-none hover:bg-accent focus:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-checked:font-medium aria-checked:text-primary aria-selected:font-medium aria-selected:text-primary max-md:min-h-11"
          >
            {several ? <TickBox /> : null}
            <span className="flex-1">{label}</span>
            {several ? null : (
              <Check
                aria-hidden="true"
                className={cn("size-3.5 shrink-0 text-primary", !chosen && "invisible")}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

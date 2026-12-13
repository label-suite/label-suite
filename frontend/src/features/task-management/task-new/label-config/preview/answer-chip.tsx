import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { cssVar } from "./css-vars";

/** Props of {@link AnswerChip}. */
export interface AnswerChipProps {
  /** The chip's text, its accessible name. */
  children: ReactNode;
  /** The type's data colour to paint. */
  color: string;
  /** Active (filled) or not; exposed as `aria-pressed`. */
  pressed: boolean;
  /** Draw the round mark of a single-choice chip. */
  radio?: boolean;
  /** Larger chip, as the single label preview's. */
  large?: boolean;
  /** Pressed. */
  onClick: () => void;
  /** The prototype's data-testid. */
  testId?: string;
}

/**
 * An answer chip of the previews (ui-design §元件與 design token「作答 chip」;
 * the prototype's `.chip`, design-gaps G-50, not merged into Chip): a
 * transparent pill with a 2px border and text in the type's colour; filled
 * with that colour and `--on-cta` text when active. The state is
 * `aria-pressed`, never colour alone.
 */
export function AnswerChip({
  children,
  color,
  pressed,
  radio = false,
  large = false,
  onClick,
  testId,
}: AnswerChipProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      data-testid={testId}
      style={cssVar("--chip-color", color)}
      onClick={onClick}
      className={cn(
        "inline-flex cursor-pointer items-center gap-1.5 rounded-full border-2 border-(--chip-color) font-semibold transition-colors duration-(--dur-fast) outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid motion-reduce:transition-none",
        large ? "px-4 py-1.5 text-(length:--text-caption)" : "px-3 py-1 text-(length:--text-label)",
        pressed
          ? "bg-(--chip-color) text-primary-foreground"
          : "bg-transparent text-(--chip-color)",
      )}
    >
      {radio ? (
        <span
          aria-hidden="true"
          className="inline-flex size-3 items-center justify-center rounded-full border-2 border-current"
        >
          {pressed ? <span className="size-1.5 rounded-full bg-current" /> : null}
        </span>
      ) : null}
      {children}
    </button>
  );
}

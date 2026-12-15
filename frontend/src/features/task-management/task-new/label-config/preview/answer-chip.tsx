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
  /** The 「無法判定」 form: a dashed muted pill with a square mark (`.chip--bypass`). */
  bypass?: boolean;
  /** The id of the area the chip disables. */
  controls?: string;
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
  bypass = false,
  controls,
  onClick,
  testId,
}: AnswerChipProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-controls={controls}
      data-testid={testId}
      style={cssVar("--chip-color", color)}
      onClick={onClick}
      className={cn(
        "inline-flex cursor-pointer items-center gap-1.5 rounded-full border-2 border-(--chip-color) font-semibold transition-colors duration-(--dur-fast) outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid motion-reduce:transition-none",
        large ? "px-4 py-1.5 text-(length:--text-caption)" : "px-3 py-1 text-(length:--text-label)",
        bypass ? "border-dashed" : null,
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
      {bypass ? (
        <span
          aria-hidden="true"
          className="inline-flex size-3 items-center justify-center rounded-[2px] border-2 border-current"
        >
          {pressed ? <span className="size-1.5 bg-current" /> : null}
        </span>
      ) : null}
      {children}
    </button>
  );
}

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { AnswerChip, type AnswerChipProps } from "./answer-chip";

/** Props of {@link BypassChip}. */
export interface BypassChipProps extends Pick<
  AnswerChipProps,
  "locked" | "describedBy" | "readOnly"
> {
  /** The tick's text: 「無法判定 (Bypass)」, prefixed with the type in the unified preview. */
  label: string;
  /** Ticked. */
  pressed: boolean;
  /** The id of the area it disables. */
  controls: string;
  /** Pressed. */
  onToggle: () => void;
}

/**
 * One 「無法判定」 tick: the bypass form of the answer chip, its state in
 * `aria-pressed`. Read-only, only a ticked one is there.
 */
export function BypassChip({ label, pressed, controls, onToggle, ...rest }: BypassChipProps) {
  if (rest.readOnly === true && !pressed) return null;
  return (
    <AnswerChip
      {...rest}
      bypass
      color="var(--muted-foreground)"
      pressed={pressed}
      controls={controls}
      testId="bypass-toggle"
      onClick={onToggle}
    >
      {label}
    </AnswerChip>
  );
}

/** Props of {@link BypassRow}. */
export interface BypassRowProps {
  /** The ticks. */
  children: ReactNode;
  /** Draws the dashed rule above it. */
  ruled?: boolean;
}

/** The row at the bottom of a preview: a dashed top rule, the ticks wrapping when they do not fit. */
export function BypassRow({ children, ruled = true }: BypassRowProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap gap-(--space-sm)",
        ruled && "border-t border-dashed border-border pt-2.5",
      )}
    >
      {children}
    </div>
  );
}

/** Props of {@link BypassTick}. */
export interface BypassTickProps extends BypassChipProps, Pick<BypassRowProps, "ruled"> {}

/**
 * The 「無法判定」 row at the bottom of a preview (ui-design §無法判定勾選): one
 * tick, pointing at the area it disables.
 */
export function BypassTick({ ruled, ...props }: BypassTickProps) {
  if (props.readOnly === true && !props.pressed) return null;
  return (
    <BypassRow ruled={ruled}>
      <BypassChip {...props} />
    </BypassRow>
  );
}

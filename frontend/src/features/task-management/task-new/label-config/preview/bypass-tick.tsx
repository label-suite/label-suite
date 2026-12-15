import type { ReactNode } from "react";

import { AnswerChip } from "./answer-chip";

/** Props of {@link BypassChip}. */
export interface BypassChipProps {
  /** The tick's text: 「無法判定 (Bypass)」, prefixed with the type in the unified preview. */
  label: string;
  /** Ticked. */
  pressed: boolean;
  /** The id of the area it disables. */
  controls: string;
  /** Pressed. */
  onToggle: () => void;
}

/** One 「無法判定」 tick: the bypass form of the answer chip, its state in `aria-pressed`. */
export function BypassChip({ label, pressed, controls, onToggle }: BypassChipProps) {
  return (
    <AnswerChip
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
}

/** The row at the bottom of a preview: a dashed top rule, the ticks wrapping when they do not fit. */
export function BypassRow({ children }: BypassRowProps) {
  return (
    <div className="flex flex-wrap gap-(--space-sm) border-t border-dashed border-border pt-(--space-sm)">
      {children}
    </div>
  );
}

/**
 * The 「無法判定」 row at the bottom of a preview (ui-design §無法判定勾選): one
 * tick, pointing at the area it disables.
 */
export function BypassTick(props: BypassChipProps) {
  return (
    <BypassRow>
      <BypassChip {...props} />
    </BypassRow>
  );
}

import { AnswerChip } from "./answer-chip";

/** Props of {@link BypassTick}. */
export interface BypassTickProps {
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
 * The 「無法判定」 row at the bottom of a preview (ui-design §無法判定勾選): a
 * dashed top rule and the bypass form of the answer chip, its state in
 * `aria-pressed`, pointing at the area it disables.
 */
export function BypassTick({ label, pressed, controls, onToggle }: BypassTickProps) {
  return (
    <div className="flex flex-wrap gap-(--space-sm) border-t border-dashed border-border pt-(--space-sm)">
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
    </div>
  );
}

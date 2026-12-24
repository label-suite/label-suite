import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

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
  /** The 「無法判定」 form: a dashed muted chip with a square mark (`.chip--bypass`). */
  bypass?: boolean;
  /** The id of the area the chip disables. */
  controls?: string;
  /** It cannot be pressed now, and says so, but keeps its look and the focus. */
  locked?: boolean;
  /** The id of what says why it cannot be pressed. */
  describedBy?: string;
  /** Drawn as a text of the same look, not a button, so that its words can be selected. */
  readOnly?: boolean;
  /** Pressed. */
  onClick: () => void;
  /** The prototype's data-testid. */
  testId?: string;
}

/** What the three forms differ in; everything else is shared. */
const FORM_CLASSES = {
  plain: "gap-(--space-xs) px-2.5 py-1 text-(length:--text-label) font-bold",
  large: "gap-1.5 px-(--space-md) py-(--space-sm) text-(length:--text-caption) font-semibold",
  bypass: "gap-1.5 border-dashed px-3.5 py-1.5 text-(length:--text-meta) font-semibold",
};

/** The 14px mark before the text; its border takes the chip's text colour. */
const MARK_CLASSES =
  "inline-flex size-3.5 shrink-0 items-center justify-center border-2 border-current";

/** The mark of a chip that has one: a dot in a circle, or a check in a box. */
function ChipMark({
  radio,
  bypass,
  pressed,
}: Required<Pick<AnswerChipProps, "radio" | "bypass" | "pressed">>) {
  return (
    <>
      {radio ? (
        <span aria-hidden="true" className={cn(MARK_CLASSES, "rounded-full")}>
          {pressed ? <span className="size-1.5 rounded-full bg-current" /> : null}
        </span>
      ) : null}
      {bypass ? (
        <span aria-hidden="true" className={cn(MARK_CLASSES, "rounded-(--radius-sm)")}>
          {pressed ? <Check className="size-2.5" /> : null}
        </span>
      ) : null}
    </>
  );
}

/**
 * An answer chip of the previews (ui-design §元件與 design token「作答 chip」;
 * the prototype's `.chip`, design-gaps G-50, not merged into Chip): a
 * transparent chip, 8px round, with a 2px border and text in the type's
 * colour; filled with that colour and `--on-cta` text when active. The 8px is
 * an approved exception: the prototype's plain chip is 6px, which has no
 * token. The state is `aria-pressed`, never colour alone.
 */
export function AnswerChip({
  children,
  color,
  pressed,
  radio = false,
  large = false,
  bypass = false,
  controls,
  locked = false,
  describedBy,
  readOnly = false,
  onClick,
  testId,
}: AnswerChipProps) {
  const { t } = useTranslation("answerControls");
  const form = bypass ? "bypass" : large ? "large" : "plain";
  const look = cn(
    "inline-flex max-w-full items-center wrap-anywhere rounded-(--radius-md) border-2 border-(--chip-color) leading-(--leading-body-zh)",
    FORM_CLASSES[form],
    pressed ? "bg-(--chip-color) text-primary-foreground" : "bg-transparent text-(--chip-color)",
  );
  if (readOnly) {
    return (
      <span data-testid={testId} style={cssVar("--chip-color", color)} className={look}>
        <ChipMark radio={radio} bypass={bypass} pressed={pressed} />
        {children}
        {pressed ? <span className="sr-only select-none"> {t("chosen")}</span> : null}
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-controls={controls}
      aria-disabled={locked ? true : undefined}
      aria-describedby={describedBy}
      data-testid={testId}
      style={cssVar("--chip-color", color)}
      onClick={locked ? undefined : onClick}
      className={cn(
        look,
        "cursor-pointer transition-colors duration-(--dur-fast) outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid motion-reduce:transition-none",
        locked && "cursor-not-allowed",
      )}
    >
      <ChipMark radio={radio} bypass={bypass} pressed={pressed} />
      {children}
    </button>
  );
}

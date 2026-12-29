import type * as React from "react";

import { cn } from "@/lib/utils";

/*
 * The Status Pill (design/system status-pill.md; annotator-list-view ui-design
 * §元件樹): a state or an action as a word on a soft ground. It is not a Badge:
 * no border, the full radius, bold. The tone is only a hint, so the caller
 * always gives a word; which state has which tone is the caller's.
 */

/**
 * The tones the screens use. `muted` is a state nobody has worked on;
 * `neutral` is for a value that has no tone of its own.
 */
export const statusPillToneValues = [
  "success",
  "warning",
  "error",
  "info",
  "cta",
  "primary",
  "official",
  "neutral",
  "muted",
  "ink",
] as const;

/** One of {@link statusPillToneValues}. */
export type StatusPillTone = (typeof statusPillToneValues)[number];

const toneClasses = {
  success: "bg-success-bg text-success",
  warning: "bg-warning-bg text-warning",
  error: "bg-error-bg text-error",
  info: "bg-info-bg text-info",
  cta: "bg-background text-cta",
  primary: "bg-accent text-accent-foreground",
  official: "bg-official-run-bg text-official-run",
  neutral: "bg-background text-muted-foreground",
  muted: "bg-border text-muted-foreground",
  ink: "bg-border text-foreground",
} satisfies Record<StatusPillTone, string>;

/** Props of {@link StatusPill}; every native span attribute is passed through. */
export interface StatusPillProps extends React.ComponentProps<"span"> {
  /** The colours of the ground and the word. */
  tone: StatusPillTone;
}

/** A borderless, fully rounded pill with a bold word. */
export function StatusPill({ tone, className, ...props }: StatusPillProps) {
  return (
    <span
      data-slot="status-pill"
      data-tone={tone}
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-(length:--text-label) font-bold",
        toneClasses[tone],
        className,
      )}
      {...props}
    />
  );
}

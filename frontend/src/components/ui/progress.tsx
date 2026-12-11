import type * as React from "react";
import { Progress as ProgressPrimitive } from "radix-ui";

import { cn } from "@/lib/utils";

/*
 * shadcn/ui Progress on the radix-ui package already in the dependencies
 * (design/system progress-bar.md; task-new-basics design D8). Radix renders
 * `role="progressbar"` with `aria-valuenow`, `aria-valuemin` and
 * `aria-valuemax`; the caller names it with `aria-label` (a file name, a task).
 *
 * One look only: a 6px `--radius-full` track in `--border` and a fill in
 * `--cta`, never a per-state colour (pair it with a Badge for state). The fill
 * eases its width over --dur-normal (the prototype's 300ms is no token);
 * reduced motion drops it.
 */

/** Props of {@link Progress}. */
export interface ProgressProps extends Omit<
  React.ComponentProps<typeof ProgressPrimitive.Root>,
  "value" | "max"
> {
  /** How far along, from 0 to 100. */
  value: number;
  /** The bar's accessible name, e.g. the file being read. */
  "aria-label": string;
  /** Extra classes for the track. */
  className?: string;
}

/** A horizontal progress bar from 0 to 100. */
export function Progress({ value, className, ...props }: ProgressProps) {
  const clamped = Math.min(100, Math.max(0, value));

  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={clamped}
      max={100}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-border", className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-fill"
        className="block h-full rounded-full bg-cta transition-[width] duration-(--dur-normal) ease-(--ease-standard) motion-reduce:transition-none"
        style={{ width: `${String(clamped)}%` }}
      />
    </ProgressPrimitive.Root>
  );
}

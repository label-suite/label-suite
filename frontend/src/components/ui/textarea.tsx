import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Multi-line text field: the `.input-textarea` form of design/system input.md
 * (task-new-output-settings ui-design §共用層異動). It looks like {@link Input}
 * and takes the same states: the control outline (`--input`) on the card
 * fill, the `--ring` border and focus ring on keyboard focus, the error
 * outline under `aria-invalid`, and the explicit muted look when `disabled`.
 * Like the canon it is at least 100px high and resizes only vertically. Label
 * it with a native `<label htmlFor>`; every textarea attribute, `maxLength`
 * included, is passed through as given.
 */
export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "min-h-25 w-full min-w-0 resize-y rounded-md border border-input bg-card px-3 py-3 text-(length:--text-caption) text-foreground transition-[color,box-shadow] outline-none selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground",
        "disabled:cursor-not-allowed disabled:border-border disabled:bg-control-disabled disabled:text-muted-foreground",
        "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
        "aria-invalid:border-error aria-invalid:ring-error/20",
        className,
      )}
      {...props}
    />
  );
}

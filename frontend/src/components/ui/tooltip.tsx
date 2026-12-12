import type * as React from "react";
import { Tooltip as TooltipPrimitive } from "radix-ui";

import { cn } from "@/lib/utils";

/*
 * shadcn/ui Tooltip on the radix-ui package already in the dependencies
 * (design/system tooltip.md; task-new-output-settings ui-design §共用層異動).
 * Radix does the behaviour: the bubble shows while the trigger is hovered or
 * focused, the trigger's `aria-describedby` points at a `role="tooltip"` copy
 * of the text, and Esc hides it without moving focus (the canon has no Esc).
 * The bubble shows at once, as the canon's CSS one does, so the provider's
 * delay is 0; each Tooltip brings its own provider, as shadcn's does.
 *
 * The look follows tooltip.md through the mapping layer only. The trigger is
 * the canon's 16px round "?" help button: `--muted-foreground` fill and
 * `--card` text, `--foreground` fill on hover and focus, plus a 2px `--ring`
 * outline on keyboard focus; its "?" is the canon's 11px, below the type
 * scale (a registered px exception). The bubble sits above the trigger, aligned to its
 * start as the canon's is, with `--foreground` fill and `--card` text, 12px
 * text and at most 320px wide; Radix keeps it inside the viewport. Its corner
 * is `--radius-md` (the canon's 6px has no token) and it has no fade, so
 * reduced motion has nothing to turn off.
 */

/** Props of {@link Tooltip}. */
export interface TooltipProps extends React.ComponentProps<typeof TooltipPrimitive.Root> {
  /** The trigger and the content. */
  children: React.ReactNode;
}

/** One tooltip: holds whether its bubble is showing. */
function Tooltip({ children, ...props }: TooltipProps) {
  return (
    <TooltipPrimitive.Provider delayDuration={0}>
      <TooltipPrimitive.Root data-slot="tooltip" {...props}>
        {children}
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}

/**
 * The round "?" help button the bubble describes. Give it an accessible name
 * with `aria-label`; its visible text is the "?".
 */
function TooltipTrigger({
  className,
  type = "button",
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      type={type}
      className={cn(
        "inline-flex size-4 shrink-0 cursor-help items-center justify-center rounded-full bg-muted-foreground p-0 text-[11px] leading-none font-bold text-card transition-colors duration-(--dur-fast) outline-none hover:bg-foreground focus-visible:bg-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring focus-visible:outline-solid motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

/** The bubble, above its trigger, rendered into document.body. */
function TooltipContent({
  className,
  side = "top",
  align = "start",
  sideOffset = 6,
  alignOffset = -10,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        side={side}
        align={align}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        collisionPadding={24}
        className={cn(
          "z-(--z-tooltip) w-max max-w-80 rounded-(--radius-md) bg-foreground px-3 py-2 text-left text-(length:--text-label) leading-relaxed font-normal text-card",
          className,
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow className="fill-foreground" width={8} height={4} />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipContent, TooltipTrigger };

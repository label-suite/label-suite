import type * as React from "react";
import { Popover as PopoverPrimitive } from "radix-ui";

import { cn } from "@/lib/utils";

/*
 * shadcn/ui Popover on the radix-ui package already in the dependencies
 * (workspace-tabs design D11). Radix's defaults do the keyboard work: the
 * caller picks the first focused element through `onOpenAutoFocus`, Esc and a
 * click outside close it, and Esc gives focus back to the trigger. Colours
 * come from the mapping layer only. There is no variant, and no open/close
 * animation, so reduced motion has nothing to turn off.
 */

/** The popover's root; holds whether it is open. */
function Popover(props: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

/** The button that opens the popover; focus returns to it on Esc. */
function PopoverTrigger(props: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

/** An element other than the trigger that the popover is positioned against. */
function PopoverAnchor(props: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />;
}

/** Any element that closes the popover. */
function PopoverClose(props: React.ComponentProps<typeof PopoverPrimitive.Close>) {
  return <PopoverPrimitive.Close data-slot="popover-close" {...props} />;
}

/** The floating panel, anchored beside its trigger, rendered into document.body. */
function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        className={cn(
          "z-(--z-dropdown) w-72 rounded-(--radius-lg) border border-border bg-card p-(--space-md) text-card-foreground shadow-card outline-none",
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

export { Popover, PopoverAnchor, PopoverClose, PopoverContent, PopoverTrigger };

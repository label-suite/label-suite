import type * as React from "react";
import { Switch as SwitchPrimitive } from "radix-ui";

import { cn } from "@/lib/utils";

/*
 * shadcn/ui Switch on the radix-ui package already in the dependencies
 * (design/system Toggle Switch; profile-settings design P-D8). Radix renders a
 * native button with role="switch" and aria-checked, so Space toggles it, the
 * native `disabled` attribute takes it out of the Tab order, and a Label's
 * htmlFor names it. Size follows the canonical 40x22 track and 16x16 thumb.
 *
 * Colours come from the mapping layer only: the off track is the control
 * outline (`bg-input`), the on track `bg-switch-on`, the off thumb
 * `bg-switch-thumb` and the on thumb `bg-primary-foreground`. The canon has no
 * focus style (design-gaps G-05); this one adds a `:focus-visible` outline in
 * the ring colour. Reduced motion stops the slide.
 */

/** Props of {@link Switch}; every Radix Switch prop is passed through. */
export interface SwitchProps extends React.ComponentProps<typeof SwitchPrimitive.Root> {
  /** Extra classes for the track. */
  className?: string;
}

/** A two-state on/off control (`role="switch"`). Name it with `aria-label` or a Label. */
export function Switch({ className, ...props }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer inline-flex h-[22px] w-10 shrink-0 cursor-pointer items-center rounded-full border-0 p-[3px] transition-colors duration-(--dur-fast) outline-none motion-reduce:transition-none data-[state=checked]:bg-switch-on data-[state=unchecked]:bg-input focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-4 rounded-full transition-transform duration-(--dur-fast) motion-reduce:transition-none data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-primary-foreground data-[state=unchecked]:translate-x-0 data-[state=unchecked]:bg-switch-thumb"
      />
    </SwitchPrimitive.Root>
  );
}

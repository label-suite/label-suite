import { useRef, useState, type ReactElement, type ReactNode } from "react";

import { Tooltip, TooltipAnchor, TooltipContent } from "@/components/ui/tooltip";

/** Props of {@link PressTooltip}. */
export interface PressTooltipProps {
  /** What is told. */
  told: ReactNode;
  /** The element it is told of. */
  children: ReactElement;
}

/**
 * A tooltip that shows under the pointer, with the focus and with a press,
 * which is all a finger has; Esc takes it away.
 */
export function PressTooltip({ told, children }: PressTooltipProps) {
  const [open, setOpen] = useState(false);
  /** Between the press and its click the tooltip would close and open again. */
  const isPressed = useRef(false);
  return (
    <Tooltip
      open={open}
      onOpenChange={(next) => {
        if (!isPressed.current) setOpen(next);
      }}
    >
      <TooltipAnchor
        onPointerDown={() => {
          isPressed.current = true;
        }}
        onClick={(event) => {
          // The tooltip's own answer to a press is to go away.
          event.preventDefault();
          isPressed.current = false;
          setOpen(true);
        }}
        onPointerLeave={() => {
          isPressed.current = false;
        }}
      >
        {children}
      </TooltipAnchor>
      <TooltipContent side="bottom" className="max-w-[min(520px,calc(100vw-48px))]">
        {told}
      </TooltipContent>
    </Tooltip>
  );
}

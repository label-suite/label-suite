import type * as React from "react";
import { Slot as SlotPrimitive, Tooltip as TooltipPrimitive } from "radix-ui";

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
 *
 * The "nav hint" variant (tooltip.md 變體「導覽項說明」; sidebar-task-role-disable
 * clarification D3, D4) describes an ordinary element, such as a disabled
 * navigation item, wrapped in the unstyled `TooltipAnchor`. It follows the
 * prototype's `.nav-disabled-bubble`: at most min(280px, viewport - 32px)
 * wide, line height `--leading-body` (1.6), `--on-ink` text on the
 * `--foreground` fill, 16px from the viewport edges, and no pointer events.
 * The bubble is `aria-hidden`: the element carries its own description
 * through `aria-describedby` and its anchor sets `describedByBubble={false}`,
 * so a screen reader reads the sentence once.
 */

/** The bubble's looks: the "?" help bubble, or the navigation item's hint. */
export type TooltipContentVariant = "help" | "navHint";

/** Classes every bubble shares. */
const CONTENT_BASE =
  "z-(--z-tooltip) w-max rounded-(--radius-md) bg-foreground px-3 py-2 text-left text-(length:--text-label) font-normal";

/** Classes per variant: width cap, line height and text colour. */
const CONTENT_VARIANT_CLASSES: Record<TooltipContentVariant, string> = {
  help: "max-w-80 leading-relaxed text-card",
  navHint:
    "max-w-[min(280px,calc(100vw-32px))] leading-(--leading-body) text-on-ink pointer-events-none",
};

/** Distance kept from the viewport edges, per variant. */
const CONTENT_COLLISION_PADDING: Record<TooltipContentVariant, number> = {
  help: 24,
  navHint: 16,
};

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

/** Props of {@link TooltipAnchor}. */
export interface TooltipAnchorProps extends React.ComponentProps<typeof TooltipPrimitive.Trigger> {
  /**
   * Whether the bubble joins the child's accessible description. Pass false
   * when the child already describes itself with the same sentence (the
   * nav-hint variant), so a screen reader reads it once. Defaults to true.
   */
  describedByBubble?: boolean;
}

/** Props the anchor's inner slot receives from Radix's trigger. */
interface AnchorSlotProps extends React.ComponentProps<typeof SlotPrimitive.Root> {
  /** Whether to keep the bubble's id that Radix put in `aria-describedby`. */
  keepBubbleDescription: boolean;
}

/**
 * Passes Radix's trigger props on to the real child, dropping the bubble's id
 * from `aria-describedby` when asked; the child's own value is merged later by
 * the inner Slot.
 */
function AnchorSlot({
  keepBubbleDescription,
  "aria-describedby": bubbleDescription,
  ...props
}: AnchorSlotProps) {
  return (
    <SlotPrimitive.Root
      aria-describedby={keepBubbleDescription ? bubbleDescription : undefined}
      {...props}
    />
  );
}

/**
 * An unstyled trigger for an element that is not the "?" help button: it adds
 * no element and no class, and hands the tooltip's hover, focus and Esc
 * behaviour to its single child.
 */
function TooltipAnchor({ describedByBubble = true, children, ...props }: TooltipAnchorProps) {
  return (
    <TooltipPrimitive.Trigger data-slot="tooltip-anchor" asChild {...props}>
      <AnchorSlot keepBubbleDescription={describedByBubble}>{children}</AnchorSlot>
    </TooltipPrimitive.Trigger>
  );
}

/** Props of {@link TooltipContent}. */
export interface TooltipContentProps extends React.ComponentProps<typeof TooltipPrimitive.Content> {
  /** Which bubble to draw; the "?" help bubble by default. */
  variant?: TooltipContentVariant;
}

/** The bubble, above its trigger by default, rendered into document.body. */
function TooltipContent({
  className,
  variant = "help",
  side = "top",
  align = variant === "navHint" ? "center" : "start",
  sideOffset = 6,
  alignOffset = variant === "navHint" ? 0 : -10,
  children,
  ...props
}: TooltipContentProps) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        data-variant={variant}
        aria-hidden={variant === "navHint" ? true : undefined}
        side={side}
        align={align}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        collisionPadding={CONTENT_COLLISION_PADDING[variant]}
        className={cn(CONTENT_BASE, CONTENT_VARIANT_CLASSES[variant], className)}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow className="fill-foreground" width={8} height={4} />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipAnchor, TooltipContent, TooltipTrigger };

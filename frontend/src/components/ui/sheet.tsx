import type * as React from "react";
import { X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";

import { cn } from "@/lib/utils";

/*
 * shadcn/ui Sheet on the radix-ui Dialog already in the dependencies
 * (design/system sheet.md): a side panel over the page. Radix gives it
 * `role="dialog"`, `aria-modal`, `aria-labelledby` and `aria-describedby`, the
 * focus trap, Esc, a click on the mask to close, and focus back on the
 * trigger. The mask is 60% of the dialogs' overlay token, the prototype
 * drawer's black 30%, and does not blur; the close button is the dialogs' own
 * look (prototype-headings-dialog ui-design §Sheet 的改動). The panel slides in
 * on --dur-normal with --ease-standard only under motion-safe. The prototype
 * switches sides at its breakpoint; here the caller passes `side` for the
 * viewport.
 */

/** Where the panel comes from: the right edge (≥768px) or the bottom (≤767px). */
export const sheetSideValues = ["right", "bottom"] as const;

export type SheetSide = (typeof sheetSideValues)[number];

const sideClasses = {
  right: "inset-y-0 right-0 h-full w-full max-w-120 border-l motion-safe:animate-sheet-in-right",
  bottom:
    "inset-x-0 bottom-0 h-[72vh] w-full rounded-t-(--radius-xl) border-t motion-safe:animate-sheet-in-bottom",
} satisfies Record<SheetSide, string>;

/** The sheet's root; holds whether it is open. */
function Sheet(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="sheet" {...props} />;
}

/** The button that opens the sheet; focus returns to it on close. */
function SheetTrigger(props: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

/** Any element that closes the sheet. */
function SheetClose(props: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="sheet-close" {...props} />;
}

/** The mask behind the panel; clicking it closes the sheet. */
function SheetOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="sheet-overlay"
      className={cn("fixed inset-0 z-(--z-modal) bg-overlay/60", className)}
      {...props}
    />
  );
}

/** Props of {@link SheetContent}. */
export interface SheetContentProps extends React.ComponentProps<typeof DialogPrimitive.Content> {
  /** Which edge the panel comes from; `right` when omitted. */
  side?: SheetSide;
  /** Accessible name of the close button in the top corner; it takes focus first. */
  closeLabel: string;
}

/** The panel, with its mask, in a portal. */
function SheetContent({
  className,
  children,
  side = "right",
  closeLabel,
  ...props
}: SheetContentProps) {
  return (
    <DialogPrimitive.Portal data-slot="sheet-portal">
      <SheetOverlay />
      <DialogPrimitive.Content
        data-slot="sheet-content"
        data-side={side}
        className={cn(
          "fixed z-(--z-modal) flex flex-col border-border bg-card text-card-foreground shadow-(--shadow-xl) outline-none",
          sideClasses[side],
          className,
        )}
        {...props}
      >
        <DialogPrimitive.Close
          aria-label={closeLabel}
          title={closeLabel}
          className="absolute top-(--space-lg) right-(--space-lg) inline-flex size-8 cursor-pointer items-center justify-center rounded-(--radius-md) border border-border bg-transparent text-muted-foreground outline-none hover:bg-surface-subtle hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <X aria-hidden="true" className="size-4" />
        </DialogPrimitive.Close>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/** The title block, divided from the body; leaves room for the close button. */
function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn(
        "flex shrink-0 flex-col gap-0.5 border-b border-border p-(--space-lg) pr-(--space-3xl)",
        className,
      )}
      {...props}
    />
  );
}

/** The sheet's name, in the display serif. */
function SheetTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "font-heading text-xl leading-(--leading-normal) font-bold text-foreground",
        className,
      )}
      {...props}
    />
  );
}

/** The sheet's subtitle, announced after its name. */
function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-(length:--text-meta) text-muted-foreground", className)}
      {...props}
    />
  );
}

/** The scrolling content area that the page fills. */
function SheetBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-body"
      className={cn("min-h-0 flex-1 overflow-y-auto p-(--space-lg)", className)}
      {...props}
    />
  );
}

export {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetOverlay,
  SheetTitle,
  SheetTrigger,
};

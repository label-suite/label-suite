import type * as React from "react";
import { X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";

import { cn } from "@/lib/utils";

/*
 * shadcn/ui Dialog on the radix-ui package already in the dependencies
 * (sidebar-nav design D9): focus moves inside and stays there, Esc and a click
 * outside close it, and focus returns to the trigger. Colours come from the
 * mapping layer only. The look is the prototype's `shared/modal.css`
 * (prototype-headings-dialog design D3) and is written here alone: the mask
 * darkens and blurs the page in both themes, the width is `size`, and the line
 * above the actions is `divided`; no caller restyles these parts
 * (src/styles/shared-look.test.ts). There are no open/close animations, so
 * reduced motion has nothing to turn off.
 */

/** The dialog's widths: 400, 520 and 760 pixels, and 1280 or 92% of the window. */
export const dialogSizeValues = ["sm", "default", "lg", "xl"] as const;

export type DialogSize = (typeof dialogSizeValues)[number];

/* All but `xl` keep --space-md free on each side of a narrow window. */
const sizeClasses = {
  sm: "w-[calc(100%-var(--space-xl))] max-w-100",
  default: "w-[calc(100%-var(--space-xl))] max-w-130",
  lg: "w-[calc(100%-var(--space-xl))] max-w-190",
  xl: "w-[92vw] max-w-320",
} satisfies Record<DialogSize, string>;

/** The dialog's root; holds whether it is open. */
function Dialog(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

/** The button that opens the dialog; focus returns to it on close. */
function DialogTrigger(props: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

/** Renders the dialog into document.body. */
function DialogPortal(props: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

/** Any element that closes the dialog. */
function DialogClose(props: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

/** The mask behind the dialog; clicking it closes the dialog. */
function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn("fixed inset-0 z-(--z-modal) bg-overlay backdrop-blur-xs", className)}
      {...props}
    />
  );
}

/** Props of {@link DialogContent}. */
export interface DialogContentProps extends React.ComponentProps<typeof DialogPrimitive.Content> {
  /**
   * Accessible name of an icon-only close button in the top corner. It comes
   * first in the dialog, so focus starts on it; without it there is no button.
   */
  closeLabel?: string;
  /** How wide the panel gets; `default` when omitted. */
  size?: DialogSize;
}

/** The dialog panel, with its overlay, in a portal. */
function DialogContent({
  className,
  children,
  closeLabel,
  size = "default",
  ...props
}: DialogContentProps) {
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        data-size={size}
        data-closable={closeLabel === undefined ? undefined : ""}
        className={cn(
          "group/dialog fixed top-1/2 left-1/2 z-(--z-modal) grid max-h-[calc(100vh-var(--space-2xl))] -translate-x-1/2 -translate-y-1/2 gap-(--space-md) overflow-y-auto rounded-(--radius-xl) border border-border bg-card p-(--space-xl) text-card-foreground shadow-(--shadow-xl) outline-none",
          sizeClasses[size],
          className,
        )}
        {...props}
      >
        {closeLabel === undefined ? null : (
          <DialogPrimitive.Close
            aria-label={closeLabel}
            title={closeLabel}
            className="absolute top-(--space-xl) right-(--space-xl) inline-flex size-8 cursor-pointer items-center justify-center rounded-(--radius-md) border border-border bg-transparent text-muted-foreground outline-none hover:bg-surface-subtle hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <X aria-hidden="true" className="size-4" />
          </DialogPrimitive.Close>
        )}
        {children}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

/** The title and optional description; room is left beside them only for a close button. */
function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn(
        "flex flex-col gap-(--space-sm) group-data-closable/dialog:pr-(--space-2xl)",
        className,
      )}
      {...props}
    />
  );
}

/** Props of {@link DialogFooter}. */
export interface DialogFooterProps extends React.ComponentProps<"div"> {
  /** Draws a line above the actions, --space-lg from what is above and below it. */
  divided?: boolean;
}

/**
 * The actions row: side by side on the right at every width, in DOM order
 * (cancel, then confirm), so Tab follows what is seen. An action that does not
 * fit moves to the next line whole.
 */
function DialogFooter({ className, divided = false, ...props }: DialogFooterProps) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-wrap justify-end gap-(--space-sm)",
        // The parent's --space-md gap plus this margin is --space-lg.
        divided && "mt-(--space-sm) border-t border-border pt-(--space-lg)",
        className,
      )}
      {...props}
    />
  );
}

/** The dialog's name; every dialog needs one. */
function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("font-heading text-xl leading-(--leading-snug) font-bold", className)}
      {...props}
    />
  );
}

/** The dialog's description, announced after its name. */
function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-(length:--text-caption) leading-(--leading-body-zh) text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};

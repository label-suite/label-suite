import type * as React from "react";
import { ChevronDown } from "lucide-react";
import { Accordion as AccordionPrimitive } from "radix-ui";

import { cn } from "@/lib/utils";

/*
 * shadcn/ui Accordion on the radix-ui package already in the dependencies
 * (design/system accordion.md; task-new-output-settings ui-design §共用層異動).
 * Always `type="multiple"`: the panels open and close independently, as the
 * canon says, never as an exclusive accordion. Radix draws each trigger as a
 * native `<button>` with `aria-expanded` and `aria-controls`, so Enter and
 * Space work without script; the content is a `role="region"` named by its
 * trigger, and a closed panel is unmounted, so its fields leave the Tab order.
 *
 * The look follows accordion.md through the mapping layer only: the item a
 * `--border` frame with the `--radius-md` corner; the header row the
 * `--surface-subtle` fill (the canon's slate-50), `--accent` on hover (the
 * canon's primary soft background), 600-weight `--foreground` title and a
 * `--muted-foreground` chevron that turns -90deg when closed. The canon has
 * no focus style (design-gaps G-05); this adds a 2px `--ring` outline inside
 * the row, as task-config.css draws it. There is no height animation; only the
 * chevron turns on `--dur-fast`, and reduced motion drops that too.
 */

/** Props of {@link Accordion}: Radix's multiple-mode props, without `type`. */
export interface AccordionProps extends Omit<AccordionPrimitive.AccordionMultipleProps, "type"> {
  /** Extra classes for the stack of panels. */
  className?: string;
}

/** A stack of panels that open and close independently. */
function Accordion({ className, ...props }: AccordionProps) {
  return (
    <AccordionPrimitive.Root
      type="multiple"
      data-slot="accordion"
      className={cn("flex flex-col gap-(--space-md)", className)}
      {...props}
    />
  );
}

/** One panel: a header row and its content. `value` identifies it in the stack. */
function AccordionItem({
  className,
  ...props
}: React.ComponentProps<typeof AccordionPrimitive.Item>) {
  return (
    <AccordionPrimitive.Item
      data-slot="accordion-item"
      className={cn("overflow-hidden rounded-(--radius-md) border border-border", className)}
      {...props}
    />
  );
}

/** The header row: a native button that opens and closes its panel, chevron on the right. */
function AccordionTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof AccordionPrimitive.Trigger>) {
  return (
    <AccordionPrimitive.Header className="flex">
      <AccordionPrimitive.Trigger
        data-slot="accordion-trigger"
        className={cn(
          "group/accordion-trigger flex flex-1 cursor-pointer items-center gap-(--space-sm) bg-surface-subtle px-(--space-md) py-3 text-left text-(length:--text-caption) font-semibold text-foreground transition-colors duration-(--dur-fast) outline-none hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid motion-reduce:transition-none data-[state=open]:border-b data-[state=open]:border-border",
          className,
        )}
        {...props}
      >
        {children}
        <ChevronDown
          aria-hidden="true"
          className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-(--dur-fast) group-data-[state=closed]/accordion-trigger:-rotate-90 motion-reduce:transition-none"
        />
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  );
}

/** The panel's content: a region named by its header, gone while the panel is closed. */
function AccordionContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof AccordionPrimitive.Content>) {
  return (
    <AccordionPrimitive.Content data-slot="accordion-content" {...props}>
      <div className={cn("p-(--space-md)", className)}>{children}</div>
    </AccordionPrimitive.Content>
  );
}

export { Accordion, AccordionContent, AccordionItem, AccordionTrigger };

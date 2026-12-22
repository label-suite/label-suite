import type { ComponentProps } from "react";

import { Label } from "@/components/ui/label";

/**
 * A label of the sampling editor, in the look of the prototype's
 * `.field-label` (ui-design §版面與控制項對照): the fields' names and, with
 * `asChild` on a paragraph, the metric groups' titles.
 */
export function SamplingFieldLabel(props: ComponentProps<typeof Label>) {
  return (
    <Label
      className="text-(length:--text-label) leading-normal font-semibold tracking-wide text-muted-foreground uppercase"
      {...props}
    />
  );
}

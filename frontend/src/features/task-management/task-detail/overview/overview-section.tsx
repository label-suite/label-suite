import type * as React from "react";
import { useId } from "react";

import { Card } from "@/components/ui/card";

/** Props of {@link OverviewSection}. */
export interface OverviewSectionProps {
  /** The section's h2 text. */
  title: string;
  /** The blocks inside the card. */
  children: React.ReactNode;
}

/**
 * The overview's card (ui-design §元件樹 OverviewSection; the prototype's
 * `.panel`): a section named by its h2, holding the six blocks in order.
 */
export function OverviewSection({ title, children }: OverviewSectionProps) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId}>
      <Card className="gap-(--space-md) px-(--space-lg)">
        <h2 id={headingId} className="text-(length:--text-body) font-bold text-foreground">
          {title}
        </h2>
        {children}
      </Card>
    </section>
  );
}

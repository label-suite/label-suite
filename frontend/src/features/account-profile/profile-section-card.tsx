import { useId, type ReactNode } from "react";

import { Card } from "@/components/ui/card";

/** Props of {@link ProfileSectionCard}. */
export interface ProfileSectionCardProps {
  /** The section's anchor id, the prototype's section id (`profile-section`). */
  id: string;
  /** The h2 text that names the section. */
  title: string;
  /** The line under the title; a locked section leaves it out. */
  description?: string;
  /** The section's content. */
  children?: ReactNode;
}

/**
 * One profile section (ui-design.md §元件樹, §a11y): a `section` named by its
 * own h2, drawn on the shared Card with the title and description of the
 * prototype's `.section-card`.
 */
export function ProfileSectionCard({ id, title, description, children }: ProfileSectionCardProps) {
  const titleId = useId();

  return (
    <section id={id} aria-labelledby={titleId} className="scroll-mt-(--space-lg)">
      <Card className="gap-(--space-lg) rounded-(--radius-lg) px-(--space-md) py-(--space-lg) md:px-(--space-xl)">
        <div className="flex flex-col gap-(--space-xs)">
          <h2 id={titleId} className="text-(length:--text-h3) font-semibold text-foreground">
            {title}
          </h2>
          {description === undefined ? null : (
            <p className="text-(length:--text-caption) text-muted-foreground">{description}</p>
          )}
        </div>
        {children}
      </Card>
    </section>
  );
}

import { useId, type ReactNode } from "react";

/** Props of {@link SegmentBlock}. */
export interface SegmentBlockProps {
  /** The text's name; null for a single item, which has no small title. */
  name: string | null;
  /** The text block. */
  children: ReactNode;
}

/**
 * One text of an item pair under its name (ui-design §兩塊原文): the name as
 * typed, whole and wrapping, titles the group, 8px above the block. A single
 * item's text is drawn alone, as it always was. No segment number is shown.
 */
export function SegmentBlock({ name, children }: SegmentBlockProps) {
  const id = useId();
  if (name === null) return children;
  return (
    <div
      role="group"
      aria-labelledby={id}
      data-testid="preview-segment"
      className="flex min-w-0 flex-col gap-(--space-sm)"
    >
      <span
        id={id}
        data-testid="preview-item-name"
        className="text-(length:--text-label) font-semibold [overflow-wrap:anywhere] text-muted-foreground"
      >
        {name}
      </span>
      {children}
    </div>
  );
}

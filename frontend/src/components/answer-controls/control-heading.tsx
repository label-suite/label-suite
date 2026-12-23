import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** The level of a control's small headings: 5 in a preview, 3 under the h2 of an answer block. */
export type ControlHeadingLevel = 3 | 5;

const TAGS = { 2: "h2", 3: "h3", 4: "h4", 5: "h5" } as const;

/** Props of {@link ControlHeading}. */
export interface ControlHeadingProps {
  /** The heading's level. */
  level: keyof typeof TAGS;
  /** The heading's words. */
  children: ReactNode;
  /** Its id, for what it names. */
  id?: string;
  /** Its data-testid. */
  testId?: string;
  /** Extra classes. */
  className?: string;
}

/** A small heading inside an answer control: dark, bold caption text (#1177). */
export function ControlHeading({ level, children, id, testId, className }: ControlHeadingProps) {
  const Heading = TAGS[level];
  return (
    <Heading
      id={id}
      data-testid={testId}
      className={cn(
        "text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground",
        className,
      )}
    >
      {children}
    </Heading>
  );
}

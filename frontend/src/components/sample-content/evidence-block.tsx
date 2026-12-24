import { useId, type ReactNode } from "react";

/** One background field. */
export interface EvidenceField {
  /** The field's name in the dataset. */
  name: string;
  /** What the field holds, drawn by the caller. */
  content: ReactNode;
}

/** Props of {@link EvidenceBlock}. */
export interface EvidenceBlockProps {
  /** The block's title. */
  title: string;
  /** The title's level in the page's outline. */
  headingLevel: 2 | 3 | 4;
  /** One entry per background field; the caller draws nothing when there are none. */
  blocks: readonly EvidenceField[];
  /** The data-testid of the block. */
  testId?: string;
}

const HEADINGS = { 2: "h2", 3: "h3", 4: "h4" } as const;

/**
 * 「背景參考 (Evidence)」 above an item's own text: each background field under
 * its name, in the order given. It reads no locale file.
 */
export function EvidenceBlock({ title, headingLevel, blocks, testId }: EvidenceBlockProps) {
  const id = useId();
  const Heading = HEADINGS[headingLevel];
  return (
    <section aria-labelledby={id} data-testid={testId} className="flex flex-col gap-(--space-sm)">
      <Heading
        id={id}
        className="text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground"
      >
        {title}
      </Heading>
      {blocks.map(({ name, content }, index) => (
        <div key={index} className="flex flex-col gap-(--space-xs)">
          <span className="text-(length:--text-label) font-semibold text-muted-foreground">
            {name}
          </span>
          {content}
        </div>
      ))}
    </section>
  );
}

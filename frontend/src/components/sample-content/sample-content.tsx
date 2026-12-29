import { cn } from "@/lib/utils";

/** What one field of an item shows. */
export type SampleContentValue =
  | {
      /** Plain text, whole or already cut by the caller. */
      kind: "text";
      /** The text. */
      text: string;
    }
  | {
      /** A value that is not text, as the file or the server wrote it. */
      kind: "raw";
      /** The value's own writing; it is not read again. */
      text: string;
    }
  | {
      /** The field has no value. */
      kind: "empty";
      /** The line that says so; an empty block without it. */
      note?: string;
    }
  | {
      /** The value was left out on purpose. */
      kind: "omitted";
      /** Why nothing is shown. */
      note: string;
    };

/** Props of {@link SampleContent}. */
export interface SampleContentProps {
  /** What to show. */
  content: SampleContentValue;
  /** Whether the text has a frame of its own; false inside a card. True by default. */
  framed?: boolean;
  /** The data-testid of the text block. */
  testId?: string;
}

const TEXT =
  "text-(length:--text-caption) leading-(--leading-body) whitespace-pre-wrap text-foreground";
const FRAME = "min-h-10 rounded-(--radius-md) border border-border bg-card px-4 py-3.5 break-words";
/** Without a frame a line may break anywhere, so the card never scrolls sideways. */
const BARE = "[overflow-wrap:anywhere]";

/**
 * One field of an item, shown as text and nothing else: no HTML, no Markdown
 * and no link is read out of it. The line breaks stay. The words around it come
 * from the caller; it reads no locale file.
 */
export function SampleContent({ content, framed = true, testId }: SampleContentProps) {
  const block = cn(TEXT, framed ? FRAME : BARE);
  switch (content.kind) {
    case "text":
      return (
        <p data-testid={testId} className={block}>
          {content.text}
        </p>
      );
    case "raw":
      return (
        <p data-testid={testId} className={cn(block, "font-mono")}>
          {content.text}
        </p>
      );
    case "empty":
      return (
        <p
          data-testid={testId}
          data-empty="true"
          className={cn(block, content.note !== undefined && "text-muted-foreground")}
        >
          {content.note}
        </p>
      );
    case "omitted":
      return (
        <p data-testid={testId} data-omitted="true" className={cn(block, "text-muted-foreground")}>
          {content.note}
        </p>
      );
  }
}

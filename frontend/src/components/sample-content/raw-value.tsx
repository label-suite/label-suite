/** Props of {@link RawValue}. */
export interface RawValueProps {
  /** What the content is, which also folds it away. */
  title: string;
  /** The value's own writing; it is not read again. */
  text: string;
}

/**
 * A raw value that can be folded away (dialogue-answering ui-design §沒有設定對話串
 * 欄位): open at first, whole, in the mono font, as text and nothing else. The
 * browser folds it itself and keeps whether it is open. The words come from the
 * caller; it reads no locale file.
 */
export function RawValue({ title, text }: RawValueProps) {
  return (
    <details open data-testid="raw-value" className="min-w-0 text-foreground">
      <summary className="min-h-6 cursor-pointer rounded-(--radius-sm) text-(length:--text-caption) leading-(--leading-body-zh) outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid">
        {title}
      </summary>
      <p
        data-testid="raw-value-content"
        className="mt-(--space-sm) font-mono text-(length:--text-meta) leading-(--leading-body) [overflow-wrap:anywhere] whitespace-pre-wrap"
      >
        {text}
      </p>
    </details>
  );
}

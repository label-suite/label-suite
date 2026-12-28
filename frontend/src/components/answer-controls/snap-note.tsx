import { canFindWords } from "./snap-selection";

/** Props of {@link SnapNote}. */
export interface SnapNoteProps {
  /** Where a drag lands: `word` or `character`. */
  snap: string;
  /** The interface language, for word snapping. */
  locale: string;
  /** What to say where words cannot be found; absent for nothing. */
  children?: string;
}

/**
 * How a selection feels where the browser cannot find words (04-02 §序列標註
 * 第 9 條): one muted line, never a warning, because the answer is as good.
 */
export function SnapNote({ snap, locale, children }: SnapNoteProps) {
  if (children === undefined || snap !== "word" || canFindWords(locale)) return null;
  return (
    <p role="note" className="text-(length:--text-label) text-muted-foreground">
      {children}
    </p>
  );
}

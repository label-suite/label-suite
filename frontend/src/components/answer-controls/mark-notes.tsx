/** Props of {@link MarkNotes}. */
export interface MarkNotesProps {
  /** One sentence for each reason a mark is not drawn, in order; nothing is drawn without any. */
  sentences: readonly string[];
}

/**
 * How many marks are kept in the list and in the answer without being drawn
 * (dialogue-answering ui-design §帶不進去或畫不出來的). They are not lost, so it
 * is a small line each and no Alert, which is for what was not brought in.
 */
export function MarkNotes({ sentences }: MarkNotesProps) {
  if (sentences.length === 0) return null;
  return (
    <div
      role="status"
      data-testid="mark-notes"
      className="flex flex-col gap-1.5 text-(length:--text-label) leading-(--leading-body-zh) text-error"
    >
      {sentences.map((sentence) => (
        <p key={sentence}>{sentence}</p>
      ))}
    </div>
  );
}

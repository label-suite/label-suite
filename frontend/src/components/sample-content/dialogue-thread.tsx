/** One turn as it is drawn; what it says and where it stands is the page's. */
export interface ThreadTurn {
  /** The turn's number on the page. */
  number: string;
  /** Who speaks; null when nobody is named. */
  speaker: string | null;
  /** The text to show; "" when the turn has none. */
  text: string;
  /** It replies to another turn. */
  indented: boolean;
}

/** Props of {@link DialogueThread}. */
export interface DialogueThreadProps {
  /** The turns shown, in order. */
  turns: readonly ThreadTurn[];
  /** The page's line about the turns it left out; absent, none was. */
  more?: string;
}

/**
 * A confirmed dialogue, one turn per row (ui-design §預覽的共通規則; Q14): the
 * number, the speaker and the text. A turn replying to another is indented.
 * It reads no locale file and does not judge who replies to whom.
 */
export function DialogueThread({ turns, more }: DialogueThreadProps) {
  return (
    <ol
      data-testid="dialogue-thread-preview"
      className="flex flex-col gap-(--space-xs) rounded-(--radius-md) border border-border bg-card px-4 py-3.5 text-(length:--text-caption)"
    >
      {turns.map((turn, index) => (
        <li
          key={index}
          data-testid="dialogue-thread-row"
          data-root={turn.indented ? "false" : "true"}
          className={
            turn.indented ? "flex gap-(--space-sm) pl-(--space-lg)" : "flex gap-(--space-sm)"
          }
        >
          <span data-testid="dialogue-utt-id" className="shrink-0 text-muted-foreground">
            {turn.number}
          </span>
          {turn.speaker === null ? null : (
            <span data-testid="dialogue-speaker" className="shrink-0 font-semibold text-foreground">
              {turn.speaker}
            </span>
          )}
          <span
            data-testid="dialogue-text"
            className="min-w-0 break-words whitespace-pre-wrap text-foreground"
          >
            {turn.text}
          </span>
        </li>
      ))}
      {more === undefined ? null : <li className="text-muted-foreground">{more}</li>}
    </ol>
  );
}

import { useTranslation } from "react-i18next";

import type { PreviewTurn } from "../preview-text";

/** Props of {@link DialogueThread}. */
export interface DialogueThreadProps {
  /** The turns shown. */
  turns: readonly PreviewTurn[];
  /** How many turns were not brought back (M11). */
  hidden: number;
}

/**
 * A confirmed dialogue, one turn per row (ui-design §預覽的共通規則; Q14): the
 * turn id, the speaker and the text. A turn replying to another is indented;
 * a root turn (no reply-to value) is not. When turns were left out, a last
 * muted row says how many (M11) instead of cutting them silently.
 */
export function DialogueThread({ turns, hidden }: DialogueThreadProps) {
  const { t } = useTranslation("taskNew");
  return (
    <ol
      data-testid="dialogue-thread-preview"
      className="flex flex-col gap-(--space-xs) rounded-(--radius-md) border border-border bg-card px-4 py-3.5 text-(length:--text-caption)"
    >
      {turns.map((turn, index) => (
        <li
          key={index}
          data-testid="dialogue-thread-row"
          data-root={turn.root ? "true" : "false"}
          className={turn.root ? "flex gap-(--space-sm)" : "flex gap-(--space-sm) pl-(--space-lg)"}
        >
          <span data-testid="dialogue-utt-id" className="shrink-0 text-muted-foreground">
            {turn.id}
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
            {turn.truncated ? `${turn.text}…` : turn.text}
          </span>
        </li>
      ))}
      {hidden > 0 ? (
        <li className="text-muted-foreground">
          {t("labelConfig.preview.moreTurns", { count: hidden })}
        </li>
      ) : null}
    </ol>
  );
}

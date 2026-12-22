import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import { cssVar } from "./css-vars";

/** One listed mark. */
export interface MarkedSpan {
  /** The type's name. */
  label: string;
  /** The marked text. */
  text: string;
  /** Its half-open offsets. */
  start: number;
  /** One past its last character. */
  end: number;
  /** The type's colour to paint. */
  color: string;
}

/** Props of {@link MarkedSpanList}. */
export interface MarkedSpanListProps {
  /** The list's heading. */
  title: string;
  /** The marks, in the order added; the list is not drawn without any. */
  spans: readonly MarkedSpan[];
  /** Delete the mark at `index`. */
  onDelete: (index: number) => void;
}

/**
 * The marked list under a span preview (ui-design §八種預覽互動): each row is
 * the type badge in its colour, the text, `(start, end)` in the monospace font
 * and 「刪除」, on a subtle fill without a border; at most 160px high, scrolling
 * beyond. Drawn only when there is a mark.
 */
export function MarkedSpanList({ title, spans, onDelete }: MarkedSpanListProps) {
  const { t } = useTranslation("taskNew");
  if (spans.length === 0) return null;
  return (
    <div className="flex flex-col gap-(--space-xs)">
      <h5 className="text-(length:--text-label) font-semibold text-muted-foreground">{title}</h5>
      <ul className="flex max-h-40 flex-col gap-(--space-xs) overflow-y-auto">
        {spans.map((span, index) => (
          <li
            key={`${String(index)}-${String(span.start)}-${String(span.end)}`}
            className="flex items-center gap-(--space-sm) rounded-(--radius-md) bg-surface-subtle px-2.5 py-1 text-(length:--text-caption) leading-(--leading-body-zh)"
          >
            <span
              style={cssVar("--badge-color", span.color)}
              className="rounded-(--radius-sm) bg-(--badge-color) px-1.5 py-px text-(length:--text-label) font-bold text-primary-foreground"
            >
              {span.label}
            </span>
            <span className="min-w-0 flex-1 truncate text-foreground">{span.text}</span>
            <span className="font-mono text-(length:--text-label) text-muted-foreground">{`(${String(span.start)}, ${String(span.end)})`}</span>
            <Button
              type="button"
              variant="error-outline"
              size="2xs"
              onClick={() => {
                onDelete(index);
              }}
            >
              {t("labelConfig.preview.delete")}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

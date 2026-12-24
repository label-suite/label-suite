import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";

import { namedMarks, type OverlapMessage, type Refusal } from "./overlap-refusal";
import { type SourceItem, textAt } from "./source-text";

/** Props of {@link SpanRejection}. */
export interface SpanRejectionProps {
  /** The refused selection with the marks in its way; null when nothing is refused. */
  refusal: Refusal | null;
  /** The texts, in segment order. */
  items: readonly SourceItem[];
  /** The page's own sentence, with long texts cut; the previews' sentence when absent. */
  message?: OverlapMessage;
}

/**
 * The refused-selection row of the span controls (ui-design §八種預覽互動; M4):
 * the error Alert (`--color-error*`, never the prototype's missing
 * `--color-danger*`) with `role="alert"`, so the refusal is read out and does
 * not rely on the red colour alone.
 */
export function SpanRejection({ refusal, items, message }: SpanRejectionProps) {
  const { t } = useTranslation("answerControls");
  if (refusal === null) return null;
  const list = () =>
    refusal.blocking
      .map((mark) => t("overlapItem", { label: mark.label, text: textAt(items, mark) }))
      .join("、");
  return (
    <Alert variant="error" role="alert" data-testid="sequence-span-overlap-error">
      <AlertDescription>
        {message === undefined
          ? t("overlap", { list: list() })
          : message(namedMarks(refusal, items))}
      </AlertDescription>
    </Alert>
  );
}

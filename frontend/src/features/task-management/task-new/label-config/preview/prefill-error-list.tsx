import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";

import type { RejectedAnnotation } from "../prefill/check-prefill-positions";

/** Props of {@link PrefillErrorList}. */
export interface PrefillErrorListProps {
  /** The rejected pre-annotations of this preview, in order; nothing is drawn without any. */
  rejected: readonly RejectedAnnotation[];
  /** The input texts' names in segment order; null (or absent) for a single item's text. */
  itemNames?: readonly (string | null)[];
}

/** The sentence for one refused pre-annotation: its place and why, never its label or text. */
function sentence(
  { segment, start, end, reason }: RejectedAnnotation,
  itemNames: readonly (string | null)[],
  t: TFunction<"taskNew">,
): string {
  if (reason === "missingSegment") {
    return t("labelConfig.preview.prefillRejectedNoSegment", { start, end });
  }
  if (reason === "unknownSegment") {
    return t("labelConfig.preview.prefillRejectedNoSuchSegment", { start, end });
  }
  const name = typeof segment === "number" ? (itemNames[segment] ?? null) : null;
  return name === null
    ? t("labelConfig.preview.prefillRejected", { start, end })
    : t("labelConfig.preview.prefillRejectedInItem", { name, start, end });
}

/**
 * The pre-annotations the position check refused (ui-design §從資料集帶入
 * 「預標記位置超出原文」; S162; clarification Q12; pair-segment-positions
 * clarification Q4): under the preview's text, one line each in an error Alert
 * (alert-banner.md, as SpanRejection), worded by its reason; an item pair's
 * out-of-range one names its text. Only the preview record is checked, so no
 * row is named. It never blocks 「下一步」; the rest loads as usual.
 */
export function PrefillErrorList({ rejected, itemNames = [] }: PrefillErrorListProps) {
  const { t } = useTranslation("taskNew");
  if (rejected.length === 0) return null;
  return (
    <Alert variant="error" role="status" data-testid="prefill-error-list">
      <AlertDescription>
        <ul className="flex flex-col gap-(--space-xs)">
          {rejected.map((item, index) => (
            <li key={index} data-testid="sequence-span-prefill-error">
              {sentence(item, itemNames, t)}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

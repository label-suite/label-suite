import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";

import type { RejectedAnnotation } from "../prefill/check-prefill-positions";

/** Props of {@link PrefillErrorList}. */
export interface PrefillErrorListProps {
  /** The rejected pre-annotations of this preview, in order; nothing is drawn without any. */
  rejected: readonly RejectedAnnotation[];
}

/**
 * The pre-annotations the position check refused (ui-design §從資料集帶入
 * 「預標記位置超出原文」; S162; clarification Q12): under the preview's text,
 * one line each in an error Alert (alert-banner.md, as SpanRejection). Only
 * the preview record is checked, so no row is named. It never blocks
 * 「下一步」; the rest loads as usual.
 */
export function PrefillErrorList({ rejected }: PrefillErrorListProps) {
  const { t } = useTranslation("taskNew");
  if (rejected.length === 0) return null;
  return (
    <Alert variant="error" role="status" data-testid="prefill-error-list">
      <AlertDescription>
        <ul className="flex flex-col gap-(--space-xs)">
          {rejected.map((item, index) => (
            <li key={index} data-testid="sequence-span-prefill-error">
              {t("labelConfig.preview.prefillRejected", { start: item.start, end: item.end })}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Progress } from "@/components/ui/progress";

import type { PrefillStatus as Status } from "./prefill/prefill-state";

/** Props of {@link PrefillStatus}. */
export interface PrefillStatusProps {
  /** Where the dataset prefill stands. */
  status: Status;
  /** The share read over every file, 0–100. */
  progress: number;
}

/**
 * The dataset prefill's line under the card title (ui-design §帶入讀取中、取消與失敗;
 * clarification Q25): while reading, a status line with a full-width bar;
 * when a file could not be read, an error alert that stays until step two is
 * left, with no retry. Nothing otherwise: no 「已帶入」 mark, and a cancel
 * says nothing.
 */
export function PrefillStatus({ status, progress }: PrefillStatusProps) {
  const { t } = useTranslation("taskNew");
  if (status === "reading") {
    return (
      <div role="status" data-testid="prefill-status" className="flex flex-col gap-(--space-xs)">
        <span className="text-(length:--text-label) text-muted-foreground">
          {t("labelConfig.prefill.reading")}
        </span>
        <Progress value={progress} aria-label={t("labelConfig.prefill.reading")} />
      </div>
    );
  }
  if (status === "unreadable") {
    return (
      <Alert variant="error" data-testid="prefill-status">
        <AlertDescription>{t("labelConfig.prefill.failed")}</AlertDescription>
      </Alert>
    );
  }
  return null;
}

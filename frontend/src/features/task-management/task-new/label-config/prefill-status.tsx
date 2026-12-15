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
 * left, with no retry. The status region stays mounted, so the end of the
 * reading is announced too, visually hidden: no 「已帶入」 mark on screen, and a
 * cancel says nothing.
 */
export function PrefillStatus({ status, progress }: PrefillStatusProps) {
  const { t } = useTranslation("taskNew");
  const reading = status === "reading";
  return (
    <>
      {/* One live region for the start and the end of the reading, so both are announced. */}
      <div role="status" className={reading ? "flex flex-col gap-(--space-xs)" : "sr-only"}>
        {reading ? (
          <span
            data-testid="prefill-status"
            className="text-(length:--text-label) text-muted-foreground"
          >
            {t("labelConfig.prefill.reading")}
          </span>
        ) : status === "done" || status === "failed" ? (
          t("labelConfig.prefill.done")
        ) : null}
        {reading ? (
          <Progress value={progress} aria-label={t("labelConfig.prefill.reading")} />
        ) : null}
      </div>
      {status === "unreadable" ? (
        <Alert variant="error" data-testid="prefill-status">
          <AlertDescription>{t("labelConfig.prefill.failed")}</AlertDescription>
        </Alert>
      ) : null}
    </>
  );
}

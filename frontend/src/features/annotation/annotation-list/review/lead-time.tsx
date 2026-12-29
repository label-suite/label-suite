import { useTranslation } from "react-i18next";

import type { ReviewTotalTimeData } from "@/api/generated/label-suite.schemas";

const SECONDS_PER_MINUTE = 60;

/** Props of {@link LeadTime}. */
export interface LeadTimeProps {
  /** The time the unit took so far; a row without this line has no component at all. */
  total: ReviewTotalTimeData;
}

/**
 * The total time of a review unit, the third line of 「處理狀況」 (spec 04-01
 * §審核員的處理狀況與逐列統計 第 59–64 條). The platform adds it up; one part it
 * cannot tell makes the whole unknown, never a smaller number.
 */
export function LeadTime({ total }: LeadTimeProps) {
  const { t, i18n } = useTranslation("annotationList");

  const words = (): string => {
    if (total.leadTimeMs === null) return t("review.totalTime.unknown");
    const seconds = Math.round(total.leadTimeMs / 1000);
    const m = Math.floor(seconds / SECONDS_PER_MINUTE);
    const s = seconds % SECONDS_PER_MINUTE;
    if (m === 0) return t("review.totalTime.seconds", { s });
    // 「2 分 5 秒」, but `2m 05s`.
    const padded = i18n.language === "en" ? String(s).padStart(2, "0") : s;
    return t("review.totalTime.minutes", { m, s: padded });
  };

  return (
    <span
      data-testid="list-summary-lead-time"
      className="font-mono text-(length:--text-label) text-muted-foreground"
    >
      <span className="sr-only">{t("review.totalTime.name")}</span> {words()}
    </span>
  );
}

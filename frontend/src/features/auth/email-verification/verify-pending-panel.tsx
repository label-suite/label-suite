import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/ui/skeleton";

/**
 * The landing card's content while the link is being checked (self-register
 * clarification D12, ui-design §畫面狀態 › 驗證連結落地頁 loading): a skeleton
 * shaped like the result panel that replaces it (icon, line, hint, link), so
 * the card does not jump. Announced once as 「載入中」; no new copy.
 */
export function VerifyPendingPanel() {
  const { t } = useTranslation("auth");
  return (
    <div
      role="status"
      aria-label={t("loading")}
      aria-busy="true"
      className="flex flex-col items-center gap-(--space-md) rounded-(--radius-md) border border-border px-(--space-lg) py-(--space-md)"
    >
      <Skeleton className="size-10 rounded-(--radius-full)" />
      <Skeleton className="h-5 w-32" />
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-4 w-24" />
    </div>
  );
}

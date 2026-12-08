import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/ui/skeleton";

/**
 * The matrix while it is read (role-settings ui-design §畫面狀態 loading, 低保真):
 * a header-high bar and eight row-high bars in the table's frame, so the page
 * does not jump when the table arrives. The frame is `aria-busy` and announces
 * 「載入中」; the bars themselves are hidden from assistive technology.
 */
export function MatrixSkeleton() {
  const { t } = useTranslation("admin");

  return (
    <div
      aria-busy="true"
      className="flex flex-col gap-(--space-sm) rounded-lg border border-border bg-card p-(--space-md)"
    >
      <p role="status" className="sr-only">
        {t("state.loading")}
      </p>
      <Skeleton className="h-10 w-full" />
      {Array.from({ length: 8 }, (_, row) => (
        <Skeleton key={row} className="h-9 w-full" />
      ))}
    </div>
  );
}

import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/ui/skeleton";

/** Props of {@link MatrixSkeleton}. */
export interface MatrixSkeletonProps {
  /** The shape to hold: the table, or the phone segments. */
  layout: "table" | "segments";
}

/**
 * The matrix while it is read (role-settings ui-design §畫面狀態 loading, 低保真):
 * in the table's frame a header-high bar and eight row-high bars; below 768px
 * a bar for each of the two choices and two card-high bars, and no switch.
 * The page does not jump when the matrix arrives. The frame is `aria-busy`
 * and announces 「載入中」; the bars are hidden from assistive technology.
 */
export function MatrixSkeleton({ layout }: MatrixSkeletonProps) {
  const { t } = useTranslation("admin");

  if (layout === "segments") {
    return (
      <div aria-busy="true" className="flex flex-col gap-(--space-md)">
        <p role="status" className="sr-only">
          {t("state.loading")}
        </p>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-9 w-2/3 rounded-full" />
        <Skeleton className="h-40 w-full rounded-lg" />
        <Skeleton className="h-40 w-full rounded-lg" />
      </div>
    );
  }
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

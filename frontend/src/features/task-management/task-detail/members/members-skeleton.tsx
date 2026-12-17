import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Rows of a table's skeleton. */
function SkeletonRows({ rows }: { rows: number }) {
  return (
    <div className="flex flex-col gap-(--space-sm) rounded-md border border-border p-(--space-md)">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-4 w-full" />
      ))}
    </div>
  );
}

/** A card's title and subtitle bars. */
function SkeletonHead() {
  return (
    <>
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-3 w-2/3" />
    </>
  );
}

/**
 * Member management before its first read answers (ui-design §元件樹
 * MembersSkeleton, §畫面狀態; spec task-members 「成員管理的載入中、載入失敗與
 * 沒有未儲存變更」): the three cards' shapes — the two entries side by side,
 * five list rows, two assignment rows — busy, with one 「載入中」 for screen
 * readers and no member data.
 */
export function MembersSkeleton() {
  const { t } = useTranslation("taskDetail");
  return (
    <div aria-busy="true" className="flex flex-col gap-(--space-md)">
      <p role="status" className="sr-only">
        {t("loading")}
      </p>
      <div aria-hidden="true" className="flex flex-col gap-(--space-md)">
        <Card className="gap-(--space-sm) px-(--space-lg) shadow-none">
          <SkeletonHead />
          <div className="mt-(--space-sm) grid grid-cols-1 gap-(--space-md) md:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)]">
            <SkeletonRows rows={3} />
            <SkeletonRows rows={2} />
          </div>
        </Card>
        <Card className="gap-(--space-sm) px-(--space-lg) shadow-none">
          <SkeletonHead />
          <SkeletonRows rows={5} />
        </Card>
        <Card className="gap-(--space-sm) px-(--space-lg) shadow-none">
          <SkeletonHead />
          <SkeletonRows rows={2} />
        </Card>
      </div>
    </div>
  );
}

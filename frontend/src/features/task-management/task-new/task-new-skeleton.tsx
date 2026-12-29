import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The first-arrival skeleton (ui-design §畫面狀態 loading; UXC-08): the header's
 * title and subtitle, and one card with its title row, the name field, an
 * upload-area block and the three choice groups. No step progress, form or
 * action bar until the options have answered.
 */
export function TaskNewSkeleton() {
  return (
    <div
      data-testid="task-new-skeleton"
      aria-hidden="true"
      className="flex flex-col gap-(--space-lg)"
    >
      <div className="flex flex-col gap-(--space-sm)">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-4 w-72" />
      </div>
      <Card className="gap-(--space-md) px-(--space-lg) shadow-none">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </Card>
    </div>
  );
}

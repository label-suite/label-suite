import { Skeleton } from "@/components/ui/skeleton";

/**
 * The question before its text is there: a title and three lines, the same for
 * every item, so it says nothing about the one being read. The page's own
 * status line is what a screen reader hears.
 */
export function QuestionSkeleton() {
  return (
    <div
      aria-hidden="true"
      data-testid="ws-question-skeleton"
      className="flex flex-col gap-(--space-md)"
    >
      <Skeleton className="h-5 w-24" />
      <div className="flex flex-col gap-(--space-sm)">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  );
}

import { Skeleton } from "@/components/ui/skeleton";

/** Placeholder rows for the first read. */
export const SKELETON_ROWS = 8;

/** Placeholder rows at an end whose page is being read. */
export const SKELETON_EDGE_ROWS = 3;

/** Props of {@link SampleRowSkeletons}. */
export interface SampleRowSkeletonsProps {
  /** How many; it never says anything about the samples. */
  count: number;
}

/**
 * Placeholder rows of the left column, for use inside a list: a round mark and
 * two lines, always the same size, hidden from assistive technology.
 */
export function SampleRowSkeletons({ count }: SampleRowSkeletonsProps) {
  return Array.from({ length: count }, (_, index) => (
    <li
      key={index}
      aria-hidden="true"
      data-testid="ws-sample-skeleton"
      className="flex items-start gap-2.5 px-3 py-2.5"
    >
      <Skeleton className="size-5.5 rounded-full" />
      <span className="flex flex-1 flex-col gap-1.5">
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3 w-16" />
      </span>
    </li>
  ));
}

/** The left column before its first rows are there. */
export function SampleColumnSkeleton() {
  return (
    <ul aria-hidden="true" className="flex-1 overflow-hidden p-(--space-sm)">
      <SampleRowSkeletons count={SKELETON_ROWS} />
    </ul>
  );
}

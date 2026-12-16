import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** The bars of one skeleton card: a title, then body lines (the last one short). */
const CARDS = [
  ["w-56", "w-full", "w-full", "w-2/3"],
  ["w-56", "w-full", "w-2/3"],
] as const;

/**
 * Two skeleton cards in the content area while the task or a tab is read
 * (ui-design §元件樹 OverviewSkeleton; the prototype's `#loadingSkeleton`).
 * Hidden from assistive technology; the caller announces loading once.
 */
export function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-(--space-md)" aria-hidden="true">
      {CARDS.map((bars, card) => (
        <Card key={card} className="gap-(--space-sm) px-(--space-lg) shadow-none">
          {bars.map((width, index) => (
            <Skeleton key={index} className={index === 0 ? `mb-1 h-5 ${width}` : `h-3 ${width}`} />
          ))}
        </Card>
      ))}
    </div>
  );
}

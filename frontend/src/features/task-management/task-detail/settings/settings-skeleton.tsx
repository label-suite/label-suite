import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/ui/skeleton";

const ROWS = [0, 1, 2, 3, 4, 5];
const NAV = [0, 1, 2, 3, 4];

/**
 * The settings tab's first read (ui-design §元件樹 SettingsSkeleton, §畫面狀態
 * loading; UXC-08): five bars where the navigation goes and one card shaped
 * like the basics view, busy, with one 「載入中」 for screen readers.
 */
export function SettingsSkeleton() {
  const { t } = useTranslation("taskDetail");
  return (
    <div
      aria-busy="true"
      className="grid grid-cols-1 items-start gap-(--space-md) md:grid-cols-[140px_minmax(0,1fr)] md:gap-(--space-lg)"
    >
      <p role="status" className="sr-only">
        {t("loading")}
      </p>
      <div
        data-testid="settings-skeleton-nav"
        className="flex flex-row gap-(--space-xs) overflow-hidden md:flex-col"
      >
        {NAV.map((each) => (
          <Skeleton key={each} className="h-9 w-24 shrink-0 md:w-full" />
        ))}
      </div>
      <div
        data-testid="settings-skeleton-card"
        className="flex flex-col gap-(--space-md) rounded-lg border border-border bg-card p-(--space-lg)"
      >
        <Skeleton className="h-4 w-24" />
        {ROWS.map((each) => (
          <div key={each} className="grid grid-cols-[160px_minmax(0,1fr)] gap-(--space-sm)">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        ))}
      </div>
    </div>
  );
}

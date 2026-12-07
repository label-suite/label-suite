import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** The card frame every placeholder shares with the finished sections. */
const CARD =
  "gap-(--space-md) rounded-(--radius-lg) px-(--space-md) py-(--space-lg) md:px-(--space-xl)";

/** The title and description bars at the top of every placeholder card. */
function TitleBars() {
  return (
    <div className="flex flex-col gap-(--space-xs)">
      <Skeleton className="h-4 w-25" />
      <Skeleton className="h-3.5 w-50" />
    </div>
  );
}

/**
 * A field label bar over a 42px input bar (`.skel-input`). The 42px is a
 * hardcoded exception: skeleton sizes match the loaded content and skeleton.md
 * keeps them out of the token scale.
 */
function FieldBars() {
  return (
    <div className="flex flex-col gap-1.5">
      <Skeleton className="h-3 w-16" />
      <Skeleton className="h-[42px] w-full" />
    </div>
  );
}

/**
 * The 90x40 button bar (`.skel-btn`). The 90px width is a hardcoded exception:
 * it matches the loaded button, and no size token equals it.
 */
function ButtonBar() {
  return <Skeleton className="h-10 w-[90px]" />;
}

/** Props of {@link PlaceholderCard}. */
interface PlaceholderCardProps {
  /** The bars under the title. */
  children: ReactNode;
}

/** One placeholder card, marked so tests can count the five of them. */
function PlaceholderCard({ children }: PlaceholderCardProps) {
  return (
    <Card data-testid="profile-skeleton-card" className={CARD}>
      <TitleBars />
      {children}
    </Card>
  );
}

/**
 * The page while its data loads (spec account-profile 「資料載入中顯示五個區塊的
 * 骨架」; ui-design.md §畫面狀態 整頁, §原型與規格的落差 1): five cards sized
 * like the sections they stand for. Profile and password follow the
 * prototype's `#skeletonState` (a 72px avatar circle, 42px inputs, a 90x40
 * button); preferences draw three options, notifications six rows and Google
 * one button. The container is busy and polite and holds no account data.
 */
export function ProfileSkeleton() {
  const { t } = useTranslation("profile");

  return (
    <div
      data-testid="profile-skeleton"
      aria-busy="true"
      aria-live="polite"
      className="flex flex-col gap-(--space-lg)"
    >
      <p className="sr-only">{t("loading")}</p>
      <PlaceholderCard>
        {/* 72px matches the loaded avatar (avatar.md); skeleton sizes stay hardcoded. */}
        <Skeleton className="size-[72px] rounded-full" />
        <FieldBars />
        <FieldBars />
        <FieldBars />
        <ButtonBar />
      </PlaceholderCard>
      <PlaceholderCard>
        <div className="flex gap-(--space-sm)">
          <Skeleton className="h-10 w-10" />
          <Skeleton className="h-10 w-10" />
          <Skeleton className="h-10 w-10" />
        </div>
      </PlaceholderCard>
      <PlaceholderCard>
        <FieldBars />
        <FieldBars />
        <FieldBars />
        <ButtonBar />
      </PlaceholderCard>
      <PlaceholderCard>
        <div className="flex flex-col gap-(--space-sm)">
          {Array.from({ length: 6 }, (_, row) => (
            <Skeleton key={row} className="h-12 w-full" />
          ))}
        </div>
        <ButtonBar />
      </PlaceholderCard>
      <PlaceholderCard>
        <Skeleton className="h-10 w-40" />
      </PlaceholderCard>
    </div>
  );
}

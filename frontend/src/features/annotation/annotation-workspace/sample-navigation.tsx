import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { GUIDE_TOGGLE, NAVIGATION_BUTTON } from "./dimensions";
import { countText } from "./numbers";

/** The reader's own progress. */
export interface SampleProgress {
  /** How many items he has submitted. */
  submitted: number;
  /** How many items are his. */
  total: number;
}

/** Props of {@link SampleNavigation}. */
export interface SampleNavigationProps {
  /** There is an item before this one. */
  canGoBack: boolean;
  /** There is an item after this one. */
  canGoOn: boolean;
  /** His progress; null while it is not known. */
  progress: SampleProgress | null;
  /** The progress in other words; they have a line of their own on a phone. */
  progressText?: string;
  /** Whether the progress has a bar; without one its words go below on a phone only when they are long. */
  hasBar?: boolean;
  /** What the two buttons say; 「上一筆」 and 「下一筆」 when it is left out. */
  words?: {
    previous: string;
    next: string;
  };
  /** Moves one item back or on. */
  onStep: (by: -1 | 1) => void;
  /** The guidelines are shown. */
  guideOpen: boolean;
  /** Shows or hides the guidelines. */
  onToggleGuide: () => void;
  /** 「上一筆」, for the key that presses it. */
  previousRef?: Ref<HTMLButtonElement>;
  /** 「下一筆」, for the key that presses it. */
  nextRef?: Ref<HTMLButtonElement>;
  /** Extra classes, for its place in the layout. */
  className?: string;
}

/**
 * How wide the text may be to stand between the buttons in the narrowest
 * desktop layout, about 76px there: 「3 / 10 已送出」 fits. A Chinese character
 * counts as two.
 */
const SHORT_TEXT = 13;

/** The same for a phone, where the text has about 150px beside two short buttons. */
const SHORT_TEXT_ON_PHONE = 20;

function widthOf(text: string): number {
  return text.length + (text.match(/[\u2e80-\uffff]/g)?.length ?? 0);
}

/** Props of {@link ProgressSummary}. */
interface ProgressSummaryProps {
  /** His progress; null while it is not known. */
  progress: SampleProgress | null;
  /** 「3 / 10 已送出」. */
  text: string;
  /** The text does not fit between the buttons in a narrow desktop layout. */
  long: boolean;
  /** It stands under the buttons on a phone. */
  below: boolean;
  /** There is a bar under the words. */
  hasBar: boolean;
}

/** The progress in words above its bar. */
function ProgressSummary({ progress, text, long, below, hasBar }: ProgressSummaryProps) {
  const { t } = useTranslation("annotationWorkspace");
  return (
    <div
      data-testid="ws-progress"
      className={cn(
        "mx-auto flex max-w-65 min-w-0 flex-1 flex-col gap-(--space-xs)",
        long &&
          "md:@max-[639px]/workspace:order-last md:@max-[639px]/workspace:max-w-none md:@max-[639px]/workspace:basis-full",
        below && "max-md:order-last max-md:max-w-none max-md:basis-full",
      )}
    >
      {progress === null ? (
        <Skeleton className="mx-auto h-4 w-24" />
      ) : (
        <>
          <span
            data-testid="ws-progress-text"
            className={cn(
              "block text-center text-(length:--text-label) font-semibold text-muted-foreground",
              // It may be a hair wider than its place there; the gap beside it takes that.
              !long && "whitespace-nowrap",
            )}
          >
            {text}
          </span>
          {hasBar ? (
            <Progress
              value={progress.total === 0 ? 0 : (progress.submitted / progress.total) * 100}
              aria-label={t("navigation.progressName")}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

/** The round button that hides the guidelines; its arrow points where they will go. */
function GuideToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { t } = useTranslation("annotationWorkspace");
  // With three columns they are at the right, with two at the bottom left.
  const Aside = open ? ChevronRight : ChevronLeft;
  const Below = open ? ChevronDown : ChevronUp;
  return (
    <Button
      type="button"
      variant="neutral-outline"
      data-testid="ws-guideline-collapse-btn"
      aria-label={t(open ? "navigation.collapseGuide" : "navigation.expandGuide")}
      onClick={onToggle}
      className={cn("text-muted-foreground max-md:hidden", GUIDE_TOGGLE)}
    >
      <Aside aria-hidden="true" className="size-4 @max-[991px]/workspace:hidden" />
      <Below aria-hidden="true" className="hidden size-4 @max-[991px]/workspace:block" />
    </Button>
  );
}

/**
 * The line above the question (annotation-workspace-open ui-design §中欄：導覽與
 * 進度). At either end the button is off but keeps the focus, so the last press
 * does not send it to the top of the page. It never goes round.
 */
export function SampleNavigation({
  canGoBack,
  canGoOn,
  progress,
  progressText,
  hasBar = true,
  words,
  onStep,
  guideOpen,
  onToggleGuide,
  previousRef,
  nextRef,
  className,
}: SampleNavigationProps) {
  const { t } = useTranslation("annotationWorkspace");
  const text =
    progress === null
      ? ""
      : (progressText ??
        t("navigation.progress", {
          done: countText(progress.submitted),
          total: countText(progress.total),
        }));
  const below = hasBar ? progressText !== undefined : widthOf(text) > SHORT_TEXT_ON_PHONE;
  const long = widthOf(text) > SHORT_TEXT;

  return (
    <div
      data-testid="ws-sample-nav"
      data-progress={long ? "long" : "short"}
      className={cn(
        "flex items-center gap-(--space-md) bg-background md:@max-[639px]/workspace:gap-(--space-sm)",
        long && "md:@max-[639px]/workspace:flex-wrap",
        below && "max-md:flex-wrap",
        className,
      )}
    >
      <Button
        ref={previousRef}
        type="button"
        variant="neutral-outline"
        size="xs"
        data-testid="ws-prev-btn"
        aria-disabled={!canGoBack}
        className={NAVIGATION_BUTTON}
        onClick={() => {
          onStep(-1);
        }}
      >
        <ChevronLeft aria-hidden="true" className="size-3.25" />
        {words?.previous ?? t("navigation.previous")}
      </Button>
      <ProgressSummary {...{ progress, text, long, below, hasBar }} />
      <Button
        ref={nextRef}
        type="button"
        variant="neutral-outline"
        size="xs"
        data-testid="ws-next-btn"
        aria-disabled={!canGoOn}
        className={cn(
          NAVIGATION_BUTTON,
          long && "md:@max-[639px]/workspace:ml-auto",
          below && "max-md:ml-auto",
        )}
        onClick={() => {
          onStep(1);
        }}
      >
        {words?.next ?? t("navigation.next")}
        <ChevronRight aria-hidden="true" className="size-3.25" />
      </Button>
      <GuideToggle open={guideOpen} onToggle={onToggleGuide} />
    </div>
  );
}

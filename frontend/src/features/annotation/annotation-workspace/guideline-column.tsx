import { useId } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { GuidelineFileList } from "./guideline-file-list";
import { GuidelineGroups, TaskGuide, type GuidelineContents } from "./task-guide";

/** Props of {@link GuidelineColumn}. */
export interface GuidelineColumnProps {
  /** The instructions with their files; null while they are read. */
  guide: GuidelineContents | null;
  /** Hidden, the column is not on the page at all, so the Tab key does not find it either. */
  open: boolean;
  /** Extra classes, for its place in the layout. */
  className?: string;
}

/**
 * 「說明與檔案」 beside the question on a desktop (annotation-workspace-open
 * ui-design §右欄與手機抽屜). It scrolls on its own, and only the person opens
 * and closes it. It has one title, not a lone tab; the history brings the
 * second one (#781).
 */
export function GuidelineColumn({ open, guide, className }: GuidelineColumnProps) {
  const { t } = useTranslation("annotationWorkspace");
  const title = useId();
  if (!open) return null;

  return (
    <aside
      aria-labelledby={title}
      data-testid="ws-guideline-panel"
      className={cn("flex min-h-0 min-w-0 flex-col overflow-hidden bg-card", className)}
    >
      <div className="flex shrink-0 border-b-2 border-border px-(--space-md) @max-[991px]/workspace:px-(--space-sm)">
        <h2
          id={title}
          data-testid="ws-guideline-heading"
          className="-mb-0.5 border-b-2 border-ring px-5 py-2.5 @max-[991px]/workspace:px-2.5 text-(length:--text-caption) font-semibold text-primary"
        >
          {t("guide.title")}
        </h2>
      </div>
      <div
        data-testid="ws-guideline-scroll"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-(--space-md)"
      >
        <TaskGuide guide={guide} />
        <GuidelineFileList files={guide?.files ?? []} />
        <GuidelineGroups groups={guide?.groups ?? []} />
      </div>
    </aside>
  );
}

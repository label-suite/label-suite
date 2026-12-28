import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { GuidelineFileData } from "@/api/generated/label-suite.schemas";
import { Skeleton } from "@/components/ui/skeleton";

/** What the guidelines say. */
export interface TaskGuideText {
  /** The task's name; it is not translated. */
  taskName: string;
  /** The instructions for annotators as they were written; empty for none. */
  instructions: string;
}

/** What the column and the drawer show of the instructions. */
export interface GuidelineContents extends TaskGuideText {
  /** Their files, in the order they were uploaded. */
  files: readonly GuidelineFileData[];
}

/** Props of {@link TaskGuide}. */
export interface TaskGuideProps {
  /** The guidelines; null while they are read. */
  guide: TaskGuideText | null;
}

const TEXT =
  "text-(length:--text-meta) leading-(--leading-body-zh) [overflow-wrap:anywhere] text-foreground";

/**
 * 「任務說明」 with the task's name and the annotators' instructions
 * (annotation-workspace-open ui-design §右欄與手機抽屜), the same in the right
 * column and in the phone's drawer. The instructions are text with line
 * breaks. Without any there is only the name; nothing says that they are not
 * there. The files follow below it.
 */
export function TaskGuide({ guide }: TaskGuideProps) {
  const { t } = useTranslation("annotationWorkspace");
  return (
    <div
      data-testid="ws-task-guide"
      className="rounded-(--radius-lg) border border-[color-mix(in_srgb,var(--ring)_20%,transparent)] bg-accent p-(--space-md)"
    >
      <h3
        data-testid="ws-task-guide-title"
        className="mb-(--space-sm) flex items-center gap-1.5 text-(length:--text-meta) font-bold text-primary"
      >
        <Info aria-hidden="true" className="size-3.5 shrink-0" />
        {t("guide.task")}
      </h3>
      {guide === null ? (
        <Skeleton className="h-4 w-40 max-w-full" />
      ) : (
        <p data-testid="ws-task-name" className={TEXT}>
          {guide.taskName}
        </p>
      )}
      {guide === null || guide.instructions === "" ? null : (
        <>
          <h3
            data-testid="ws-instructions-title"
            className="mt-(--space-sm) text-(length:--text-label) font-bold text-muted-foreground"
          >
            {t("guide.instructions")}
          </h3>
          <p data-testid="ws-instructions-text" className={`${TEXT} whitespace-pre-wrap`}>
            {guide.instructions}
          </p>
        </>
      )}
    </div>
  );
}

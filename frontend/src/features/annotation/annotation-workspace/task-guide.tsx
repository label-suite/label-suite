import { Info } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { GuidelineFileData } from "@/api/generated/label-suite.schemas";
import { Skeleton } from "@/components/ui/skeleton";

import { GuidelineFileList } from "./guideline-file-list";
import type { GuidelineGroup } from "./guideline-files-context";

/** What the guidelines say. */
export interface TaskGuideText {
  /** The task's name; it is not translated. */
  taskName: string;
  /** The instructions for annotators as they were written; empty for none. */
  instructions: string;
}

/** The instructions for one group of people. */
export interface GuidelineGroupContents {
  /** Whom they are for. */
  group: GuidelineGroup;
  /** The instructions as they were written; empty for none. */
  text: string;
  /** Their files, in the order they were uploaded. */
  files: readonly GuidelineFileData[];
}

/** What the column and the drawer show of the instructions. */
export interface GuidelineContents extends TaskGuideText {
  /** Their files, in the order they were uploaded. */
  files: readonly GuidelineFileData[];
  /** The groups a reviewer reads; absent for an annotator, who has the one above. */
  groups?: readonly GuidelineGroupContents[];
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

/** Props of {@link GuidelineGroups}. */
export interface GuidelineGroupsProps {
  /** The groups, in order. */
  groups: readonly GuidelineGroupContents[];
}

/** One group: whom it is for, its instructions and its files. */
function Group({ group, text, files }: GuidelineGroupContents) {
  const { t } = useTranslation("annotationWorkspace");
  const title = useId();
  return (
    <section
      aria-labelledby={title}
      data-testid="ws-guideline-group"
      className="mt-(--space-lg) min-w-0"
    >
      <h3
        id={title}
        className="mb-(--space-sm) text-(length:--text-meta) font-bold text-foreground"
      >
        {t(`review.guide.${group}`)}
      </h3>
      {text === "" ? null : (
        <div className="rounded-(--radius-lg) border border-[color-mix(in_srgb,var(--ring)_20%,transparent)] bg-accent p-(--space-md)">
          <h4 className="text-(length:--text-label) font-bold text-muted-foreground">
            {t("guide.instructions")}
          </h4>
          <p data-testid="ws-instructions-text" className={`${TEXT} whitespace-pre-wrap`}>
            {text}
          </p>
        </div>
      )}
      <GuidelineFileList files={files} group={group} />
    </section>
  );
}

/**
 * The instructions a reviewer reads (spec 04-02 §右欄 第 11 條), under the task's
 * name: those for annotators and those for himself. A group with nothing in it
 * is not there, and nothing says so.
 */
export function GuidelineGroups({ groups }: GuidelineGroupsProps) {
  return groups.map((each) =>
    each.text === "" && each.files.length === 0 ? null : <Group key={each.group} {...each} />,
  );
}

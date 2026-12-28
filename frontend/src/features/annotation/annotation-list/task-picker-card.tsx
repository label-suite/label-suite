import { useId, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";

import type { AnnotationTaskOptionData } from "@/api/generated/label-suite.schemas";
import { OutputTypeTags } from "@/components/output-type-tags";
import { RunStageBadge } from "@/components/run-stage-badge";
import { TaskRoleBadge } from "@/components/task-role-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { listHref, readListAddress } from "@/lib/annotation-address";
import { useRequestListFocus } from "@/lib/list-focus";

import { LIST_FOCUS_KEY } from "./list-focus-key";
import { TITLE_TARGET } from "./pagination-focus";
import { TASK_ACTION_WIDTH, TASK_SUMMARY_CARD, TaskSummaryLayout } from "./task-summary-layout";
import { workStatsText } from "./work-summary";

/** Props of {@link TaskPickerCard}. */
export interface TaskPickerCardProps {
  /** The task, in the one role and stage this card opens. */
  option: AnnotationTaskOptionData;
}

/** True for a plain click: a modified click is left to the browser (a new tab). */
function isPlainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** The address 「進入」 goes to: the task in this role and stage, with the default view. */
function openHref(option: AnnotationTaskOptionData): string {
  return listHref({
    ...readListAddress(new URLSearchParams()),
    taskId: option.taskId,
    role: option.actingRole,
    runType: option.runType,
  });
}

/**
 * One task in one role you can pick (annotation-list-shell ui-design §挑任務):
 * the name, the work stats, the output types, the role and the stage, 「進入」
 * and the progress bar. The whole card takes a mouse click; the keyboard and
 * assistive technology use 「進入」, a link, so Ctrl or ⌘ opens a new browser
 * tab. Opening it asks the list to put focus on the task's name.
 */
export function TaskPickerCard({ option }: TaskPickerCardProps) {
  const { t } = useTranslation("annotationList");
  const { t: tCommon } = useTranslation("common");
  const navigate = useNavigate();
  const request = useRequestListFocus(LIST_FOCUS_KEY);
  const nameId = useId();
  const roleName = tCommon(`taskRole.${option.actingRole}`);
  const stats = option.workStats;
  const href = openHref(option);
  const progressName = t("summary.progressName", { task: option.taskName });
  const open = () => {
    request(TITLE_TARGET, { to: href });
  };

  return (
    <li>
      <Card
        aria-labelledby={nameId}
        className={`${TASK_SUMMARY_CARD} cursor-pointer`}
        onClick={(event) => {
          if (!isPlainClick(event)) return;
          // A link or a button in the card handles its own click.
          if (event.target instanceof Element && event.target.closest("a, button") !== null) return;
          open();
          void navigate(href);
        }}
      >
        <TaskSummaryLayout
          title={
            <h3 id={nameId} className="text-(length:--text-body) font-semibold text-foreground">
              {option.taskName}
            </h3>
          }
          summary={
            stats === null ? null : (
              <p className="text-(length:--text-caption) text-muted-foreground">
                {workStatsText(stats, t)}
              </p>
            )
          }
          tags={
            <OutputTypeTags
              label={tCommon("outputTypes.label", {
                names: option.outputTypes
                  .map((type) => type.name)
                  .join(tCommon("outputTypes.separator")),
              })}
              tags={option.outputTypes}
            />
          }
          badges={
            <div className="flex items-center gap-1">
              <TaskRoleBadge role={option.actingRole} label={roleName} />
              <RunStageBadge stage={option.runType} label={tCommon(`runStage.${option.runType}`)} />
            </div>
          }
          action={
            <Button asChild variant="cta" size="md" className={TASK_ACTION_WIDTH}>
              <Link
                to={href}
                onClick={open}
                aria-label={t("picker.openName", { task: option.taskName, role: roleName })}
              >
                {t("picker.open")}
              </Link>
            </Button>
          }
          progress={
            // A reviewer's bar is empty and says nothing: no number is made up for it (decision 4).
            <Progress
              value={stats?.completionRate ?? 0}
              aria-label={progressName}
              aria-hidden={option.actingRole === "reviewer" ? true : undefined}
            />
          }
        />
      </Card>
    </li>
  );
}

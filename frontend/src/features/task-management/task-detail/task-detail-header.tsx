import type * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";

import type { TaskDetailDataStatus } from "@/api/generated/label-suite.schemas";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Skeleton } from "@/components/ui/skeleton";
import { TASK_LIST_HREF } from "@/lib/route-paths";

import { stageLabelKey, stageRoundNo } from "./stage-label";

/** What the header shows: the task, the first read's skeleton, or the fallback title. */
export type TaskDetailHeaderState =
  | {
      kind: "ready";
      /** The task's one name: the page's h1 and the breadcrumb's last part. */
      name: string;
      /** The status the stage word comes from. */
      status: TaskDetailDataStatus;
      /** The current cycle's latest round, shown after the stage word in the trial stage. */
      currentRoundNo: number | null;
    }
  | { kind: "loading" }
  | { kind: "fallback" };

/** Props of {@link StageText}. */
interface StageTextProps {
  /** The task's status. */
  status: TaskDetailDataStatus;
  /** The current cycle's latest round. */
  currentRoundNo: number | null;
}

/** The stage as plain text, with 「· 第 N 回合」 after a trial stage that has a round. */
function StageText({ status, currentRoundNo }: StageTextProps) {
  const { t } = useTranslation("taskDetail");
  const stage = t(stageLabelKey(status));
  const round = stageRoundNo(status, currentRoundNo);
  return (
    <p className="text-(length:--text-meta) text-muted-foreground">
      {round === null ? stage : `${stage} ${t("header.roundSuffix", { n: round })}`}
    </p>
  );
}

/** Props of {@link TaskDetailHeader}. */
export interface TaskDetailHeaderProps {
  /** What to show. */
  state: TaskDetailHeaderState;
  /**
   * Asks first before the breadcrumb leaves while there are unsaved changes
   * (task-settings-edit design D12); absent, the breadcrumb is a plain link.
   */
  guardLeave?: (proceed: () => void) => void;
}

/** True for a click the browser should handle itself: a modifier or another button. */
function opensElsewhere(event: React.MouseEvent): boolean {
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

const TITLE =
  "font-(family-name:--font-serif-display) text-(length:--text-h2) leading-(--leading-snug) font-bold text-foreground [overflow-wrap:anywhere]";

/**
 * The shared task header (spec 03-03 §共用任務標頭; ui-design §元件樹
 * TaskDetailHeader): the task name as the only h1 with the stage as plain
 * text on its right (with the round in the trial stage), and the breadcrumb 「任務管理 / 任務名稱」 below (the
 * same name as the h1, truncated on one line). While the first read is out
 * the name and stage are two skeleton bars; when the page cannot show the
 * task the title is 「任務詳情」 and the breadcrumb keeps only 「任務管理」
 * (Q12). It never holds a button.
 */
export function TaskDetailHeader({ state, guardLeave }: TaskDetailHeaderProps) {
  const { t } = useTranslation("taskDetail");
  const navigate = useNavigate();

  return (
    <header className="mb-(--space-lg) flex min-w-0 flex-col gap-(--space-xs)">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-(--space-md) gap-y-(--space-xs)">
        {state.kind === "ready" ? (
          <>
            <h1 className={TITLE}>{state.name}</h1>
            <StageText status={state.status} currentRoundNo={state.currentRoundNo} />
          </>
        ) : null}
        {state.kind === "fallback" ? <h1 className={TITLE}>{t("header.fallbackTitle")}</h1> : null}
        {state.kind === "loading" ? (
          <div className="flex w-full flex-col gap-(--space-sm)">
            <Skeleton className="h-7 w-72 max-w-full" />
            <Skeleton className="h-3 w-40 max-w-[60%]" />
          </div>
        ) : null}
      </div>
      <Breadcrumb aria-label={t("header.breadcrumbLabel")} className="mb-(--space-xs)">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link
                to={TASK_LIST_HREF}
                onClick={(event) => {
                  if (guardLeave === undefined || opensElsewhere(event)) return;
                  event.preventDefault();
                  guardLeave(() => {
                    void navigate(TASK_LIST_HREF);
                  });
                }}
              >
                {t("header.breadcrumbRoot")}
              </Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          {state.kind === "ready" ? (
            <>
              <BreadcrumbSeparator>/</BreadcrumbSeparator>
              <BreadcrumbItem>
                <BreadcrumbPage>{state.name}</BreadcrumbPage>
              </BreadcrumbItem>
            </>
          ) : null}
        </BreadcrumbList>
      </Breadcrumb>
    </header>
  );
}

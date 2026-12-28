import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import type { OutputTypeOption } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import { ListToolbar, ListToolbarActions, ListToolbarSearch } from "@/components/ui/list-toolbar";
import type { KeywordComposition } from "@/lib/use-keyword-box";
import { TASK_NEW_HREF } from "@/lib/route-paths";
import { cn } from "@/lib/utils";

import { TaskListFilters } from "./task-list-filters";
import { KEYWORD_MAX_LENGTH, type RunStage, type TaskStatus } from "./use-task-list-params";

/** Props of {@link TaskListToolbar}. */
export interface TaskListToolbarProps {
  /** The search box's text as typed. */
  text: string;
  /** The applied output type, or null for every type. */
  outputType: string | null;
  /** The applied annotation stage, or null. */
  runStage: RunStage | null;
  /** The applied status, or null. */
  status: TaskStatus | null;
  /** The catalog, or null while it is not known: the select then has only its first option. */
  catalog: readonly OutputTypeOption[] | null;
  /** 「清除篩選」 shows. */
  showClear: boolean;
  /** New Task shows. */
  canCreateTask: boolean;
  /** Takes what the search box now shows. */
  onTextChange: (text: string) => void;
  /** The input method's events of the search box. */
  composition: KeywordComposition;
  /** Applies an output type filter. */
  onOutputTypeChange: (outputType: string | null) => void;
  /** Applies an annotation stage filter. */
  onRunStageChange: (runStage: RunStage | null) => void;
  /** Applies a status filter. */
  onStatusChange: (status: TaskStatus | null) => void;
  /** Clears the keyword and the three filters. */
  onClear: () => void;
}

/**
 * The search and filter row (task-list ui-design §元件樹 TaskListToolbar,
 * §響應式與 a11y): the output type, stage and status selects, 「清除篩選」, the
 * search box at most 280px wide, and 「新增任務」 at the right end, a link so a
 * modifier click opens a new browser tab. Without a condition 「清除篩選」
 * keeps its place on a desktop but cannot be seen or focused, and takes no
 * height on a phone. Every accessible name comes from `taskList` (Q31).
 */
export function TaskListToolbar(props: TaskListToolbarProps) {
  const { t } = useTranslation("taskList");

  return (
    <ListToolbar role="search" aria-label={t("toolbar.label")}>
      <TaskListFilters
        outputType={props.outputType}
        runStage={props.runStage}
        status={props.status}
        catalog={props.catalog}
        onOutputTypeChange={props.onOutputTypeChange}
        onRunStageChange={props.onRunStageChange}
        onStatusChange={props.onStatusChange}
      />
      <Button
        type="button"
        variant="outline"
        className={cn(
          "self-start md:self-auto",
          props.showClear ? null : "max-md:hidden md:invisible",
        )}
        aria-hidden={props.showClear ? undefined : true}
        tabIndex={props.showClear ? undefined : -1}
        onClick={props.onClear}
      >
        <X aria-hidden="true" />
        {t("toolbar.clearFilters")}
      </Button>
      <ListToolbarSearch
        aria-label={t("toolbar.search")}
        placeholder={t("toolbar.searchPlaceholder")}
        maxLength={KEYWORD_MAX_LENGTH}
        value={props.text}
        wrapperClassName="md:max-w-70"
        onChange={(event) => {
          props.onTextChange(event.target.value);
        }}
        {...props.composition}
      />
      {props.canCreateTask ? (
        <ListToolbarActions className="max-[420px]:[&>a]:w-full">
          <Button asChild variant="cta">
            <Link to={TASK_NEW_HREF}>
              <Plus aria-hidden="true" />
              {t("toolbar.newTask")}
            </Link>
          </Button>
        </ListToolbarActions>
      ) : null}
    </ListToolbar>
  );
}

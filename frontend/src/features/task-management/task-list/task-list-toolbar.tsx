import { Plus } from "lucide-react";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import type { OutputTypeOption } from "@/api/generated/label-suite.schemas";
import { SortMenu } from "@/components/list-controls/sort-menu";
import { Button } from "@/components/ui/button";
import {
  ListToolbar,
  ListToolbarActions,
  ListToolbarClear,
  ListToolbarSearch,
} from "@/components/ui/list-toolbar";
import type { KeywordComposition } from "@/lib/use-keyword-box";
import { TASK_NEW_HREF } from "@/lib/route-paths";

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
  /** The catalog, or null while it is not known: its filter then has nothing to open. */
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
  /** The search box, where the focus goes after clearing. */
  searchRef: Ref<HTMLInputElement>;
}

/**
 * The search and filter row (task-list-controls ui-design §元件樹, §版面與控制項
 * 對照): the three filter buttons, the phone's sort button, 「清除篩選」 while
 * there is a condition, the search box and 「新增任務」 at the right end, a link
 * so a modifier click opens a new browser tab. On a phone the search box is
 * drawn first and 「新增任務」 stands on a line of its own. The names come from
 * `taskList` (Q31).
 */
export function TaskListToolbar(props: TaskListToolbarProps) {
  const { t } = useTranslation("taskList");

  return (
    <ListToolbar layout="filters" role="search" aria-label={t("toolbar.label")}>
      <TaskListFilters
        outputType={props.outputType}
        runStage={props.runStage}
        status={props.status}
        catalog={props.catalog}
        onOutputTypeChange={props.onOutputTypeChange}
        onRunStageChange={props.onRunStageChange}
        onStatusChange={props.onStatusChange}
      />
      <SortMenu />
      {props.showClear ? (
        <ListToolbarClear onClick={props.onClear}>{t("toolbar.clearFilters")}</ListToolbarClear>
      ) : null}
      <ListToolbarSearch
        ref={props.searchRef}
        aria-label={t("toolbar.search")}
        placeholder={t("toolbar.searchPlaceholder")}
        maxLength={KEYWORD_MAX_LENGTH}
        value={props.text}
        onChange={(event) => {
          props.onTextChange(event.target.value);
        }}
        {...props.composition}
      />
      {props.canCreateTask ? (
        <ListToolbarActions className="max-md:basis-full">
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

import { useTranslation } from "react-i18next";

import type { OutputTypeOption } from "@/api/generated/label-suite.schemas";
import { NativeSelect } from "@/components/ui/list-toolbar";

import { RUN_STAGES, TASK_STATUSES, type RunStage, type TaskStatus } from "./use-task-list-params";

/** Props of {@link TaskListFilters}. */
export interface TaskListFiltersProps {
  /** The applied output type, or null for every type. */
  outputType: string | null;
  /** The applied annotation stage, or null. */
  runStage: RunStage | null;
  /** The applied status, or null. */
  status: TaskStatus | null;
  /** The catalog, or null while it is not known: the select then has only its first option. */
  catalog: readonly OutputTypeOption[] | null;
  /** Applies an output type filter. */
  onOutputTypeChange: (outputType: string | null) => void;
  /** Applies an annotation stage filter. */
  onRunStageChange: (runStage: RunStage | null) => void;
  /** Applies a status filter. */
  onStatusChange: (status: TaskStatus | null) => void;
}

const SELECT = "min-w-35 max-md:w-full";

/**
 * The three native filters (task-list ui-design §元件樹 三個篩選器): the output
 * types from the backend's catalog in its order (Hard Rule 5), the two
 * annotation stages without 「未建立清單」 (S46), and the five statuses.
 */
export function TaskListFilters(props: TaskListFiltersProps) {
  const { t } = useTranslation("taskList");

  return (
    <>
      <NativeSelect
        aria-label={t("toolbar.outputTypeFilter")}
        wrapperClassName={SELECT}
        value={props.outputType ?? ""}
        onChange={(event) => {
          props.onOutputTypeChange(event.target.value === "" ? null : event.target.value);
        }}
      >
        <option value="">{t("toolbar.allOutputTypes")}</option>
        {(props.catalog ?? []).map((option) => (
          <option key={option.key} value={option.key}>
            {option.name}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label={t("toolbar.stageFilter")}
        wrapperClassName={SELECT}
        value={props.runStage ?? ""}
        onChange={(event) => {
          props.onRunStageChange(RUN_STAGES.find((stage) => stage === event.target.value) ?? null);
        }}
      >
        <option value="">{t("toolbar.allStages")}</option>
        {RUN_STAGES.map((stage) => (
          <option key={stage} value={stage}>
            {t(`runStage.${stage}`, { ns: "common" })}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label={t("toolbar.statusFilter")}
        wrapperClassName={SELECT}
        value={props.status ?? ""}
        onChange={(event) => {
          props.onStatusChange(
            TASK_STATUSES.find((status) => status === event.target.value) ?? null,
          );
        }}
      >
        <option value="">{t("toolbar.allStatuses")}</option>
        {TASK_STATUSES.map((status) => (
          <option key={status} value={status}>
            {t(`statuses.${status}`)}
          </option>
        ))}
      </NativeSelect>
    </>
  );
}

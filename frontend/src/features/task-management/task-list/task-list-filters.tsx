import { useTranslation } from "react-i18next";

import type { OutputTypeOption } from "@/api/generated/label-suite.schemas";
import { SingleFilter } from "@/components/list-controls/single-filter";

import { RUN_STAGES, TASK_STATUSES, type RunStage, type TaskStatus } from "./use-task-list-params";

/** Props of {@link TaskListFilters}. */
export interface TaskListFiltersProps {
  /** The applied output type, or null for every type. */
  outputType: string | null;
  /** The applied annotation stage, or null. */
  runStage: RunStage | null;
  /** The applied status, or null. */
  status: TaskStatus | null;
  /** The catalog, or null while it is not known: its button then has nothing to open. */
  catalog: readonly OutputTypeOption[] | null;
  /** Applies an output type filter. */
  onOutputTypeChange: (outputType: string | null) => void;
  /** Applies an annotation stage filter. */
  onRunStageChange: (runStage: RunStage | null) => void;
  /** Applies a status filter. */
  onStatusChange: (status: TaskStatus | null) => void;
}

/**
 * The three filter buttons (task-list-controls ui-design §元件樹): the output
 * types from the backend's catalog in its order (Hard Rule 5), the two
 * annotation stages without 「未建立清單」 (S46), and the five statuses. Each is
 * named by its column.
 */
export function TaskListFilters(props: TaskListFiltersProps) {
  const { t } = useTranslation("taskList");

  return (
    <>
      <SingleFilter
        label={t("table.outputTypes")}
        options={(props.catalog ?? []).map(({ key, name }) => ({ value: key, label: name }))}
        value={props.outputType}
        onChange={props.onOutputTypeChange}
      />
      <SingleFilter
        label={t("table.stage")}
        options={RUN_STAGES.map((stage) => ({
          value: stage,
          label: t(`runStage.${stage}`, { ns: "common" }),
        }))}
        value={props.runStage}
        onChange={props.onRunStageChange}
      />
      <SingleFilter
        label={t("table.status")}
        options={TASK_STATUSES.map((status) => ({
          value: status,
          label: t(`statuses.${status}`),
        }))}
        value={props.status}
        onChange={props.onStatusChange}
      />
    </>
  );
}

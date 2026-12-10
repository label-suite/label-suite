import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";

/** Props of {@link TaskListEmpty}. */
export interface TaskListEmptyProps {
  /** Conditions are applied: 「找不到符合條件的任務」 with Clear All Filters; otherwise 「尚無任務」. */
  filtered: boolean;
  /** The create cell is open, so the first-use sentence may invite creating a task (S74). */
  canCreateTask: boolean;
  /** Clears the keyword and the three filters. */
  onClear: () => void;
}

/**
 * The two empty states in the table-cell size (task-list ui-design §元件樹
 * TaskListEmpty; UXC-09): no tasks at all has no button, since New Task is
 * already in the toolbar (S33); no match offers 「清除所有篩選」 (S28, S29).
 */
export function TaskListEmpty({ filtered, canCreateTask, onClear }: TaskListEmptyProps) {
  const { t } = useTranslation("taskList");

  if (filtered) {
    return (
      <Empty
        size="cell"
        title={t("filteredEmpty.title")}
        description={t("filteredEmpty.description")}
        action={
          <Button type="button" variant="outline" size="sm" onClick={onClear}>
            {t("filteredEmpty.clear")}
          </Button>
        }
      />
    );
  }
  return (
    <Empty
      size="cell"
      title={t("empty.title")}
      description={canCreateTask ? t("empty.description") : t("empty.descriptionNoCreate")}
    />
  );
}

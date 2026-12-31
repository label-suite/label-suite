/**
 * The task management feature's public boundary (frontend-agent-rules F1).
 * It holds the task list flow (spec 03-01), New Task (spec 03-02) and Task
 * Detail (spec 03-03), each in its own sub-folder.
 */
export { TaskListView, type TaskListViewProps } from "./task-list/task-list-view";
export { useTaskList, type TaskListModel, type TaskListOptions } from "./task-list/use-task-list";
export { releaseTaskListCaches } from "./task-list/task-list-cache";
export {
  clearTaskNewDraft,
  hasUnsentTaskNew,
  isTaskNewSent,
  isTaskNewDirty,
  subscribeTaskNewDraft,
} from "./task-new/task-new-draft-store";
export { purgeTaskNewSavedDrafts } from "./task-new/draft-persistence-browser";
export { TaskNewView, type TaskNewViewProps } from "./task-new/task-new-view";
export { useTaskNew, type TaskNewModel } from "./task-new/use-task-new";
export {
  SettingsLeaveDialog,
  TaskDetailView,
  discardUnsavedWork,
  hasUnsavedWork,
  pruneUnsavedWork,
  settingsEditKey,
  subscribeUnsavedWork,
  unsavedKind,
  useSettingsLeave,
  useTaskDetail,
  useTaskDetailParams,
  type LeaderPlace,
  type TaskDetailModel,
  type TaskDetailOptions,
  type TaskDetailParams,
  type TaskDetailState,
  type TaskDetailTab,
  type TaskDetailViewProps,
  type SettingsLeave,
} from "./task-detail";

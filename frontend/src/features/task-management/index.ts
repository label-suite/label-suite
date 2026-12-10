/**
 * The task management feature's public boundary (frontend-agent-rules F1).
 * Today it holds the task list flow (spec 03-01); New Task and Task Detail
 * join as their own sub-folders.
 */
export { TaskListView, type TaskListViewProps } from "./task-list/task-list-view";
export { useTaskList, type TaskListModel, type TaskListOptions } from "./task-list/use-task-list";
export { releaseTaskListCaches } from "./task-list/task-list-cache";

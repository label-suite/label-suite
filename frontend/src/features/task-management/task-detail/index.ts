/**
 * Task Detail's public boundary inside the task management feature
 * (frontend-agent-rules F1; task-detail-overview ui-design §元件樹).
 */
export {
  useTaskDetail,
  type TaskDetailModel,
  type TaskDetailOptions,
  type TaskDetailState,
} from "./use-task-detail";
export { TaskDetailView, type TaskDetailViewProps } from "./task-detail-view";
export {
  useTaskDetailParams,
  type TaskDetailParams,
  type TaskDetailTab,
} from "./use-task-detail-params";

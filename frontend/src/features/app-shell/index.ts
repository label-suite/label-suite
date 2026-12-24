/**
 * The app-shell feature's public boundary (frontend-agent-rules F1): the
 * sidebar's rules and state (sidebar-nav design D1) and the workspace tabs'
 * model, store and page-facing reports (workspace-tabs design D1–D4, D6). It
 * never imports features/auth; the two meet only in src/app/.
 */
export { BlockedNotice } from "./blocked-notice";
export {
  blockedNoticeKinds,
  blockedNoticeState,
  readBlockedNoticeKind,
  type BlockedNoticeKind,
  type BlockedNoticeState,
} from "./blocked-notice-state";
export { readRouteDeclaration } from "./route-declaration";
export {
  chipTones,
  readWorkspaceTabDeclaration,
  type ChipRule,
  type ChipTitle,
  type ChipTone,
  type ChipValue,
  type IdentityParam,
  type IdentityRule,
  type WorkspaceTabDeclaration,
} from "./workspace-tabs/declaration";
export { closeAll, type CloseAllResult } from "./workspace-tabs/close-all";
export {
  closeAfterConfirm,
  closeTab,
  requestClose,
  type CloseOptions,
  type CloseRequest,
  type CloseResult,
} from "./workspace-tabs/close-tab";
export { identityKey, isSameParamsTab } from "./workspace-tabs/identity";
export {
  openOrSwitch,
  type Arrival,
  type OpenOptions,
  type OpenOutcome,
} from "./workspace-tabs/open-tab";
export {
  isOwnPage,
  ownsEntry,
  pageStays,
  reconcileLocation,
  type NavigationKind,
  type PageStaysInput,
  type ReconcileInput,
  type ReconcileResult,
  type TabNotice,
} from "./workspace-tabs/reconcile-location";
export { reopenTab, type ReopenResult } from "./workspace-tabs/reopen-tab";
export {
  readTabShortcut,
  useTabShortcuts,
  type TabShortcut,
  type TabShortcutHandlers,
} from "./workspace-tabs/tab-shortcuts";
export {
  WORKSPACE_TABS_STORAGE_KEY,
  clearWorkspaceTabs,
  commitWorkspaceTabs,
  consumeFresh,
  getWorkspaceTabsSnapshot,
  loadWorkspaceTabs,
  registerUnsavedConfirm,
  reportBlocked,
  reportTaskName,
  reportUnsaved,
  removeTab,
  subscribeWorkspaceTabs,
  unsavedConfirmFor,
  useActiveTabBlocked,
  useActiveTabFresh,
  useWorkspaceTabsSnapshot,
  type UnsavedConfirm,
  type WorkspaceTabsSnapshot,
} from "./workspace-tabs/store";
export {
  activateTab,
  clearFresh,
  rememberScroll,
  setBlocked,
  setTaskName,
  setUnsaved,
  type TaskNameReport,
} from "./workspace-tabs/tab-flags";
export {
  RECENTLY_CLOSED_CAP,
  TAB_CAP,
  emptyWorkspaceTabs,
  findTab,
  type ClosedTab,
  type FocusTarget,
  type ModelContext,
  type TabDisplay,
  type TaskName,
  type WorkspaceTab,
  type WorkspaceTabsState,
} from "./workspace-tabs/tab-model";
export {
  matchesTabFilter,
  resolveTaskName,
  tabKindName,
  tabTitle,
  type TitleSource,
  type Translate,
} from "./workspace-tabs/tab-title";
export {
  GLOBAL_SHORTCUT_GROUP,
  WORKSPACE_TAB_SHORTCUT_GROUP,
  shortcutGroupsFor,
  useShortcutOverviewKey,
} from "./shortcut-registry";
export {
  buildSidebarNav,
  type SidebarNavBlock,
  type SidebarNavDisabled,
  type SidebarNavEntry,
  type SidebarNavInput,
  type SidebarNavModel,
  type SidebarRouteDeclaration,
} from "./sidebar/sidebar-nav-model";
export {
  NO_TASK_ROLE,
  TaskRoleSourceProvider,
  fetchLatestHeldRoles,
  reportCurrentTaskRoles,
  useTaskRoleSource,
  type TaskRoleAnswer,
  type TaskRoleSourceProviderProps,
  type TaskRoleSourceState,
} from "./task-role-source";
export {
  SIDEBAR_COLLAPSED_KEY,
  useSidebarCollapsed,
  type SidebarCollapsed,
} from "./sidebar/use-sidebar-collapsed";
export { useShellViewport } from "./use-shell-viewport";
export {
  dismissToast,
  showToast,
  useNoticePlacement,
  useNoticesAt,
  useToast,
  type ToastEntry,
  type ToastRequest,
} from "./toast-store";

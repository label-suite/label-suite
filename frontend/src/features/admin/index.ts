/**
 * The admin feature's public boundary (frontend-agent-rules F1): the system
 * administration pages' tabs, and the user management page's header and view
 * (user-management design D11). It never imports features/auth or
 * features/app-shell; the page passes in the toast, the signed-in account and
 * forgetting the session.
 */
export { AdminTabs, type AdminTabKey, type AdminTabsProps } from "./admin-tabs";
export type { AdminNotice, Notify } from "./notice";
export { UserManagementHeader } from "./user-management/user-management-header";
export {
  UserManagementView,
  type UserManagementViewProps,
} from "./user-management/user-management-view";

/**
 * The admin feature's public boundary (frontend-agent-rules F1): the system
 * administration pages' tabs, the user management page's header and view
 * (user-management design D11), and the role settings page's header and view
 * (role-settings ui-design §元件樹). It never imports features/auth or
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
export { RoleSettingsHeader } from "./role-settings/role-settings-header";
export { RoleSettingsView, type RoleSettingsViewProps } from "./role-settings/role-settings-view";

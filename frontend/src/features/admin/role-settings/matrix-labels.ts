/**
 * The words the role matrix is shown in (role-settings ui-design §元件樹
 * 邏輯與文字對照, §文案; spec 06-02 §權限鍵 第 10 條, Q15). The screen never
 * shows a permission key's raw name: each whitelisted key maps to an
 * `admin:roleSettings.permissions.<id>` entry with a description (the
 * 功能權限 column, the phone rows, the checkbox names) and a permission name
 * (the invalid-cell notice). Only the change history drawer shows raw keys.
 * The keys follow the backend whitelist (`getRoleMatrix` keys[].key), not the
 * prototype's data-key.
 */
import type {
  PermissionKeyDataSection,
  RoleMatrixRoleDataKey,
} from "@/api/generated/label-suite.schemas";

/** The 24 whitelisted keys and their locale entry ids, in display order. */
export const PERMISSION_LABEL_IDS = {
  "account.profile.view": "accountProfileView",
  "account.profile.edit": "accountProfileEdit",
  "dashboard.view": "dashboardView",
  "task.list.view": "taskListView",
  "task.create": "taskCreate",
  "task.detail.view": "taskDetailView",
  "task.detail.edit": "taskDetailEdit",
  "task.members.manage": "taskMembersManage",
  "task.lifecycle.manage": "taskLifecycleManage",
  "task.delete": "taskDelete",
  "annotation.annotate": "annotationAnnotate",
  "annotation.review": "annotationReview",
  "annotation.exception.resolve": "annotationExceptionResolve",
  "annotation.dispute.adjudicate": "annotationDisputeAdjudicate",
  "dataset.stats.view": "datasetStatsView",
  "dataset.quality.view": "datasetQualityView",
  "dataset.export": "datasetExport",
  "dataset.ingestion.view": "datasetIngestionView",
  "dataset.ingestion.create": "datasetIngestionCreate",
  "admin.user_management.view": "adminUserManagementView",
  "admin.user_management.manage": "adminUserManagementManage",
  "admin.role_settings.view": "adminRoleSettingsView",
  "admin.role_settings.manage": "adminRoleSettingsManage",
  "admin.platform_overview.view": "adminPlatformOverviewView",
} as const satisfies Record<string, string>;

/** A whitelisted permission key. */
export type KnownPermissionKey = keyof typeof PERMISSION_LABEL_IDS;

/** Whether `key` is one of the whitelisted keys this page has words for. */
export function isKnownPermissionKey(key: string): key is KnownPermissionKey {
  return Object.hasOwn(PERMISSION_LABEL_IDS, key);
}

/**
 * The `admin` key of a permission's description, or null for a key this page
 * has no words for (the backend refuses such a stored matrix, so it is never
 * drawn).
 */
export function permissionDescriptionKey(key: string): string | null {
  return isKnownPermissionKey(key)
    ? `roleSettings.permissions.${PERMISSION_LABEL_IDS[key]}.description`
    : null;
}

/** The `admin` key of a permission's name, or null for a key this page has no words for. */
export function permissionNameKey(key: string): string | null {
  return isKnownPermissionKey(key)
    ? `roleSettings.permissions.${PERMISSION_LABEL_IDS[key]}.name`
    : null;
}

/** The `admin` key of a role column's name. */
export function roleNameKey(role: RoleMatrixRoleDataKey): string {
  return `roleSettings.roles.${role}`;
}

/** The `admin` key of a section row's title. */
export function sectionTitleKey(section: PermissionKeyDataSection): string {
  return `roleSettings.sections.${section}`;
}

/** Whether `value` is one of the five role keys the contract defines. */
export function isRoleKey(value: string): value is RoleMatrixRoleDataKey {
  return ["user", "super_admin", "project_leader", "reviewer", "annotator"].includes(value);
}

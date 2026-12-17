/**
 * Each section's 「編輯」 entry (task-settings-edit design D14, task-members-settings
 * design D14; ui-design §「編輯」入口; spec 03-03 §誰能編輯、什麼時候能編輯;
 * clarification Q3). Review settings follow `viewer.canManageMembers` (their
 * write is `task.members.manage`), the other four `viewer.canEditSettings`.
 * It reads only the task read's `viewer` and `status`: the backend still
 * refuses every write it does not allow, so hiding a button never stands in
 * for that refusal.
 */
import type { TaskDetailDataStatus, TaskViewerData } from "@/api/generated/label-suite.schemas";

import type { SettingsSection } from "./use-settings-section";

/** Why an entry is disabled or absent; each names one sentence of the locale. */
export type ReadOnlyReason = "notDraft" | "noPermission" | "reviewer";

/** One section's entry. */
export type EditAccess =
  | { kind: "available" }
  | { kind: "disabled"; reason: "notDraft" }
  | { kind: "hidden"; reason: "noPermission" | "reviewer" };

/** The project leader's entry for a section, by status (ui-design table). */
function leaderAccess(status: TaskDetailDataStatus, section: SettingsSection): EditAccess {
  if (status === "draft") return { kind: "available" };
  // The guideline's text and files stay editable while IAA waits (S156); its switch does not.
  if (status === "waiting_iaa_confirmation" && section === "guideline") {
    return { kind: "available" };
  }
  return { kind: "disabled", reason: "notDraft" };
}

/**
 * The entry of `section` for `viewer` on a task in `status`. Roles add up: a
 * project leader who is also a reviewer gets the leader's entry.
 */
export function editAccess(
  viewer: TaskViewerData,
  status: TaskDetailDataStatus,
  section: SettingsSection,
): EditAccess {
  if (!viewer.roles.includes("project_leader")) return { kind: "hidden", reason: "reviewer" };
  const allowed = section === "review" ? viewer.canManageMembers : viewer.canEditSettings;
  if (!allowed) return { kind: "hidden", reason: "noPermission" };
  return leaderAccess(status, section);
}

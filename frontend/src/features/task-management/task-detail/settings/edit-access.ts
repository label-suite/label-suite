/**
 * Each section's 「編輯」 entry (task-settings-edit design D14; ui-design
 * §「編輯」入口; spec 03-03 §誰能編輯、什麼時候能編輯; clarification Q6, Q10).
 * It reads only the task read's `viewer` and `status`: the backend still
 * refuses every write it does not allow, so hiding a button never stands in
 * for that refusal.
 */
import type { TaskDetailDataStatus, TaskViewerData } from "@/api/generated/label-suite.schemas";

import type { SettingsSection } from "./use-settings-section";

/** Why an entry is disabled or absent; each names one sentence of the locale. */
export type ReadOnlyReason = "notDraft" | "notOpen" | "noPermission" | "reviewer";

/** One section's entry. */
export type EditAccess =
  | { kind: "available" }
  | { kind: "disabled"; reason: "notDraft" | "notOpen" }
  | { kind: "hidden"; reason: "noPermission" | "reviewer" };

/** The two sections this change lets a leader edit. */
const OPEN_SECTIONS: ReadonlySet<SettingsSection> = new Set(["basic", "labeling"]);

/** The project leader's entry for a section, by status (ui-design table). */
function leaderAccess(status: TaskDetailDataStatus, section: SettingsSection): EditAccess {
  if (status === "draft") {
    return OPEN_SECTIONS.has(section)
      ? { kind: "available" }
      : { kind: "disabled", reason: "notOpen" };
  }
  // While IAA waits, only the guideline could still be edited; it is not open yet (W1).
  if (status === "waiting_iaa_confirmation" && section === "guideline") {
    return { kind: "disabled", reason: "notOpen" };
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
  if (!viewer.canEditSettings) return { kind: "hidden", reason: "noPermission" };
  return leaderAccess(status, section);
}

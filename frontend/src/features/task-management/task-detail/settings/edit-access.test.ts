/**
 * Who sees which 「編輯」 (task-settings-edit design D14; ui-design §「編輯」入口;
 * spec task-settings 「每個區塊的編輯入口依角色與任務狀態呈現」): five statuses ×
 * four callers × five sections, every cell listed once.
 */
import { describe, expect, it } from "vitest";

import type { TaskDetailDataStatus, TaskViewerData } from "@/api/generated/label-suite.schemas";

import { editAccess, type EditAccess } from "./edit-access";
import type { SettingsSection } from "./use-settings-section";

const LEADER: TaskViewerData = {
  roles: ["project_leader"],
  canEditSettings: true,
  canManageMembers: true,
  canManageLifecycle: true,
};
const LEADER_CLOSED: TaskViewerData = { ...LEADER, canEditSettings: false };
const REVIEWER: TaskViewerData = {
  roles: ["reviewer"],
  canEditSettings: false,
  canManageMembers: false,
  canManageLifecycle: false,
};
const BOTH: TaskViewerData = { ...LEADER, roles: ["project_leader", "reviewer"] };

const AVAILABLE: EditAccess = { kind: "available" };
const NOT_DRAFT: EditAccess = { kind: "disabled", reason: "notDraft" };
const NOT_OPEN: EditAccess = { kind: "disabled", reason: "notOpen" };
const NO_PERMISSION: EditAccess = { kind: "hidden", reason: "noPermission" };
const REVIEWER_ONLY: EditAccess = { kind: "hidden", reason: "reviewer" };

const SECTIONS: readonly SettingsSection[] = [
  "basic",
  "labeling",
  "guideline",
  "sampling",
  "review",
];
const STATUSES: readonly TaskDetailDataStatus[] = [
  "draft",
  "dry_run_in_progress",
  "waiting_iaa_confirmation",
  "official_run_in_progress",
  "completed",
];

/** The leader's expected entry: sections in the order basic, labeling, guideline, sampling, review. */
const LEADER_TABLE: Record<TaskDetailDataStatus, readonly EditAccess[]> = {
  draft: [AVAILABLE, AVAILABLE, NOT_OPEN, NOT_OPEN, NOT_OPEN],
  dry_run_in_progress: [NOT_DRAFT, NOT_DRAFT, NOT_DRAFT, NOT_DRAFT, NOT_DRAFT],
  waiting_iaa_confirmation: [NOT_DRAFT, NOT_DRAFT, NOT_OPEN, NOT_DRAFT, NOT_DRAFT],
  official_run_in_progress: [NOT_DRAFT, NOT_DRAFT, NOT_DRAFT, NOT_DRAFT, NOT_DRAFT],
  completed: [NOT_DRAFT, NOT_DRAFT, NOT_DRAFT, NOT_DRAFT, NOT_DRAFT],
};

describe("editAccess", () => {
  for (const status of STATUSES) {
    SECTIONS.forEach((section, index) => {
      it(`${status} × ${section}`, () => {
        expect(editAccess(LEADER, status, section)).toEqual(LEADER_TABLE[status][index]);
        expect(editAccess(BOTH, status, section)).toEqual(LEADER_TABLE[status][index]);
        expect(editAccess(LEADER_CLOSED, status, section)).toEqual(NO_PERMISSION);
        expect(editAccess(REVIEWER, status, section)).toEqual(REVIEWER_ONLY);
      });
    });
  }

  it("treats a caller with no settings role as read-only", () => {
    const annotator: TaskViewerData = { ...REVIEWER, roles: ["annotator"] };

    expect(editAccess(annotator, "draft", "basic")).toEqual(REVIEWER_ONLY);
  });
});

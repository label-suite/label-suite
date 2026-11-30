/**
 * The site-wide route addresses (dashboard-shell design D4): the sidebar and
 * the dashboard's action cards build their links from these, so the paths and
 * the entry mark exist once. The annotation entry never names a task, a task
 * type or an output type (Hard Rule 5; spec 04-01 §路由上下文與回退).
 */
import { describe, expect, it } from "vitest";

import {
  ANNOTATION_ENTRY_ROLES,
  ANNOTATION_LIST_PATH,
  DASHBOARD_HREF,
  DATASET_ANALYSIS_LIST_HREF,
  PROFILE_HREF,
  ROLE_SETTINGS_HREF,
  TASK_LIST_HREF,
  USER_MANAGEMENT_HREF,
  annotationEntryHref,
} from "./route-paths";

const TASK_PARAMETERS = ["task", "task_id", "taskId", "task_type", "output_type", "view"];

/** The query parameter names of an in-app href. */
function parameterNames(href: string): string[] {
  return [...new URL(href, "https://app.invalid").searchParams.keys()];
}

describe("route paths", () => {
  it("names the dashboard, the task list, the annotation list and the other sidebar targets", () => {
    expect(DASHBOARD_HREF).toBe("/dashboard/dashboard");
    expect(TASK_LIST_HREF).toBe("/task-management/task-list");
    expect(ANNOTATION_LIST_PATH).toBe("/annotation/annotation-list");
    expect(DATASET_ANALYSIS_LIST_HREF).toBe("/dataset/dataset-analysis-list");
    expect(USER_MANAGEMENT_HREF).toBe("/admin/user-management");
    expect(ROLE_SETTINGS_HREF).toBe("/admin/role-settings");
    expect(PROFILE_HREF).toBe("/account/profile");
  });
});

describe("annotationEntryHref", () => {
  it("accepts only the annotator and reviewer roles", () => {
    expect(ANNOTATION_ENTRY_ROLES).toEqual(["annotator", "reviewer"]);
  });

  it("rejects project_leader at compile time only", () => {
    // Exception disposition is reached from the task list, never the annotation list
    // (07-01 Q15, Q18). This is a type check, not a runtime guard: the function is never called.
    const rejected = (): string =>
      // @ts-expect-error project_leader is a task role but not an annotation entry role.
      annotationEntryHref("project_leader");
    expect(typeof rejected).toBe("function");
  });

  it("carries only the entry mark without a role", () => {
    expect(annotationEntryHref()).toBe("/annotation/annotation-list?entry=nav");
  });

  it.each([
    ["annotator", "/annotation/annotation-list?entry=nav&role=annotator"],
    ["reviewer", "/annotation/annotation-list?entry=nav&role=reviewer"],
  ] as const)("adds role=%s after the entry mark", (role, expected) => {
    expect(annotationEntryHref(role)).toBe(expected);
  });

  it.each([undefined, "annotator", "reviewer"] as const)(
    "names no task or task type (role %s)",
    (role) => {
      const names = parameterNames(annotationEntryHref(role));

      for (const name of TASK_PARAMETERS) {
        expect(names).not.toContain(name);
      }
    },
  );
});

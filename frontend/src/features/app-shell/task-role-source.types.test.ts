/**
 * `lib/task-roles.ts` is the frontend's one task-role list (task-members-settings
 * design D11, SD-11). `lib/` cannot import `api/` (frontend-agent-rules F1), so
 * this type test keeps it and the generated contract types in step: a role
 * added or renamed on either side fails type checking here.
 */
import { describe, expectTypeOf, it } from "vitest";

import type {
  TaskMemberDataTaskRole,
  TaskRoleSummaryDataHeldRolesItem,
} from "@/api/generated/label-suite.schemas";
import type { TaskRole } from "@/lib/task-roles";

describe("TaskRole and the generated task-role types", () => {
  it("is the same set as the summary's heldRoles item", () => {
    expectTypeOf<TaskRole>().toEqualTypeOf<TaskRoleSummaryDataHeldRolesItem>();
    expectTypeOf<TaskRoleSummaryDataHeldRolesItem>().toExtend<TaskRole>();
    expectTypeOf<TaskRole>().toExtend<TaskRoleSummaryDataHeldRolesItem>();
  });

  it("is the same set as a member row's taskRole", () => {
    expectTypeOf<TaskRole>().toEqualTypeOf<TaskMemberDataTaskRole>();
    expectTypeOf<TaskMemberDataTaskRole>().toExtend<TaskRole>();
    expectTypeOf<TaskRole>().toExtend<TaskMemberDataTaskRole>();
  });
});

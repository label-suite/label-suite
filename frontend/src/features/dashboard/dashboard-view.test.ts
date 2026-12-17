import { describe, expect, it } from "vitest";

import type { TaskRole } from "@/lib/task-roles";

import type { DashboardEntryAccessState } from "./use-dashboard-entry-access";
import { resolveDashboardView as resolve, type DashboardTaskRoleState } from "./dashboard-view";

/** Both entry cells answered open, the state of an untouched matrix. */
const BOTH_OPEN: DashboardEntryAccessState = {
  status: "ready",
  canCreateTask: true,
  canViewTaskList: true,
};

/** `resolveDashboardView` with the two entry cells open unless a test says otherwise. */
function resolveDashboardView(
  systemRole: string,
  taskRoleState: DashboardTaskRoleState,
  entryAccess: DashboardEntryAccessState = BOTH_OPEN,
) {
  return resolve(systemRole, taskRoleState, entryAccess);
}

/** A ready state holding exactly the given task roles. */
function ready(...roles: TaskRole[]): DashboardTaskRoleState {
  return { status: "ready", answer: { heldRoles: new Set(roles) } };
}

const LOADING: DashboardTaskRoleState = { status: "loading" };
const ERROR: DashboardTaskRoleState = { status: "error" };

describe("resolveDashboardView", () => {
  it.each(["", "guest", "admin", "USER", "Super_Admin"])(
    "treats the system role %j as invalidRole, whatever the task roles are",
    (role) => {
      expect(resolveDashboardView(role, ready("project_leader"))).toBe("invalidRole");
      expect(resolveDashboardView(role, LOADING)).toBe("invalidRole");
      expect(resolveDashboardView(role, ERROR)).toBe("invalidRole");
    },
  );

  it.each([
    ["loading", LOADING],
    ["error", ERROR],
    ["ready without roles", ready()],
    ["ready with every role", ready("annotator", "reviewer", "project_leader")],
  ])("gives super_admin systemAdmin while the task roles are %s", (_name, state) => {
    expect(resolveDashboardView("super_admin", state)).toBe("systemAdmin");
  });

  it("does not read the task-role state at all for super_admin", () => {
    const throwing = new Proxy({} as DashboardTaskRoleState, {
      get() {
        throw new Error("task-role state was read");
      },
    });
    const throwingAccess = new Proxy({} as DashboardEntryAccessState, {
      get() {
        throw new Error("entry-access state was read");
      },
    });
    expect(resolveDashboardView("super_admin", throwing, throwingAccess)).toBe("systemAdmin");
  });

  it("maps a platform member's loading and error states", () => {
    expect(resolveDashboardView("user", LOADING)).toBe("loading");
    expect(resolveDashboardView("user", ERROR)).toBe("error");
  });

  it("gives a platform member with no task role noTaskRole", () => {
    expect(resolveDashboardView("user", ready())).toBe("noTaskRole");
  });

  it("gives projectLeader to anyone holding project_leader", () => {
    expect(resolveDashboardView("user", ready("project_leader"))).toBe("projectLeader");
  });

  it("gives reviewer to a reviewer, and to a reviewer who is also an annotator", () => {
    expect(resolveDashboardView("user", ready("reviewer"))).toBe("reviewer");
    expect(resolveDashboardView("user", ready("annotator", "reviewer"))).toBe("reviewer");
  });

  it("gives annotator only to someone holding just the annotator role", () => {
    expect(resolveDashboardView("user", ready("annotator"))).toBe("annotator");
  });

  it("ranks project leader over reviewer over annotator", () => {
    expect(resolveDashboardView("user", ready("annotator", "reviewer", "project_leader"))).toBe(
      "projectLeader",
    );
    expect(resolveDashboardView("user", ready("reviewer", "project_leader"))).toBe("projectLeader");
    expect(resolveDashboardView("user", ready("annotator", "project_leader"))).toBe(
      "projectLeader",
    );
  });
});

describe("resolveDashboardView with no task role (卡 A 的兩格)", () => {
  it("waits for the two cells before drawing any card", () => {
    expect(resolveDashboardView("user", ready(), { status: "loading" })).toBe("loading");
    expect(resolveDashboardView("user", ready(), { status: "idle" })).toBe("loading");
  });

  it("fails the whole layout when the two cells cannot be read", () => {
    expect(
      resolveDashboardView("user", ready(), { status: "error", retry: () => Promise.resolve() }),
    ).toBe("error");
  });

  it("draws three cards when both cells are open", () => {
    expect(resolveDashboardView("user", ready(), BOTH_OPEN)).toBe("noTaskRole");
  });

  it.each([
    ["建立新任務 closed", { canCreateTask: false, canViewTaskList: true }],
    ["檢視任務列表 closed", { canCreateTask: true, canViewTaskList: false }],
    ["both closed", { canCreateTask: false, canViewTaskList: false }],
  ])("draws two cards when %s", (_name, cells) => {
    expect(resolveDashboardView("user", ready(), { status: "ready", ...cells })).toBe(
      "noTaskRoleTwoCards",
    );
  });

  it("never reads the cells for a member who holds a task role", () => {
    const throwingAccess = new Proxy({} as DashboardEntryAccessState, {
      get() {
        throw new Error("entry-access state was read");
      },
    });
    expect(resolveDashboardView("user", ready("annotator"), throwingAccess)).toBe("annotator");
    expect(resolveDashboardView("user", LOADING, throwingAccess)).toBe("loading");
    expect(resolveDashboardView("user", ERROR, throwingAccess)).toBe("error");
  });
});

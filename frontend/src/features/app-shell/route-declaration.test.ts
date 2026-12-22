/**
 * Reading what a route declares in its `handle` (sidebar-nav design D4). Route
 * handles are untyped, so only valid declarations count, and the deepest wins.
 */
import { describe, expect, it } from "vitest";

import { readRouteDeclaration } from "./route-declaration";
import { buildSidebarNav } from "./sidebar/sidebar-nav-model";
import { NO_TASK_ROLE } from "./task-role-source";

describe("readRouteDeclaration", () => {
  it("takes the deepest handle that declares a navKey", () => {
    expect(
      readRouteDeclaration([
        undefined,
        { navKey: "dashboard" },
        { navKey: "systemAdmin", adminSubKey: "roleSettings", roleIndicator: "systemAdmin" },
        { shortcutGroups: [] },
      ]),
    ).toEqual({ navKey: "systemAdmin", adminSubKey: "roleSettings", roleIndicator: "systemAdmin" });
  });

  it("keeps only the valid optional fields", () => {
    expect(
      readRouteDeclaration([{ navKey: "profile", adminSubKey: "users", roleIndicator: "boss" }]),
    ).toEqual({ navKey: "profile" });
  });

  it("is null when no route declares a known navKey", () => {
    expect(readRouteDeclaration([null, { navKey: "tasks" }, "dashboard", {}])).toBeNull();
  });

  it("treats a handle that is an array as no declaration", () => {
    expect(readRouteDeclaration([[]])).toBeNull();
  });
});

describe("the user management page's declaration (user-management D11)", () => {
  /** The handle /admin/user-management declares in app/router.tsx. */
  const USER_MANAGEMENT_HANDLE = {
    navKey: "systemAdmin",
    adminSubKey: "userManagement",
    roleIndicator: "systemAdmin",
  };

  it("[07-01-S08] makes the role label 系統管理員 for an admin with no task role, and only there", () => {
    const onPage = buildSidebarNav({
      systemRole: "super_admin",
      taskRoles: NO_TASK_ROLE,
      taskRolesStatus: "ready",
      route: readRouteDeclaration([undefined, USER_MANAGEMENT_HANDLE]),
    });
    const onDashboard = buildSidebarNav({
      systemRole: "super_admin",
      taskRoles: NO_TASK_ROLE,
      taskRolesStatus: "ready",
      route: readRouteDeclaration([{ navKey: "dashboard" }]),
    });

    expect(onPage.roleLabelKey).toBe("role.systemAdmin");
    expect(onDashboard.roleLabelKey).toBe("role.generalUser");
  });

  it("marks System Administration and its 使用者管理 entry as the current place", () => {
    const model = buildSidebarNav({
      systemRole: "super_admin",
      taskRoles: NO_TASK_ROLE,
      taskRolesStatus: "ready",
      route: readRouteDeclaration([USER_MANAGEMENT_HANDLE]),
    });

    const admin = model.items.find((item) => item.key === "systemAdmin");
    expect(admin?.current).toBe(true);
    expect(admin?.children?.find((child) => child.key === "userManagement")?.current).toBe(true);
    expect(admin?.children?.find((child) => child.key === "roleSettings")?.current).toBe(false);
  });
});

describe("the role settings page's declaration (role-settings ui-design §頁面與路由)", () => {
  /** The handle /admin/role-settings declares in app/router.tsx. */
  const ROLE_SETTINGS_HANDLE = {
    navKey: "systemAdmin",
    adminSubKey: "roleSettings",
    roleIndicator: "systemAdmin",
  };

  it("[07-01-S12] marks System Administration and its 角色設定 entry as the current place, not 使用者管理", () => {
    const model = buildSidebarNav({
      systemRole: "super_admin",
      taskRoles: NO_TASK_ROLE,
      taskRolesStatus: "ready",
      route: readRouteDeclaration([undefined, ROLE_SETTINGS_HANDLE]),
    });

    const current = model.items.filter((item) => item.current);
    expect(current.map((item) => item.key)).toEqual(["systemAdmin"]);
    const admin = model.items.find((item) => item.key === "systemAdmin");
    expect(admin?.children?.find((child) => child.key === "roleSettings")?.current).toBe(true);
    expect(admin?.children?.find((child) => child.key === "userManagement")?.current).toBe(false);
  });

  it("角色設定頁的角色標示讀作系統管理員: for an admin with no task role", () => {
    const model = buildSidebarNav({
      systemRole: "super_admin",
      taskRoles: NO_TASK_ROLE,
      taskRolesStatus: "ready",
      route: readRouteDeclaration([ROLE_SETTINGS_HANDLE]),
    });

    expect(model.roleLabelKey).toBe("role.systemAdmin");
  });
});

/**
 * buildSidebarNav, the one place the sidebar decides by role (sidebar-nav
 * design D3, D4; sidebar-task-role-disable design D3). The tables lock spec
 * 07-01 §導覽項目與可見性 rules 1–12 and notes, and §進入模組的條件 rules 1–3.
 * Two decisions stay apart: whether an item is drawn disabled (from the roles
 * the sidebar shows) and whether a click on an item drawn clickable is
 * blocked (from the roles read at the click).
 */
import { describe, expect, it } from "vitest";

import type { TaskRole } from "@/lib/task-roles";

import {
  ANNOTATION_HREF,
  buildSidebarNav,
  type SidebarNavInput,
  type SidebarNavModel,
} from "./sidebar-nav-model";
import type { TaskRoleAnswer } from "../task-role-source";

function answer(held: readonly TaskRole[], current: TaskRole | null = null): TaskRoleAnswer {
  return { heldRoles: new Set(held), currentTaskRole: current };
}

const NO_TASK_ROLE = answer([]);

function build(overrides: Partial<SidebarNavInput> = {}): SidebarNavModel {
  return buildSidebarNav({
    systemRole: "user",
    taskRoles: NO_TASK_ROLE,
    taskRolesStatus: "ready",
    route: { navKey: "dashboard" },
    ...overrides,
  });
}

function item(model: SidebarNavModel, key: string) {
  const found = model.items.find((entry) => entry.key === key);
  if (found === undefined) {
    throw new Error(`no item ${key}`);
  }
  return found;
}

describe("items by system role (07-01 §導覽項目與可見性 1–3)", () => {
  it("平台成員看不到系統管理: five items in order", () => {
    expect(build().items.map((entry) => entry.key)).toEqual([
      "dashboard",
      "taskManagement",
      "annotation",
      "datasetAnalysis",
      "profile",
    ]);
  });

  it("系統管理員看到系統管理: six items, System Administration before Profile", () => {
    const model = build({ systemRole: "super_admin" });

    expect(model.items.map((entry) => entry.key)).toEqual([
      "dashboard",
      "taskManagement",
      "annotation",
      "datasetAnalysis",
      "systemAdmin",
      "profile",
    ]);
    expect(item(model, "systemAdmin")).toMatchObject({
      labelKey: "nav.systemAdmin",
      href: "/admin/user-management",
      blocked: null,
    });
    expect(item(model, "systemAdmin").children).toEqual([
      {
        key: "userManagement",
        labelKey: "adminNav.userManagement",
        href: "/admin/user-management",
        current: false,
      },
      {
        key: "roleSettings",
        labelKey: "adminNav.roleSettings",
        href: "/admin/role-settings",
        current: false,
      },
    ]);
  });

  it("gives every fixed item its name and target", () => {
    const model = build({ systemRole: "super_admin" });

    expect(
      model.items
        .filter((entry) => entry.key !== "annotation")
        .map((entry) => [entry.key, entry.labelKey, entry.href]),
    ).toEqual([
      ["dashboard", "nav.dashboard", "/dashboard/dashboard"],
      ["taskManagement", "nav.taskManagement", "/task-management/task-list"],
      ["datasetAnalysis", "nav.datasetAnalysis", "/dataset/dataset-analysis-list"],
      ["systemAdmin", "nav.systemAdmin", "/admin/user-management"],
      ["profile", "nav.profile", "/account/profile"],
    ]);
  });
});

/**
 * held task roles, current task role → third item's name, role label,
 * annotation disabled?, dataset analysis disabled?
 */
const TRUTH_TABLE: [string, TaskRoleAnswer, string, string, boolean, boolean][] = [
  ["no task role anywhere", answer([]), "nav.annotation", "role.generalUser", true, true],
  [
    "annotator in the current task",
    answer(["annotator"], "annotator"),
    "nav.annotation",
    "role.annotator",
    false,
    true,
  ],
  [
    "reviewer in the current task",
    answer(["reviewer"], "reviewer"),
    "nav.review",
    "role.reviewer",
    false,
    true,
  ],
  [
    "project leader in the current task",
    answer(["project_leader"], "project_leader"),
    "nav.exceptionDisposition",
    "role.projectLeader",
    false,
    false,
  ],
  [
    "project leader only, no current task",
    answer(["project_leader"]),
    "nav.exceptionDisposition",
    "role.generalUser",
    false,
    false,
  ],
  [
    "annotator elsewhere, no current task",
    answer(["annotator"]),
    "nav.annotation",
    "role.generalUser",
    false,
    true,
  ],
  [
    "reviewer elsewhere, no current task",
    answer(["reviewer"]),
    "nav.annotation",
    "role.generalUser",
    false,
    true,
  ],
  [
    "project leader and annotator elsewhere, no current task",
    answer(["project_leader", "annotator"]),
    "nav.annotation",
    "role.generalUser",
    false,
    false,
  ],
  [
    "project leader elsewhere, annotator in the current task",
    answer(["project_leader", "annotator"], "annotator"),
    "nav.annotation",
    "role.annotator",
    false,
    false,
  ],
  [
    "project leader elsewhere, reviewer in the current task",
    answer(["project_leader", "reviewer"], "reviewer"),
    "nav.review",
    "role.reviewer",
    false,
    false,
  ],
  [
    "annotator elsewhere, reviewer in the current task",
    answer(["annotator", "reviewer"], "reviewer"),
    "nav.review",
    "role.reviewer",
    false,
    true,
  ],
];

const ANNOTATION_DISABLED = { hintKey: "navHint.annotation" };
const DATASET_DISABLED = { hintKey: "navHint.datasetAnalysis" };

describe("task-role truth table (07-01 §導覽項目與可見性 4–11, §進入模組的條件 1–3)", () => {
  it.each(TRUTH_TABLE)(
    "%s",
    (_case, taskRoles, thirdLabel, roleLabel, annotationDisabled, datasetDisabled) => {
      const model = build({ taskRoles });

      expect(item(model, "annotation").labelKey).toBe(thirdLabel);
      expect(model.roleLabelKey).toBe(roleLabel);
      expect(item(model, "annotation").disabled).toEqual(
        annotationDisabled ? ANNOTATION_DISABLED : null,
      );
      expect(item(model, "datasetAnalysis").disabled).toEqual(
        datasetDisabled ? DATASET_DISABLED : null,
      );
      // Without a click-time read, nothing is blocked.
      expect(item(model, "annotation").blocked).toBeNull();
      expect(item(model, "datasetAnalysis").blocked).toBeNull();
    },
  );

  it("[07-01-S95] 沒有任務角色時標記作業顯示但停用: the third item stays in place, reads 標記作業 and is disabled with its hint", () => {
    const model = build();

    expect(model.items.map((entry) => entry.key)).toEqual([
      "dashboard",
      "taskManagement",
      "annotation",
      "datasetAnalysis",
      "profile",
    ]);
    expect(model.roleLabelKey).toBe("role.generalUser");
    expect(item(model, "annotation")).toMatchObject({
      labelKey: "nav.annotation",
      disabled: ANNOTATION_DISABLED,
      blocked: null,
    });
  });

  it("[07-01-S96] 不是專案負責人時資料集分析顯示但停用: an annotator and reviewer elsewhere sees dataset analysis disabled", () => {
    const model = build({ taskRoles: answer(["annotator", "reviewer"]) });

    expect(item(model, "datasetAnalysis")).toMatchObject({
      href: "/dataset/dataset-analysis-list",
      disabled: DATASET_DISABLED,
      blocked: null,
    });
    expect(item(model, "annotation").disabled).toBeNull();
  });

  it("[07-01-S102] 系統管理員沒有任務角色時兩項停用: six items, both disabled, System Administration clickable", () => {
    const model = build({ systemRole: "super_admin" });

    expect(model.items).toHaveLength(6);
    expect(item(model, "annotation").disabled).toEqual(ANNOTATION_DISABLED);
    expect(item(model, "datasetAnalysis").disabled).toEqual(DATASET_DISABLED);
    for (const key of ["dashboard", "taskManagement", "systemAdmin", "profile"]) {
      expect(item(model, key).disabled).toBeNull();
    }
  });

  it("[07-01-S99] 在別的任務是專案負責人時資料集分析可以點 (側欄半段): a reviewer here who leads another task gets the dataset analysis list link", () => {
    const model = build({ taskRoles: answer(["project_leader", "reviewer"], "reviewer") });

    expect(item(model, "datasetAnalysis")).toMatchObject({
      href: "/dataset/dataset-analysis-list",
      disabled: null,
      blocked: null,
    });
    const withClickRead = build({
      taskRoles: answer(["project_leader", "reviewer"], "reviewer"),
      clickTimeHeldRoles: new Set(["project_leader", "reviewer"]),
    });
    expect(item(withClickRead, "datasetAnalysis").blocked).toBeNull();
  });

  it("[07-01-S100] 專案負責人進得去資料集分析 (側欄半段): the current task's project leader gets the link, never the task list", () => {
    const model = build({
      taskRoles: answer(["project_leader"], "project_leader"),
      clickTimeHeldRoles: new Set(["project_leader"]),
    });

    expect(item(model, "datasetAnalysis")).toMatchObject({
      href: "/dataset/dataset-analysis-list",
      disabled: null,
      blocked: null,
    });
  });

  it("只有標記員時只有資料集分析停用", () => {
    const model = build({ taskRoles: answer(["annotator"]) });

    expect(item(model, "annotation")).toMatchObject({ href: ANNOTATION_HREF, disabled: null });
    expect(item(model, "datasetAnalysis").disabled).toEqual(DATASET_DISABLED);
  });

  it("只有審核員時標記作業讀作審核作業且資料集分析停用", () => {
    const model = build({ taskRoles: answer(["reviewer"], "reviewer") });

    expect(item(model, "annotation")).toMatchObject({ labelKey: "nav.review", disabled: null });
    expect(item(model, "datasetAnalysis").disabled).toEqual(DATASET_DISABLED);
  });

  it("專案負責人兩項都可點", () => {
    const model = build({ taskRoles: answer(["project_leader"]) });

    expect(item(model, "annotation").disabled).toBeNull();
    expect(item(model, "datasetAnalysis").disabled).toBeNull();
  });

  it.each(["loading", "error"] as const)(
    "任務角色讀取%s時兩項可點: neither item is disabled and nothing is blocked without a click-time read",
    (taskRolesStatus) => {
      const model = build({ taskRolesStatus });

      expect(model.roleLabelKey).toBe("role.generalUser");
      expect(item(model, "annotation")).toMatchObject({
        labelKey: "nav.annotation",
        href: ANNOTATION_HREF,
        disabled: null,
        blocked: null,
      });
      expect(item(model, "datasetAnalysis")).toMatchObject({ disabled: null, blocked: null });
    },
  );

  it("sends the exception-disposition reading to the task list (07-01 §進入模組的條件 note)", () => {
    expect(item(build({ taskRoles: answer(["project_leader"]) }), "annotation").href).toBe(
      "/task-management/task-list",
    );
  });

  it("links the third item to the annotation list with only the entry mark otherwise (Hard Rule 5)", () => {
    expect(ANNOTATION_HREF).toBe("/annotation/annotation-list?entry=nav");
    for (const [, taskRoles, thirdLabel] of TRUTH_TABLE) {
      const href = item(build({ taskRoles }), "annotation").href;
      if (thirdLabel !== "nav.exceptionDisposition") {
        expect(href).toBe(ANNOTATION_HREF);
      }
      expect(href).not.toMatch(/task_type|task_id|taskId|output/i);
    }
  });

  it("never disables or blocks the other items", () => {
    const model = build({ systemRole: "super_admin", clickTimeHeldRoles: new Set() });

    for (const key of ["dashboard", "taskManagement", "systemAdmin", "profile"]) {
      expect(item(model, key).disabled).toBeNull();
      expect(item(model, key).blocked).toBeNull();
    }
  });
});

describe("blocking at the click, from the roles read then (07-01 §進入模組的條件 3, rule 12)", () => {
  it("[07-01-S13] blocks 標記作業 drawn clickable when the click-time read holds no role", () => {
    const model = build({ taskRoles: answer(["annotator"]), clickTimeHeldRoles: new Set() });

    expect(item(model, "annotation")).toMatchObject({
      disabled: null,
      blocked: { kind: "annotation", landing: "/dashboard/dashboard" },
    });
  });

  it("[07-01-S14] 側欄半段: does not block 標記作業 when the click-time read holds a role in another task", () => {
    const model = build({
      taskRoles: answer(["annotator"]),
      clickTimeHeldRoles: new Set(["annotator"]),
    });

    expect(item(model, "annotation")).toMatchObject({ href: ANNOTATION_HREF, blocked: null });
  });

  it("[07-01-S19] blocks 資料集分析 drawn clickable when the click-time read leads no task, landing on the task list", () => {
    const model = build({
      taskRoles: answer(["project_leader", "reviewer"]),
      clickTimeHeldRoles: new Set(["reviewer"]),
    });

    expect(item(model, "datasetAnalysis")).toMatchObject({
      disabled: null,
      blocked: { kind: "datasetAnalysis", landing: "/task-management/task-list" },
    });
    expect(item(model, "annotation").blocked).toBeNull();
  });

  it("blocks a click made while the source was loading when the click-time read says so", () => {
    const model = build({ taskRolesStatus: "loading", clickTimeHeldRoles: new Set() });

    expect(item(model, "annotation").blocked).toEqual({
      kind: "annotation",
      landing: "/dashboard/dashboard",
    });
    expect(item(model, "datasetAnalysis").blocked).toEqual({
      kind: "datasetAnalysis",
      landing: "/task-management/task-list",
    });
  });

  it("never blocks an item drawn disabled: it has no click to block", () => {
    const model = build({ clickTimeHeldRoles: new Set() });

    expect(item(model, "annotation")).toMatchObject({
      disabled: ANNOTATION_DISABLED,
      blocked: null,
    });
    expect(item(model, "datasetAnalysis")).toMatchObject({
      disabled: DATASET_DISABLED,
      blocked: null,
    });
  });

  it("never blocks the exception-disposition reading, which goes to the task list unchecked", () => {
    const model = build({
      taskRoles: answer(["project_leader"]),
      clickTimeHeldRoles: new Set(),
    });

    expect(item(model, "annotation")).toMatchObject({
      labelKey: "nav.exceptionDisposition",
      blocked: null,
    });
  });
});

describe("role label override (07-01 §導覽項目與可見性 note)", () => {
  it("a page that declares systemAdmin shows 系統管理員 over any task role", () => {
    for (const [, taskRoles] of TRUTH_TABLE) {
      const model = build({
        systemRole: "super_admin",
        taskRoles,
        route: { navKey: "systemAdmin", roleIndicator: "systemAdmin" },
      });
      expect(model.roleLabelKey).toBe("role.systemAdmin");
    }
  });
});

describe("current location (07-01 §目前位置)", () => {
  it.each(["dashboard", "taskManagement", "annotation", "datasetAnalysis", "profile"] as const)(
    "marks exactly %s",
    (navKey) => {
      const current = build({ route: { navKey } }).items.filter((entry) => entry.current);

      expect(current.map((entry) => entry.key)).toEqual([navKey]);
    },
  );

  it("marks nothing when the route declares no item", () => {
    const model = build({ systemRole: "super_admin", route: null });

    expect(model.items.filter((entry) => entry.current)).toEqual([]);
    expect(model.roleLabelKey).toBe("role.generalUser");
  });

  it("marks System Administration and the declared submenu entry on an admin page", () => {
    const model = build({
      systemRole: "super_admin",
      route: { navKey: "systemAdmin", adminSubKey: "roleSettings", roleIndicator: "systemAdmin" },
    });

    expect(model.items.filter((entry) => entry.current).map((entry) => entry.key)).toEqual([
      "systemAdmin",
    ]);
    expect(
      item(model, "systemAdmin")
        .children?.filter((entry) => entry.current)
        .map((entry) => entry.key),
    ).toEqual(["roleSettings"]);
  });
});

describe("the task-role source's answer for the current task (07-01, task-members-settings design D11)", () => {
  it("審核員看到審核作業: a reviewer of the current task reads 審核作業 and 審核員", () => {
    const model = build({ taskRoles: answer(["reviewer"], "reviewer") });

    expect(item(model, "annotation").labelKey).toBe("nav.review");
    expect(model.roleLabelKey).toBe("role.reviewer");
  });

  it("專案負責人看到例外處置: the current task's project leader reads 例外處置, 專案負責人 and goes to the task list", () => {
    const model = build({ taskRoles: answer(["project_leader", "annotator"], "project_leader") });

    expect(item(model, "annotation")).toMatchObject({
      labelKey: "nav.exceptionDisposition",
      href: "/task-management/task-list",
      blocked: null,
    });
    expect(model.roleLabelKey).toBe("role.projectLeader");
  });

  it("[07-01-S05] 標記員看到標記作業（側欄半段）: the current task's annotator reads 標記作業, a clickable link to the annotation list; the page half goes to #773", () => {
    const model = build({ taskRoles: answer(["annotator"], "annotator") });

    expect(item(model, "annotation")).toMatchObject({
      labelKey: "nav.annotation",
      href: "/annotation/annotation-list?entry=nav",
      disabled: null,
      blocked: null,
    });
  });

  it("[07-01-S06] 標記員的角色標示讀作標記員（側欄半段）: the current task's annotator is labelled 標記員; the page half goes to #773", () => {
    const model = build({ taskRoles: answer(["annotator"], "annotator") });

    expect(model.roleLabelKey).toBe("role.annotator");
  });
});

describe("the annotation link inside the annotation module (annotation-list-shell 8.5; 07-01 Q34)", () => {
  const CURRENT =
    "/annotation/annotation-list?task_id=T&role=annotator&run_type=dry_run&q=a&notice=no_actionable_review";

  it("uses the link it is given for 標記作業 and 審核作業 when the page reports a task", () => {
    const annotator = build({
      annotationHref: CURRENT,
      taskRoles: answer(["annotator"], "annotator"),
    });
    const reviewer = build({
      annotationHref: CURRENT,
      taskRoles: answer(["reviewer"], "reviewer"),
    });

    expect(item(annotator, "annotation").href).toBe(CURRENT);
    expect(item(annotator, "annotation").labelKey).toBe("nav.annotation");
    expect(item(reviewer, "annotation").href).toBe(CURRENT);
    expect(item(reviewer, "annotation").labelKey).toBe("nav.review");
  });

  it("falls back to the entry mark without a given link, and never changes 例外處置's target", () => {
    expect(item(build(), "annotation").href).toBe(ANNOTATION_HREF);
    const leader = build({
      annotationHref: CURRENT,
      taskRoles: answer(["project_leader"], "project_leader"),
    });
    expect(item(leader, "annotation").href).toBe("/task-management/task-list");
  });

  it("is still the entry mark only, with no task in it, for any other build", () => {
    expect(ANNOTATION_HREF).toBe("/annotation/annotation-list?entry=nav");
  });
});

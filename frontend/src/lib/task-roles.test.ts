/**
 * The task roles (PRD §角色清單) exist once, in the backend matrix's column
 * order, so every list and type of them derives from this one value.
 */
import { describe, expect, it } from "vitest";

import { TASK_ROLES } from "./task-roles";

describe("TASK_ROLES", () => {
  it("names the three task roles in the matrix's column order", () => {
    expect(TASK_ROLES).toEqual(["project_leader", "reviewer", "annotator"]);
  });
});

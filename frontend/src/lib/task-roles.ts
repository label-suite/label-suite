/**
 * The roles a person can hold inside a task (PRD §角色清單), in the backend
 * permission matrix's column order. Values and the type only: which role may
 * do what is decided elsewhere, and the backend decides authorization.
 */

/** Every task role, in the matrix's column order. */
export const TASK_ROLES = ["project_leader", "reviewer", "annotator"] as const;

/** A role a person can hold inside a task. */
export type TaskRole = (typeof TASK_ROLES)[number];

import { Badge, type BadgeVariant } from "@/components/ui/badge";

/** The three task roles. */
export type TaskRole = "project_leader" | "reviewer" | "annotator";

/** Each task role's badge colour (member management ui-design §控制項變體與底色, W9). */
const VARIANTS: Readonly<Record<TaskRole, BadgeVariant>> = {
  project_leader: "neutral",
  reviewer: "role",
  annotator: "success",
};

/** Props of {@link TaskRoleBadge}. */
export interface TaskRoleBadgeProps {
  /** The task role. */
  role: TaskRole;
  /** The role's name in the current language; the page reads it from `common`. */
  label: string;
}

/**
 * A task role as a read-only label (spec task-members 「既有成員的角色改不了」):
 * project leader neutral, reviewer the role colour, annotator success, so
 * reviewers and annotators differ. It reads no locale file.
 */
export function TaskRoleBadge({ role, label }: TaskRoleBadgeProps) {
  return <Badge variant={VARIANTS[role]}>{label}</Badge>;
}

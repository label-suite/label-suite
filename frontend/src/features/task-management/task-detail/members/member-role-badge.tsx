import { useTranslation } from "react-i18next";

import type { TaskMemberDataTaskRole } from "@/api/generated/label-suite.schemas";
import { Badge, type BadgeVariant } from "@/components/ui/badge";

/** Each task role's badge colour (ui-design §控制項變體與底色, W9). */
const VARIANTS: Readonly<Record<TaskMemberDataTaskRole, BadgeVariant>> = {
  project_leader: "neutral",
  reviewer: "role",
  annotator: "success",
};

/** Props of {@link MemberRoleBadge}. */
export interface MemberRoleBadgeProps {
  /** The row's task role. */
  role: TaskMemberDataTaskRole;
}

/**
 * A row's task role as a read-only label (ui-design §元件樹 MemberRoleBadge;
 * spec task-members 「既有成員的角色改不了」): project leader neutral, reviewer
 * the role colour, annotator success, so reviewers and annotators differ.
 */
export function MemberRoleBadge({ role }: MemberRoleBadgeProps) {
  const { t } = useTranslation("taskDetail");
  return <Badge variant={VARIANTS[role]}>{t(`members.roles.${role}`)}</Badge>;
}

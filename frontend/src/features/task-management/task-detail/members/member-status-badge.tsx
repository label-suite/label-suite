import { useTranslation } from "react-i18next";

import type { TaskMemberDataStatus } from "@/api/generated/label-suite.schemas";
import { Badge, type BadgeVariant } from "@/components/ui/badge";

/** Each status's badge colour (ui-design §控制項變體與底色, W9). */
const VARIANTS: Readonly<Record<TaskMemberDataStatus, BadgeVariant>> = {
  active: "role",
  disabled: "neutral",
  invited: "neutral",
  invitation_expired: "neutral",
};

/** Props of {@link MemberStatusBadge}. */
export interface MemberStatusBadgeProps {
  /** The row's status. */
  status: TaskMemberDataStatus;
}

/** A row's status — 啟用, 停用, 邀請中 or 邀請已過期 — as a badge with its word (ui-design §元件樹 MemberStatusBadge). */
export function MemberStatusBadge({ status }: MemberStatusBadgeProps) {
  const { t } = useTranslation("taskDetail");
  return <Badge variant={VARIANTS[status]}>{t(`members.statuses.${status}`)}</Badge>;
}

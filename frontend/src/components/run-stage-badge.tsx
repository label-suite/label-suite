import { Badge, TASK_BADGE_SHAPE } from "@/components/ui/badge";

/** Props of {@link RunStageBadge}. */
export interface RunStageBadgeProps {
  /** The annotation stage; null for a draft, which has no list yet. */
  stage: "dry_run" | "official_run" | null;
  /** The words to show, read by the page (「試標」, 「正式標記」, or 「未建立清單」 for null). */
  label: string;
}

/**
 * The annotation stage as a badge (task-list ui-design §元件樹 RunStageBadge;
 * D18, D25): 「試標」 and 「未建立清單」 are neutral, 「正式標記」 uses the
 * `official` variant. It reads no locale file.
 */
export function RunStageBadge({ stage, label }: RunStageBadgeProps) {
  return (
    <Badge variant={stage === "official_run" ? "official" : "neutral"} className={TASK_BADGE_SHAPE}>
      {label}
    </Badge>
  );
}

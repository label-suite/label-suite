import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { TaskSettingsDetailData } from "@/api/generated/label-suite.schemas";

import type { GuidelineGroupKey } from "../../../task-new/guidelines/task-new-guidelines-store";
import { SettingsRow, SettingsRows } from "../basic-info/basic-info-view";
import { AttachmentLinks } from "./attachment-links";
import { GUIDELINE_GROUPS, guidelineState, guidelineSummary } from "./guideline-form";

/** Props of {@link GuidelineRoleCard}. */
interface GuidelineRoleCardProps {
  /** Which group. */
  group: GuidelineGroupKey;
  /** The stored settings. */
  detail: TaskSettingsDetailData;
  /** The task the attachments belong to. */
  taskId: string;
}

/** One group's card: its title and three rows (prototype `.guideline-role-card`). */
function GuidelineRoleCard({ group, detail, taskId }: GuidelineRoleCardProps) {
  const { t } = useTranslation("taskDetail");
  const titleId = useId();
  const value = detail.guideline[group];
  const summary = guidelineSummary(value.text, t("settings.guideline.ellipsis"));
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-(--space-sm) rounded-(--radius-lg) border border-border bg-surface-subtle p-(--space-md)"
    >
      <h3 id={titleId} className="text-(length:--text-body) font-bold text-foreground">
        {t(`guidelines.${group}.title`, { ns: "taskNew" })}
      </h3>
      <SettingsRows>
        <SettingsRow label={t("settings.guideline.rows.status")}>
          {t(`settings.guideline.states.${guidelineState(value)}`)}
        </SettingsRow>
        <SettingsRow label={t("settings.guideline.rows.attachments")}>
          <AttachmentLinks
            taskId={taskId}
            versionNo={detail.guideline.versionNo}
            group={group}
            attachments={value.attachments}
          />
        </SettingsRow>
        <SettingsRow label={t("settings.guideline.rows.summary")}>
          {summary ?? t("settings.guideline.noSummary")}
        </SettingsRow>
      </SettingsRows>
    </section>
  );
}

/** Props of {@link GuidelineView}. */
export interface GuidelineViewProps {
  /** The stored settings. */
  detail: TaskSettingsDetailData;
  /** The task the attachments belong to. */
  taskId: string;
}

/**
 * The guideline section's view (ui-design §元件樹 GuidelineView; spec
 * task-settings 「標記說明的檢視分兩個角色」): the annotators' and the
 * reviewers' cards top to bottom, each with its status, attachment links and
 * summary, then the force-display row outside the cards.
 */
export function GuidelineView({ detail, taskId }: GuidelineViewProps) {
  const { t } = useTranslation("taskDetail");
  return (
    <div className="flex flex-col gap-(--space-md)">
      {GUIDELINE_GROUPS.map((group) => (
        <GuidelineRoleCard key={group} group={group} detail={detail} taskId={taskId} />
      ))}
      <SettingsRows>
        <SettingsRow label={t("guidelines.forceDisplay", { ns: "taskNew" })}>
          {t(
            detail.guideline.forceGuideline
              ? "settings.guideline.forceOn"
              : "settings.guideline.forceOff",
          )}
        </SettingsRow>
      </SettingsRows>
    </div>
  );
}

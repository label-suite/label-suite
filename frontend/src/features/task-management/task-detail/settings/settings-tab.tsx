import { useEffect } from "react";

import type { TaskDetailData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { TabLoadError } from "../tab-load-error";
import { BasicInfoSection } from "./basic-info/basic-info-section";
import { GuidelineSection } from "./guideline/guideline-section";
import { LabelSettingsSection } from "./label-settings/label-settings-section";
import { SamplingSection } from "./sampling/sampling-section";
import { editAccess } from "./edit-access";
import { SectionActions } from "./section-actions";
import { SettingsContext, type SettingsContextValue } from "./settings-context";
import { discardSettingsEdit } from "./settings-edit-store";
import {
  flushSettingsFocus,
  queueSectionAnnouncement,
  requestSettingsFocus,
  sectionNavId,
} from "./settings-focus";
import { SettingsSectionCard } from "./settings-section-card";
import { SettingsSectionNav } from "./settings-section-nav";
import { SettingsSkeleton } from "./settings-skeleton";
import type { GuardLeave } from "./use-section-editor";
import { useSettingsSection, type SettingsSection } from "./use-settings-section";
import { markSectionSwitch, useTaskSettings } from "./use-task-settings";

/** Props of {@link SettingsTab}. */
export interface SettingsTabProps {
  /** The task read: id, status and the caller's roles and cells. */
  task: TaskDetailData;
  /** The edit store's key for this workspace tab and task. */
  editKey: string;
  /** Asks first when there are unsaved changes, then runs the action. */
  guardLeave: GuardLeave;
  /** Reads the whole page again, from the error card. */
  onRetry: () => void;
  /** A read or a save found the permission gone. */
  onAccessLoss: () => void;
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
}

/** Props of {@link ReadOnlySection}. */
interface ReadOnlySectionProps {
  /** The section shown. */
  section: SettingsSection;
  /** The task read. */
  task: TaskDetailData;
}

/** A section whose view is still to come: the title row and its entry only. */
function ReadOnlySection({ section, task }: ReadOnlySectionProps) {
  return (
    <SettingsSectionCard
      section={section}
      actions={
        <SectionActions
          section={section}
          access={editAccess(task.viewer, task.status, section)}
          editing={false}
          saving={false}
          canSave={false}
          onEdit={() => undefined}
          onCancel={() => undefined}
          onSave={() => undefined}
        />
      }
    >
      {null}
    </SettingsSectionCard>
  );
}

/**
 * The settings tab (ui-design §元件樹 SettingsTab, §畫面狀態; spec 03-03
 * §設定分頁的區塊導覽與編輯): its own read's skeleton, its own load error with
 * the page's Retry, and once read, the section navigation beside one section
 * card (above it below 768px). A refused read drops this tab's edit and goes
 * to the page's lost-permission handling. Every section switch goes through
 * the leave guard and replaces the URL.
 */
export function SettingsTab({
  task,
  editKey,
  guardLeave,
  onRetry,
  onAccessLoss,
  notify,
}: SettingsTabProps) {
  const read = useTaskSettings(task.id);
  const { section, selectSection } = useSettingsSection();
  const lost = read.status === "accessLoss";

  useEffect(() => {
    if (!lost) return;
    discardSettingsEdit(editKey);
    onAccessLoss();
  }, [lost, editKey, onAccessLoss]);

  useEffect(() => {
    flushSettingsFocus();
  });

  if (read.status === "loading") return <SettingsSkeleton />;
  if (read.status === "failed") return <TabLoadError onRetry={onRetry} />;
  if (read.detail === null || read.options === null || lost) return null;

  const context: SettingsContextValue = {
    task,
    detail: read.detail,
    options: read.options,
    editKey,
    guardLeave,
    onAccessLoss,
    notify,
  };
  const choose = (next: SettingsSection) => {
    guardLeave(() => {
      markSectionSwitch(task.id);
      queueSectionAnnouncement(next);
      requestSettingsFocus(sectionNavId(next));
      selectSection(next);
    });
  };

  return (
    <SettingsContext value={context}>
      <div className="grid grid-cols-1 items-start gap-(--space-md) md:grid-cols-[140px_minmax(0,1fr)] md:gap-(--space-lg)">
        <div className="min-w-0">
          <SettingsSectionNav current={section} onSelect={choose} />
        </div>
        {section === "basic" ? <BasicInfoSection /> : null}
        {section === "labeling" ? <LabelSettingsSection /> : null}
        {section === "guideline" ? <GuidelineSection /> : null}
        {section === "sampling" ? <SamplingSection /> : null}
        {section === "review" ? (
          <ReadOnlySection key={section} section={section} task={task} />
        ) : null}
      </div>
    </SettingsContext>
  );
}

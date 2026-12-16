import { editAccess } from "../edit-access";
import { SectionActions } from "../section-actions";
import { useSettingsContext } from "../settings-context";
import { SettingsSectionCard } from "../settings-section-card";
import { LabelSettingsView } from "./label-settings-view";

/**
 * The label settings section (ui-design §元件樹 LabelSettingsSection): its
 * card with the title row's 「編輯」 entry and the view.
 */
export function LabelSettingsSection() {
  const { task, detail, options } = useSettingsContext();
  return (
    <SettingsSectionCard
      section="labeling"
      actions={
        <SectionActions
          section="labeling"
          access={editAccess(task.viewer, task.status, "labeling")}
          editing={false}
          saving={false}
          canSave={false}
          onEdit={() => undefined}
          onCancel={() => undefined}
          onSave={() => undefined}
        />
      }
    >
      <LabelSettingsView detail={detail} options={options} />
    </SettingsSectionCard>
  );
}

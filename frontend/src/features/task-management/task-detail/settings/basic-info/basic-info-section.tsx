import { useSettingsContext } from "../settings-context";
import { editAccess } from "../edit-access";
import { SectionActions } from "../section-actions";
import { SettingsSectionCard } from "../settings-section-card";
import { BasicInfoView } from "./basic-info-view";

/**
 * The basics section (ui-design §元件樹 BasicInfoSection): its card with the
 * title row's 「編輯」 entry and the view.
 */
export function BasicInfoSection() {
  const { task, detail, options } = useSettingsContext();
  return (
    <SettingsSectionCard
      section="basic"
      actions={
        <SectionActions
          section="basic"
          access={editAccess(task.viewer, task.status, "basic")}
          editing={false}
          saving={false}
          canSave={false}
          onEdit={() => undefined}
          onCancel={() => undefined}
          onSave={() => undefined}
        />
      }
    >
      <BasicInfoView detail={detail} options={options} />
    </SettingsSectionCard>
  );
}

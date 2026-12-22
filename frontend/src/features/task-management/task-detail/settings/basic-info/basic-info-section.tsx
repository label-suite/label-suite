import { editAccess } from "../edit-access";
import { SaveImpactDialog } from "../save-impact-dialog";
import { SectionActions } from "../section-actions";
import { SectionSaveError } from "../section-save-error";
import { useSettingsContext } from "../settings-context";
import { updateSettingsEdit } from "../settings-edit-store";
import { requestSettingsFocus } from "../settings-focus";
import { SettingsSectionCard } from "../settings-section-card";
import { useSectionEditor } from "../use-section-editor";
import { BasicInfoEditor } from "./basic-info-editor";
import { BASIC_FIELD_IDS, basicValuesOf } from "./basic-info-form";
import { BasicInfoView } from "./basic-info-view";
import { useBasicInfoSave } from "./use-basic-info-save";

/**
 * The basics section (ui-design §元件樹 BasicInfoSection): its card with the
 * title row's entry, the view, or the editor while it is in edit. 「編輯」
 * starts from the stored settings and puts focus on the name; 「取消」 goes
 * through the leave guard; 「儲存」 runs {@link useBasicInfoSave}. The line at
 * the foot keeps the last failed save's words.
 */
export function BasicInfoSection() {
  const { task, detail, options, editKey, guardLeave } = useSettingsContext();
  const editor = useSectionEditor(editKey, "basic");
  const basics = useBasicInfoSave();
  const edit = editor.edit?.section === "basic" ? editor.edit : null;

  const outputTypeName = (key: string) =>
    options.categories.flatMap((category) => category.outputTypes).find((type) => type.key === key)
      ?.name ?? key;

  const start = () => {
    const values = basicValuesOf(detail);
    editor.start({
      section: "basic",
      revision: detail.revision,
      base: values,
      draft: values,
      outcome: null,
    });
    basics.setErrors({});
    requestSettingsFocus(BASIC_FIELD_IDS.name);
  };

  return (
    <SettingsSectionCard
      section="basic"
      actions={
        <SectionActions
          section="basic"
          access={editAccess(task.viewer, task.status, "basic")}
          editing={edit !== null}
          saving={basics.saving}
          canSave={edit?.outcome !== "conflict"}
          onEdit={start}
          onCancel={() => {
            editor.cancel(guardLeave);
          }}
          onSave={() => {
            if (edit !== null) basics.save(edit);
          }}
        />
      }
      foot={<SectionSaveError outcome={edit?.outcome ?? null} />}
    >
      {edit === null ? (
        <BasicInfoView detail={detail} options={options} />
      ) : (
        <BasicInfoEditor
          detail={detail}
          options={options}
          draft={edit.draft}
          errors={basics.errors}
          saving={basics.saving}
          onChange={(draft, field) => {
            updateSettingsEdit(editKey, (current) =>
              current.section === "basic" ? { ...current, draft } : current,
            );
            if (field !== null && basics.errors[field] !== undefined) {
              basics.setErrors({ ...basics.errors, [field]: undefined });
            }
          }}
        />
      )}
      <SaveImpactDialog
        dialog={basics.impact}
        outputTypeName={outputTypeName}
        onCancel={basics.cancelImpact}
        onConfirm={() => {
          if (edit !== null) basics.confirmImpact(edit);
        }}
      />
    </SettingsSectionCard>
  );
}

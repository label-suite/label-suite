import { taskConfigCatalog } from "../../../task-new/label-config/validate-task-config";
import { editAccess } from "../edit-access";
import { SectionActions } from "../section-actions";
import { SectionSaveError } from "../section-save-error";
import { useSettingsContext } from "../settings-context";
import { updateSettingsEdit } from "../settings-edit-store";
import { SettingsSectionCard } from "../settings-section-card";
import { useSectionEditor } from "../use-section-editor";
import { LabelSettingsEditor } from "./label-settings-editor";
import { labelConfigText, labelValuesOf } from "./label-settings-form";
import { LabelSettingsView } from "./label-settings-view";
import { useLabelPreview } from "./use-label-preview";
import { useLabelSettingsSave } from "./use-label-settings-save";

/**
 * The label settings section (ui-design §元件樹 LabelSettingsSection): its card
 * with the title row's entry, the view, or the editor while it is in edit.
 * 「編輯」 starts from the stored settings with the text in YAML; 「取消」 goes
 * through the leave guard; 「儲存」 runs {@link useLabelSettingsSave}, the one
 * way the settings are sent. The line at the foot keeps the last failed save's
 * words.
 */
export function LabelSettingsSection() {
  const { task, detail, options, editKey, guardLeave, notify } = useSettingsContext();
  const editor = useSectionEditor(editKey, "labeling");
  const labels = useLabelSettingsSave();
  const edit = editor.edit?.section === "labeling" ? editor.edit : null;

  const preview = useLabelPreview(
    task.id,
    edit !== null,
    task.viewer.canViewDataset,
    detail.threadFields,
  );

  const start = () => {
    const catalog = taskConfigCatalog(options);
    const values = labelValuesOf(detail, catalog);
    editor.start({
      section: "labeling",
      revision: detail.revision,
      base: values,
      draft: values,
      editor: {
        format: "yaml",
        text: labelConfigText(values, detail, catalog, "yaml"),
        status: "synced",
        loadedFileName: null,
      },
      fileName: null,
      outcome: null,
    });
  };

  return (
    <SettingsSectionCard
      section="labeling"
      actions={
        <SectionActions
          section="labeling"
          access={editAccess(task.viewer, task.status, "labeling")}
          editing={edit !== null}
          saving={labels.saving}
          canSave={edit === null || (edit.outcome !== "conflict" && labels.canSave(edit))}
          onEdit={start}
          onCancel={() => {
            editor.cancel(guardLeave);
          }}
          onSave={() => {
            if (edit !== null) labels.save(edit);
          }}
        />
      }
      foot={<SectionSaveError outcome={edit?.outcome ?? null} />}
    >
      {edit === null ? (
        <LabelSettingsView detail={detail} options={options} />
      ) : (
        <LabelSettingsEditor
          detail={detail}
          options={options}
          edit={edit}
          saving={labels.saving}
          preview={preview}
          notify={notify}
          onChange={(next) => {
            updateSettingsEdit(editKey, (current) =>
              current.section === "labeling" ? next : current,
            );
          }}
        />
      )}
    </SettingsSectionCard>
  );
}

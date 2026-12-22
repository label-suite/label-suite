import { editAccess } from "../edit-access";
import { SectionActions } from "../section-actions";
import { SectionSaveError } from "../section-save-error";
import { useSettingsContext } from "../settings-context";
import { updateSettingsEdit } from "../settings-edit-store";
import { requestSettingsFocus } from "../settings-focus";
import { SettingsSectionCard } from "../settings-section-card";
import { useSectionEditor } from "../use-section-editor";
import { agreementRows } from "./agreement-rows";
import { SamplingEditor } from "./sampling-editor";
import {
  NO_SAMPLING_ERRORS,
  SAMPLING_FIELD_IDS,
  samplingValuesOf,
  samplingWasReset,
} from "./sampling-form";
import { SamplingView } from "./sampling-view";
import { useSamplingSave } from "./use-sampling-save";

/**
 * The sampling section (ui-design §元件樹 SamplingSection; spec task-settings
 * 「抽樣設定的檢視」「抽樣設定的編輯」): its card with the title row's entry,
 * the view, or the editor while it is in edit. 「編輯」 starts from the stored
 * values and puts focus on the sample count. The reset tag follows the stored
 * `resetSettings`, so it goes away only once a save answered.
 */
export function SamplingSection() {
  const { task, detail, options, editKey, guardLeave } = useSettingsContext();
  const editor = useSectionEditor(editKey, "sampling");
  const sampling = useSamplingSave();
  const edit = editor.edit?.section === "sampling" ? editor.edit : null;

  const start = () => {
    const values = samplingValuesOf(detail);
    editor.start({
      section: "sampling",
      revision: detail.revision,
      base: values,
      draft: values,
      errors: NO_SAMPLING_ERRORS,
      outcome: null,
    });
    requestSettingsFocus(SAMPLING_FIELD_IDS.samplingValue);
  };

  return (
    <SettingsSectionCard
      section="sampling"
      actions={
        <SectionActions
          section="sampling"
          access={editAccess(task.viewer, task.status, "sampling")}
          editing={edit !== null}
          saving={sampling.saving}
          canSave={edit?.outcome !== "conflict"}
          onEdit={start}
          onCancel={() => {
            editor.cancel(guardLeave);
          }}
          onSave={() => {
            if (edit !== null) sampling.save(edit);
          }}
        />
      }
      foot={<SectionSaveError outcome={edit?.outcome ?? null} />}
    >
      {edit === null ? (
        <SamplingView detail={detail} options={options} />
      ) : (
        <SamplingEditor
          draft={edit.draft}
          errors={edit.errors}
          rows={agreementRows(detail, options)}
          resetShown={samplingWasReset(detail)}
          saving={sampling.saving}
          onChange={(draft, errors) => {
            updateSettingsEdit(editKey, (current) =>
              current.section === "sampling" ? { ...current, draft, errors } : current,
            );
          }}
        />
      )}
    </SettingsSectionCard>
  );
}

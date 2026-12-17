import { editAccess } from "../edit-access";
import { SectionActions } from "../section-actions";
import { SectionSaveError } from "../section-save-error";
import { useSettingsContext } from "../settings-context";
import { updateSettingsEdit } from "../settings-edit-store";
import { requestSettingsFocus } from "../settings-focus";
import { SettingsSectionCard } from "../settings-section-card";
import { useSectionEditor } from "../use-section-editor";
import { GuidelineEditor } from "./guideline-editor";
import { GUIDELINE_TEXT_IDS, guidelineValuesOf } from "./guideline-form";
import { GuidelineView } from "./guideline-view";
import { useGuidelineSave } from "./use-guideline-save";

/**
 * The guideline section (ui-design §元件樹 GuidelineSection; spec task-settings
 * 「標記說明的檢視分兩個角色」「標記說明的編輯」): its card with the title row's
 * entry, the view, or the editor while it is in edit. 「編輯」 starts from the
 * stored guideline and puts focus on the annotators' text; while IAA waits the
 * texts and files stay editable and only the switch is locked (S156, S157).
 */
export function GuidelineSection() {
  const { task, detail, options, editKey, guardLeave } = useSettingsContext();
  const editor = useSectionEditor(editKey, "guideline");
  const guideline = useGuidelineSave();
  const edit = editor.edit?.section === "guideline" ? editor.edit : null;

  const start = () => {
    const values = guidelineValuesOf(detail);
    editor.start({
      section: "guideline",
      revision: detail.revision,
      base: values,
      draft: values,
      outcome: null,
    });
    requestSettingsFocus(GUIDELINE_TEXT_IDS.annotator);
  };

  return (
    <SettingsSectionCard
      section="guideline"
      actions={
        <SectionActions
          section="guideline"
          access={editAccess(task.viewer, task.status, "guideline")}
          editing={edit !== null}
          saving={guideline.saving}
          canSave={edit?.outcome !== "conflict"}
          onEdit={start}
          onCancel={() => {
            editor.cancel(guardLeave);
          }}
          onSave={() => {
            if (edit !== null) guideline.save(edit);
          }}
        />
      }
      foot={<SectionSaveError outcome={edit?.outcome ?? null} />}
    >
      {edit === null ? (
        <GuidelineView detail={detail} taskId={task.id} />
      ) : (
        <GuidelineEditor
          detail={detail}
          taskId={task.id}
          draft={edit.draft}
          limits={options.limits}
          forceLocked={task.status !== "draft"}
          saving={guideline.saving}
          onChange={(draft) => {
            updateSettingsEdit(editKey, (current) =>
              current.section === "guideline" ? { ...current, draft } : current,
            );
          }}
        />
      )}
    </SettingsSectionCard>
  );
}

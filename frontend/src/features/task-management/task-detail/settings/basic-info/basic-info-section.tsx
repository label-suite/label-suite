import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { editAccess } from "../edit-access";
import { SaveImpactDialog } from "../save-impact-dialog";
import { SectionActions } from "../section-actions";
import { SectionSaveError } from "../section-save-error";
import { useSettingsContext } from "../settings-context";
import { updateSettingsEdit, type SettingsEdit } from "../settings-edit-store";
import { requestSettingsFocus } from "../settings-focus";
import { useLeaveBasics } from "./use-leave-basics";
import { SettingsSectionCard } from "../settings-section-card";
import { useSectionEditor } from "../use-section-editor";
import { BasicInfoEditor } from "./basic-info-editor";
import { isReading } from "./basic-dataset";
import { BASIC_FIELDS, BASIC_FIELD_IDS, basicValuesOf } from "./basic-info-form";
import { BasicInfoView } from "./basic-info-view";
import { basicDatasetActions, useBasicDatasetRead } from "./use-basic-dataset";
import { useBasicInfoSave } from "./use-basic-info-save";

/** An output type's name, from all of the options: one just chosen is not in the task yet. */
function outputTypeName({ categories }: TaskCreationOptionsData, key: string): string {
  const types = categories.flatMap((category) => category.outputTypes);
  return types.find((type) => type.key === key)?.name ?? key;
}

/** True when 「儲存」 has something to send: not after a stale save, nor before the files are read. */
function canSave(edit: Extract<SettingsEdit, { section: "basic" }>, canReplace: boolean): boolean {
  const { data } = edit.draft;
  // An old draft needs a dataset first, which this caller cannot give it (N14).
  const stuck = data.read && data.content === null && !canReplace;
  return edit.outcome !== "conflict" && !isReading(data) && !stuck;
}

/**
 * The basics section (ui-design §元件樹 BasicInfoSection): its card with the
 * title row's entry, the view, or the editor while it is in edit. 「編輯」
 * starts from the stored settings, reads the imported files and puts focus on
 * the name; 「取消」 goes
 * through the leave guard; 「儲存」 runs {@link useBasicInfoSave}. The line at
 * the foot keeps the last failed save's words.
 */
export function BasicInfoSection() {
  const { task, detail, options, editKey, guardLeave } = useSettingsContext();
  const editor = useSectionEditor(editKey, "basic");
  const basics = useBasicInfoSave();
  const edit = editor.edit?.section === "basic" ? editor.edit : null;

  const leave = useLeaveBasics();
  const read = useBasicDatasetRead(edit, {
    onNotDraft: leave.notDraft,
    onAccessLoss: leave.accessLoss,
  });
  const { canReplaceDataset } = task.viewer;
  const actions = basicDatasetActions(editKey, options, basics.clearErrors);

  const start = () => {
    const values = basicValuesOf(detail);
    editor.start({
      section: "basic",
      revision: detail.revision,
      base: values,
      draft: values,
      outcome: null,
    });
    basics.clearErrors(...BASIC_FIELDS);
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
          canSave={edit !== null && canSave(edit, canReplaceDataset)}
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
          values={edit.draft}
          read={read}
          canReplace={canReplaceDataset}
          actions={actions}
          reveal={basics.reveal}
          errors={basics.errors}
          saving={basics.saving}
          onChange={(change, field) => {
            updateSettingsEdit(editKey, (current) =>
              current.section === "basic"
                ? { ...current, draft: { ...current.draft, ...change } }
                : current,
            );
            basics.clearErrors(field);
          }}
        />
      )}
      <SaveImpactDialog
        dialog={basics.impact}
        outputTypeName={(key) => outputTypeName(options, key)}
        onCancel={basics.cancelImpact}
        onConfirm={() => {
          if (edit !== null) basics.confirmImpact(edit);
        }}
      />
    </SettingsSectionCard>
  );
}

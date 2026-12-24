import { useTranslation } from "react-i18next";

import type {
  TaskCreationOptionsData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";

import { UploadWaitNote } from "../../../dataset-classification/upload-wait-note";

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
import { BASIC_FIELD_IDS, basicValuesOf } from "./basic-info-form";
import { BasicInfoView } from "./basic-info-view";
import { basicDatasetActions, useBasicDatasetRead } from "./use-basic-dataset";
import { useBasicInfoSave } from "./use-basic-info-save";

/** An output type's name, from all of the options: one just chosen is not in the task yet. */
function outputTypeName({ categories }: TaskCreationOptionsData, key: string): string {
  const types = categories.flatMap((category) => category.outputTypes);
  return types.find((type) => type.key === key)?.name ?? key;
}

/** Beside the buttons: what to expect of an upload, or that a result is not known yet (N17, N18, N36). */
function SaveNote({ edit }: { edit: Extract<SettingsEdit, { section: "basic" }> }) {
  const { t } = useTranslation("taskDetail");
  const { outcome, sending } = edit;
  const known = sending != null || (outcome !== "unknown" && outcome !== "unreadable");
  return (
    <UploadWaitNote
      waiting={sending === "upload"}
      warning={known ? null : t(`settings.saveResult.${outcome}`)}
    />
  );
}

/** A new edit of what is stored. */
function basicEditOf(detail: TaskSettingsDetailData): SettingsEdit {
  const values = basicValuesOf(detail);
  return {
    section: "basic",
    revision: detail.revision,
    base: values,
    draft: values,
    outcome: null,
  };
}

/** True when 「儲存」 has something to send: not after a stale save, nor before the files are read. */
function canSave(edit: Extract<SettingsEdit, { section: "basic" }>, canReplace: boolean): boolean {
  const { data } = edit.draft;
  const held = edit.outcome === "conflict" || edit.outcome === "filesChanged";
  // An old draft needs a dataset first, which this caller cannot give it (N14).
  const stuck = data.read && data.content === null && !canReplace;
  return !held && !isReading(data) && !stuck;
}

/**
 * The basics section (ui-design §元件樹 BasicInfoSection): its card with the
 * title row's entry, the view, or the editor while it is in edit. 「編輯」
 * starts from the stored settings, reads the imported files and puts focus on
 * the name; 「取消」 goes through the leave guard; 「儲存」 runs {@link useBasicInfoSave}. The line at
 * the foot keeps the last failed save's words.
 */
export function BasicInfoSection() {
  const { task, detail, options, editKey, guardLeave } = useSettingsContext();
  const editor = useSectionEditor(editKey, "basic");
  const basics = useBasicInfoSave();
  const edit = editor.edit?.section === "basic" ? editor.edit : null;

  const saving = edit?.sending != null;
  const leave = useLeaveBasics();
  const read = useBasicDatasetRead(edit, {
    onNotDraft: leave.notDraft,
    onAccessLoss: leave.accessLoss,
  });
  const { canReplaceDataset } = task.viewer;
  const actions = basicDatasetActions(editKey, options, basics.clearErrors);

  return (
    <SettingsSectionCard
      section="basic"
      actions={
        <SectionActions
          section="basic"
          access={editAccess(task.viewer, task.status, "basic")}
          editing={edit !== null}
          saving={saving}
          canSave={edit !== null && canSave(edit, canReplaceDataset)}
          onEdit={() => {
            editor.start(basicEditOf(detail));
            requestSettingsFocus(BASIC_FIELD_IDS.name);
          }}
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
        <div className="flex min-w-0 flex-col">
          {/* No gap of its own, so the status leaves none while it is empty. */}
          <div className="has-[p:not(:empty)]:mb-(--space-md)">
            <SaveNote edit={edit} />
          </div>
          <BasicInfoEditor
            detail={detail}
            options={options}
            values={edit.draft}
            read={read}
            canReplace={canReplaceDataset}
            actions={actions}
            reveal={basics.reveal}
            errors={edit.errors ?? {}}
            saving={saving}
            onChange={(change, field) => {
              updateSettingsEdit(editKey, (current) =>
                current.section === "basic"
                  ? { ...current, draft: { ...current.draft, ...change } }
                  : current,
              );
              basics.clearErrors(field);
            }}
          />
        </div>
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

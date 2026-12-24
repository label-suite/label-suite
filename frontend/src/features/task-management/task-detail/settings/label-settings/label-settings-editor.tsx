import { useTranslation } from "react-i18next";

import type {
  TaskCreationOptionsData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { ToastNotice } from "@/components/ui/toast";

import { LabelConfigWorkspace } from "../../../task-new/label-config/label-config-workspace";
import { LabelPreviewPanel } from "../../../task-new/label-config/preview/label-preview-panel";
import { LabelSettingsPanel } from "../../../task-new/label-config/settings/label-settings-panel";
import { StepTwoBlocker } from "../../../task-new/label-config/settings/step-two-blocker";
import { chosenOutputTypes, stepTwoProblems } from "../../../task-new/label-config/step-two-state";
import { taskConfigCatalog } from "../../../task-new/label-config/validate-task-config";
import type { LabelSettingsValues, SettingsEdit } from "../settings-edit-store";
import { ConfigApplyCard } from "./config-apply-card";
import type { LabelPreviewSource } from "./use-label-preview";
import { checkConfigText, labelConfigText, templateConfigText } from "./label-settings-form";

/** A label settings edit. */
export type LabelEdit = Extract<SettingsEdit, { section: "labeling" }>;

/** Props of {@link LabelSettingsEditor}. */
export interface LabelSettingsEditorProps {
  /** The stored settings: the choices the settings follow. */
  detail: TaskSettingsDetailData;
  /** The settings options: the declarations, templates and limits. */
  options: TaskCreationOptionsData;
  /** The edit. */
  edit: LabelEdit;
  /** True while a save is out: the editor takes no input. */
  saving: boolean;
  /** The edit changed. */
  onChange: (edit: LabelEdit) => void;
  /** What the preview shows. */
  preview: LabelPreviewSource;
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
}

const BLOCKER_ID = "settings-label-blocker";

/** The item names, as many as the input type has fallbacks; null without them. */
function itemNamesOf(
  options: TaskCreationOptionsData,
  detail: TaskSettingsDetailData,
  names: readonly string[],
) {
  const fallbacks = options.inputTypes.find(
    (type) => type.key === detail.inputType,
  )?.itemNameFallbacks;
  return fallbacks === undefined || fallbacks === null
    ? null
    : fallbacks.map((_, i) => names[i] ?? "");
}

/** Props of the editor's parts. */
interface PartProps {
  /** The stored settings. */
  detail: TaskSettingsDetailData;
  /** The settings options. */
  options: TaskCreationOptionsData;
  /** The edit. */
  edit: LabelEdit;
  /** The edit changed. */
  onChange: (edit: LabelEdit) => void;
}

/** Props of {@link PreviewColumn}. */
interface PreviewColumnProps extends PartProps {
  /** What the preview shows. */
  preview: LabelPreviewSource;
}

/** The edit with new values; the text follows them while it is applied. */
function withDraft(part: PartProps, draft: LabelSettingsValues): LabelEdit {
  const { edit, detail, options } = part;
  if (edit.editor.status !== "synced") return { ...edit, draft };
  const text = labelConfigText(draft, detail, taskConfigCatalog(options), edit.editor.format);
  return { ...edit, draft, editor: { ...edit.editor, text } };
}

/** The settings column: one panel per output type, the item-name card and the blocker line. */
function SettingsColumn(part: PartProps) {
  const { detail, options, edit, onChange } = part;
  const chosen = chosenOutputTypes(detail.outputTypes, options, edit.draft.outputSettings);
  const problems = stepTwoProblems(chosen);
  const [problem] = problems;
  const names = itemNamesOf(options, detail, edit.draft.itemNames);
  return (
    <LabelSettingsPanel
      wrapTreeRows
      chosen={chosen}
      onChange={(type, key, value) => {
        const settings = { ...edit.draft.outputSettings[type], [key]: value };
        const outputSettings = { ...edit.draft.outputSettings, [type]: settings };
        onChange(withDraft(part, { ...edit.draft, outputSettings }));
      }}
      itemNames={
        names === null
          ? null
          : {
              names,
              onChange: (index, name) => {
                const itemNames = names.map((each, i) => (i === index ? name : each));
                onChange(withDraft(part, { ...edit.draft, itemNames }));
              },
            }
      }
      problems={{ first: problem ?? null, all: problems, blockerId: BLOCKER_ID }}
      footer={
        <StepTwoBlocker
          id={BLOCKER_ID}
          reason={problem === undefined ? null : { kind: "settings", problem }}
          chosen={chosen}
        />
      }
    />
  );
}

/** Why the preview shows sample text, and another try after a failure (N15, N20, N21). */
function SampleNote({ preview }: { preview: Extract<LabelPreviewSource, { kind: "sample" }> }) {
  const { t } = useTranslation("taskDetail");
  const { reason, retry } = preview;
  if (reason === "denied") return t("settings.basic.dataset.cannotView");
  if (reason === "none") return t("settings.labeling.preview.none");
  return (
    <>
      {t("settings.labeling.preview.failed")}{" "}
      <Button type="button" variant="outline" size="xs" onClick={retry}>
        {t("settings.basic.dataset.retry")}
      </Button>
    </>
  );
}

/** The preview column: New Task's preview of the first record, or of sample text. */
function PreviewColumn({ detail, options, edit, preview }: PreviewColumnProps) {
  const { t, i18n } = useTranslation("taskDetail");
  const chosen = chosenOutputTypes(detail.outputTypes, options, edit.draft.outputSettings);
  const input = options.inputTypes.find((type) => type.key === detail.inputType);
  if (preview.kind === "loading") {
    return (
      <div data-testid="label-preview-loading" aria-busy="true">
        <Skeleton className="h-55 w-full" />
      </div>
    );
  }
  return (
    <LabelPreviewPanel
      // Another record starts every preview's trial over.
      key={preview.kind}
      chosen={chosen}
      record={preview.kind === "record" ? preview.record : null}
      inputFieldCount={input?.inputFieldCount ?? 1}
      locale={i18n.language}
      itemNames={itemNamesOf(options, detail, edit.draft.itemNames) ?? []}
      note={preview.kind === "sample" ? <SampleNote preview={preview} /> : undefined}
      entityNotice={(name, source) => t("settings.labeling.entityNotice", { name, source })}
    />
  );
}

/** The config tool card wired to the edit. */
function ToolsCard(part: PartProps & { notify: (notice: ToastNotice) => void }) {
  const { detail, options, edit, onChange } = part;
  const catalog = taskConfigCatalog(options);
  const chosen = chosenOutputTypes(detail.outputTypes, options, edit.draft.outputSettings);
  const editor = edit.editor;
  return (
    <ConfigApplyCard
      editor={editor}
      check={(text, format) => checkConfigText(text, format, detail, catalog)}
      types={chosen.map((type) => ({ key: type.key, name: type.name }))}
      catalog={catalog}
      maxFileBytes={options.limits.configFileMaxBytes}
      onEdit={(text) => {
        onChange({ ...edit, editor: { ...editor, text, status: "unapplied" } });
      }}
      onFormat={(format) => {
        const text = labelConfigText(edit.draft, detail, catalog, format);
        onChange({ ...edit, editor: { ...editor, format, text } });
      }}
      onTemplate={(key) => {
        const text = templateConfigText(edit.draft, detail, catalog, key, editor.format);
        onChange({
          ...edit,
          editor: { ...editor, text, status: "unapplied", loadedFileName: null },
        });
      }}
      onUpload={(text, format, name) => {
        onChange({ ...edit, editor: { format, text, status: "unapplied", loadedFileName: name } });
      }}
      onApply={(values) => {
        const text = labelConfigText(values, detail, catalog, editor.format);
        onChange({
          ...edit,
          draft: values,
          editor: { ...editor, status: "synced", text, loadedFileName: null },
          fileName: editor.loadedFileName ?? edit.fileName,
        });
      }}
      notify={part.notify}
    />
  );
}

/**
 * The label settings in edit (ui-design §元件樹 LabelSettingsEditor; spec 03-03
 * §標記設定 第 14–29 條; W5, W15): New Task's step two laid out the same way —
 * the settings and the preview side by side above 1100px and stacked below,
 * the item-name card for an input type that names its items, the preview of
 * the first record (or of sample text, under one line saying why), and the config tool card below. A
 * change on the left regenerates the text while it is applied; 「套用」 writes
 * the text to the left and keeps an upload's file name for the next save.
 */
export function LabelSettingsEditor(props: LabelSettingsEditorProps) {
  const { saving } = props;
  return (
    <div
      inert={saving}
      aria-disabled={saving ? true : undefined}
      className="flex min-w-0 flex-col gap-(--space-md)"
    >
      <LabelConfigWorkspace
        settings={<SettingsColumn {...props} />}
        preview={<PreviewColumn {...props} />}
      />
      <ToolsCard {...props} />
    </div>
  );
}

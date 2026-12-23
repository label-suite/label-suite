import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import type { ToastNotice } from "@/components/ui/toast";

import { parseConfigText, type ConfigFormat } from "../config-document";
import type { ConfigEditor } from "../config-editor";
import type { TaskConfigCatalog } from "../validate-task-config";
import { bypassFixedNotice } from "./bypass-fixed-notice";
import { useConfigErrorText, type NamedOutputType } from "./config-error-text";
import { ConfigEditorPanel } from "./config-editor";
import type { UploadResult } from "./read-config-file";
import { TemplateRow } from "./template-row";

/** The tool card's toasts sit in the bottom-right corner (prototype `.toast-container`). */
const NOTICE_PLACEMENT = "bottom-end";

/** Props of {@link ConfigToolsCard}. */
export interface ConfigToolsCardProps {
  /** The settings editor's text, format and state. */
  editor: ConfigEditor;
  /** The chosen output types, in tick order. */
  types: readonly NamedOutputType[];
  /** The declarations the error line reads fields and limits from. */
  catalog: TaskConfigCatalog;
  /** The largest config file read, in bytes. */
  maxFileBytes: number;
  /** Loads one type's template into the editor, unsaved (Q3). */
  onTemplate: (key: string) => void;
  /** Loads an uploaded file's text into the editor, unsaved (Q3). */
  onLoad: (text: string, format: ConfigFormat) => void;
  /** The editor's text was typed. */
  onEdit: (text: string) => void;
  /** Switches a synced editor's format (S170). */
  onFormat: (format: ConfigFormat) => void;
  /**
   * Saves the editor; the output types whose switch the text turned off and
   * that stayed on, or null when nothing was applied.
   */
  onSave: () => readonly string[] | null;
  /** Raises a notice (the shell's toast). */
  notify: (notice: ToastNotice) => void;
}

const BYTES_PER_MB = 1024 * 1024;

/** The error line's words for the last save, or null when it passed. */
function useEditorError(
  editor: ConfigEditor,
  types: readonly NamedOutputType[],
  catalog: TaskConfigCatalog,
): string | null {
  const errorText = useConfigErrorText();
  const { problem } = editor;
  if (problem === null) return null;
  const parsed = problem.kind === "config" ? parseConfigText(editor.text, editor.format) : null;
  const document = parsed !== null && "value" in parsed ? parsed.value : null;
  return errorText(problem, { catalog, types, document });
}

/**
 * The config tool card under step two's columns (ui-design §設定檔工具卡; spec
 * 03-02 §設定檔工具): one frame with the template and upload row, a divider,
 * and the settings editor. Templates and uploads only load the editor; 「儲存」
 * applies it or shows the first problem where it is (Q3, Q8). It holds no
 * state of its own: the editor lives in the draft store.
 */
export function ConfigToolsCard({
  editor,
  types,
  catalog,
  maxFileBytes,
  onTemplate,
  onLoad,
  onEdit,
  onFormat,
  onSave,
  notify,
}: ConfigToolsCardProps) {
  const { t } = useTranslation("taskNew");
  const error = useEditorError(editor, types, catalog);

  const upload = (result: UploadResult) => {
    if ("refused" in result) {
      const message = {
        format: t("labelConfig.configTools.badFormat"),
        size: t("labelConfig.configTools.tooLarge", {
          mb: Math.round((maxFileBytes / BYTES_PER_MB) * 10) / 10,
        }),
        read: t("labelConfig.configTools.readFailed"),
      }[result.refused];
      notify({ variant: "error", message, placement: NOTICE_PLACEMENT });
      return;
    }
    onLoad(result.text, result.format);
    notify({
      variant: "success",
      message: t("labelConfig.configTools.uploaded"),
      placement: NOTICE_PLACEMENT,
    });
  };

  return (
    <Card
      data-testid="step2-supporting-tools"
      className="gap-0 rounded-md p-(--space-md) shadow-none"
    >
      <TemplateRow
        types={types}
        maxFileBytes={maxFileBytes}
        onTemplate={(key) => {
          onTemplate(key);
          notify({
            variant: "success",
            message: t("labelConfig.configTools.templateLoaded"),
            placement: NOTICE_PLACEMENT,
          });
        }}
        onUpload={upload}
      />
      <Separator className="my-(--space-md)" />
      <ConfigEditorPanel
        editor={editor}
        error={error}
        onEdit={onEdit}
        onFormat={onFormat}
        onSave={() => {
          const keptOn = onSave();
          if (keptOn !== null) {
            notify({
              ...bypassFixedNotice(keptOn, types, t),
              message: t("labelConfig.configTools.saved"),
              placement: NOTICE_PLACEMENT,
            });
          }
        }}
      />
    </Card>
  );
}

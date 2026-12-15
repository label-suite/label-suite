import { CircleAlert } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import type { ConfigEditor, ConfigEditorStatus } from "../config-editor";
import type { ConfigFormat } from "../config-document";
import { ConfigFormatButtons } from "./config-format-buttons";

/** Props of {@link ConfigEditorPanel}. */
export interface ConfigEditorPanelProps {
  /** The editor's text, format and state. */
  editor: ConfigEditor;
  /** The last save's first problem, worded; null when there is none. */
  error: string | null;
  /** The text was typed. */
  onEdit: (text: string) => void;
  /** A format button was pressed while the editor is synced. */
  onFormat: (format: ConfigFormat) => void;
  /** 「儲存」 was pressed. */
  onSave: () => void;
}

const SYNCED: ConfigEditorStatus = "synced";

/**
 * The settings editor (ui-design §設定檔工具卡 第 3 點): 「Code」 with the format
 * buttons, the editable text (240px high, monospace, on the code colours),
 * the error line under it while a save has failed, and 「儲存」 on the right,
 * disabled while nothing is unsaved.
 */
export function ConfigEditorPanel({
  editor,
  error,
  onEdit,
  onFormat,
  onSave,
}: ConfigEditorPanelProps) {
  const { t } = useTranslation("taskNew");
  const errorId = useId();
  const synced = editor.status === SYNCED;
  return (
    <div className="flex flex-col">
      <div className="mb-(--space-sm) flex items-center justify-between gap-(--space-sm)">
        <p className="text-(length:--text-label) font-semibold tracking-wide text-muted-foreground uppercase">
          {t("labelConfig.configTools.code")}
        </p>
        <ConfigFormatButtons format={editor.format} canSwitch={synced} onFormat={onFormat} />
      </div>
      <Textarea
        aria-label={t("labelConfig.configTools.editorLabel")}
        aria-invalid={error === null ? undefined : true}
        aria-describedby={error === null ? undefined : errorId}
        spellCheck={false}
        value={editor.text}
        onChange={(event) => {
          onEdit(event.target.value);
        }}
        className="h-60 min-h-60 bg-(--color-code-bg) font-mono text-(length:--text-caption) text-(--color-code-fg)"
      />
      {error === null ? null : (
        <Alert variant="error" id={errorId} data-testid="config-error" className="mt-1.5 py-2">
          <CircleAlert aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="mt-(--space-sm) flex justify-end">
        <Button type="button" variant="outline" disabled={synced} onClick={onSave}>
          {t("labelConfig.configTools.save")}
        </Button>
      </div>
    </div>
  );
}

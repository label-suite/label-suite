import { CircleAlert } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import type { ToastNotice } from "@/components/ui/toast";

import { parseConfigText, type ConfigFormat } from "../../../task-new/label-config/config-document";
import type { ConfigValues } from "../../../task-new/label-config/config-document";
import { bypassFixedNotice } from "../../../task-new/label-config/config-tools/bypass-fixed-notice";
import {
  useConfigErrorText,
  type NamedOutputType,
} from "../../../task-new/label-config/config-tools/config-error-text";
import { ConfigFormatButtons } from "../../../task-new/label-config/config-tools/config-format-buttons";
import type { UploadResult } from "../../../task-new/label-config/config-tools/read-config-file";
import { TemplateRow } from "../../../task-new/label-config/config-tools/template-row";
import type { TaskConfigCatalog } from "../../../task-new/label-config/validate-task-config";
import type { ApplyEditor } from "../settings-edit-store";
import type { ConfigCheck } from "./label-settings-form";

/** How long the text box waits after the last keystroke before checking (spec 03-03 第 20 條). */
const CHECK_DELAY_MS = 400;

const PLACEMENT = "bottom-end";
const BYTES_PER_MB = 1024 * 1024;

/** Props of {@link ConfigApplyCard}. */
export interface ConfigApplyCardProps {
  /** The text box: its text, format and whether it was applied. */
  editor: ApplyEditor;
  /** Checks a text against the stored choices. */
  check: (text: string, format: ConfigFormat) => ConfigCheck;
  /** The chosen output types, in order; one template button each. */
  types: readonly NamedOutputType[];
  /** The declarations the error line reads fields and limits from. */
  catalog: TaskConfigCatalog;
  /** The largest config file read, in bytes. */
  maxFileBytes: number;
  /** The text was typed. */
  onEdit: (text: string) => void;
  /** A format button was pressed while the text mirrors the settings. */
  onFormat: (format: ConfigFormat) => void;
  /** A template button was pressed. */
  onTemplate: (key: string) => void;
  /** A file was read: its text, format and name. */
  onUpload: (text: string, format: ConfigFormat, name: string) => void;
  /** 「套用」 passed: write these values to the settings on the left. */
  onApply: (values: ConfigValues) => void;
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
}

/** The text last checked: it follows the text box once typing stops. */
function useCheckedText(text: string): [string, (text: string) => void] {
  const [checked, setChecked] = useState(text);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setChecked(text);
    }, CHECK_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [text]);
  return [checked, setChecked];
}

/** The error line's words for the text last checked, or null when it passes. */
function useApplyError(props: ConfigApplyCardProps, checkedText: string): string | null {
  const { t } = useTranslation("taskDetail");
  const errorText = useConfigErrorText();
  const { editor } = props;
  if (editor.status !== "unapplied") return null;
  const { problem } = props.check(checkedText, editor.format);
  if (problem === null) return null;
  const parsed = problem.kind === "config" ? parseConfigText(checkedText, editor.format) : null;
  return errorText(problem, {
    catalog: props.catalog,
    types: props.types,
    document: parsed !== null && "value" in parsed ? parsed.value : null,
    place: t("settings.selectionPlace"),
  });
}

/** Props of {@link ApplyEditorPanel}. */
interface ApplyEditorPanelProps {
  /** The text box. */
  editor: ApplyEditor;
  /** The error line's words, or null. */
  error: string | null;
  /** The text was typed. */
  onEdit: (text: string) => void;
  /** A format button was pressed while the text mirrors the settings. */
  onFormat: (format: ConfigFormat) => void;
  /** 「套用」 was pressed. */
  onApply: () => void;
}

/** 「Code」 with the format buttons, the text box, the error line and 「套用」. */
function ApplyEditorPanel({ editor, error, onEdit, onFormat, onApply }: ApplyEditorPanelProps) {
  const { t } = useTranslation("taskDetail");
  const { t: tn } = useTranslation("taskNew");
  const errorId = useId();
  const unapplied = editor.status === "unapplied";
  return (
    <>
      <div className="mb-(--space-sm) flex items-start justify-between gap-(--space-sm)">
        <p className="text-(length:--text-label) font-semibold tracking-wide text-muted-foreground uppercase">
          {tn("labelConfig.configTools.code")}
        </p>
        <ConfigFormatButtons
          format={editor.format}
          canSwitch={!unapplied}
          onFormat={onFormat}
          lockedNote={t("settings.labeling.formatLocked")}
        />
      </div>
      <Textarea
        aria-label={tn("labelConfig.configTools.editorLabel")}
        aria-invalid={error === null ? undefined : true}
        aria-describedby={error === null ? undefined : errorId}
        spellCheck={false}
        value={editor.text}
        onChange={(event) => {
          onEdit(event.target.value);
        }}
        className="h-60 min-h-60 bg-code font-mono text-(length:--text-caption) text-code-foreground"
      />
      {error === null ? null : (
        <Alert variant="error" id={errorId} data-testid="config-error" className="mt-1.5 py-2">
          <CircleAlert aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="mt-(--space-sm) flex justify-end">
        <Button
          type="button"
          variant="outline"
          disabled={!unapplied || error !== null}
          onClick={onApply}
        >
          {t("settings.labeling.apply")}
        </Button>
      </div>
    </>
  );
}

/**
 * The config tool card of the label settings editor (ui-design §元件樹
 * ConfigApplyCard; spec 03-03 §標記設定 第 18–27 條; E1, E3, E4, W12, W13,
 * W17): one template button per chosen output type and the upload, a divider,
 * 「Code」 with the format buttons (locked with a visible line while the text
 * is not applied), the text box, the error line and 「套用」. The text is
 * checked once typing stops; 「套用」 only writes it to the settings on the
 * left and never saves: the one save is the card title's 「儲存」.
 */
export function ConfigApplyCard(props: ConfigApplyCardProps) {
  const { editor, notify } = props;
  const { t } = useTranslation("taskDetail");
  const { t: tn } = useTranslation("taskNew");
  const [checkedText, setChecked] = useCheckedText(editor.text);
  const error = useApplyError(props, checkedText);
  const success = (message: string) => {
    notify({ variant: "success", message, placement: PLACEMENT });
  };

  const upload = (loaded: UploadResult) => {
    if ("refused" in loaded) {
      const message = {
        format: tn("labelConfig.configTools.badFormat"),
        size: tn("labelConfig.configTools.tooLarge", {
          mb: Math.round((props.maxFileBytes / BYTES_PER_MB) * 10) / 10,
        }),
        read: tn("labelConfig.configTools.readFailed"),
      }[loaded.refused];
      notify({ variant: "error", message, placement: PLACEMENT });
      return;
    }
    props.onUpload(loaded.text, loaded.format, loaded.name);
    success(t("settings.labeling.uploaded"));
  };

  const apply = () => {
    const now = props.check(editor.text, editor.format);
    if (now.values === null) {
      setChecked(editor.text);
      return;
    }
    props.onApply(now.values);
    notify({
      ...bypassFixedNotice(now.keptOn, props.types, tn),
      message: t("settings.labeling.applied"),
      placement: PLACEMENT,
    });
  };

  return (
    <Card
      data-testid="settings-config-tools"
      className="gap-0 rounded-md p-(--space-md) shadow-none"
    >
      <TemplateRow
        types={props.types}
        maxFileBytes={props.maxFileBytes}
        onTemplate={(key) => {
          props.onTemplate(key);
          success(t("settings.labeling.templateLoaded"));
        }}
        onUpload={upload}
      />
      <Separator className="my-(--space-md)" />
      <ApplyEditorPanel
        editor={editor}
        error={error}
        onEdit={props.onEdit}
        onFormat={props.onFormat}
        onApply={apply}
      />
    </Card>
  );
}

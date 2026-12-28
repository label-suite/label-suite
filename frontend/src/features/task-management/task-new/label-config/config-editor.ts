/**
 * The settings editor's state and its pure transitions (design D3;
 * system-design §狀態 設定內容區; clarification Q3, Q8, Q22). The store keeps
 * it so the draft survives going back a step and switching tabs.
 *
 * - `synced`: the text mirrors the settings and is regenerated whenever they
 *   change, in the current format; only then can the format switch (S170).
 * - `unsaved`: typed, or loaded from a template or an upload (Q3); nothing
 *   regenerates or overwrites it.
 * - `error`: the last save failed; the first problem is kept until the next
 *   save, and typing keeps the state.
 *
 * Saving parses, cleans read-in settings (S153), checks with
 * `validateTaskConfig`, and on success hands back every value to write at
 * once; on any problem nothing is written (system-design 約束第 3 條).
 */
import {
  fromConfigDocument,
  keptOnTypes,
  normalizeConfigDocument,
  parseConfigText,
  serializeConfig,
  toConfigDocument,
  type ConfigDraft,
  type ConfigFormat,
  type ConfigSyntaxError,
  type ConfigValues,
} from "./config-document";
import {
  validateTaskConfig,
  type ConfigProblem,
  type TaskConfigCatalog,
} from "./validate-task-config";

/** Where the editor stands. */
export type ConfigEditorStatus = "synced" | "unsaved" | "error";

/** The first problem of the last save. */
export type EditorProblem =
  { kind: "syntax"; error: ConfigSyntaxError } | { kind: "config"; problem: ConfigProblem };

/** The settings editor. */
export interface ConfigEditor {
  /** The format shown. */
  format: ConfigFormat;
  /** The text shown. */
  text: string;
  /** Where it stands. */
  status: ConfigEditorStatus;
  /** The last save's first problem; null unless `error`. */
  problem: EditorProblem | null;
}

/** The editor before step two has anything to show. */
export const BLANK_EDITOR: ConfigEditor = {
  format: "yaml",
  text: "",
  status: "synced",
  problem: null,
};

function textOf(draft: ConfigDraft, catalog: TaskConfigCatalog, format: ConfigFormat): string {
  return serializeConfig(toConfigDocument(draft, catalog), format);
}

/** The text regenerated from the settings when the editor is synced; else unchanged. */
export function regenerateEditor(
  editor: ConfigEditor,
  draft: ConfigDraft,
  catalog: TaskConfigCatalog,
): ConfigEditor {
  if (editor.status !== "synced") return editor;
  const text = textOf(draft, catalog, editor.format);
  return text === editor.text ? editor : { ...editor, text };
}

/** Typing: unsaved, or still an error until the next save. */
export function typeInEditor(editor: ConfigEditor, text: string): ConfigEditor {
  return { ...editor, text, status: editor.status === "error" ? "error" : "unsaved" };
}

/** A template or an upload replaces the text as an unsaved draft, without asking (Q3). */
export function loadIntoEditor(
  editor: ConfigEditor,
  text: string,
  format: ConfigFormat,
): ConfigEditor {
  return { ...editor, text, format, status: "unsaved", problem: null };
}

/** Switches the format; only a synced editor can (S170). */
export function switchEditorFormat(
  editor: ConfigEditor,
  format: ConfigFormat,
  draft: ConfigDraft,
  catalog: TaskConfigCatalog,
): ConfigEditor {
  if (editor.status !== "synced" || editor.format === format) return editor;
  return { ...editor, format, text: textOf(draft, catalog, format) };
}

/**
 * Saves the editor's text.
 *
 * @returns the editor after the save and, when it passed, the values to write
 *   back all at once with the output types whose switch the text turned off and
 *   the platform keeps on; null when anything failed
 */
export function saveEditor(
  editor: ConfigEditor,
  draft: ConfigDraft,
  catalog: TaskConfigCatalog,
): { editor: ConfigEditor; applied: { values: ConfigValues; keptOn: string[] } | null } {
  const parsed = parseConfigText(editor.text, editor.format);
  if (!("value" in parsed)) {
    return {
      editor: {
        ...editor,
        status: "error",
        problem: { kind: "syntax", error: parsed.syntaxError },
      },
      applied: null,
    };
  }
  const document = normalizeConfigDocument(parsed.value, catalog);
  const selection = { inputType: draft.inputTypeKey ?? "", outputTypes: draft.outputTypeKeys };
  const [problem] = validateTaskConfig(document, selection, catalog);
  if (problem !== undefined) {
    return {
      editor: { ...editor, status: "error", problem: { kind: "config", problem } },
      applied: null,
    };
  }
  const values = fromConfigDocument(document, catalog);
  const next = { ...draft, ...values };
  return {
    editor: {
      ...editor,
      status: "synced",
      problem: null,
      text: textOf(next, catalog, editor.format),
    },
    applied: { values, keptOn: keptOnTypes(parsed.value, draft.outputTypeKeys, catalog) },
  };
}

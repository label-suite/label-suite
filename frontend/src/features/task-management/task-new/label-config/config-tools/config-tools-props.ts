/**
 * Wires the config tool card to the draft store (ui-design §狀態管理; design
 * D3): the editor and its actions come from the store, the chosen types and
 * their templates from the creation options (clarification Q6, Hard Rule 5).
 */
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { configDraftOf } from "../../draft-settings";
import type { TaskNewDraft } from "../../draft-transitions";
import {
  editConfigText,
  getTaskNewDraft,
  loadConfigText,
  saveConfigText,
  setConfigFormat,
} from "../../task-new-draft-store";
import { serializeConfig, toConfigDocument } from "../config-document";
import { defaultSettings } from "../output-config";
import { chosenOutputTypes } from "../step-two-state";
import { taskConfigCatalog } from "../validate-task-config";
import type { ConfigToolsCardProps } from "./config-tools-card";

/**
 * The whole config with one type's settings replaced by its template (its
 * defaults when it declares none), in the editor's current format; the other
 * types and the item names stay as they are in the settings.
 */
export function templateText(
  draft: TaskNewDraft,
  options: TaskCreationOptionsData,
  key: string,
): string {
  const catalog = taskConfigCatalog(options);
  const declaration = Object.hasOwn(catalog.declarations, key)
    ? catalog.declarations[key]
    : undefined;
  const config = configDraftOf(draft);
  const template =
    declaration === undefined ? {} : (declaration.template ?? defaultSettings(declaration));
  const document = toConfigDocument(
    { ...config, outputSettings: { ...config.outputSettings, [key]: template } },
    catalog,
  );
  return serializeConfig(document, draft.configEditor.format);
}

/** The card's props for the draft, raising notices through `notify`. */
export function configToolsProps(
  draft: TaskNewDraft,
  options: TaskCreationOptionsData,
  notify: (notice: ToastNotice) => void,
): ConfigToolsCardProps {
  return {
    editor: draft.configEditor,
    types: chosenOutputTypes(draft.outputTypeKeys, options, draft.outputSettings).map((type) => ({
      key: type.key,
      name: type.name,
    })),
    catalog: taskConfigCatalog(options),
    maxFileBytes: options.limits.configFileMaxBytes,
    onTemplate: (key) => {
      const current = getTaskNewDraft();
      loadConfigText(templateText(current, options, key), current.configEditor.format);
    },
    onLoad: loadConfigText,
    onEdit: editConfigText,
    onFormat: setConfigFormat,
    onSave: saveConfigText,
    notify,
  };
}

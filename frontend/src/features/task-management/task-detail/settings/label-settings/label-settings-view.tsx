import { useTranslation } from "react-i18next";

import type {
  TaskCreationOptionsData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";

import { fromConfigDocument } from "../../../task-new/label-config/config-document";
import { chosenOutputTypes } from "../../../task-new/label-config/step-two-state";
import { taskConfigCatalog } from "../../../task-new/label-config/validate-task-config";
import { SettingsRow, SettingsRows } from "../basic-info/basic-info-view";
import { LabelTreeList } from "./label-tree-list";
import { hasRequiredField, summarizeSettings } from "./settings-summary";

/** Props of {@link LabelSettingsView}. */
export interface LabelSettingsViewProps {
  /** The stored settings. */
  detail: TaskSettingsDetailData;
  /** The settings options: the output types' names and declarations. */
  options: TaskCreationOptionsData;
}

/**
 * The label settings in view (ui-design §元件樹 LabelSettingsView; spec 03-03
 * §標記設定 第 1–13 條, Q19, Q66; W9, W10): 「設定檔」 (the uploaded file's
 * name, or 「—」 read as 「沒有上傳設定檔」), 「標記類型」, then one row per
 * output type in the task's order, named by the type with a red star when it
 * has a required field, its value the worded summary and any label tree as
 * an indented list.
 */
export function LabelSettingsView({ detail, options }: LabelSettingsViewProps) {
  const { t } = useTranslation("taskDetail");
  const empty = t("settings.empty");
  const { outputSettings } = fromConfigDocument(detail.config, taskConfigCatalog(options));
  const chosen = chosenOutputTypes(detail.outputTypes, options, outputSettings);
  const words = {
    yes: t("settings.labeling.yes"),
    no: t("settings.labeling.no"),
    separator: t("settings.labeling.tagSeparator"),
  };

  return (
    <SettingsRows>
      <SettingsRow label={t("settings.labeling.rows.configFile")}>
        {detail.configFileName === null ? (
          <>
            <span aria-hidden="true">{empty}</span>
            <span className="sr-only">{t("settings.labeling.noConfigFile")}</span>
          </>
        ) : (
          <span className="font-mono">{detail.configFileName}</span>
        )}
      </SettingsRow>
      <SettingsRow label={t("settings.labeling.rows.labelTypes")}>
        {chosen.length === 0
          ? empty
          : chosen.map((type) => type.name).join(t("settings.labeling.typeSeparator"))}
      </SettingsRow>
      {chosen.map((type) => {
        const summary = summarizeSettings(type.declaration, type.settings, words);
        const text = summary.items
          .map((item) => t("settings.labeling.summaryItem", item))
          .join(t("settings.labeling.summarySeparator"));
        return (
          <SettingsRow
            key={type.key}
            label={type.name}
            required={hasRequiredField(type.declaration)}
          >
            {text === "" && summary.trees.length === 0 ? empty : text}
            {summary.trees.map((tree) => (
              <LabelTreeList key={tree.label} label={tree.label} nodes={tree.nodes} />
            ))}
          </SettingsRow>
        );
      })}
    </SettingsRows>
  );
}

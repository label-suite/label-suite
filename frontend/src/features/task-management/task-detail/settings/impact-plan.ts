/**
 * The impact check before a basic-info save (task-settings-edit design D11;
 * ui-design §影響確認; clarification Q4, Q65). Only a change of the three
 * choices asks first; what is reset and to what is computed once, by the
 * backend's `plan_resets`, never here.
 */
import type { TaskBasicInfoImpactData } from "@/api/generated/label-suite.schemas";

import { formatFullThreshold } from "./sampling/agreement-rows";
import type { BasicInfoValues } from "./settings-edit-store";

/** One value a save would reset; `setting` tells the kinds apart. */
type ImpactReset = TaskBasicInfoImpactData["resets"][number];

type Translate = (key: string, options?: Record<string, unknown>) => string;

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  const set = new Set(a);
  return a.length === b.length && b.every((key) => set.has(key));
}

/** True when the categories, the input type or the output types differ from what is stored. */
export function needsImpactCheck(base: BasicInfoValues, draft: BasicInfoValues): boolean {
  return (
    !sameSet(base.categoryKeys, draft.categoryKeys) ||
    base.inputTypeKey !== draft.inputTypeKey ||
    !sameSet(base.outputTypeKeys, draft.outputTypeKeys)
  );
}

/** Which of the two dialogs to open. */
export type ImpactDialog = { kind: "reset"; resets: readonly ImpactReset[] } | { kind: "noReset" };

/** The dialog for an impact check's resets: the table with any, the plain question without. */
export function impactDialog(resets: readonly ImpactReset[]): ImpactDialog {
  return resets.length === 0 ? { kind: "noReset" } : { kind: "reset", resets };
}

/** One row of the impact table, worded. */
export interface ImpactRow {
  /** Tells the rows apart: several thresholds share one kind of setting. */
  key: string;
  /** The setting's name. */
  setting: string;
  /** Its stored value. */
  current: string;
  /** Its value after the save. */
  after: string;
}

/**
 * The table's rows in the interface language: the sample count with thousands
 * separators, a target threshold whole, so 0.798 going back to 0.80 is seen
 * (iaa-metric-registry design D4). `outputTypeName` names an output type from
 * all of the options, because one just chosen is not in the task yet (D7).
 */
export function impactRows(
  resets: readonly ImpactReset[],
  t: Translate,
  locale: string,
  outputTypeName: (key: string) => string,
): ImpactRow[] {
  const number = new Intl.NumberFormat(locale);
  const count = (n: number) => t("settings.impact.values.samplingValue", { n: number.format(n) });
  return resets.map((reset) => {
    if (reset.setting === "samplingValue") {
      return {
        key: reset.setting,
        setting: t("settings.impact.settings.samplingValue"),
        current: count(reset.current),
        after: count(reset.after),
      };
    }
    return {
      key: `${reset.setting}.${reset.outputType}`,
      setting: t("settings.impact.settings.agreementThreshold", {
        type: outputTypeName(reset.outputType),
      }),
      current: formatFullThreshold(reset.current),
      after: formatFullThreshold(reset.after),
    };
  });
}

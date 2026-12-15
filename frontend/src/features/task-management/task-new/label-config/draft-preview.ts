/**
 * What step two needs from the draft (design D4, D5): the preview's first
 * record under the current source and roles, and the chosen types with their
 * leave conditions. The first record exists only once there are records, so
 * `null` (no dataset yet) is the only case that shows sample text.
 */
import type {
  TaskCreationOptionsData,
  TaskOutputSettings,
} from "@/api/generated/label-suite.schemas";

import type { PrefillValue } from "../dataset/prefill-scan";
import { currentRoles, inputFieldCount, type TaskNewDraft } from "../draft-transitions";
import { toConfigDocument } from "./config-document";
import type { RejectedAnnotation } from "./prefill/check-prefill-positions";
import type { DraftPrefill } from "./prefill/prefill-state";
import { selectionOverflow, type PrefillPlan } from "./prefill/plan-prefill";
import type { PreviewRecord } from "./preview-text";
import { stepTwoConditions, type DataProblem, type StepTwoConditions } from "./step-two-conditions";
import { chosenOutputTypes, type ChosenOutputType } from "./step-two-state";
import { taskConfigCatalog, validateTaskConfig } from "./validate-task-config";

/** The preview's view of the draft's dataset; null before any record. */
export function previewRecordOf(draft: TaskNewDraft): PreviewRecord | null {
  const { firstRecord, profile } = draft.dataset;
  if (firstRecord === null) return null;
  return {
    firstRecord,
    columns: profile?.columns ?? firstRecord.columns,
    roles: currentRoles(draft).roles,
    dialogue: draft.dialogue,
  };
}

/** What the previews take from the dataset prefill. */
export interface PreviewPrefill {
  /** Grows with each finished prefill, so previews start over (design D8). */
  version: number;
  /** Each prefilled type's first-record value, positions checked. */
  firstValues: ReadonlyMap<string, PrefillValue | null>;
  /** The rejected pre-annotations, by output type. */
  rejected: ReadonlyMap<string, RejectedAnnotation[]>;
  /** The data problems, by output type. */
  problems: ReadonlyMap<string, DataProblem[]>;
  /** The Output column each prefilled type was matched to (Q11), by output type. */
  sources: ReadonlyMap<string, string>;
}

/** Step two's model: the chosen types, the leave conditions and the input field count. */
export interface StepTwoModel {
  /** The chosen output types, in tick order. */
  chosen: ChosenOutputType[];
  /** Whether step two may be left, and the first reason. */
  conditions: StepTwoConditions;
  /** The chosen input type's field count; 1 without one. */
  inputFieldCount: number;
  /** The item-pair names as typed; empty for an input type without names. */
  itemNames: readonly string[];
  /** What the previews take from the prefill. */
  prefill: PreviewPrefill;
}

function countNodes(value: unknown): number {
  if (!Array.isArray(value)) return 0;
  return value.reduce<number>((sum, node: unknown) => {
    const children =
      typeof node === "object" && node !== null && "children" in node ? node.children : [];
    return sum + 1 + countNodes(children);
  }, 0);
}

/**
 * S157: the first row selecting more nodes than the field the declaration's
 * `prefill.selectionLimit` names allows (clarification Q26), counted against
 * the tree in its `prefill.seeds` field; null when the type declares no limit.
 */
/** What the data problems read from the draft: the settings and the prefill's plan. */
type ProblemSource = Pick<TaskNewDraft, "outputSettings"> & { prefill: Pick<DraftPrefill, "plan"> };

/** What the previews read from the draft's prefill. */
type PreviewSource = Pick<DraftPrefill, "plan" | "checked" | "version">;

function overflowOf(
  draft: ProblemSource,
  plan: PrefillPlan,
  declaration: TaskOutputSettings,
  type: string,
  counts: readonly number[],
): DataProblem | null {
  const settings = draft.outputSettings[type] ?? {};
  const limitKey = declaration.prefill?.selectionLimit ?? null;
  const treeKey = declaration.prefill?.seeds ?? null;
  const max = limitKey === null ? undefined : settings[limitKey];
  if (typeof max !== "number" || treeKey === null) return null;
  const found = selectionOverflow(counts, max, countNodes(settings[treeKey]));
  const column = plan.sources.find(([key]) => key === type)?.[1] ?? "";
  return found === null
    ? null
    : { kind: "too_many_selected", ...found, column, max, outputType: type };
}

/** The prefill's data problems, by row: its data errors and S157's overflows. */
export function dataProblemsOf(
  draft: ProblemSource,
  declarations: Readonly<Record<string, TaskOutputSettings>>,
): DataProblem[] {
  const plan = draft.prefill.plan;
  if (plan === null) return [];
  const problems: DataProblem[] = plan.errors.map((error) => ({ kind: "data_error", ...error }));
  for (const [type, counts] of plan.selectionCounts) {
    const declaration = declarations[type];
    const overflow =
      declaration === undefined ? null : overflowOf(draft, plan, declaration, type, counts);
    if (overflow !== null) problems.push(overflow);
  }
  return problems.sort((a, b) => a.row - b.row);
}

/** Each prefilled type's checked first-record value. */
function firstValuesOf(prefill: PreviewSource): Map<string, PrefillValue | null> {
  const { plan, checked } = prefill;
  const accepted = new Map(checked?.accepted?.values ?? []);
  const columns = new Map(plan?.sources ?? []);
  return new Map(
    (plan?.firstValues ?? []).map(([type]) => [
      type,
      accepted.get(columns.get(type) ?? "") ?? null,
    ]),
  );
}

function groupBy<T>(items: readonly T[], key: (item: T) => string | undefined): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    if (name !== undefined) groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return groups;
}

/** What the previews take from the prefill, with the data problems by type. */
export function previewPrefillFrom(
  prefill: PreviewSource,
  problems: readonly DataProblem[],
): PreviewPrefill {
  const firstValues = firstValuesOf(prefill);
  const types = new Map((prefill.plan?.sources ?? []).map(([type, column]) => [column, type]));
  const rejected = groupBy(prefill.checked?.rejected ?? [], (item) => {
    const type = types.get(item.column);
    return type !== undefined && firstValues.has(type) ? type : undefined;
  });
  return {
    version: prefill.version,
    firstValues,
    rejected,
    problems: groupBy(problems, (problem) => problem.outputType),
    sources: new Map(prefill.plan?.sources ?? []),
  };
}

/**
 * Step two's model from the draft and the options (design D4): the leave
 * conditions read the prefill's status, the whole config's check, the data
 * problems and the settings editor.
 */
export function stepTwoModel(draft: TaskNewDraft, options: TaskCreationOptionsData): StepTwoModel {
  const chosen = chosenOutputTypes(draft.outputTypeKeys, options, draft.outputSettings);
  const catalog = taskConfigCatalog(options);
  const document = toConfigDocument(
    {
      inputTypeKey: draft.inputTypeKey,
      outputTypeKeys: draft.outputTypeKeys,
      outputSettings: draft.outputSettings,
      itemNames: draft.itemNames,
    },
    catalog,
  );
  const selection = { inputType: draft.inputTypeKey ?? "", outputTypes: draft.outputTypeKeys };
  const dataProblems = dataProblemsOf(draft, catalog.declarations);
  return {
    chosen,
    conditions: stepTwoConditions({
      prefillReading: draft.prefill.status === "reading",
      configProblems: validateTaskConfig(document, selection, catalog),
      dataProblems,
      editorStatus: draft.configEditor.status,
    }),
    inputFieldCount: inputFieldCount(draft, options) ?? 1,
    itemNames: draft.itemNames,
    prefill: previewPrefillFrom(draft.prefill, dataProblems),
  };
}

/**
 * The tasks and items of the list of answers the platform and the browser
 * share (`backend/tests/contracts/answer_check_cases.json`), as the workspace
 * has them.
 */
import type { ItemFieldData } from "@/api/generated/label-suite.schemas";

import caseList from "../../../../../../backend/tests/contracts/answer_check_cases.json";

import { answerItem, type AnswerItem, type OutputType } from "./answer-blocks";
import { EIGHT } from "./answering-fixtures.test-helper";
import { controlOf } from "./output-controls";

interface CaseList {
  tasks: Record<string, { outputs: string[]; settings: Record<string, OutputType["settings"]> }>;
  items: Record<string, { fields: ItemFieldData[] }>;
  /** Output types nobody ships: like a shipped one, but with several fields of the same kind. */
  madeUpTypes: Record<
    string,
    {
      like: string;
      fields: { key: string; kind: string }[];
      answerRules: OutputType["answerRules"];
    }
  >;
}

const { tasks, items, madeUpTypes } = caseList as unknown as CaseList;

/** The platform gives no output types at all when the settings are incomplete. */
const INCOMPLETE = "one label, without any label";
const shipped = (key: string) => EIGHT.find((each) => each.key === key);

function madeUp(key: string): OutputType | undefined {
  const made = madeUpTypes[key];
  const like = shipped(made?.like ?? "");
  if (made === undefined || like === undefined) return undefined;
  const fields = made.fields.map((field) => ({
    ...field,
    kind: field.kind as OutputType["fields"][number]["kind"],
    dimensionKeys: null,
  }));
  return { ...like, key, fields, answerRules: made.answerRules };
}

/** The task's output types as `getAnnotationWorkspace` gives them. */
export function outputsOf(name: string): OutputType[] {
  const task = tasks[name];
  if (task === undefined) throw new Error(`no task ${name}`);
  if (name === INCOMPLETE) return [];
  return task.outputs.map((key) => {
    const output = shipped(key) ?? madeUp(key);
    if (output === undefined) throw new Error(`no output type ${key}`);
    const settings = task.settings[key] ?? {};
    const marks = controlOf(output).marksText === true;
    return { ...output, settings, allowsBypass: marks || settings.allow_bypass === true };
  });
}

/** An item with these fields; two inputs are a pair. */
export function itemWith(fields: readonly ItemFieldData[]): AnswerItem {
  const inputs = fields.filter(({ role }) => role === "input");
  return answerItem(fields, inputs.length > 1 ? ["first", "second"] : []);
}

/** An item of the list. */
export function itemOf(name: string): AnswerItem {
  const item = items[name];
  if (item === undefined) throw new Error(`no item ${name}`);
  return itemWith(item.fields);
}

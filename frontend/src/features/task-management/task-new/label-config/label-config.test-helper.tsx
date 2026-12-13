/**
 * Step-two test helpers: the shipped stand-in declarations with their
 * default settings, and a stateful settings panel to type into.
 */
import { render } from "@testing-library/react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { firstRecordView } from "../dataset/record-views";
import { EMPTY_DIALOGUE, type DialogueState } from "../field-preview/dialogue-detect";
import type { FieldRole } from "../field-role";
import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { defaultSettings, type OutputSettingsValue } from "./output-config";
import type { PreviewRecord } from "./preview-text";
import { chosenOutputTypes, type ChosenOutputType } from "./step-two-state";
import { StatefulSettings, type StatefulSettingsProps } from "./stateful-settings.test-helper";

/** The defaults of `keys` from the stand-in declarations. */
export function defaultValues(
  keys: readonly string[],
  options: TaskCreationOptionsData = OPTIONS_ZH,
): Record<string, OutputSettingsValue> {
  const types = new Map(
    options.categories.flatMap((category) =>
      category.outputTypes.map((type) => [type.key, type] as const),
    ),
  );
  return Object.fromEntries(
    keys.map((key) => {
      const type = types.get(key);
      if (type === undefined) throw new Error(`no output type ${key}`);
      return [key, defaultSettings(type.settings)];
    }),
  );
}

/** The chosen output types of `keys` with their defaults (or `values`), in that order. */
export function chosenOf(
  keys: readonly string[],
  values: Record<string, OutputSettingsValue> = defaultValues(keys),
  options: TaskCreationOptionsData = OPTIONS_ZH,
): ChosenOutputType[] {
  return chosenOutputTypes(keys, options, values);
}

/** Renders the settings panel for `keys`, keeping its edits. */
export function renderSettings(props: StatefulSettingsProps) {
  return render(<StatefulSettings {...props} />);
}

/** A preview record of one first record; the columns are `roles`' keys in order. */
export function previewRecord(
  first: Record<string, unknown>,
  roles: Record<string, FieldRole>,
  dialogue: DialogueState = EMPTY_DIALOGUE,
): PreviewRecord {
  const columns = Object.keys(roles);
  return {
    firstRecord: { columns, view: firstRecordView(first, columns) },
    columns,
    roles: new Map(Object.entries(roles)),
    dialogue,
  };
}

/** A confirmed dialogue on the `turns` column with all four mappings. */
export const CONFIRMED_DIALOGUE: DialogueState = {
  column: "turns",
  declined: false,
  mapping: { text: "text", speaker: "speaker", turnId: "utt_id", replyTo: "reply_to" },
};

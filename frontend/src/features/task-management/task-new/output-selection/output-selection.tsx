import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import {
  setCategoryKeys,
  setInputTypeKey,
  setOutputTypeKeys,
  useTaskNewDraft,
} from "../task-new-draft-store";
import { OutputSelectionFields } from "./output-selection-fields";

/** Props of {@link OutputSelection}. */
export interface OutputSelectionProps {
  /** The creation options: every category, input type and output type and their names. */
  options: TaskCreationOptionsData;
  /** 「請先選擇輸入類型」 when it shows under the input type group (Q18). */
  inputTypeMessage: string | null;
}

/**
 * New Task's three choices (ui-design §三組選擇; spec 03-02 §選這個任務要產出什麼):
 * {@link OutputSelectionFields} drawn from the New Task draft, every change
 * written back to it. The draft keeps keys only, so a language switch keeps
 * what is chosen (S60).
 */
export function OutputSelection({ options, inputTypeMessage }: OutputSelectionProps) {
  const draft = useTaskNewDraft();
  return (
    <OutputSelectionFields
      options={options}
      value={draft}
      inputTypeMessage={inputTypeMessage}
      onCategoryKeys={setCategoryKeys}
      onInputTypeKey={setInputTypeKey}
      onOutputTypeKeys={setOutputTypeKeys}
    />
  );
}

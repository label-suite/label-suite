/**
 * The column classification's half of the New Task store (dataset-classify
 * design D8): the changes themselves are `DatasetEditing`'s, shared with a
 * draft task's basics.
 */
import type { ClassificationState } from "../../dataset-classification/classification-state";
import { taskNewStoreInternals as store } from "../task-new-draft-store";

/** Reads every data split column nobody has checked yet. */
export function checkSplits(): void {
  store.dataset().checkSplits();
}

/** Applies a change to the classification. */
export function changeClassification(
  change: (state: ClassificationState) => ClassificationState,
): void {
  store.dataset().classify(change);
}

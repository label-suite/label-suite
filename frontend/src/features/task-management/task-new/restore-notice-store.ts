/**
 * What a reload could not bring back (ui-design §重新整理後的還原, E11, C3):
 * the dataset's files, a review's supporting document, or one guideline
 * group's attachments. The rest is restored; these only say what to choose again. Emptied with the page.
 */
import { useSyncExternalStore } from "react";

import { createSliceStore } from "./slice-store";

/** Which files a reload could not bring back. */
export interface RestoreNotices {
  /** The dataset's files. */
  dataset: boolean;
  /** The annotators' attachments. */
  annotator: boolean;
  /** The reviewers' attachments. */
  reviewer: boolean;
  /** The dataset files whose supporting document is gone, by id. */
  evidence: ReadonlySet<string>;
}

const NONE: RestoreNotices = {
  dataset: false,
  annotator: false,
  reviewer: false,
  evidence: new Set(),
};

const store = createSliceStore(NONE);

/** Records what the reload could not bring back. */
export function setRestoreNotices(notices: RestoreNotices): void {
  store.set(() => notices);
}

/** The notices now. */
export const getRestoreNotices = store.get;

/** The notices, re-rendering on every change. */
export function useRestoreNotices(): RestoreNotices {
  return useSyncExternalStore(store.subscribe, store.get);
}

/** The dataset was chosen again, so its note and the second upload area go away. */
export function forgetLostDataset(): void {
  store.set((current) => (current.dataset ? { ...current, dataset: false } : current));
}

/** Back to none. */
export const clearRestoreNotices = store.reset;

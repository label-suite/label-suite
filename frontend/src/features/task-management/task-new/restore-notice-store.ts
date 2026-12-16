/**
 * What a reload could not bring back (ui-design §重新整理後的還原, E11, C3):
 * the dataset's files, or one guideline group's attachments. The rest is
 * restored; these only say what to choose again. Emptied with the page.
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
}

const NONE: RestoreNotices = { dataset: false, annotator: false, reviewer: false };

const store = createSliceStore(NONE);

/** Records what the reload could not bring back. */
export function setRestoreNotices(notices: RestoreNotices): void {
  store.set(() => notices);
}

/** The notices, re-rendering on every change. */
export function useRestoreNotices(): RestoreNotices {
  return useSyncExternalStore(store.subscribe, store.get);
}

/** Back to none. */
export const clearRestoreNotices = store.reset;

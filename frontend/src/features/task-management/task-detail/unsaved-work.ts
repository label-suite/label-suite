/**
 * Everything of one task detail that leaving would lose: a settings section
 * in edit and an action of the overview not finished yet. The workspace tab, the browser
 * and the page's own leave question all go through here, under one key per
 * workspace tab and task (`settingsEditKey`).
 */
import {
  discardPublishWork,
  isPublishUnfinished,
  prunePublishWork,
  subscribePublishWork,
} from "./overview/publish-store";
import {
  discardSettingsEdit,
  isSettingsDirty,
  pruneSettingsEdits,
  subscribeSettingsEdits,
} from "./settings/settings-edit-store";

/** Whether leaving would lose something. */
export function hasUnsavedWork(key: string): boolean {
  return isSettingsDirty(key) || isPublishUnfinished(key);
}

/** What of the two it is; the edits of the settings before what is not finished. */
export function unsavedKind(key: string): "settings" | "work" | null {
  if (isSettingsDirty(key)) return "settings";
  return isPublishUnfinished(key) ? "work" : null;
}

/** Forgets all of it. */
export function discardUnsavedWork(key: string): void {
  discardSettingsEdit(key);
  discardPublishWork(key);
}

/** Forgets the work of every workspace tab not in `liveTabIds`. */
export function pruneUnsavedWork(liveTabIds: readonly string[]): void {
  pruneSettingsEdits(liveTabIds);
  prunePublishWork(liveTabIds);
}

/** Calls `listener` on every change; returns the unsubscribe. */
export function subscribeUnsavedWork(listener: () => void): () => void {
  const stops = [subscribeSettingsEdits(listener), subscribePublishWork(listener)];
  return () => {
    for (const stop of stops) stop();
  };
}

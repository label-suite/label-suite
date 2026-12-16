/**
 * One section's side of the edit store (task-settings-edit design D12, D13;
 * spec 03-03 §設定分頁 第 11–17 條): whether this section is in edit and
 * changed, starting an edit, cancelling through the leave question, and
 * finishing after a save; a cancel puts focus back on 「編輯」. Only one
 * section per key is ever in edit; an
 * unchanged edit of another section is dropped when this one is shown, so
 * switching away from an untouched edit returns it to its view.
 */
import { useCallback, useEffect } from "react";

import {
  discardSettingsEdit,
  editIsDirty,
  getSettingsEdit,
  startSettingsEdit,
  useSettingsEdit,
  type SettingsEdit,
} from "./settings-edit-store";
import { editButtonId, requestSettingsFocus } from "./settings-focus";
import type { SettingsSection } from "./use-settings-section";

/** Asks first when there are unsaved changes, then runs `proceed`. */
export type GuardLeave = (proceed: () => void) => void;

/** What a section reads and does. */
export interface SectionEditor {
  /** The edit when it is this section's; null otherwise. */
  edit: SettingsEdit | null;
  /** True while this section is in edit. */
  editing: boolean;
  /** True while this section's edit differs from what was stored. */
  dirty: boolean;
  /** Puts this section in edit with `edit`. */
  start: (edit: SettingsEdit) => void;
  /** 「取消」: through `guard`, which asks first when changed, then drops the edit. */
  cancel: (guard: GuardLeave) => void;
  /** Ends the edit without asking, after a save or a refusal. */
  finish: () => void;
}

/** The section `section`'s view of the edit under `key`. */
export function useSectionEditor(key: string, section: SettingsSection): SectionEditor {
  const stored = useSettingsEdit(key);
  const edit = stored !== null && stored.section === section ? stored : null;

  useEffect(() => {
    const other = getSettingsEdit(key);
    if (other !== null && other.section !== section && !editIsDirty(other)) {
      discardSettingsEdit(key);
    }
  }, [key, section]);

  const start = useCallback(
    (next: SettingsEdit) => {
      startSettingsEdit(key, next);
    },
    [key],
  );
  const finish = useCallback(() => {
    discardSettingsEdit(key);
  }, [key]);
  const cancel = useCallback(
    (guard: GuardLeave) => {
      guard(() => {
        discardSettingsEdit(key);
        requestSettingsFocus(editButtonId(section));
      });
    },
    [key, section],
  );

  return {
    edit,
    editing: edit !== null,
    dirty: edit !== null && editIsDirty(edit),
    start,
    cancel,
    finish,
  };
}

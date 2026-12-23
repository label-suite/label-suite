/**
 * The field preview's actions of the New Task store: a column's role, the
 * list title and the dialogue. Kept apart from `task-new-draft-store.ts`,
 * which re-exports them, to keep that file within its size limit; they change
 * the same draft through the store's internals.
 */
import { assignRole, currentRoles, inputFieldCount, refreshDerived } from "./draft-transitions";
import {
  declineDialogue,
  detectDialogue,
  restartDialogue,
  setDialogueMapping,
  type DialogueMapping,
} from "./field-preview/dialogue-detect";
import type { FieldRole } from "./field-role";
import { taskNewStoreInternals as store } from "./task-new-draft-store";

/** Sets a column's role in the current source. */
export function setFieldRole(column: string, role: FieldRole): void {
  store.update((current) => assignRole(current, column, role, store.options()));
}

/** Chooses the list title field (null for auto); the fall-back notice goes away. */
export function selectListTitle(field: string | null): void {
  store.update((current) => ({ ...current, listTitle: { field, stale: false } }));
}

/** The platform takes the chosen column no more: back to auto, with the fall-back notice. */
export function revertListTitle(): void {
  store.update((current) => ({ ...current, listTitle: { field: null, stale: true } }));
}

/** Ticks or unticks the dialogue proposal. */
export function setDialogueEnabled(enabled: boolean): void {
  store.update((current) => {
    if (!enabled) return { ...current, dialogue: declineDialogue(current.dialogue) };
    const options = store.options();
    const columns = current.dataset.profile?.columns ?? [];
    const detection = detectDialogue(
      current.dataset.views.shapeRows,
      columns,
      currentRoles(current).roles,
      inputFieldCount(current, options),
    );
    return refreshDerived(
      { ...current, dialogue: restartDialogue(current.dialogue, detection) },
      options,
    );
  });
}

/** Changes one dialogue mapping by hand. */
export function setDialogueField(part: keyof DialogueMapping, value: string | null): void {
  store.update((current) => ({
    ...current,
    dialogue: setDialogueMapping(current.dialogue, part, value),
  }));
}

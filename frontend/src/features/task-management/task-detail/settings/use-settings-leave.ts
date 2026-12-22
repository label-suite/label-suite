/**
 * The one leave question for an edit key, a settings edit or an unfinished publication (task-settings-edit design D12, D13;
 * spec 03-03 §設定分頁 第 14–17 條): an unchanged edit is dropped without asking,
 * so leaving it returns the section to its view; a changed one opens
 * {@link SettingsLeaveDialog} first and goes on only after 「放棄變更」.
 */
import { useCallback, useState } from "react";

import type { SettingsLeaveDialogProps } from "./settings-leave-dialog";
import { discardUnsavedWork, hasUnsavedWork } from "../unsaved-work";
import type { GuardLeave } from "./use-section-editor";

/** The leave question's side for one edit key. */
export interface SettingsLeave {
  /** Runs `proceed` at once without unsaved changes, else after 「放棄變更」; the edit is dropped either way. */
  guardLeave: GuardLeave;
  /** The workspace tab's close question: true to close. */
  ask: () => Promise<boolean>;
  /** The dialog's props. */
  dialog: SettingsLeaveDialogProps;
}

/**
 * The one leave question for the edit under `key` (task-settings-edit design
 * D12, D13): an unchanged edit is dropped without asking, so leaving it returns
 * the section to its view; a changed one asks first.
 */
export function useSettingsLeave(key: string): SettingsLeave {
  const [answer, setAnswer] = useState<((discard: boolean) => void) | null>(null);

  const decide = useCallback(
    (onAnswer: (discard: boolean) => void) => {
      if (!hasUnsavedWork(key)) {
        discardUnsavedWork(key);
        onAnswer(true);
        return;
      }
      setAnswer(() => (discard: boolean) => {
        if (discard) discardUnsavedWork(key);
        onAnswer(discard);
      });
    },
    [key],
  );

  const guardLeave = useCallback<GuardLeave>(
    (proceed) => {
      decide((discard) => {
        if (discard) proceed();
      });
    },
    [decide],
  );

  const ask = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        decide(resolve);
      }),
    [decide],
  );

  const reply = (discard: boolean) => {
    setAnswer(null);
    answer?.(discard);
  };

  return {
    guardLeave,
    ask,
    dialog: {
      open: answer !== null,
      onKeepEditing: () => {
        reply(false);
      },
      onDiscard: () => {
        reply(true);
      },
    },
  };
}

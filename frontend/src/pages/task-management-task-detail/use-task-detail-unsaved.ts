/**
 * The task detail's unsaved work and its one leave question
 * (task-settings-edit design D12; clarification Q12; ui-design §進入、離開與返回;
 * spec workspace-tabs 「關閉有未儲存變更的頁籤時沿用該頁的確認對話」).
 *
 * - The tab reports unsaved work while a settings section in edit differs
 *   from what is stored, or a publication is not finished: revision notes
 *   typed, a send still out, or no result yet. Closing it asks through the
 *   settings tab's dialog.
 * - So it does while there are rulings nobody confirmed (leader-rulings
 *   clarification Q16, Q17). There is one question whatever is unsaved: the
 *   settings tab's dialog, with the rulings in its sentence when there are both,
 *   or the rulings' own dialog. Its sentence follows what is left while a late
 *   result takes something away, and it goes by itself when nothing is.
 * - The browser asks before a reload only while there is unsaved work.
 * - The breadcrumb, tab switches, section switches and 「取消」 go through the
 *   same guard; a sidebar click or another workspace tab does not ask, and
 *   the edit is still there on return.
 * - A change of the tab's address takes an open question away as 「取消」
 *   would: the shell drops the close it was about (spec workspace-tabs
 *   「內容換了就取消還沒回答的關閉」), and the page stays on screen.
 * - Edits of workspace tabs that no longer exist are dropped on mount and
 *   whenever the tab list changes.
 */
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  discardTabRulings,
  pruneUnsavedLeaderRulings,
  useUnsavedRulings,
  type UnsavedDialogProps,
} from "@/features/annotation";
import {
  registerUnsavedConfirm,
  reportUnsaved,
  useWorkspaceTabsSnapshot,
} from "@/features/app-shell";
import {
  discardUnsavedWork,
  hasUnsavedWork,
  pruneUnsavedWork,
  subscribeUnsavedWork,
  unsavedKind,
  useSettingsLeave,
  type SettingsLeave,
} from "@/features/task-management";

/** The dialogs of the page, and its way to leave a place on it. */
export interface TaskDetailUnsaved extends Pick<SettingsLeave, "guardLeave"> {
  /** The settings tab's dialog: its own question, or the one before the tab closes. */
  dialog: SettingsLeave["dialog"] & { description?: string };
  /** The dialog of the rulings, when nothing else is unsaved. */
  rulings: UnsavedDialogProps;
  /** He is asked something: the address stays as it is, and nothing moves under him. */
  isAsked: boolean;
}

/** The answer of the question before the workspace tab closes. */
type Reply = (discard: boolean) => void;

/** The one question before the workspace tab closes, whatever of the page is unsaved. */
function useCloseQuestion(key: string, tabId: string) {
  const [reply, setReply] = useState<Reply | null>(null);
  const { items, words, describeWith } = useUnsavedRulings(tabId);
  const hasWork = useSyncExternalStore(subscribeUnsavedWork, () => hasUnsavedWork(key));
  const kind = hasWork ? (unsavedKind(key) ?? "settings") : null;
  const hasRulings = useRef(false);
  hasRulings.current = items.length > 0;

  const ask = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        if (hasUnsavedWork(key) || hasRulings.current) {
          setReply(() => resolve);
          return;
        }
        // What was opened and not changed is dropped without asking.
        discardUnsavedWork(key);
        resolve(true);
      }),
    [key],
  );
  const answer = (discard: boolean) => {
    setReply(null);
    if (discard) {
      discardUnsavedWork(key);
      discardTabRulings(tabId);
    }
    reply?.(discard);
  };

  // A late result took the last of it: there is nothing left to ask about, and the tab stays.
  const isOver = reply !== null && kind === null && items.length === 0;
  const giveUp = useEffectEvent(() => {
    answer(false);
  });
  useEffect(() => {
    if (isOver) giveUp();
  }, [isOver]);

  const isOpen = reply !== null && !isOver;
  const isOfTask = isOpen && kind !== null;
  return {
    ask,
    answer,
    isOpen,
    hasRulings: items.length > 0,
    /** The question is asked in the settings tab's dialog. */
    isOfTask,
    description: isOfTask && items.length > 0 ? describeWith(kind) : undefined,
    rulings: {
      items: isOpen && !isOfTask ? items : null,
      words,
      onKeep: () => {
        answer(false);
      },
      onDiscard: () => {
        answer(true);
      },
    },
  };
}

/** Wires the unsaved work under `key`, and the rulings of the tab, to the workspace tab and the browser. */
export function useTaskDetailUnsaved(key: string): TaskDetailUnsaved {
  const leave = useSettingsLeave(key);
  const hasWork = useSyncExternalStore(subscribeUnsavedWork, () => hasUnsavedWork(key));
  const { tabs, activeId } = useWorkspaceTabsSnapshot().state;
  const tabIds = tabs.map((tab) => tab.id).join("\n");
  const address = tabs.find((tab) => tab.id === activeId)?.url;

  const close = useCloseQuestion(key, activeId ?? "");
  const dirty = hasWork || close.hasRulings;

  useEffect(() => {
    reportUnsaved(dirty);
  }, [dirty]);

  const { ask } = close;
  useEffect(() => registerUnsavedConfirm(ask), [ask]);

  const keepEditing = useEffectEvent(() => {
    if (leave.dialog.open) leave.dialog.onKeepEditing();
    if (close.isOpen) close.answer(false);
  });
  const askedAt = useRef(address);
  useEffect(() => {
    if (askedAt.current === address) return;
    askedAt.current = address;
    keepEditing();
  }, [address]);

  useEffect(() => {
    if (!dirty) return;
    const confirm = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", confirm);
    return () => {
      window.removeEventListener("beforeunload", confirm);
    };
  }, [dirty]);

  useEffect(() => {
    const live = tabIds === "" ? [] : tabIds.split("\n");
    pruneUnsavedWork(live);
    pruneUnsavedLeaderRulings(live);
  }, [tabIds]);

  return {
    guardLeave: leave.guardLeave,
    dialog: close.isOfTask
      ? {
          open: true,
          description: close.description,
          onKeepEditing: close.rulings.onKeep,
          onDiscard: close.rulings.onDiscard,
        }
      : leave.dialog,
    rulings: close.rulings,
    isAsked: close.isOpen || leave.dialog.open,
  };
}

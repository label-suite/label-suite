/**
 * The workspace's unsaved answers and the question before its tab is closed
 * (annotation-submission design D5; ui-design §頁籤的未儲存標示, §確認視窗; spec
 * 07-02 §未儲存保護). The tab is marked while any of its items is not saved,
 * whichever one is on the page. The mark and the question are there as soon as
 * the page is, not when the item has been read. The browser's own question
 * before a reload belongs to the root layout: he may be on another tab then.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation } from "react-router";

import {
  discardTabAnswers,
  hasUnsavedAnswers,
  subscribeUnsavedAnswers,
  unsavedAnswers,
  type UnsavedDialogProps,
} from "@/features/annotation";
import { registerUnsavedConfirm, reportUnsaved } from "@/features/app-shell";

/** What the dialog asks about, as one string: it changes with what is not saved, and with what is shown. */
function subjectOf(tabId: string, address: string): string {
  const items = unsavedAnswers(tabId).map(({ itemId }) => itemId);
  return [address, ...items].join();
}

/** Wires the unsaved answers of `tabId` to the workspace tab; gives the dialog's props. */
export function useWorkspaceUnsaved(tabId: string): UnsavedDialogProps {
  const unsaved = useSyncExternalStore(subscribeUnsavedAnswers, () => hasUnsavedAnswers(tabId));
  const { pathname, search } = useLocation();
  const address = `${pathname}${search}`;
  const subject = useSyncExternalStore(subscribeUnsavedAnswers, () => subjectOf(tabId, address));
  const shown = useRef(address);
  shown.current = address;
  const [asked, setAsked] = useState<string | null>(null);
  const answer = useRef<((close: boolean) => void) | null>(null);

  useEffect(() => {
    reportUnsaved(unsaved);
  }, [unsaved, tabId]);

  const reply = useCallback((close: boolean) => {
    setAsked(null);
    answer.current?.(close);
    answer.current = null;
  }, []);
  const ask = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        if (!hasUnsavedAnswers(tabId)) {
          resolve(true);
          return;
        }
        // Asked once more, the question before is over: its tab stays.
        answer.current?.(false);
        answer.current = resolve;
        setAsked(subjectOf(tabId, shown.current));
      }),
    [tabId],
  );
  useEffect(() => registerUnsavedConfirm(ask), [ask]);

  // What it asks about has changed, or the address has. The shell takes its question back with any
  // change of the address, not only with another item's: a dialog that stayed would clear what is
  // not saved and leave the tab open. He is not asked any more, and nothing is lost.
  const isOutdated = asked !== null && asked !== subject;
  useEffect(() => {
    if (isOutdated) reply(false);
  }, [isOutdated, reply]);
  return {
    items: asked === null || isOutdated ? null : unsavedAnswers(tabId),
    onKeep: () => {
      reply(false);
    },
    onDiscard: () => {
      discardTabAnswers(tabId);
      reply(true);
    },
  };
}

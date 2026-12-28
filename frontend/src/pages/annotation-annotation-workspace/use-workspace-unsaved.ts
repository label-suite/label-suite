/**
 * What is not saved in a workspace and the question before its tab is closed
 * (annotation-submission design D5; ui-design §頁籤的未儲存標示, §確認視窗;
 * annotation-review-unit ui-design §頁籤; spec 07-02 §未儲存保護). The tab is
 * marked while it holds anything, whichever item is on the page; he is only
 * asked when closing it would lose something, which a reviewer's saved
 * decisions are not. The mark and the question are there as soon as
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
  type UnsavedItem,
} from "@/features/annotation";
import { registerUnsavedConfirm, reportUnsaved } from "@/features/app-shell";

/** Where a role keeps what is not saved. The object itself never changes. */
export interface UnsavedSource {
  /** Calls the listener on every change; returns the unsubscribe. */
  subscribe: (listener: () => void) => () => void;
  /** Whether the tab is marked. */
  isMarked: (tabId: string) => boolean;
  /** Whether closing the tab would lose something, so that he is asked. */
  isLosable: (tabId: string) => boolean;
  /** What would be lost, in the order of his list. */
  items: (tabId: string) => UnsavedItem[];
  /** Forgets all of the tab's. */
  discard: (tabId: string) => void;
}

/** An annotator's answers: each that is not saved marks the tab and would be lost. */
const ANSWERS: UnsavedSource = {
  subscribe: (listener) => subscribeUnsavedAnswers(listener),
  isMarked: (tabId) => hasUnsavedAnswers(tabId),
  isLosable: (tabId) => hasUnsavedAnswers(tabId),
  items: (tabId) => unsavedAnswers(tabId),
  discard: (tabId) => {
    discardTabAnswers(tabId);
  },
};

/** What the dialog asks about, as one string: it changes with what is not saved, and with what is shown. */
function subjectOf(source: UnsavedSource, tabId: string, address: string): string {
  const items = source.items(tabId).map(({ itemId }) => itemId);
  return [address, ...items].join();
}

/**
 * Wires what is not saved of `tabId` to the workspace tab; gives the dialog's props.
 *
 * @param tabId The workspace tab.
 * @param source Where it is kept; an annotator's answers when it is left out.
 */
export function useWorkspaceUnsaved(
  tabId: string,
  source: UnsavedSource = ANSWERS,
): UnsavedDialogProps {
  const marked = useSyncExternalStore(source.subscribe, () => source.isMarked(tabId));
  const { pathname, search } = useLocation();
  const address = `${pathname}${search}`;
  const subject = useSyncExternalStore(source.subscribe, () => subjectOf(source, tabId, address));
  const shown = useRef(address);
  shown.current = address;
  const [asked, setAsked] = useState<string | null>(null);
  const answer = useRef<((close: boolean) => void) | null>(null);

  useEffect(() => {
    reportUnsaved(marked);
  }, [marked, tabId]);

  const reply = useCallback((close: boolean) => {
    setAsked(null);
    answer.current?.(close);
    answer.current = null;
  }, []);
  const ask = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        if (!source.isLosable(tabId)) {
          resolve(true);
          return;
        }
        // Asked once more, the question before is over: its tab stays.
        answer.current?.(false);
        answer.current = resolve;
        setAsked(subjectOf(source, tabId, shown.current));
      }),
    [source, tabId],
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
    items: asked === null || isOutdated ? null : source.items(tabId),
    onKeep: () => {
      reply(false);
    },
    onDiscard: () => {
      source.discard(tabId);
      reply(true);
    },
  };
}

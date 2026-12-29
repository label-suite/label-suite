import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { WORKSPACE_TAB_OVERVIEW_TRIGGER_ID } from "@/components/app-shell/workspace-tab-ids";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { countText } from "../numbers";
import type { UnsavedItem } from "./unsaved-answers";

/** How many items are named; more of them are only counted. */
const MOST_NAMED = 5;

/**
 * Gives the focus back to what had it. Closed from the menu of the open pages,
 * the row that was pressed went with the menu: then it is the menu's button.
 */
function giveBack(before: Element | null): void {
  const isThere = before instanceof HTMLElement && before.isConnected && before !== document.body;
  const target = isThere ? before : document.getElementById(WORKSPACE_TAB_OVERVIEW_TRIGGER_ID);
  target?.focus();
}

/** Other words than the ones for answers nobody saved. */
export interface UnsavedWords {
  /** The question. */
  title: string;
  /**
   * What is lost.
   *
   * @param n How many items there are, written out.
   * @param list The named ones.
   */
  describe: (n: string, list: string) => string;
}

/** Props of {@link UnsavedDialog}. */
export interface UnsavedDialogProps {
  /** What is not saved, in the order of his list; null while nothing is asked. */
  items: readonly UnsavedItem[] | null;
  /** The words of who asks; an annotator's when they are left out. */
  words?: UnsavedWords;
  /** 「取消」, Esc or a press beside it: the tab stays, and the focus goes back. */
  onKeep: () => void;
  /** 「放棄變更」: what is not saved goes, and the tab is closed. */
  onDiscard: () => void;
}

/**
 * 「放棄還沒儲存的標記？」 (annotation-submission ui-design §確認視窗): names the
 * items, because nothing else on the page tells which ones they are.
 */
export function UnsavedDialog({ items, words, onKeep, onDiscard }: UnsavedDialogProps) {
  const { t } = useTranslation("annotationWorkspace");
  const keep = useRef<HTMLButtonElement>(null);
  const before = useRef<Element | null>(null);
  const discarded = useRef(false);
  // The words stay while the dialog fades away.
  const shown = useRef<readonly UnsavedItem[]>([]);
  if (items !== null) shown.current = items;
  const named = shown.current
    .slice(0, MOST_NAMED)
    .map(
      ({ position, name }) =>
        name ?? t("unsaved.item", { position: position === null ? "?" : countText(position) }),
    )
    .join(t("unsaved.separator"));
  const count = shown.current.length;
  const list = count > MOST_NAMED ? `${named}${t("unsaved.more")}` : named;

  return (
    <Dialog
      open={items !== null}
      onOpenChange={(next) => {
        if (!next) onKeep();
      }}
    >
      <DialogContent
        role="alertdialog"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          before.current = document.activeElement;
          discarded.current = false;
          keep.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // After 「放棄變更」 the shell takes it to the tab that is shown next.
          if (!discarded.current) giveBack(before.current);
        }}
      >
        <DialogHeader>
          <DialogTitle>{words?.title ?? t("unsaved.title")}</DialogTitle>
          <DialogDescription>
            {words?.describe(countText(count), list) ??
              t(count === 1 ? "unsaved.descriptionOne" : "unsaved.description", {
                n: countText(count),
                list,
              })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button ref={keep} type="button" variant="outline" onClick={onKeep}>
            {t("unsaved.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              discarded.current = true;
              onDiscard();
            }}
          >
            {t("unsaved.discard")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

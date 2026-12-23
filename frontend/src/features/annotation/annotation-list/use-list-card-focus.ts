import { useCallback, useEffect, type RefObject } from "react";

import { dropListFocus, useRestoreListFocus } from "@/lib/list-focus";

import type { ListArea } from "./annotation-list-area";
import { LIST_FOCUS_KEY } from "./list-focus-key";
import { findListCardTarget, isListCardTarget, isSameMountTarget } from "./pagination-focus";

/**
 * The list card's focus targets: the page bar and the table. A read that is still
 * failing is never ready, and a retry that fails again leaves no request behind.
 *
 * @param area What the card shows.
 * @param root The card's element.
 */
export function useListCardFocus(area: ListArea, root: RefObject<HTMLElement | null>): void {
  const find = useCallback((target: string) => findListCardTarget(root.current, target), [root]);
  const ready =
    area.kind === "error" ? false : area.kind === "rows" ? !area.busy : area.kind !== "skeleton";
  useRestoreListFocus({
    key: LIST_FOCUS_KEY,
    accepts: isListCardTarget,
    find,
    ready,
    sameMount: isSameMountTarget,
  });
  const failedFor = area.kind === "error" && !area.retrying;
  useEffect(() => {
    if (failedFor) dropListFocus(LIST_FOCUS_KEY);
  }, [failedFor]);
}

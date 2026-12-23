import { useCallback, useEffect, type RefObject } from "react";

import { dropListFocus, useRestoreListFocus } from "@/lib/list-focus";

import { LIST_FOCUS_KEY } from "./list-focus-key";
import {
  FIRST_LINK_TARGET,
  findPaginationTarget,
  isPickerTarget,
  isSameMountTarget,
} from "./pagination-focus";
import type { TaskPickerArea } from "./use-task-picker";

/**
 * The picker's focus targets: the page bar, and the first link (or the way back when
 * nothing can be picked) after a successful retry. A retry that fails again leaves no
 * request behind.
 *
 * @param area What the picker shows.
 * @param root The picker's section.
 */
export function usePickerFocus(area: TaskPickerArea, root: RefObject<HTMLElement | null>): void {
  const find = useCallback(
    (target: string) =>
      target === FIRST_LINK_TARGET
        ? document.querySelector<HTMLElement>(
            "[data-testid=list-task-picker] a, [data-testid=list-task-picker-empty] a",
          )
        : findPaginationTarget(root.current, target),
    [root],
  );
  const ready = area.kind === "cards" ? !area.busy : area.kind === "empty";
  useRestoreListFocus({
    key: LIST_FOCUS_KEY,
    accepts: isPickerTarget,
    find,
    ready,
    sameMount: isSameMountTarget,
  });
  const failedFor = area.kind === "error" && !area.retrying;
  useEffect(() => {
    if (failedFor) dropListFocus(LIST_FOCUS_KEY);
  }, [failedFor]);
}

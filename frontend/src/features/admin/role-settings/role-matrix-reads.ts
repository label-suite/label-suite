/**
 * The cached reads of the role settings page (role-settings ui-design §資料來源):
 * the matrix and every page of its change history. A lost access drops both,
 * and a save that changed something makes both stale.
 */
import type { QueryKey } from "@tanstack/react-query";

import {
  getGetRoleMatrixQueryKey,
  getListRoleMatrixChangesQueryKey,
} from "@/api/generated/label-suite";

const MATRIX_ROOT = getGetRoleMatrixQueryKey()[0];
const CHANGES_ROOT = getListRoleMatrixChangesQueryKey()[0];

/** Whether `queryKey` is the matrix or a page of its change history. */
export function isRoleSettingsRead([root]: QueryKey): boolean {
  return root === MATRIX_ROOT || root === CHANGES_ROOT;
}

/** Whether `queryKey` is a page of the change history. */
export function isRoleMatrixChangesRead([root]: QueryKey): boolean {
  return root === CHANGES_ROOT;
}

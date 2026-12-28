/**
 * One save of the whole matrix and what follows it (role-settings design
 * D11; ui-design §資料來源「儲存」, §互動與表單 儲存結果各列; spec 06-02
 * §儲存用樂觀鎖, §儲存成功與失敗的回饋). The body is the version frozen when
 * editing started and all applicable cells, sent even when nothing changed
 * (S47). Seven outcomes, told apart by `code` only, never by words (A8):
 * - saved with a change: 角色權限設定已儲存; the matrix and its history go stale;
 * - saved with no change: no notice (Q20);
 * - `409 ADMIN_ROLE_MATRIX_CONFLICT`: the response's `message` as the notice,
 *   the conflict banner, the draft kept and 儲存 off until 重新載入;
 * - `400 ADMIN_ROLE_MATRIX_INVALID`: a notice naming `errors[0]` (the backend
 *   already ordered them, Q13) and how many, each named cell outlined; a key
 *   the matrix does not have is named by its raw value and outlines nothing;
 * - `409 ADMIN_ROLE_MATRIX_STORED_INVALID`: the draft dropped for the same
 *   banner and notice as on loading, the response's `message` (Q21);
 * - lost access (`403 PERMISSION_DENIED`, a `401` left over): no notice, the
 *   draft dropped, the page rechecks the session (Q22);
 * - anything else, `403 CSRF_FAILED` included: the general notice with the
 *   trace id, the draft and edit mode kept.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { isAccessLoss, isApiError, traceIdOf } from "@/api/api-error";
import { getGetRoleMatrixQueryKey, useUpdateRoleMatrix } from "@/api/generated/label-suite";
import type {
  ErrorDetail,
  RoleMatrixData,
  RoleMatrixDataResponse,
} from "@/api/generated/label-suite.schemas";

import type { AdminNotice, Notify } from "../notice";
import { useUnsentContent } from "@/lib/unsent-content";

import { cellId, type CellId } from "./matrix-cells";
import { isRoleKey, permissionNameKey, roleNameKey } from "./matrix-labels";
import { isRoleMatrixChangesRead } from "./role-matrix-reads";
import type { MatrixDraft } from "./use-matrix-draft";
import { STORED_INVALID } from "./use-role-matrix";

/** Translates an `admin` key with interpolation values. */
type Translate = (key: string, values?: Readonly<Record<string, string>>) => string;

/** Options of {@link useMatrixSave}. */
export interface MatrixSaveOptions {
  /** Shows a toast in the shell. */
  notify: Notify;
  /** The saved matrix whose cells are sent, in its order. */
  matrix: RoleMatrixData | null;
  /** The mode and the draft. */
  draft: MatrixDraft;
  /** Reports a refusal for lack of access. */
  onAccessLost: () => void;
  /** Shows the stored-invalid state with the response's message. */
  onStoredInvalid: (message: string) => void;
}

/** What {@link useMatrixSave} gives back. */
export interface MatrixSave {
  /** Sends the draft once; ignored while a save is on the way. */
  save: () => void;
  /** A save is on the way. */
  saving: boolean;
}

/** The role and the key a 400 detail names (`cells.<role>.<key>`), or null. */
function namedCell(detail: ErrorDetail): { role: string; key: string } | null {
  const match = /^cells\.([a-z_]+)\.(.+)$/.exec(detail.field);
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return { role: match[1], key: match[2] };
}

/** The notice of a refused invalid save: the first cell, and how many (Q19). */
function invalidNotice(errors: readonly ErrorDetail[], t: Translate): AdminNotice | null {
  const first = errors[0] === undefined ? null : namedCell(errors[0]);
  if (first === null) return null;
  const nameKey = permissionNameKey(first.key);
  const cell = t("roleSettings.matrix.cell", {
    role: isRoleKey(first.role) ? t(roleNameKey(first.role)) : first.role,
    permission: nameKey === null ? first.key : t(nameKey),
  });
  const message =
    errors.length === 1
      ? t("roleSettings.notices.invalidOne", { cell })
      : t("roleSettings.notices.invalidMany", {
          cell,
          total: String(errors.length),
          more: String(errors.length - 1),
        });
  return { variant: "error", message };
}

/** The cells a refused invalid save names that the matrix can outline. */
function invalidIds(errors: readonly ErrorDetail[]): ReadonlySet<CellId> {
  return new Set(
    errors.flatMap((detail) => {
      const cell = detail.code === "unknown_key" ? null : namedCell(detail);
      return cell === null ? [] : [cellId(cell.role, cell.key)];
    }),
  );
}

/** Saves the draft and reacts to the answer. */
export function useMatrixSave(options: MatrixSaveOptions): MatrixSave {
  const { t: translate } = useTranslation("admin");
  const t: Translate = (key, values) => translate(key, { ...values });
  const client = useQueryClient();
  const { notify, matrix, draft } = options;
  const unsent = useUnsentContent(draft.isDirty);
  const mutation = useUpdateRoleMatrix({ request: { onSent: unsent.onSent } });

  const failed = (error: unknown) => {
    const general: AdminNotice = {
      variant: "error",
      message: t("roleSettings.notices.saveFailed"),
    };
    const traceId = traceIdOf(error);
    if (isAccessLoss(error)) {
      draft.leave();
      options.onAccessLost();
      return;
    }
    const code = isApiError(error) ? error.code : null;
    const message = isApiError(error) ? error.message : "";
    if (code === "ADMIN_ROLE_MATRIX_CONFLICT") {
      notify({ variant: "error", message });
      draft.markConflict();
    } else if (code === STORED_INVALID) {
      draft.leave();
      options.onStoredInvalid(message);
      notify({ variant: "error", message });
    } else if (code === "ADMIN_ROLE_MATRIX_INVALID" && isApiError(error)) {
      const errors = error.fieldErrors ?? [];
      draft.markInvalid(invalidIds(errors));
      notify(invalidNotice(errors, t) ?? general);
    } else {
      notify(traceId === null ? general : { ...general, traceId });
    }
  };

  const save = () => {
    if (
      matrix === null ||
      draft.baseVersion === null ||
      draft.values === null ||
      mutation.isPending
    ) {
      return;
    }
    const values = draft.values;
    const cells = matrix.cells.map(({ roleKey, permissionKey, allowed }) => ({
      roleKey,
      permissionKey,
      allowed: values.get(cellId(roleKey, permissionKey)) ?? allowed,
    }));
    draft.markInvalid(new Set());
    mutation.mutate(
      { data: { version: draft.baseVersion, cells } },
      {
        onSuccess: ({ data }) => {
          draft.leave();
          if (!data.changed) return;
          client.setQueryData<RoleMatrixDataResponse>(getGetRoleMatrixQueryKey(), (old) =>
            old === undefined ? old : { ...old, data: data.matrix },
          );
          void client.invalidateQueries({ queryKey: getGetRoleMatrixQueryKey() });
          void client.invalidateQueries({
            predicate: ({ queryKey }) => isRoleMatrixChangesRead(queryKey),
          });
          notify({ variant: "success", message: t("roleSettings.notices.saved") });
        },
        onError: failed,
        onSettled: unsent.onSettled,
      },
    );
  };

  return { save, saving: mutation.isPending };
}

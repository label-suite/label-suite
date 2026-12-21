/**
 * MSW fixtures for the role settings endpoints (role-settings api-contract.md).
 * Bodies are built with the generated types, so a renamed field fails type
 * checking. The default matrix is spec 06-02 §預設矩陣 cell by cell, in the
 * display order the backend sends (api-contract §共用約定「顯示順序」). The
 * error messages are the contract's own sentences. Nothing here is task data
 * or a test-set answer (Hard Rule 6): the matrix only names features.
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  ErrorDetail,
  ErrorResponse,
  PermissionKeyData,
  RoleMatrixCellData,
  RoleMatrixChangeData,
  RoleMatrixChangeDataPageResponse,
  RoleMatrixData,
  RoleMatrixDataResponse,
  RoleMatrixRoleData,
  RoleMatrixUpdateDataResponse,
} from "@/api/generated/label-suite.schemas";

import { TEST_API_BASE_URL } from "./envelope-fixtures";

/** GET (getRoleMatrix) and PUT (updateRoleMatrix). */
export const ROLE_MATRIX_URL = `${TEST_API_BASE_URL}/api/v1/role-matrix`;

/** GET of the change history (listRoleMatrixChanges). */
export const ROLE_MATRIX_CHANGES_URL = `${TEST_API_BASE_URL}/api/v1/role-matrix-changes`;

/** A trace id for successful answers. */
export const ROLE_MATRIX_TRACE_ID = "7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

const ENVELOPE = {
  success: true,
  code: "OK",
  message: "Success",
  timestamp: "2026-12-08T08:00:00.000Z",
  traceId: ROLE_MATRIX_TRACE_ID,
} as const;

/** The five role columns, in the order the backend sends them. */
export const MATRIX_ROLES: RoleMatrixRoleData[] = [
  { key: "user", layer: "system" },
  { key: "super_admin", layer: "system" },
  { key: "project_leader", layer: "task" },
  { key: "reviewer", layer: "task" },
  { key: "annotator", layer: "task" },
];

/** One row of spec 06-02 §預設矩陣: the key, where it is shown, and its initial values. */
interface SeedRow {
  key: string;
  section: PermissionKeyData["section"];
  layer: PermissionKeyData["layer"];
  enabled: boolean;
  /** Initial values in role-column order of the row's layer. */
  values: readonly boolean[];
  /**
   * Which cells are fixed, in the same role-column order as `values`. Both
   * layers have fixed cells: the platform cells of 06-02 §固定格不能改 第 1–2 條
   * and the task cells outside the PRD ceiling (第 6 條). Omitted means none.
   */
  fixed?: readonly boolean[];
}

const ON = true;
const OFF = false;
/** A fixed cell / an editable cell, for the `fixed` column. */
const LOCK = true;
const FREE = false;

/** The 24 keys in display order (six sections, registration order inside each). */
const SEED: readonly SeedRow[] = [
  {
    key: "account.profile.view",
    section: "account",
    layer: "system",
    enabled: true,
    values: [ON, ON],
  },
  {
    key: "account.profile.edit",
    section: "account",
    layer: "system",
    enabled: true,
    values: [ON, ON],
  },
  {
    key: "dashboard.view",
    section: "dashboard",
    layer: "system",
    enabled: true,
    values: [ON, ON],
    fixed: [LOCK, LOCK],
  },
  {
    key: "task.list.view",
    section: "task_management",
    layer: "system",
    enabled: true,
    values: [ON, ON],
  },
  {
    key: "task.create",
    section: "task_management",
    layer: "system",
    enabled: true,
    values: [ON, ON],
  },
  {
    key: "task.detail.view",
    section: "task_management",
    layer: "task",
    enabled: true,
    values: [ON, ON, OFF],
    fixed: [FREE, FREE, LOCK],
  },
  {
    key: "task.detail.edit",
    section: "task_management",
    layer: "task",
    enabled: true,
    values: [ON, OFF, OFF],
    fixed: [FREE, LOCK, LOCK],
  },
  {
    key: "task.members.manage",
    section: "task_management",
    layer: "task",
    enabled: true,
    values: [ON, OFF, OFF],
    fixed: [FREE, LOCK, LOCK],
  },
  {
    key: "task.lifecycle.manage",
    section: "task_management",
    layer: "task",
    enabled: false,
    values: [ON, OFF, OFF],
    fixed: [FREE, LOCK, LOCK],
  },
  {
    key: "task.delete",
    section: "task_management",
    layer: "task",
    enabled: false,
    values: [ON, OFF, OFF],
    fixed: [FREE, LOCK, LOCK],
  },
  {
    key: "annotation.annotate",
    section: "annotation",
    layer: "task",
    enabled: true,
    values: [OFF, OFF, ON],
    fixed: [LOCK, LOCK, FREE],
  },
  {
    key: "annotation.review",
    section: "annotation",
    layer: "task",
    enabled: true,
    values: [OFF, ON, OFF],
    fixed: [FREE, FREE, LOCK],
  },
  {
    key: "annotation.exception.resolve",
    section: "annotation",
    layer: "task",
    enabled: false,
    values: [ON, OFF, OFF],
    fixed: [FREE, LOCK, LOCK],
  },
  {
    key: "annotation.dispute.adjudicate",
    section: "annotation",
    layer: "task",
    enabled: false,
    values: [ON, OFF, OFF],
    fixed: [FREE, LOCK, LOCK],
  },
  {
    key: "dataset.stats.view",
    section: "dataset",
    layer: "task",
    enabled: true,
    // The reviewer's cell is outside the ceiling (06-02 Q28): fixed off.
    values: [ON, OFF, OFF],
    fixed: [FREE, LOCK, LOCK],
  },
  {
    key: "dataset.quality.view",
    section: "dataset",
    layer: "task",
    enabled: true,
    // The reviewer's cell is outside the ceiling (06-02 Q28): fixed off.
    values: [ON, OFF, OFF],
    fixed: [FREE, LOCK, LOCK],
  },
  {
    key: "dataset.export",
    section: "dataset",
    layer: "task",
    enabled: true,
    values: [ON, OFF, OFF],
    fixed: [FREE, LOCK, LOCK],
  },
  {
    key: "dataset.ingestion.view",
    section: "dataset",
    layer: "task",
    enabled: true,
    // The reviewer's cell is outside the ceiling (06-02 Q28): fixed off.
    values: [ON, OFF, OFF],
    fixed: [FREE, LOCK, LOCK],
  },
  {
    key: "dataset.ingestion.create",
    section: "dataset",
    layer: "task",
    enabled: true,
    values: [ON, OFF, OFF],
    fixed: [FREE, LOCK, LOCK],
  },
  {
    key: "admin.user_management.view",
    section: "admin",
    layer: "system",
    enabled: true,
    values: [OFF, ON],
    fixed: [LOCK, LOCK],
  },
  {
    key: "admin.user_management.manage",
    section: "admin",
    layer: "system",
    enabled: true,
    values: [OFF, ON],
    fixed: [LOCK, LOCK],
  },
  {
    key: "admin.role_settings.view",
    section: "admin",
    layer: "system",
    enabled: true,
    values: [OFF, ON],
    fixed: [LOCK, LOCK],
  },
  {
    key: "admin.role_settings.manage",
    section: "admin",
    layer: "system",
    enabled: true,
    values: [OFF, ON],
    fixed: [LOCK, LOCK],
  },
  {
    key: "admin.platform_overview.view",
    section: "admin",
    layer: "system",
    enabled: false,
    values: [OFF, ON],
    fixed: [LOCK, LOCK],
  },
];

/** A cell override: which cell and its new value. */
export interface CellValue {
  roleKey: RoleMatrixCellData["roleKey"];
  permissionKey: string;
  allowed: boolean;
}

/** The default matrix at `version`, with `changes` applied on top. */
export function defaultMatrix(version = 3, changes: readonly CellValue[] = []): RoleMatrixData {
  const keys: PermissionKeyData[] = SEED.map(({ key, section, layer, enabled }) => ({
    key,
    section,
    layer,
    enabled,
  }));
  const cells: RoleMatrixCellData[] = SEED.flatMap((row) => {
    const roles = MATRIX_ROLES.filter((role) => role.layer === row.layer);
    return roles.map((role, index) => {
      const change = changes.find(
        (item) => item.roleKey === role.key && item.permissionKey === row.key,
      );
      return {
        roleKey: role.key,
        permissionKey: row.key,
        allowed: change?.allowed ?? row.values[index] ?? false,
        fixed: row.fixed?.[index] ?? false,
      };
    });
  });
  return { version, roles: MATRIX_ROLES, keys, cells };
}

/** The getRoleMatrix body for `matrix`. */
export function roleMatrixBody(matrix: RoleMatrixData = defaultMatrix()): RoleMatrixDataResponse {
  return { ...ENVELOPE, data: matrix };
}

/** Answers getRoleMatrix with `matrix`. */
export function roleMatrixHandler(matrix: RoleMatrixData = defaultMatrix()): HttpHandler {
  return http.get(ROLE_MATRIX_URL, () => HttpResponse.json(roleMatrixBody(matrix)));
}

/** The updateRoleMatrix body: whether anything changed, and the matrix after the save. */
export function roleMatrixSavedBody(
  changed: boolean,
  matrix: RoleMatrixData,
): RoleMatrixUpdateDataResponse {
  return { ...ENVELOPE, data: { changed, matrix } };
}

/** The contract's sentences, by code and language (api-contract §共用約定「新錯誤碼的訊息」). */
export const ROLE_MATRIX_MESSAGES = {
  ADMIN_ROLE_MATRIX_CONFLICT: {
    "zh-TW": "版本衝突，請重新載入最新設定",
    en: "Version conflict. Reload latest settings",
  },
  ADMIN_ROLE_MATRIX_STORED_INVALID: {
    "zh-TW": "已儲存的權限設定有問題，整份無法顯示",
    en: "The saved permission settings are invalid and cannot be shown",
  },
  ADMIN_ROLE_MATRIX_INVALID: {
    "zh-TW": "部分權限設定不合法。",
    en: "Some permission settings are invalid.",
  },
  PERMISSION_DENIED: {
    "zh-TW": "你沒有執行這個操作的權限",
    en: "You do not have permission to perform this action.",
  },
  CSRF_FAILED: {
    "zh-TW": "無法確認這個請求，請重新整理頁面後再試",
    en: "This request could not be verified. Please reload the page and try again.",
  },
  AUTH_REQUIRED: { "zh-TW": "請先登入", en: "Please sign in first." },
  INTERNAL_ERROR: {
    "zh-TW": "系統發生錯誤，請稍後再試",
    en: "Something went wrong. Please try again later.",
  },
} as const;

/** A role-settings error code these fixtures can answer with. */
export type RoleMatrixErrorCode = keyof typeof ROLE_MATRIX_MESSAGES;

const STATUSES = {
  ADMIN_ROLE_MATRIX_CONFLICT: 409,
  ADMIN_ROLE_MATRIX_STORED_INVALID: 409,
  ADMIN_ROLE_MATRIX_INVALID: 400,
  PERMISSION_DENIED: 403,
  CSRF_FAILED: 403,
  AUTH_REQUIRED: 401,
  INTERNAL_ERROR: 500,
} as const satisfies Record<RoleMatrixErrorCode, number>;

/** Options of {@link roleMatrixError}. */
export interface RoleMatrixErrorOptions {
  /** The trace id the envelope carries. */
  traceId?: string;
  /** The per-cell details of a 400. */
  errors?: ErrorDetail[] | null;
  /** The language of the message. */
  language?: "zh-TW" | "en";
}

/** An error response for `code`, with the contract's status and message. */
export function roleMatrixError(
  code: RoleMatrixErrorCode,
  {
    traceId = "e1d2c3b4-a5f6-4e7d-8c9b-0a1b2c3d4e5f",
    errors = null,
    language = "zh-TW",
  }: RoleMatrixErrorOptions = {},
): Response {
  const body: ErrorResponse = {
    success: false,
    code,
    message: ROLE_MATRIX_MESSAGES[code][language],
    data: null,
    timestamp: "2026-12-08T08:00:00.000Z",
    traceId,
    errors,
  };
  return HttpResponse.json(body, { status: STATUSES[code] });
}

/** One 400 detail for the cell `role × key` with `code`. */
export function invalidCell(roleKey: string, permissionKey: string, code: string): ErrorDetail {
  return {
    location: "body",
    field: `cells.${roleKey}.${permissionKey}`,
    code,
    message: "This cell is missing.",
  };
}

/** One recorded save; the actor is a sample name unless given. */
export function matrixChange(overrides: Partial<RoleMatrixChangeData> = {}): RoleMatrixChangeData {
  return {
    id: "1",
    occurredAt: "2026-12-08T02:30:00Z",
    action: "permissionUpdated",
    actor: { name: "Admin Chen", deletedCode: null },
    versionBefore: 3,
    versionAfter: 4,
    cells: [
      { roleKey: "project_leader", permissionKey: "annotation.review", before: false, after: true },
    ],
    ...overrides,
  };
}

/** `count` saves, newest first, the oldest by a deleted account. */
export function matrixChanges(count: number): RoleMatrixChangeData[] {
  return Array.from({ length: count }, (_, index) => {
    const id = count - index;
    const minute = String(id % 60).padStart(2, "0");
    return matrixChange({
      id: String(id),
      occurredAt: `2026-12-${String(1 + Math.floor(id / 60)).padStart(2, "0")}T01:${minute}:00Z`,
      versionBefore: id,
      versionAfter: id + 1,
      actor:
        id === 1
          ? { name: null, deletedCode: "K7Q2ZP" }
          : { name: `Admin ${String(id)}`, deletedCode: null },
    });
  });
}

/** The listRoleMatrixChanges body for one page of `all`. */
export function matrixChangesPage(
  all: readonly RoleMatrixChangeData[],
  offset: number,
  limit: number,
): RoleMatrixChangeDataPageResponse {
  const items = all.slice(offset, offset + limit);
  const hasMore = offset + limit < all.length;
  return {
    ...ENVELOPE,
    data: {
      items,
      total: all.length,
      limit,
      offset,
      hasMore,
      nextOffset: hasMore ? offset + limit : null,
      totalPages: Math.ceil(all.length / limit),
    },
  };
}

/** Answers listRoleMatrixChanges from `all`, honouring `limit` and `offset`. */
export function matrixChangesHandler(all: readonly RoleMatrixChangeData[] = []): HttpHandler {
  return http.get(ROLE_MATRIX_CHANGES_URL, ({ request }) => {
    const params = new URL(request.url).searchParams;
    const limit = Number(params.get("limit") ?? "20");
    const offset = Number(params.get("offset") ?? "0");
    return HttpResponse.json(matrixChangesPage(all, offset, limit));
  });
}

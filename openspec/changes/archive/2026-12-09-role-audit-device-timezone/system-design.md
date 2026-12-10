# System Design

本次無後端變更。#996 只讓前端的角色操作紀錄抽屜改依裝置時區顯示；後端已經以 UTC 回傳完整時間點，換時區所需的資料齊全。

## 查證依據

| 項目       | 結果                                                                                                               | 依據                                                                                                               |
| :--------- | :----------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------- |
| 端點       | `GET /api/v1/admin/role-matrix-changes`，分頁 `limit` 1–100、預設 20，由新到舊                                     | `backend/app/modules/admin/router.py:81-96`                                                                        |
| 時間欄位   | `occurredAt`，Python 型別為 `Timestamp`                                                                            | `backend/app/modules/admin/schemas.py:135`                                                                         |
| 序列化     | 轉成 UTC，輸出 ISO 8601 含毫秒與 `Z`，例 `2026-11-20T08:15:30.123Z`；OpenAPI 型別為 `string`、`format: date-time`  | `backend/app/core/schemas.py:40-54`                                                                                |
| 儲存       | `audit_events.occurred_at` 用 `UtcDateTime`：只收帶時區的值並以 UTC 存，兩種資料庫讀回都是 UTC 的 aware datetime   | `backend/app/core/audit.py:205`、`backend/app/core/db.py:103-112`                                                  |
| 已匯出契約 | `RoleMatrixChangeData.occurredAt` 為 required 的 date-time 字串                                                    | `backend/openapi.json` 的 `RoleMatrixChangeData`                                                                   |
| 前端現況   | 以 `formatLocalDateTime(entry.occurredAt, TAIPEI)` 顯示，`TAIPEI` 寫死為 `Asia/Taipei`；移除第二個參數即依裝置時區 | `frontend/src/features/admin/role-settings/role-audit-log-entry-list.tsx:12`、`:45`；`frontend/src/lib/date.ts:64` |

結論：回應是 UTC 時間點，不需要新增欄位、時區參數或後端轉換；顯示時區是瀏覽者端的決定。

## 分層與類別

不適用：沒有新增或修改任何 Router、Service、Repository、Model 或 schema。

## 關鍵情境

不適用：後端流程沒有變動，既有的「操作紀錄列出三樣」讀取流程不變，只有前端顯示的格式化時區改變。

## 常駐文件異動

本次無常駐文件異動

## 資料模型異動

本次無資料模型異動

## 給使用者的介面說明

本次無共用元件異動

## 權限檢查點

不適用：端點的角色與權限檢查（系統管理員的檢視權限）不變，欄位遮蔽不變；回應不含測試集答案或辨識資訊。

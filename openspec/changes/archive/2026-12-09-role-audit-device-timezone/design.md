## Context

規格 06-02 Q38 把角色操作紀錄的時間由「固定台北時間」改為「依瀏覽者裝置時區」。`frontend/src/features/admin/role-settings/role-audit-log-entry-list.tsx` 仍以常數 `Asia/Taipei` 呼叫格式化，主規格 `role-settings` 也寫台北時間。`frontend/src/lib/date.ts` 的 `formatLocalDateTime(value, timeZone?)` 省略時區參數即依裝置時區，06-01 的異動紀錄已用它。API、資料表、畫面不變（`api-contract.md`：本次無 API 變更；`system-design.md` 無後端異動）。

## Goals / Non-Goals

**Goals:**

- 角色操作紀錄抽屜每筆時間依裝置時區顯示，格式維持 `YYYY-MM-DD HH:mm`、不標偏移。
- `06-02-S61` 能驗到「依裝置時區」。

**Non-Goals:**

- 不改後端、`backend/openapi.json`、migration、畫面、prototype、token。
- 不改 01-04 通知信的固定台北時間與 03-03 報表日期區間的台北時區（Q38 排除）。
- 不新增格式化函式或依賴。

## Decisions

### D1. 沿用 `formatLocalDateTime`，不傳時區

`role-audit-log-entry-list.tsx` 移除台北時區常數與其註解，改呼叫 `formatLocalDateTime(entry.occurredAt)`。

- 理由：`frontend-agent-rules` F10 要求日期顯示走 `lib/date.ts` 單一入口；`date-time-display` 已規定前端不得寫死顯示時區；06-01 已是同一做法，兩頁一致。
- 替代方案：在本檔自建以 `Intl.DateTimeFormat` 取裝置時區的函式。否決：重複單一入口，違反 F10。
- 來源：`system-design.md` 的前端段落；`clarification.md` §交給後續產出。

### D2. 以前端測試驗證，只留東京裝置一則

在 `frontend/src/features/admin/role-settings/role-audit-log-sheet.test.tsx` 把現行「裝置在東京仍顯示台北時間」改成東京裝置顯示東京當地時間（`2026-12-08T02:30:00Z` → `2026-12-08 11:30`），沿用既有 `[06-02-S61]` 標註與 06-01 `[06-01-S57]` 的模擬方式；不加 e2e 時間值斷言、不另留台北裝置案例。

- 理由：換時區純屬前端格式化，前端測試是驗得到的最低一層；東京（UTC+9）與台北（UTC+8）差 1 小時，能分開新舊做法；台北裝置在兩種做法下都通過，證明不了什麼。
- 來源：`clarification.md` D1、D2。

## Risks / Trade-offs

- 同一筆紀錄在不同時區的管理員眼中時間不同：這是 Q38 的決定，與 06-01 一致。
- 測試以模擬裝置時區的方式驗證，不是真的換瀏覽器時區：與 06-01 的做法相同，風險可接受。
- 模擬未還原會污染其他測試：沿用既有測試檔的還原機制，改測試時確認同檔其他案例不受影響。

## Migration Plan

純前端顯示變更，沒有資料或 schema 變動，無 migration。回滾為還原該 commit。已儲存的 `occurredAt` 本來就是 UTC，不需回填。

## Open Questions

無。

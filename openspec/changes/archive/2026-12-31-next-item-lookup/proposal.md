# Proposal

## Why

標記員送出一筆之後找下一筆，在 PostgreSQL 的統計還停在前一個執行時，1,000 筆會走過約一百萬列；自己有 4,000 個名額時量到 6.5 秒。數名額與審核員的摘要也有同一類的問題：資料庫猜錯表的大小，就替每一列重走一遍。

## What Changes

- **找下一筆**改寫成先就近、再看自己的整份，每一個名額只看一次；結果與順序不變
- **數名額**改成三邊各讀一次，資料庫把表當成空的也一樣快
- **三張大表較早重新統計**（只有 PostgreSQL），一個遷移，不動資料
- **兩個前端疑點**先寫會失敗的測試；重現了才改，沒有重現就照實寫

- **兩個讀取說得出是哪一個回合**：`getAnnotationWorkspace` 與 `getAnnotationWorkspaceItem` 的回應多 `cycleNo` 與 `roundNo`，晚到的送出結果才認得出是不是同一個回合

沒有 **BREAKING**：契約只多兩個欄位，畫面與資料表的欄位不變。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `annotation-workspace-access`：外框與題目多 `cycleNo` 與 `roundNo`
- `annotation-submission`：「送出後說得出下一筆」加 0.1 秒的上限，與統計不準時也一樣
- `annotation-saving`：新增「晚到的結果只動它送出時的那個回合」
- `task-lifecycle`：新增「數名額時每一筆只看一次」
- `database-migration`：新增三張大表的重新統計設定可升可降

## Impact

- **後端**：`backend/app/modules/task/repository/` 的 `next_item.py`（新）、`annotator_share.py`、`run_progress.py`，`service/annotation_writes.py`；`backend/app/core/` 不改
- **契約**：`backend/openapi.json` 與產生的前端型別，兩個回應各多兩個欄位
- **資料**：一個 revision，只有 PostgreSQL 的設定
- **前端**：重現時才改 `frontend/src/features/annotation/annotation-workspace/` 的 `submission/apply-result.ts`、`annotation-workspace-cache.ts`；共用層不改
- **量測**：`scripts/measure-annotation-reads.mjs`、`backend/tests/support/volume_cases.py`
- **角色與權限**：不變

### 依賴與合併

在 #1259 之前實作，它接在後面。和 #1258 沒有先後，見 `design.md` §和其他單的重疊。`feat/next-item-position` 的舊規劃由本份取代。

## 驗收範圍

沒有新的驗收列。既有的「送出後說得出下一筆」與它的 Scenario 不能改壞。

## 需求來源

- 規格 04-02 §提交之後往哪 第 1、2 條、Q33；規格 03-03 §試標完成條件、§未指派的標記作業 第 11 條；規格 03-02 §上傳資料集
- issue #1483 本文與從 #1229、#1479、#1350 移交的各段
- backend-agent-rules B5、B6、B7；testing-agent-rules T4；ADR-004

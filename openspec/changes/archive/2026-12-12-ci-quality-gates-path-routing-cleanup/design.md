# Design

## Context

依路徑略過條件 job 的做法與路徑表寫在 agent-hook-contract §H7，以 `scripts/ci-changed-paths.mjs` 為準。同一張 PR 的 `ci-backend-path-gate` 已改寫「前後端檢查依變更路徑決定是否執行」與 `backend-redis` 需求，這個 change 處理剩下與路由矛盾的地方。

## Goals / Non-Goals

**Goals:**

- e2e 與腳本測試兩條需求的執行條件與 `ci.yml`、`scripts/ci-changed-paths.mjs` 一致
- 「被條件跳過」的回歸測試 Scenario 對應 `scripts/tests/ci-workflow.test.mjs` 實際檢查的內容

**Non-Goals:**

- 不在規格裡重抄完整路徑表
- 不改 e2e 失敗保留報告、腳本測試不等待其他檢查的既有要求

## Decisions

- e2e 那條以改名加修改處理：原名「每張 PR 執行」與現況相反，而它唯一的 Scenario 仍成立，可以保留
- 腳本測試那條名稱沒有說「每張 PR」，只修改內容；三個 Scenario 全部保留，只改寫與現況矛盾的那一個

## Risks / Trade-offs

- 路徑類別寫在規格、完整清單在腳本，兩者日後可能漂移；以 `scripts/tests/ci-changed-paths.test.mjs` 與審查補足

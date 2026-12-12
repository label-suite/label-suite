# Design

## Context

依路徑略過條件 job 的做法與路徑表寫在 agent-hook-contract §H7，以 `scripts/ci-changed-paths.mjs` 為準；後端測試沒跑時 `coverage` 的比對方式寫在 testing-agent-rules T10。這個 change 只讓主規格的兩條需求與它們一致，CI 本身的改動已在同一張 PR 完成。

## Goals / Non-Goals

**Goals:**

- 主規格描述的 job 條件與 `ci.yml` 一致，可以直接對照 `scripts/tests/ci-workflow.test.mjs` 與 `scripts/tests/ci-changed-paths.test.mjs`

**Non-Goals:**

- 不在規格裡重抄完整路徑表；路徑表以 `scripts/ci-changed-paths.mjs` 為準
- 不改覆蓋率基準、關鍵路徑門檻或 PostgreSQL 不得 skipped 的規則

## Decisions

- 第一條需求以移除加新增取代，不用改名：原名「每張 PR 都執行」與現況相反，兩個舊 Scenario 也不再成立，而 MODIFIED 不能丟掉既有 Scenario
- `backend` 群組只寫必要的成員類別（`backend/`、後端測試讀的前端語系檔、三支 gate 腳本），其餘交給腳本與 §H7 的路徑摘要
- `coverage` 的略過模式寫進需求與 Scenario，因為它決定覆蓋率 gate 在哪些 PR 會比對後端

## Risks / Trade-offs

- 後端測試日後若讀到 `backend/` 以外的新檔案而沒加進 `backend` 群組，只改那個檔案的 PR 會漏跑後端測試；以路徑測試與審查補足

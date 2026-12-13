# Proposal

## Why

`ci-quality-gates` 主規格仍寫「前後端檢查每張 PR 都執行、不得依路徑跳過」，並以 `changes` 的 `code` 輸出描述後端 job 的條件；實際的 CI 早已依 `changes` job 的路徑表略過條件 job，現在又把後端 job 改讀只含後端測試輸入的 `backend` 群組，讓只改前端的 PR 不跑後端測試。主規格不得與 CI 矛盾，所以這個 change 把兩條需求改成現行做法。

## What Changes

- 移除「前後端檢查每張 PR 都執行」（**BREAKING**：它的兩個 Scenario 已不成立），新增「前後端檢查依變更路徑決定是否執行」：每次都跑的 job 與依 `changes` 路徑表略過的條件 job 分開寫；`changes` 失敗、base 算不出差異或改到全域觸發路徑時，條件 job 全部執行
- 「backend-redis 與兩個既有後端 job 同條件執行並併入覆蓋率」：三個後端 job 的條件改為 `changes` 的 `backend` 輸出；`coverage` 在三個後端 job 都成功，或因 `backend` 為 `false` 而三個都略過時執行，後者只比前端、後端沿用基準值
- 不新增 capability，也不改其他需求；覆蓋率基準只能持平或上升、PostgreSQL 輪不得有 skipped 的需求不變

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `ci-quality-gates`：上述兩條需求依現行路徑路由改寫

## Impact

- 規格：`openspec/specs/ci-quality-gates/spec.md`
- 已在同一張 PR 落地的實作：`.github/workflows/ci.yml`、`scripts/ci-changed-paths.mjs`、`scripts/check-coverage.mjs`、`scripts/check-critical-coverage.mjs` 與其測試
- 依據：ADR-003 D1；agent-hook-contract §H7；testing-agent-rules T10；Issue #823（依路徑略過）與 #1039 第 2 項（只改前端不跑後端）

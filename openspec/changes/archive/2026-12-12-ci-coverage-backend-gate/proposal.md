# Proposal

## Why

`coverage` 的 job 層級條件原本只在後端 job 的結果合法時才啟動，結果不合法時 `coverage` 被略過，而被略過的 job 在必要檢查裡算通過，第一步的把關永遠碰不到不合法的組合。另外根目錄的 `.gitignore` 會被 `ruff check` 讀到，卻不會觸發後端 job。主規格要跟著改成現行的做法。

## What Changes

- `backend-redis` 那條需求：`coverage` 的 job 層級條件不得依後端 job 的結果過濾，後端 job 失敗、取消或只略過一部分時 `coverage` 失敗，不再是「不執行」
- 同一條需求：`backend` 群組涵蓋後端測試與其工具讀到的檔案，包括根目錄的 Python 工具設定檔；`.gitignore` 列為全域觸發，由 `scripts/ci-changed-paths.mjs` 與 agent-hook-contract §H7 的路徑摘要描述

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `ci-quality-gates`：`backend-redis` 與兩個既有後端 job 同條件執行並併入覆蓋率

## Impact

- 規格：`openspec/specs/ci-quality-gates/spec.md`
- 對照的實作：`.github/workflows/ci.yml` 的 `coverage` job，`scripts/ci-changed-paths.mjs`，`scripts/tests/ci-workflow.test.mjs`、`scripts/tests/ci-changed-paths.test.mjs`
- 依據：testing-agent-rules T10；agent-hook-contract §H7；ADR-003 D1；Issue #1039 第 2 項

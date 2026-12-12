# Proposal

## Why

`ci-quality-gates` 還有兩條需求寫成「每張 PR 都執行」：e2e 與 CI 輔助腳本的測試。實際上兩者都依 `changes` job 的路徑表決定是否執行；另有一個 Scenario 要求後端 SQLite 那一輪不得被條件跳過，與現行的路徑路由相反。主規格不得與 CI 矛盾，所以把它們改成現行做法。

## What Changes

- 「e2e 每張 PR 執行」改名為「e2e 在相關路徑變更時執行」，寫出 `changes` 的 `e2e` 輸出涵蓋的路徑類別
- 「CI 輔助腳本的測試獨立執行」改寫執行條件為 `changes` 的 `scripts` 輸出；不等待其他檢查、任一測試失敗即失敗的部分不變
- Scenario「CI 設定的回歸測試抓到被跳過的檢查」改為守住每次都跑的 job 不得帶 job 層級條件，不再宣稱後端 SQLite 那一輪不得被跳過

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `ci-quality-gates`：上述兩條需求與一個 Scenario 依現行路徑路由改寫

## Impact

- 規格：`openspec/specs/ci-quality-gates/spec.md`
- 對照的實作：`.github/workflows/ci.yml` 的 `e2e`、`scripts-tests`、`scripts-tests-windows` job，`scripts/ci-changed-paths.mjs` 的 `e2e` 與 `scripts` 路徑，`scripts/tests/ci-workflow.test.mjs` 的 C1 測試
- 依據：agent-hook-contract §H7；testing-agent-rules T9、T11；ADR-003 D1；Issue #823；Issue #1039 第 2 項

# Proposal

## Why

`coverage` 的 job 層級條件是 `!cancelled()`：整個 workflow 被取消時它不啟動，第一步也就碰不到後端 job 的結果。主規格把「取消」與失敗、只略過一部分並列為第一步會擋下的組合，混淆了兩種情況。

## What Changes

- `backend-redis` 那條需求寫明：`coverage` 只在 workflow 被取消時不啟動，這時必要的後端檢查回報 cancelled，合併照樣被擋下
- 新增兩個 Scenario，分開「workflow 被取消」與「workflow 繼續而單一後端 job 以 cancelled 結束」

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `ci-quality-gates`：`backend-redis` 與兩個既有後端 job 同條件執行並併入覆蓋率

## Impact

- 規格：`openspec/specs/ci-quality-gates/spec.md`
- 對照的實作：`.github/workflows/ci.yml` 的 `coverage` job，`scripts/tests/ci-workflow.test.mjs`
- 依據：testing-agent-rules T10；ADR-003 D1；Issue #1039 第 2 項

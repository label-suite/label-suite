# Proposal

## Why

同一份後端內容常在全綠的 CI 重複測過（#1039 統計 2026-12-06～12-11 有 66% 的程式類 CI 屬此類），每次仍要再跑兩輪約 21 分鐘的後端測試。CI 改為以後端測試輸入的雜湊存通過紀錄，同樣輸入已通過時不重跑；`ci-quality-gates` 主規格要寫下這個行為，以及它不放寬的三條規則。

## What Changes

- 新增需求「後端測試的輸入已通過時不重跑」：三個後端 job 以輸入雜湊查 `actions/cache` 的通過紀錄，命中時略過檢查步驟、上傳紀錄裡的覆蓋率檔並以成功結束；紀錄只在該 job 的檢查全部通過後寫入；fork 的 PR 不讀不寫紀錄
- 不改其他需求：必過檢查、PostgreSQL 輪不得有 skipped、覆蓋率基準的規則都不變

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `ci-quality-gates`：新增上述一條需求

## Impact

- 規格：`openspec/specs/ci-quality-gates/spec.md`
- 已在同一張 PR 落地的實作：`.github/workflows/ci.yml`、`scripts/ci-backend-inputs.mjs`、`scripts/ci-changed-paths.mjs` 與其測試
- 依據：ADR-003 D1；agent-hook-contract §H7；testing-agent-rules T10；Issue #1039 第 3 項

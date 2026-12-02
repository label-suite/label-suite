# Tasks

## 1. 定義交付更新權限與呈現

- [x] 1.1 [D1、D3] 修改 `AGENTS.md` 的 SDD 交付責任與權限，更新 `docs/development/workflow/spec-migration.mdx` 的程式 PR 範圍。逐項核對受驗收影響的索引、首次啟用欄位、以驗收回查的跨模組範圍，以及沒有授權修改的業務內容。 [@technical-writer]
- [x] 1.2 [D1] 同步 `.claude/skills/spec-writing/SKILL.md`、`.agents/skills/spec-writing/SKILL.md` 和各自的 `templates/module-index.mdx`。更新 `docs/development/workflow/spec-authoring.md` 的文件維護分工，檢查兩套範本欄名、狀態語意、歷史資料預設及各角色責任一致。 [@technical-writer]

## 2. 串接驗收、歸檔與合併前檢查

- [x] 2.1 [D2] 更新 `.claude/agents/acceptance-verifier.md` 步驟 1 與 `openspec/config.yaml` 的驗收指示。擬定 Scenario 清單前，查本次接手 issue 的移交區塊（含舊格式）、指向本單的 ledger 例外，並回查來源 issue 或歸檔驗收。以 01-04-S89、01-05-S42 及只有舊格式 issue 紀錄的 01-03 邀請驗收演練來源定位、列入清單及證據回報，並核對無受影響規格頁時的紀錄方式。 [@technical-writer]
- [x] 2.2 [D2、D3] 更新 `.claude/agents/ops.md` 與 `openspec/config.yaml` 的歸檔指示，讓 `ops` 核對驗收覆蓋表與移交紀錄後，在同一產品 PR 更新已驗收範圍及待接手項目。以同一 PR 二次套用、兩張 PR 更新同一頁，以及 #728 接手完成後 #781 仍待辦的情境驗證去重及保留。 [@technical-writer]
- [x] 2.3 [D3] 更新 `.claude/commands/sdd.md`、`.claude/skills/issue-dispatch/SKILL.md`、`docs/development/workflow/spec-authoring.md` 與 `docs/development/workflow/openspec-fullstack-sdd.mdx` 的流程與合併檢查。沿兩個入口核對是否都在最後驗收後交給 `ops`，並確認漏更新、誤標整頁完成或修改業務條文的 diff 會先被退回，不影響現有看板及 CI 的合併條件。 [@technical-writer]
- [x] 2.4 [D2] 同步 `docs/development/rules/testing-agent-rules.mdx` T3 與既有驗收清理責任。核對同一 ledger 項目兼有移交與歸屬時，補齊驗收只移除移交欄位 `status`、`issue`，保留仍符合 T3 多處測試歸屬判準的 `owner` 與其說明。整筆已無例外時才移除。 [@technical-writer]

## 3. 整合驗證

- [x] 3.1 依 `design.md` 的 E1 五列，在暫存樣本核對同頁拆單、跨模組接手、歷史驗收與標籤差異，記錄證據來源、預期與實際結果。流程設定 PR 的正式 diff 排除 `docs/specs/`。 [@technical-writer]
- [x] 3.2 驗證 `openspec validate sync-spec-delivery-progress --strict`、`pnpm check:specs`、`pnpm exec notecraftapp build docs --rebuild` 與 `git diff --check`，記錄實際結果供獨立審查。 [@technical-writer]

## Workflow follow-up

- 流程設定 PR 以 `Refs #906` 關聯，審查、檢查與歸檔記錄照現行流程。E1 補登仍待辦時未達 `issue-dispatch` 的自動合併條件，首張 PR 須經維護者同意中間交付才可合併。
- 流程設定合併後，在獨立文件 PR 補登 `docs/specs/01-account/index.mdx` 的 01-01 至 01-05。以最新合併與驗收證據更新，完成規格檢查、文件站建置及實際頁面的兩欄核對。由最後一張 PR 以 `Closes #906` 關單。

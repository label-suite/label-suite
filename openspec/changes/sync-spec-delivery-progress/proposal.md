# Proposal

## Why

NoteCraft 的模組索引只記錄規格是否定案，讀者要分別查 GitHub、OpenSpec 歸檔的驗收報告與 Scenario 移交紀錄才能知道功能交付到哪裡。E1 帳號的頁面與拆分工作已陸續合併，頭像與跨模組情境仍待接手，顯示進度需要逐頁對回實際交付範圍。

## What Changes

- 在模組索引提供「規格狀態」與「實作進度」，並以合併的 PR、待接手的 issue 及驗收證據呈現進度。
- 在既有驗收與歸檔流程中記錄受影響規格頁，由 `ops` 更新同一產品 PR 的索引交付資訊，由主 session 在合併前核對。接手工作應回寫原規格頁。
- 同步 Claude、Codex 的 `spec-writing` 及模組索引範本，補登 E1 帳號五列，驗證拆單、跨模組移交與接手完成後的行為。
- 保留業務需求、PRD 與 prototype 的現行授權關卡。

## Capabilities

### New Capabilities

- `spec-delivery-progress`：規格頁的交付進度呈現、驗收證據交接、歸檔回寫與合併前核對。

### Modified Capabilities

無。

## Impact

- 流程設定涉及 `AGENTS.md`、`openspec/config.yaml`、驗收與歸檔角色、`/sdd`、`issue-dispatch`、`spec-writing` 及常駐流程文件。
- E1 補登涉及 `docs/specs/01-account/index.mdx` 的「規格一覽」。
- 需求依據：#906「驗收條件」、`AGENTS.md` 的 SDD Workflow 與 Project Board and Dispatch、`docs/development/workflow/spec-authoring.md` 的文件維護分工、`docs/development/workflow/spec-migration.mdx` 的 PR 變更範圍。
- E1 驗證依據：#712 的子單、規格 01-01 至 01-05 的「驗收標準」、相關合併 PR 及歸檔驗收。此 change 不改業務情境或機器契約。

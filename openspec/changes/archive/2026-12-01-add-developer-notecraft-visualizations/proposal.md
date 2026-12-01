# Proposal

## Why

開發者需要跨頁才能對照本機啟動選項、開發流程、程式入口與資料邊界。在六篇入口文件加入互動走查，讓讀者能選擇具體情境、查看該情境的下一步，並回到原章節查證細節。

## What Changes

- 「本機開發」提供三種啟動方式的比較。「OpenSpec：導入 fullstack-sdd 流程」提供從 Issue 到合併的逐步走查。
- 「前端路由與骨架」提供已落地路由到 API 的追蹤。「API 契約日常流程」提供三種 API 變更的檔案與 CI 影響走查。
- 「技術架構」提供任務設定與標記、分析的對照。「授權與答案隔離規範」提供以人工合成情境呈現的授權與資料邊界走查。
- 在本機 `/notes` 逐張驗證載入與互動，記錄六張圖各自的結果。

## Capabilities

### New Capabilities

- `developer-note-guides` — 開發者可在現有文件內切換情境、走查流程與對照結果。

### Modified Capabilities

無。

## Impact

範圍為六份技術文件和 `.notecraft/components/` 對應的圖解。產品行為、業務規格、API 契約、資料模型與套件相依維持現況。

## Sources

- Issue #869 的七項工作項目。
- [本機開發 §選一種跑法](../../../../docs/development/workflow/local-development.mdx#選一種跑法)與該頁各模式說明。[OpenSpec §流程](../../../../docs/development/workflow/openspec-fullstack-sdd.mdx#流程)與 `AGENTS.md` 的 Project Board and Dispatch、SDD Workflow。
- [前端路由與骨架 §前端骨架](../../../../docs/diagrams/architecture/frontend-routes.mdx#前端骨架)與[後端模組與基礎建設](../../../../docs/diagrams/architecture/backend-modules.mdx)。[API 契約日常流程](../../../../docs/development/workflow/api-contract-workflow.mdx)及 API 規則 A4、A5。
- [技術架構 §任務設定](../../../../docs/development/architecture.mdx#任務設定input_type-加-outputs)及 ADR-006 D1、D2。[授權與答案隔離規範](../../../../docs/development/rules/security-agent-rules.mdx) S3–S6、規格 07-03 §看懂被擋下的是什麼狀況、ADR-006 D4。

# Design

## Context

NoteCraft 已在技術架構與後端模組頁用 `@ai-visualize`、`GeneratedFrame` 與 `client:visible` 嵌入互動圖。此次沿用該機制，來源與讀者可見行為由 [proposal.md](proposal.md) 和 [spec.md](specs/developer-note-guides/spec.md) 定義。

## Goals / Non-Goals

**Goals**

- 使互動選擇和結果在一般文件欄寬下可閱讀，並可用鍵盤操作。
- 讓每張圖留在它對應的章節，詳細規則由既有正文、ADR 和現況文件提供。

**Non-Goals**

- 變更產品流程、API、資料結構、原型或現有圖解。

## Decisions

1. 每個章節一個自包含的 React 元件，沿用 NoteCraft 的具名圖框與 Label Suite token。既有圖框可提供一致的標題、來源和說明。逐步順序用節點呈現，多方案差異用切換呈現，讀者可直接選擇要查的節點或情境。選用本機狀態與固定教學資料，頁面可直接在開發文件站操作。
2. 依六份來源分配圖解，如下表。「前端路由與骨架」引用既有後端請求管線，保留維護入口。涉及安全和任務設定的說明標明基線或合成示例；對路由圖的已落地路徑、hook、端點與測試由程式碼核對。
3. 驗收採現有 `pnpm docs:serve` watcher 和實際瀏覽器。以狀態或內容改變確認 React 互動已啟用，再核對各頁的來源連結。六張圖的結果用驗收紀錄列出。

| 圖解識別                            | 嵌入章節                        |
| ----------------------------------- | ------------------------------- |
| `local-development-paths`           | 本機開發 §選一種跑法            |
| `sdd-issue-to-merge`                | OpenSpec 流程 §流程             |
| `frontend-route-to-api`             | 前端路由與骨架 §前端骨架        |
| `task-config-to-annotation`         | 技術架構 §任務設定              |
| `api-contract-change-impact`        | API 契約日常流程 §改了 API 之後 |
| `authorization-and-answer-boundary` | 授權與答案隔離規範 S3           |

## Risks / Trade-offs

- 檔案位置和流程可能隨實作變動 → 圖解只示範少量案例，連回各自的現況說明與規則。
- 測試範例可能被打包成公開內容 → 任務與授權情境使用自造、無答案的固定資料，受控答案表只用邊界標籤表示。
- 客戶端載入或版面溢出可能影響閱讀 → 預設選項先渲染，控制項可換行、支援鍵盤焦點，並在實際頁面核對切換結果。

## Migration Plan

六份 MDX 與六個元件隨文件站一同部署。回滾時成對還原各圖的元件與 MDX 標記、匯入、圖框，無資料遷移。

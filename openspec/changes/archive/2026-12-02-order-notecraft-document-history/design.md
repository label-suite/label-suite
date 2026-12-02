# Design

## Context

以 `4bb35f0d`（#896 合併後）為重排基準。比對盤點版本 `c5c84c69`，兩者的 `docs/` 無差異。一般文件的日期為第一欄，三份規格的日期在第二欄。技術架構頁的重排前瀏覽器證據含 51 筆決策、10 個日期與 137 個連結。

## Goals / Non-Goals

- 存量整理以 #897 的 28 個既有紀錄表為界。#896 管理撰寫規則，#898 管理設計系統的版本紀錄。
- 驗證表內順序、原列等值與頁面結構。產品規則、情境表、頁首標示與互動圖逐字比對。

## Decisions

### D1. 在各原表內穩定排序

從現有表頭找「日期」或 `Date` 欄，使用每筆 `YYYY-MM-DD` 由新到舊排序。同日以基準版本中的原位置排序。整列移動，含原文字、連結、轉義、標記與空白。保留原表頭、分隔列、節名及章節位置，表外內容以逐字比對驗證。

本次 25 個一般文件的範圍如下。

- `docs/development/adr/` 下的 `001-agent-engineering.mdx`、`002-development-workflow.mdx`、`003-backend-architecture.mdx`、`004-auth-and-security.mdx`、`005-frontend-architecture.mdx`、`006-task-config-and-answer-isolation.mdx`、`007-testing-strategy.mdx`、`008-deployment-and-operations.mdx`
- `docs/development/architecture.mdx`
- `docs/development/rules/` 下的 `agent-hook-contract.mdx`、`agent-rules.mdx`、`api-agent-rules.mdx`、`backend-agent-rules.mdx`、`frontend-agent-rules.mdx`、`security-agent-rules.mdx`、`testing-agent-rules.mdx`
- `docs/development/workflow/` 下的 `dependency-policy.mdx`、`openspec-fullstack-sdd.mdx`、`spec-migration.mdx`
- `docs/diagrams/architecture/` 下的 `backend-modules.mdx`、`data-table-dictionary.mdx`、`endpoint-authorization.mdx`、`error-codes.mdx`、`frontend-routes.mdx`
- `docs/product/roadmap.mdx`

### D2. 按規格頁原有欄位登記整理

依 #896 決策與 `spec-writing` 編寫指南，三頁各在變更紀錄頂部登記一列連到 [#897](https://github.com/label-suite/label-suite/issues/897)，列日期用實作日，頁首 `updatedAt` 同步為該日期。記載原有列序不一致、改為依日期降序且同日保序，以及「無新決議，規則一條未改」。

| 規格路徑                                               | 欄位順序                                      |
| :----------------------------------------------------- | :-------------------------------------------- |
| `docs/specs/04-annotation/02-annotation-workspace.mdx` | 版本、日期、變更                              |
| `docs/specs/06-admin/02-role-settings.mdx`             | Issue、日期、變更章節、原本、修改後、對應決議 |
| `docs/specs/07-shared/01-sidebar.mdx`                  | Issue、日期、變更章節、原本、修改後、對應決議 |

原列比對涵蓋 564 筆既有列，新增的三列另驗證欄位、連結與日期。逐字對照規則、卡控、邊界情況、Scenario、決議、舊編號與現有變更標示。三份規格的表外差異僅限 `updatedAt`。

### D3. 核對來源與瀏覽器內容

現行的八筆明確檔案行號引用都在原紀錄表之前。章節錨點與日期／Issue 引用沿用原文字。`openspec/changes/archive/2026-11-30-scenario-ids-rollout/acceptance.md` 第 139 行是原驗收當時的行號快照，驗收紀錄引用其原基準。規格檢查器以原列內容的多重集合辨認新增紀錄，排序變更保留原有識別。

在 #897 的工作樹建置並用獨立連接埠提供唯讀預覽。瀏覽器打開 `/notes/development/architecture#決策紀錄`，核對可見紀錄表與 51 筆原列的完整文字、137 個 `href`、10 個日期及同日相對順序。首筆應為 2026-12-02，末筆為 2026-10-29。使用變更前擷取的 DOM 資料做穩定排序後逐列比較。

## Risks / Trade-offs

- 決策內容也可能有日期，取表頭定位的日期欄，逐表比對既有列多重集合與原有同日序列。
- 預覽服務可能讀到舊建置，從 #897 工作樹明確重建一次，服務沿用該建置，以獨立連接埠隔離原有預覽。

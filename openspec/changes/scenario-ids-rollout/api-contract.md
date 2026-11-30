# API Contract

本次無 API 變更。

理由：`scenario-ids-rollout` 只改 19 頁規格 §驗收標準 表的格式（加 ID 欄）、根目錄的 `scenario-ledger.json`、三層測試的標題、`describe` 與 docstring（不改斷言），以及視待決問題而定的 `scripts/` 檢查器與它們的回歸測試，見 `system-design.md` §元件清單。沒有新增、修改或移除任何 `/api/v1` 端點、operationId、request 或 response 欄位、envelope、錯誤碼、角色權限或欄位遮蔽；`backend/openapi.json` 與前端的產生型別都不變，不需要重新產生。因此沒有端點總覽，`error-codes.mdx` 與 `endpoint-authorization.mdx` 也沒有異動（本次無常駐文件異動）。

檢查器查詢接手 issue 狀態用的是 GitHub 的 REST API（經 `gh api`），那是 CI 工具對外部服務的讀取，不是本專案提供的 API，不屬於這份契約；權限沿用試跑的設計（只有 `scenario-coverage` job 有 `issues: read`），本次不變。

測試集答案隔離：不適用，沒有任何標記員可到達的端點或回應被改動。

## 附錄：命令列介面（CLI，不是 HTTP）

本節不是 HTTP 契約，沒有 operationId、tag、envelope 或 HTTP 狀態碼；記下來是因為 `--json` 的形狀與結束碼是日後「是否擋 CI」要讀的機器介面（system-analysis 待決問題 2）。現行行為以 `openspec/specs/scenario-coverage/spec.md` 為準；標「條件」的異動只在 clarification 選了對應選項時成立，選項本身由維護者決定，做法見 `system-design.md` 對應段落。

### `node scripts/check-specs.mjs [docs-dir] [--base <git-ref>]`

| 項目                                  | 現行                                                                                                                                          | 本次                                                                                                                                                                                            |
| :------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 參數                                  | `docs-dir` 預設 `docs`；`--base` 給 git ref；單獨的 `--` 跳過                                                                                 | 不變                                                                                                                                                                                            |
| 結束碼                                | 0 通過；1 有 ERROR（含 A0–A3）；2 用法錯或 `--base` 不是 commit                                                                               | 不變                                                                                                                                                                                            |
| 輸出                                  | ERROR 逐行寫 stderr：`ERROR <file>:<line>: <message>`；沒給 `--base` 且有 ID 欄頁時 stdout 多一行 `append-only rules not checked (no --base)` | 不變                                                                                                                                                                                            |
| 新的 ERROR（條件：待決問題 7 選 (b)） | —                                                                                                                                             | A4：`Scenario <ID> was renamed from "<舊名>" to "<新名>"; record <ID> in a new row of ## 變更紀錄`，結束碼 1                                                                                    |
| 新的 ERROR（條件：待決問題 7 選 (c)） | —                                                                                                                                             | A5：`ID <ID> is recorded as removed in ## 變更紀錄 but is still in the table; issue a new number instead`，結束碼 1；連同 `system-design.md` T2 決定時，A2 改為要求以固定寫法記錄刪除，訊息不變 |

A4、A5 只在給了 `--base`、且該頁在 base 與現在都有 ID 欄時執行，本機不帶 `--base` 時不執行（照舊印未檢查的那一行）。

### `node scripts/check-scenario-coverage.mjs`

| 項目           | 現行                                                                                                                     | 本次                                                                                                                                                                                                                                                                     |
| :------------- | :----------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 參數           | `--root <dir>`、`--ledger <file>`、`--issues <file>` 與 `--offline`（互斥）、`--json`、`--check-input`；單獨的 `--` 跳過 | 條件（待決問題 3 選 (d)）：加 `--expand`（`UNMATCHED` 逐條印，即現行文字輸出）、`--page <NN-NN[,NN-NN…]>`、`--kind <KIND[,KIND…]>`                                                                                                                                       |
| 結束碼         | 0 報告印出（不論有無發現）或 `--check-input` 通過；2 用法錯或輸入讀不懂；1 不使用                                        | 不變（2026-11-30 裁定維持只回報）。條件（3(d)）：未知的 `--kind`、格式不合的 `--page`、缺值都屬用法錯，以 2 結束。條件（3(b)）：ledger 的頁面或範圍紀錄違反結構規則屬輸入壞掉，以 2 結束                                                                                 |
| 文字輸出       | 橫幅、每頁一行摘要、每個發現一行、`N finding(s)`                                                                         | 條件（3(d)）：沒有 `--expand` 時 `UNMATCHED` 依頁收合成 `UNMATCHED <頁>  <n> of <total>  S01–S20, S25`；有篩選時最後一行為 `N finding(s) shown of M`，總數一定印出。條件（3(c)）：摘要列多一欄 `unstarted <n>`                                                           |
| `--json`       | `{ pages: PageSummary[], findings: Finding[] }`，見下表                                                                  | 條件（3(d)）：不收合；`--page`／`--kind` 篩選是否套用見 `system-design.md` T5（建議套用）。條件（3(b)）：`Finding.id` 可為頁碼或範圍（例 `03-02-S01..03-02-S120`）。條件（3(c)）：`PageSummary` 多 `unstarted`，`status` 多 `unstarted` 一值，`kind` 多 `PAGE_UNSTARTED` |
| ledger（輸入） | `{ $comment, entries: [{ id, owner?, status?, issue?, note }] }`                                                         | 資料增加（`owner`、依待決問題 4、6 的 `moved`／`partial`），結構不變。條件（3(b)）：`entries` 可含 `{ page, from?, to?, status, issue, note }`，`page` 與 `id` 互斥                                                                                                      |

現行 `--json` 的形狀（本次除上表條件外不變）：

| 物件             | 欄位                                                                                              | 型別                                                                                                |
| :--------------- | :------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------- |
| `PageSummary`    | `page`、`file`、`total`、`covered`、`partial`、`exempt`、`unmatched`、`undetermined`、`scenarios` | string、string、number × 6、`ScenarioStatus[]`                                                      |
| `ScenarioStatus` | `id`、`name`、`status`、`locations`                                                               | string、string、`covered`／`partial`／`exempt`／`unmatched`／`undetermined`、string[]（位置群組名） |
| `Finding`        | `kind`、`id`、`file`、`line`、`issue`、`detail`                                                   | string（試跑的 11 種）、string \| null、string \| null、number \| null、number \| null、string      |

相容性：上表的條件異動都是新增欄位、新增列舉值或新增參數，沒有移除或改名既有欄位；目前沒有任何程式讀 `--json`（`ci.yml` 的報告步驟讀的是文字輸出），所以不構成 BREAKING。選 3(c) 時摘要列的字面值改變，`specs/scenario-coverage`「01-01 試跑的摘要與基準一致」的 THEN 要跟著改，這是 openspec 的契約異動，由 planner 在 spec delta 處理。

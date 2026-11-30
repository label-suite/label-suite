# API Contract

本次無 API 變更。

理由：`scenario-ids-rollout` 只改 19 頁規格 §驗收標準 表的格式（加 ID 欄）、根目錄的 `scenario-ledger.json`、三層測試的標題、`describe` 與 docstring（不改斷言）、`scripts/` 的兩支檢查器與它們的回歸測試，以及 `testing-agent-rules.mdx` 與 `spec-writing` 的 writing-guide，見 `system-design.md` §元件清單。沒有新增、修改或移除任何 `/api/v1` 端點、operationId、request 或 response 欄位、envelope、錯誤碼、角色權限或欄位遮蔽；`backend/openapi.json` 與前端的產生型別都不變，不需要重新產生。因此沒有端點總覽，`error-codes.mdx` 與 `endpoint-authorization.mdx` 也沒有異動（本次無常駐文件異動）。

檢查器查詢接手 issue 狀態用的是 GitHub 的 REST API（經 `gh api`），那是 CI 工具對外部服務的讀取，不是本專案提供的 API，不屬於這份契約；權限沿用試跑的設計（只有 `scenario-coverage` job 有 `issues: read`），本次不變。

測試集答案隔離：不適用，沒有任何標記員可到達的端點或回應被改動。

## 附錄：命令列介面（CLI，不是 HTTP）

本節不是 HTTP 契約，沒有 operationId、tag、envelope 或 HTTP 狀態碼；記下來是因為 `--json` 的形狀與結束碼是機器可讀的介面。現行行為以 `openspec/specs/scenario-coverage/spec.md` 為準，本次異動依 `clarification.md` Q3、Q7、T5 定案，做法見 `system-design.md` §報告的收合與篩選、§只增不重排的補強。

### `node scripts/check-specs.mjs [docs-dir] [--base <git-ref>]`

| 項目   | 現行                                                                                                                                          | 本次                                     |
| :----- | :-------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------- |
| 參數   | `docs-dir` 預設 `docs`；`--base` 給 git ref；單獨的 `--` 跳過                                                                                 | 不變                                     |
| 結束碼 | 0 通過；1 有 ERROR；2 用法錯或 `--base` 不是 commit                                                                                           | 不變                                     |
| 輸出   | ERROR 逐行寫 stderr：`ERROR <file>:<line>: <message>`；沒給 `--base` 且有 ID 欄頁時 stdout 多一行 `append-only rules not checked (no --base)` | 格式不變；多兩種 ERROR、一種改寫，見下表 |

| 規則 | 異動 | ERROR 訊息（結束碼 1）                                                                                |
| :--- | :--- | :---------------------------------------------------------------------------------------------------- |
| A2   | 修改 | `ID "<ID>" was removed; record it as 刪除 \`<ID>\` in a new row of ## 變更紀錄`                       |
| A4   | 新增 | `Scenario <ID> was renamed from "<舊名>" to "<新名>"; record <ID> in a new row of ## 變更紀錄`        |
| A5   | 新增 | `ID <ID> is recorded as removed in ## 變更紀錄 but is still in the table; issue a new number instead` |

三條只在給了 `--base`、且該頁在 base 與現在都有 ID 欄時執行；本機不帶 `--base` 時不執行，照舊印未檢查的那一行。

### `node scripts/check-scenario-coverage.mjs`

| 項目           | 現行                                                                                                                     | 本次                                                                                                                                                                                                       |
| :------------- | :----------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 參數           | `--root <dir>`、`--ledger <file>`、`--issues <file>` 與 `--offline`（互斥）、`--json`、`--check-input`；單獨的 `--` 跳過 | 新增 `--expand`、`--page <NN-NN[,NN-NN…]>`、`--kind <KIND[,KIND…]>`                                                                                                                                        |
| 結束碼         | 0 報告印出（不論有無發現）或 `--check-input` 通過；2 用法錯或輸入讀不懂；1 不使用                                        | 不變。新參數缺值、`--page` 不是 `NN-NN` 或不是有 ID 欄的頁、`--kind` 不是已知種類，都屬用法錯，以 2 結束                                                                                                   |
| 文字輸出       | 橫幅、每頁一行摘要、每個發現一行、`N finding(s)`                                                                         | 沒有 `--expand` 時 `UNMATCHED` 依頁收合成 `UNMATCHED <頁>  <n> of <total>  S01–S20, S25`，其他種類逐條；`--page` 篩摘要與發現、`--kind` 篩發現；有篩選時最後一行為 `N finding(s) shown of M`，總數一定印出 |
| `--json`       | `{ pages: PageSummary[], findings: Finding[] }`                                                                          | 不收合；套用與文字相同的 `--page`、`--kind` 篩選；頂層新增 `totalFindings`（number，篩選前的發現總數）                                                                                                     |
| ledger（輸入） | `{ $comment, entries: [{ id, owner?, status?, issue?, note }] }`                                                         | 格式不變；本批只增加 `owner` 紀錄                                                                                                                                                                          |

`--json` 的形狀（本次只多頂層 `totalFindings`）：

| 物件             | 欄位                                                                                              | 型別                                                                                                |
| :--------------- | :------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------- |
| 頂層             | `pages`、`findings`、`totalFindings`                                                              | `PageSummary[]`、`Finding[]`、number                                                                |
| `PageSummary`    | `page`、`file`、`total`、`covered`、`partial`、`exempt`、`unmatched`、`undetermined`、`scenarios` | string、string、number × 6、`ScenarioStatus[]`                                                      |
| `ScenarioStatus` | `id`、`name`、`status`、`locations`                                                               | string、string、`covered`／`partial`／`exempt`／`unmatched`／`undetermined`、string[]（位置群組名） |
| `Finding`        | `kind`、`id`、`file`、`line`、`issue`、`detail`                                                   | string（試跑的 11 種）、string \| null、string \| null、number \| null、number \| null、string      |

相容性：只新增參數與頂層欄位，沒有移除或改名既有欄位；不帶篩選時 `pages` 與 `findings` 與現行相同。目前沒有任何程式讀 `--json`（`ci.yml` 的報告步驟讀的是文字輸出），文字輸出的收合只改行數、不改摘要列與總數，所以不構成 BREAKING。日後若以 `--json` 擋 CI，不得帶篩選參數。

# Design

本份只記決策、取捨與風險；做法的細節以 `system-design.md`（以下稱 sd）的對應段落為準，不重抄。行為以 `specs/scenario-coverage/spec.md` 與 `specs/ci-quality-gates/spec.md` 為準，動機見 `proposal.md` §Why，範圍與題號見 `clarification.md` Q1–Q14。`ui-design.md` 與 `api-contract.md` 都是「本次無變更」，本 change 沒有端點、資料表、畫面或錯誤碼的決策。

## Context

- §驗收標準 表現在 20 頁都是 `| Scenario | Given | When | Then |`；讀這張表的程式有兩處：規格結構檢查（`scripts/check-specs.mjs`）與流程圖檢查（`scripts/check-flows.mjs`），各自寫一套解析、都取第一格（sd §搜過什麼）。加 ID 欄後兩者都會讀錯，必須一起改
- `specs` job 不安裝相依套件、淺層 checkout，現在讀不到 PR 的基準版本（sa 待決問題 4、sd §只增不重排）
- CI 只有 `pull_request` 一種觸發，工作流程層權限 `contents: read`；`scripts/tests/ci-workflow.test.mjs` 的 C10 要求新 job 不得宣告 `permissions`，且整份設定禁止 `continue-on-error`（sa §對照檢查器）
- 01-01 的現況：51 條中涵蓋 50、豁免 1（S46 → #726），名稱比對只能命中 36 條（sa §現況盤點）
- 檢查器要讀的 issue 狀態在 repo 之外，CI 讀它需要 `issues: read`

## Goals / Non-Goals

**Goals:**

- 表格解析只留一處，兩支既有檢查與新檢查器共用，日後再改表頭只改一個地方
- 「只增不重排」由 CI 機械守住，不靠審查
- 對照報告在有發現時不讓任何 job 失敗，但工具本身的故障（輸入壞掉、用法錯、基準無效）一律大聲失敗
- 讀 issue 的權限只給需要的那一個 job、那一步

**Non-Goals:**

- 第二批規格頁（01-05 或 01-02 起）的 ID 欄與測試前綴，以及「是否改成擋 CI」的決定：留在 #820（clarification Q1）。本次不預先做讓發現以 1 結束的參數（agent-rules R4）
- 把 `scenario-coverage` job 設為分支保護的必要檢查：屬維護者的 repo 設定，不在 tasks
- 改 pre-commit 路由或 `scripts/check.mjs` 的固定步驟（clarification Q9、Q10）
- openspec 的「來源：」與 acceptance 覆蓋表改用 ID（clarification Q13）
- 改任何測試的斷言或任何產品程式行為

## Decisions

### D1：新增 capability `scenario-coverage`，`ci-quality-gates` 只改權限那一條

ID 規則、只增不重排、前綴、ledger 與報告放進新的 `scenario-coverage`；`ci-quality-gates` 只以 MODIFIED 改「CI 檢查只有讀取權限且不使用 secret」，把報告 job 寫成唯一的 `issues: read` 例外（sd T1、T2；proposal §Capabilities）。

- 替代方案：全部併進 `ci-quality-gates`。不採用：ID 規則與 ledger 在本機、驗收時一樣適用，不是 CI 專屬；併進去會讓 `ci-quality-gates` 變成什麼都收的總表
- 「前後端檢查每張 PR 都執行」的「既有四個 job 不變」不改寫：它比對的是建立該條的那次 change 前後，`specs` job 之後已多次加步驟而未改寫（proposal §Capabilities「不改」）

### D2：表格解析收斂到規格結構檢查一處，依表頭找欄

照 sd §ID 欄：表格形狀與依表頭找欄。規格結構檢查匯出表格解析，流程圖檢查與新檢查器都匯入它；表頭沒有 `Scenario` 欄就報錯，不退回讀第一格；流程圖檢查經同一個解析，同樣失敗。

- 替代方案：兩支各自改成「有 ID 欄就讀第二格」。不採用：仍是兩套解析，下一次改表頭又要改兩處（agent-rules R1）；前例是 `gen-site-map-data.mjs` 已經從同一支匯入
- 副作用：流程圖檢查改用同一份前處理後，MDX 註解裡的表格列不再被讀進 Scenario 集合（sd T3）。今天沒有任何頁這樣寫，視為修正，回歸測試補一例（spec「註解裡的表格列不算進流程圖對應」）

### D3：ID 至少兩位、以頁碼加數值判斷唯一

照 sd §ID 的驗證（clarification Q3）。`S07` 與 `S007` 是同一號，`S00` 不合法，超過 99 自然進位。

- 替代方案：一律三位數，或每頁依條數決定位數。不採用：前者要改 issue 與裁定中的例子 `01-01-S07`，後者讓同一頁加到第 100 條時要改全部 ID，違反只增不重排

### D4：只增不重排以 `--base` 比對，CI 用 `fetch-depth: 2` 加 `HEAD^1`

照 sd §只增不重排 的 A0～A3 與高水位定義（clarification Q4）。範圍：A0 對每一頁規格執行（基準中不存在、現在沒有 ID 欄的頁是錯誤），A1～A3 只對現在有 ID 欄的頁執行。高水位把本頁 §變更紀錄 提到過的本頁 ID 算進去，擋住「上一張 PR 刪掉最大號、下一張 PR 重發」。沒給 `--base` 時印出「未檢查」；`--base` 指到的不是 commit 時以 2 結束。

- 替代方案（sd 的取捨表）：`fetch-depth: 0` 抓全部歷史（不必要）；另加一步 `git fetch` PR 事件的 `base.sha`（多一步，且可能比合併 ref 的父 commit 舊）；只做靜態檢查（驗不到重排）。採 `HEAD^1`：`pull_request` 只 checkout `refs/pull/N/merge`，它的第一個父 commit 就是合進去的 base 頂端，比對對象正好是「合併後」相對於「現在的 main」
- 本機 pre-commit 照舊不帶 `--base`；需要時手動 `pnpm check:specs --base origin/main`；參數解析略過開頭的 `--`，所以經 pnpm 多傳一個 `--` 也接受

### D5：測試前綴是字串字面值，檢查器以文字掃描認定

照 sd §測試前綴的文法、§檢查器怎麼找前綴（clarification Q7）。只認字串開頭引號後緊接的標籤；格式像標籤卻不合格的報 `MALFORMED`；出現在其他位置的合格標籤不計入也不報。

- 替代方案：pytest marker、Playwright tag、Vitest 自訂 meta 等框架機制。不採用：#813 裁定第 3 項定為三層同一種標題前綴，檢查器只要掃文字；框架機制三層各一套，解析要裝相依套件，而 `specs` job 不裝
- 迴圈每次驗不同條時，在迭代資料加一個字面值 `tag` 欄位、標題讀那一列、斷言不變（例：`google-callback.spec.ts` 的 `[false, true]` 改成 `{ mail, tag }` 物件陣列，S23 與 S21 各一）；pytest 參數化把全部 ID 並列在函式 docstring，不放進 `pytest.param(id=…)`，免得節點 ID 出現巢狀方括號（sd §迴圈與參數化）

### D6：只有完整驗證該條 Then 的測試帶 ID

clarification Q6；sd §哪些測試要標。多個位置群組都完整驗證時都標，ledger 以 `owner` 記主責層；補充測試不標。依 clarification Q15，本試跑 Vitest 元件測試一律不標（它以假的網路回應驗畫面，不算端到端完整驗證 Then），01-01 的主責層是 pytest 與 Playwright；日後某條只有 Vitest 涵蓋時再標。01-01 預估約 6 筆 `owner`（pytest 與 Playwright 並存的 S08、S09、S19、S21、S24、S26），pytest 側的預期以 sa §現況盤點 的判斷為準（只有 pytest 涵蓋的 S10、S22、S27、S28、S45 與參數化涵蓋的 S21 都算完整驗證）；實作時若判斷某條只有補充測試，代表 Q2 的基準不成立，屬故障、停下回報，不改 ledger 或基準。

- 替代方案：每層相關測試都標（`owner` 會到約 27 筆，ledger 不再薄）；補充測試用另一種記號（等於改掉裁定第 4 項）

### D7：ledger 是 repo 根目錄的 `scenario-ledger.json`

照 sd §薄 ledger（clarification Q8）。用 JSON：Node 內建就能解析，`specs` 與 `scenario-coverage` 兩個 job 都不必裝套件；根目錄已有 `critical-coverage.json`、`coverage-baseline.json` 的前例。說明寫在頂層 `$comment` 與每筆 `note`。

- 替代方案：YAML（trendlink 的做法）。不採用：要第三方套件才能解析。放 `docs/specs/` 底下也不採用：那是維護者的頁面，ledger 由 agent 在流程中寫

### D8：issue 狀態以 `gh` 查，查詢方式可替換

照 sd §接手 issue 的狀態：預設以 `gh api` 查、15 秒逾時；`--issues <file>` 讀狀態檔；`--offline` 全部判為無法判斷。四種結果 `open`、`closed`、`missing`、`unknown`，除了 404、410 與 PR 編號判為 `missing` 之外，任何失敗都是 `unknown`。

- 替代方案：Node 的 `fetch` 加 token。不採用：要在腳本裡處理 token 來源；`gh` 已預裝在 GitHub 主機，本機的人與 agent 本來就用它登入。`gh` 的呼叫只有一個呼叫點，寫在新檢查器內，不抽共用模組（agent-rules R4）
- 回歸測試一律注入假的查詢方式，或以空的 `PATH` 讓預設方式找不到 `gh`，保證不連網路（spec「回歸測試不對外查詢」）

### D9：結束碼只有 0 與 2；另有只驗輸入的模式

照 sd §結束碼、`--check-input`（clarification Q10）。印出報告一律 0；用法錯、輸入讀不到或讀不懂一律 2；不使用 1。只增不重排的違規屬規格結構檢查（以 1 結束，沿用該檢查現行慣例），不屬對照檢查器。

- 替代方案：用 `continue-on-error` 讓有發現的 job 不擋。不採用：`ci-workflow.test.mjs` 禁止它，而且它會連輸入壞掉也一起吞掉
- 慣例照抄 `scripts/check-critical-coverage.mjs`（根目錄 JSON、`UsageError`、結束碼 2），不另立

### D10：報告放獨立的 `scenario-coverage` job，`specs` job 只驗輸入

照 sd §CI 接線（clarification Q9、Q10，採 sd 而非 sa 的版本）。

| job                                 | 新增的內容                                                                                                     | 權限                                        |
| :---------------------------------- | :------------------------------------------------------------------------------------------------------------- | :------------------------------------------ |
| `specs`                             | `fetch-depth: 2`；檢查器回歸測試；`check-specs.mjs docs --base HEAD^1`；檢查器 `--check-input`                 | 沿用工作流程層 `contents: read`             |
| `scenario-coverage`（新、一律執行） | 執行檢查器印報告；只有這一步的 `env` 有 `GH_TOKEN: ${{ github.token }}` 與 `GH_REPO: ${{ github.repository }}` | job 層恰好 `contents: read`、`issues: read` |

- 替代方案：報告放 `specs` job（sa 的建議）。不採用：`specs` 是必要檢查，給它 `issues: read` 比只給一個 job 寬；輸入壞掉仍由 `specs` 的 `--check-input` 擋下，所以 `scenario-coverage` 維持非必要也不會漏掉故障
- `ci-workflow.test.mjs` 的修改：`ALWAYS_RUN_JOBS` 加 `scenario-coverage`；權限斷言走過**全部** job（不只新 job），宣告 `permissions` 的只能是 `scenario-coverage`、值必須 `deepEqual` `{ contents: "read", issues: "read" }`——否則既有 job（如 `specs`）在 `EXISTING_JOBS` 名單內，被加上 `issues: read` 也不會被擋；`secrets.` 與 `hashFiles(` 兩項維持只檢查新 job；`scenario-coverage` 的 job 層 `env` 不得有 `GH_TOKEN`，只有報告步驟的 `env` 有，值等於內建 token，且該步不帶 `--offline`、`--issues`、`--check-input`；`specs` 的 `fetch-depth: 2` 與 `--base HEAD^1`。負向案例以記憶體中改過的 workflow 物件驗證（`specs` 加 `issues: read`、`scenario-coverage` 多一項寫入權限、job 層放 `GH_TOKEN`）

### D11：01-01 只加欄、回填，不加變更標示

clarification Q12（維護者裁定）；sa §Scenario ID 與既有表格的接法。依現有列序回填 `01-01-S01`～`01-01-S51`；依 writing-guide「不改規則的改動不加變更標示」，不加 `<mark>`、保留頁首既有徽章與第 48 列原有的 #720 標示，只更新 `updatedAt`，§變更紀錄 記一列「無新決議，條文一字未改」（前例 #415、#260）。由 `technical-writer` 依 `spec-writing` 執行。

### D12：規則與流程寫在哪裡

clarification Q11、Q14；sd §待決問題的處理 #14。

| 內容                                               | 寫在                                                                                                                                                                                                                                                                                                              |
| :------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 前綴文法、主責層由 ledger `owner` 記錄             | `testing-agent-rules.mdx` T3；文首 CI 清單註明對照報告只報告                                                                                                                                                                                                                                                      |
| trendlink ledger 改為採用輕量版                    | `testing-agent-rules.mdx` 附錄「刻意不採用」表與 trendlink-portal 來源對照表（現為第 257、324 行，以檔案實際位置為準）                                                                                                                                                                                            |
| ID 編號規則、ID 那一格不包標示的理由改為依表頭找欄 | `spec-writing` 的 `references/writing-guide.md`；範本 `templates/spec-page.mdx` 改五欄                                                                                                                                                                                                                            |
| 移出寫 `moved`、部分驗證寫 `partial`               | `.claude/skills/clarify/SKILL.md`、`openspec/schemas/label-suite-sdd/templates/clarification.md`、`openspec/schemas/label-suite-sdd/schema.yaml` 的 clarification 指示、`openspec/config.yaml` 的 `operations.apply`／`operations.archive` 指示、`.claude/agents/acceptance-verifier.md`、`.claude/agents/ops.md` |

不寫進 `docs/specs/` 的需求。`docs/diagrams/architecture/` 的常駐文件都不改（sd §常駐文件異動）。

## Risks / Trade-offs

- [文字掃描會把寫在其他字串開頭的標籤也算進去（sd T4）] → 這是裁定第 3 項選擇文字前綴的代價；由 code-reviewer 把關，只在測試標題、`describe` 與 docstring 用標籤
- [「完整驗證該條 Then」靠判斷，可能漏標或多標] → 漏標以 `UNMATCHED` 浮現，多層多標以 `NO_OWNER` 浮現；01-01 的驗收以 0 則發現為準
- [GitHub 查詢暫時失敗時，CI 報告出現 `UNDETERMINED`] → 不讓 job 失敗，也不把豁免當有效；重跑即可。issue 查詢次數等於 ledger 中不重複的 issue 數，01-01 為 1（sd T5）
- [fork 來的 PR 拿到的內建 token 唯讀] → 只需要讀公開 repo 的 issue，不受影響
- [高水位會把基準版本 §變更紀錄 中「提到」的本頁 ID 都算進去，包括只是引用而非刪除的] → 只會讓高水位偏高，新號照樣能往上發；只讀基準版本的 §變更紀錄，所以本次 PR 在 §變更紀錄 記下自己新增的 ID 不會擋到那個 ID；只比對本頁頁碼前綴的 ID
- [`check-flows` 改用同一份前處理後行為差一處（sd T3）] → 今天沒有頁在註解裡放驗收表格列；回歸測試補一例
- [trendlink-portal 是私有 repo，查證可能因權限失敗] → 查不到就停下回報主 session，不沿用 sa 2026-11-29 的探查結果，也不寫沒有查證的 sha
- [測試標題改動觸發 semgrep 規則（#723、#724 的教訓）] → 只改字串開頭，不新增 `password:`／`token:`／`secret:` 加字串字面值的形狀，不用 `nosemgrep`；三步 semgrep 照 CI 跑
- [`backend/`、`frontend/`、`e2e/` 的測試只改標題、`describe`、docstring 與迭代資料的 `tag` 欄位，但仍是產品目錄] → 各自的 lint、型別檢查與測試都要過。規劃時查過 `ci.yml`、根目錄與 `frontend/`、`e2e/` 的 `package.json`、`e2e/playwright.config.ts`、`backend/pyproject.toml`，都沒有依標題字串選測試（`--grep`、`-k`）的設定，改標題不影響哪些測試被執行

## Migration Plan

1. 先合併的順序都在同一張 PR 內：腳本支援兩種表頭與 `--base` → ledger 與檢查器 → CI 接線 → 01-01 加欄 → 三層標題回填 → 規則與流程文件。每個 task 群組單獨提交後 `specs` job 都能通過（腳本先接受新表頭，01-01 才加欄）
2. 不需要資料遷移；沒有 Alembic migration、沒有資料表
3. 合併後：PR 寫 `Refs #820`，勾掉 #820 已完成的項目，更新 #820 本文的試跑基準為 50／0／1，卡片不移 Done，留檢查點說明剩下第二批與擋 CI 的決定（clarification Q1、Q2）
4. 回滾：revert 這張 PR 的 merge commit。01-01 的 ID 欄、測試前綴與 ledger 隨之移除，舊的 `check-specs`／`check-flows` 回到讀第一格，與回滾後的四欄表一致；`ci-workflow.test.mjs` 同時回到不允許任何 job 宣告 `permissions` 的版本。只回滾 CI 的 `scenario-coverage` job 而保留腳本也可行，因為報告不擋任何東西

# Proposal

本份是 change `scenario-coverage`（Issue #820）的提案，摘要同目錄的 `system-analysis.md`（以下稱 sa）與 `system-design.md`（sd）；`ui-design.md` 與 `api-contract.md` 兩份都是「本次無變更」。需求依據是 #820 的任務項目與 #813 的維護者裁定（2026-11-28，第 1～7 項），沒有 `docs/specs/` 的規格可追溯（spec-migration D4 的技術 change）。

**範圍是暫定的**：下面的 What Changes 依 sa 待決問題 1 的選項 (a)（sa 與 sd 都建議）撰寫，等 clarification Q1 定案；Q1 若改選 (b) 或 (c)，本份的範圍、Capabilities 與 Impact 要回修。第二批規格頁的推出與「改成擋 CI」的決定不在本次，留在 #820。

## Why

#813 的 spike 盤點 01-01 時發現，只靠 Scenario 名稱逐字比對測試，會漏 17／51 條、至少誤判 2 條，後端的英文測試名稱完全對不上；規格驗收標準與測試之間沒有任何機器讀得到的對應，「這條有沒有被測到、由哪一層負責、移出本次後誰接手」只能靠人逐條讀。維護者 2026-11-28 已裁定做法（Scenario ID 加薄 ledger、三層同一種前綴、先只報告、01-01 試跑），#820 是落實這個裁定的實作單。

## What Changes

- **規格驗收標準表加 ID 欄**（#813 裁定第 2 項；sa §Scenario ID 與既有表格的接法；sd §ID 欄、§ID 的驗證）：§驗收標準 表可在 Scenario 欄前加一欄 `ID`，格式 `NN-NN-S<n>`（至少兩位、超過 99 自然進位，頁碼前綴等於本頁編號，頁內以數值判斷重複，`S00` 不合法；位數待 Q3）。有 ID 欄的頁每一列都要有合格的 ID；沒有 ID 欄的頁照舊通過（新舊表頭並存，待 Q5）
- **規格結構檢查與流程圖檢查改為依表頭找欄**（sa §跨模組依賴；sd §依表頭找欄）：兩支既有檢查目前都假設 Scenario 名稱在第一格，加 ID 欄後會讀到 ID；改成依表頭找 `Scenario` 欄，表頭沒有 `Scenario` 欄時明確失敗，不默默退回讀第一格。流程圖檢查改用與結構檢查同一份表格解析，因此不再讀進 MDX 註解裡的表格列（sd T3）
- **只增不重排的機械檢查**（sa 待決問題 4；sd §只增不重排）：規格結構檢查可指定一個比較基準（git ref），和基準版本比四條：新寫的規格頁一開始就帶 ID 欄、新 ID 必須大於本頁發過的最大號、消失的 ID 必須寫進本頁 §變更紀錄、同一個 Scenario 名稱不得換 ID。沒有指定基準時印出「只增不重排未檢查」，不讓本機的通過被讀成驗過了；基準無效時以工具故障失敗（待 Q4）
- **測試帶 Scenario ID 前綴**（#813 裁定第 3 項；sd §測試前綴的文法）：Playwright 標題、Vitest `it`／`describe` 標題、pytest docstring 一律在字串開頭寫 `[NN-NN-S<n>]`，多條時並列，ID 以完整字面值出現在原始碼；只有完整驗證該條 Then 的測試帶 ID（待 Q6、Q7）
- **薄 ledger**（#813 裁定第 4、5 項；sd §薄 ledger）：repo 根目錄新增一份只記例外的 ledger——同一個 ID 在兩個以上位置有標註時的主責層（`owner`），以及 `moved`／`partial` 加接手 issue；01-01 試跑的初始內容是 S46 → #726 的 `moved` 一筆，加上多層並存條目的 `owner`（約 6 筆，待 Q6、Q8）
- **只報告的對照檢查器**（#813 裁定第 6 項；sd §`scripts/check-scenario-coverage.mjs`）：讀有 ID 欄的規格頁、掃三層測試的前綴、套用 ledger、查接手 issue 的狀態，列出沒對到、標了不存在的 ID、格式不合、多層沒指定主責、主責層沒有標註、豁免已失效、接手 issue 不存在、無法判斷、ledger 指向不存在的 ID 等發現，並印每頁摘要。涵蓋上的發現一律以成功結束（不擋 CI）；輸入壞掉或用法錯以失敗結束（待 Q10）。查不到 issue 狀態時報「無法判斷」，豁免不算有效（agent-rules R7）。附不連網路的回歸測試
- **CI 接線**（sd §CI 接線；待 Q9、Q10）：`specs` job 加檢查器的回歸測試與「只驗輸入」一步，並取得比較基準以執行只增不重排；新增一律執行的 `scenario-coverage` job 印出對照報告，它是唯一在 job 層宣告 `contents: read` 加 `issues: read` 的 job，只用 Actions 內建的 token，不用任何 repo secret；`package.json` 加本機指令。不進 pre-commit 路由
- **01-01 試跑**（#820 任務項目第 5 項前段；sa §現況盤點）：01-01 §驗收標準 51 列依現有列序回填 `01-01-S01`～`01-01-S51`，只加欄、條文一字不改，依 writing-guide 不加變更標示、§變更紀錄 記一列（授權待 Q12）；01-01 的涵蓋測試在三層帶前綴，只改標題、`describe` 或 docstring，不改斷言；檢查器摘要與試跑基準一致（基準待 Q2，sa 建議 50／0／1）
- **`spec-writing` 技能**（sa 待決問題 5；sd §待決問題的處理 #5、#14）：規格頁範本的表頭改成五欄；writing-guide 補 ID 的編號規則（只增不重排、刪除寫進變更紀錄、新頁帶 ID），「Scenario 名稱那一格不包標示」的理由改成依表頭找欄
- **`testing-agent-rules.mdx`**（#813 裁定第 7 項；sa §`testing-agent-rules.mdx` 附錄的修改、待決問題 14）：附錄把 trendlink-portal 的 `testing-ledger.yaml` 由「不採用」改為「採用輕量版：只借 owner layer 與 ledger 概念」，附實作當時重新查證的 sha 與日期；T3 補「主責層由 ledger 的 `owner` 記錄」與前綴寫法；文首 CI 檢查清單寫明對照報告只報告、不是 gate
- **流程文件**（#820 任務項目第 3 項末句；sa 待決問題 11）：`clarify` 技能、clarification 範本與 schema 指示、`openspec/config.yaml` 的 apply／archive 指示、`acceptance-verifier`、`ops` 加「該頁已有 ID 欄時，移出寫 `moved`、部分驗證寫 `partial` 一筆進 ledger」（待 Q11）
- **不包含**：01-01 以外規格頁的 ID 欄與測試前綴（第二批）；把對照檢查器改成擋 CI；任何規格條文或驗收標準內容的修改；任何產品程式行為的修改；openspec spec delta 的「來源：」與 acceptance 覆蓋表改用 ID（待 Q13）；改 `docs/specs/00-prd.mdx`、`design/prototype/`
- **無 BREAKING 變更**：API、資料庫、錯誤碼與畫面都不變。改變既有 Requirement 的只有 `ci-quality-gates` 的 CI 權限一條（見下）

## Capabilities

### New Capabilities

- `scenario-coverage`：規格驗收標準與測試之間的機械對照——§驗收標準 表 ID 欄的格式、唯一與新舊表頭並存，規格結構檢查與流程圖檢查依表頭讀取 Scenario 欄，只增不重排的比較規則與「未檢查」的提示，測試前綴的寫法與比對範圍，ledger 的結構與輸入驗證，接手 issue 狀態的四種判定與「無法判斷」，對照報告的發現種類、每頁摘要與結束碼，以及 CI 上的執行位置（`specs` job 驗輸入與回歸、`scenario-coverage` job 印報告、只報告不擋）。

  **為什麼獨立成新 capability（sd T2）**：已核對 `openspec/specs/` 的 40 份主規格，沒有任何一份描述規格結構檢查或流程圖檢查（`check-specs`、`check-flows` 在主規格中零引用）。`ci-quality-gates` 的範圍是「每張 PR 在 CI 上執行的品質檢查與失敗條件」，ID 規則、ledger 與報告分類大多與 CI 無關（本機與驗收時也跑），併進去會讓它變成什麼都收的總表；`agent-rule-enforcement` 管 hook 觸發點與共用檢查器的判定回報，`test-boundary-checks` 管後端測試替身，`e2e-testing` 管 e2e 的位置與旅程，邊界都不合。之後第二批推出、改成擋 CI，修改的都是這一份。

  來源：issue #820 §任務項目 第 1～5 項；#813「維護者裁定（2026-11-28）」第 1～6 項；testing-agent-rules T1、T3；ADR-007 D1（跨層補充覆蓋要寫明主責層）；agent-rules R7。

### Modified Capabilities

- `ci-quality-gates`：Requirement「CI 檢查只有讀取權限且不使用 secret」——現行 Scenario「新 job 不引用 secret」寫「job 的權限只有 `contents: read`」，與 `scenario-coverage` job 的 `issues: read` 字面衝突（sd T1）。以 MODIFIED 改寫：新增的 job 仍只有讀取權限、MUST NOT 使用 repo secret；唯一的例外是執行對照報告的 job，可在 job 層多宣告 `issues: read`，token 只用 Actions 內建的 token，且只在報告那一步提供；工作流程層維持 `contents: read`，其他 job 不得宣告 `permissions`。來源：`AGENTS.md` Hard Rule 8；ADR-008 D3；security-agent-rules S9；sa 待決問題 9（待 Q9 確認）

不改：

- `ci-quality-gates` 的其他 Requirement：「前後端檢查每張 PR 都執行」的「既有四個 job 不變」比對的是建立該 Requirement 的那次 change 前後，之後 `specs` job 已多次加步驟（ER 檢查、`.nvmrc`）而未改寫它，本次對 `specs` job 的增改沿用同一讀法；「CI 輔助腳本的測試獨立執行」列舉的是那次 change 的腳本，檢查器的回歸測試在 CI 執行寫在 `scenario-coverage`
- `agent-rule-enforcement`：「無法判斷不得回報為通過」約束的是 hook 觸發點；檢查器自己的「無法判斷」行為寫在 `scenario-coverage`，不擴充該 capability
- `e2e-testing`：只改 01-01 涵蓋測試的標題，不改旅程、位置或等待方式
- `account-login`、`login-session`：「來源：」仍以 Scenario 名稱引用 01-01，本次不改（Q13）

## Impact

- **腳本**：修改 `scripts/check-specs.mjs`、`scripts/check-flows.mjs`；新增 `scripts/check-scenario-coverage.mjs`；回歸測試修改 `scripts/tests/check-specs.test.mjs`、`check-flows.test.mjs`、`ci-workflow.test.mjs`，新增 `scripts/tests/check-scenario-coverage.test.mjs` 與 `scripts/tests/fixtures/scenario-coverage/`。三支只用 Node 內建模組（`specs` job 不安裝相依套件）。詳細以 sd §元件清單 為準
- **設定與資料**：新增 repo 根目錄 `scenario-ledger.json`（格式待 Q8，sd 建議 JSON）；`package.json` 加 `check:scenarios`
- **CI**：`.github/workflows/ci.yml` 的 `specs` job 改 checkout 深度並加步驟，新增 `scenario-coverage` job（job 層 `contents: read` 加 `issues: read`）
- **產品程式目錄**：`backend/tests/integration/`、`frontend/src/features/auth/`、`e2e/account/`、`e2e/app-shell/` 中 01-01 的涵蓋測試只改標題、`describe` 或 docstring，不改斷言與行為；各自的 lint、型別檢查與測試仍要通過。`backend/app`、`frontend/src` 的非測試程式不動
- **規格書**：`docs/specs/01-account/01-login.mdx` 只加 ID 欄、回填號碼、更新 `updatedAt` 與 §變更紀錄 一列，條文一字不改（授權待 Q12）
- **規則與流程文件**：`docs/development/rules/testing-agent-rules.mdx`；`.claude/skills/spec-writing/templates/spec-page.mdx`、`.claude/skills/spec-writing/references/writing-guide.md`；`.claude/skills/clarify/SKILL.md`、`openspec/schemas/label-suite-sdd/templates/clarification.md`、`openspec/schemas/label-suite-sdd/schema.yaml`、`openspec/config.yaml`、`.claude/agents/acceptance-verifier.md`、`.claude/agents/ops.md`（後六份待 Q11）
- **常駐文件**：`docs/diagrams/architecture/` 的 `backend-modules.mdx`、`frontend-routes.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、資料表字典與 ER 都不改（sd §常駐文件異動、§資料模型異動）
- **API 與資料庫**：無。不新增或修改端點、模組、資料表、錯誤碼或 Alembic migration；`backend/openapi.json` 不變（`api-contract.md`）
- **依賴**：不新增套件；issue 狀態以 GitHub 主機預裝的 `gh` 查詢
- **外部查證**：`testing-agent-rules.mdx` 附錄改寫前要以有權限的 `gh` 帳號重新讀 trendlink-portal（私有）並附當時的 sha 與日期，不沿用 sa 2026-11-29 的探查結果
- **Hard Rule 5（任務設定驅動）**：不適用，本 change 不碰任務類型（sa §範圍）
- **Hard Rule 6（測試集答案不外露）**：不適用，規格驗收標準、測試標題與 ledger 都不是標註任務的標準答案，也不出現在標記員能到達的地方（sa §範圍、sd §權限檢查點）
- **追蹤方式**：依 Q1 的建議 (a)，本次 PR 寫 `Refs #820` 而非 `Closes #820`，合併後勾掉完成的項目，#820 留著承接第二批與擋 CI 的決定；這與「合併即關單、卡片移 Done」的慣例不同，待 Q1 確認

## 引用的需求來源

| 來源                                              | 章節                                                                                                                                                                                     |
| :------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Issue #820                                        | 本文 §目的、§任務項目 第 1～6 項、§附註；認領檢查點留言（2026-11-29）                                                                                                                    |
| Issue #813                                        | 「spike 結果」留言 §盤點結果、§對照方式比較、§建議方案；「維護者裁定（2026-11-28）」留言 第 1～7 項                                                                                      |
| 規格 01-01 登入                                   | §驗收標準（51 列）；§業務流程 與流程圖的「走查對應」；§變更紀錄 #415、#260 兩列（格式變更前例）；§待釐清 末段（題號只增不重排的慣例）。只作試跑對象，不引用為需求                        |
| `docs/development/rules/testing-agent-rules.mdx`  | T1（三層的範圍與位置）、T3（主責層）、T9（開發前要落實的自動 gate）；文首 CI 檢查清單；附錄「刻意不採用的來源條文」與 trendlink-portal 來源對照表                                        |
| `docs/development/rules/agent-rules.mdx`          | R1（先搜尋再新增）、R4（不過度抽象）、R7（不確定就明說）                                                                                                                                 |
| ADR                                               | ADR-007 D1（跨層補充覆蓋要寫明主責層）；ADR-008 D3（CI 不用 secret）                                                                                                                     |
| `docs/development/rules/security-agent-rules.mdx` | S9                                                                                                                                                                                       |
| `.claude/skills/spec-writing/`                    | `references/writing-guide.md` §驗收標準、§需求變更、§變更標示；`templates/spec-page.mdx` §驗收標準                                                                                       |
| `openspec/config.yaml`                            | `context`（追溯格式）；`rules.clarification` 末條；`operations.apply.guidance` 覆蓋表；`operations.archive.guidance` 移交清單                                                            |
| 主規格                                            | `ci-quality-gates`（「CI 檢查只有讀取權限且不使用 secret」「CI 輔助腳本的測試獨立執行」「前後端檢查每張 PR 都執行」）；`agent-rule-enforcement`（無法判斷不得回報為通過）；`e2e-testing` |
| `AGENTS.md`                                       | Hard Rule 5、6、8；§Development Workflow 第 3、4 步；§Project Board and Dispatch；§What `/sdd` authorizes                                                                                |
| sa、sd                                            | sa 待決問題 1～14、需求矛盾 1～8；sd §設計摘要、§待決問題的處理、技術待決問題 T1～T5                                                                                                     |

## 待決問題

以下是 sa 的 14 題，附 sa 與 sd 的建議，由主 session 在 clarification 處理；各題的完整來源、選項與影響見 sa §待決問題。sd 的技術待決問題中，T1、T2 已在本份 §Capabilities 定案（T1：`ci-quality-gates` MODIFIED 寫成唯一例外；T2：新增 `scenario-coverage`），T3～T5 是 sd 已接受的取捨，不需維護者決定。

| #   | 問題                                                                   | sa 建議                                                                                                                                                                                                            | sd 建議                                                                                                                                                                                            |
| :-- | :--------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 本 change 與 #820 的範圍怎麼切、後續怎麼追蹤                           | (a) 本次只做 01-01 試跑、檢查器、ledger、兩支既有檢查的 ID 欄支援、規則與流程文件；PR 寫 `Refs #820`，#820 留著承接第二批與擋 CI 的決定。代價是合併後卡片不會自動到 Done                                           | 同意 (a)；第二批只是「另一頁加 ID 欄、再標測試」，不必再改腳本，拆開不會重工                                                                                                                       |
| 2   | 試跑基準用哪一組數字                                                   | 採現況 50／0／1（spike 的 46／4／1 已過時，#723、#724 已關閉並補測試），並更新 #820 的基準                                                                                                                         | 同意 50／0／1；檢查器摘要列可逐字比對                                                                                                                                                              |
| 3   | ID 序號幾位數                                                          | (a) 至少兩位、超過 99 自然進位，頁內以數值判斷重複                                                                                                                                                                 | 同意 (a)；規格與測試兩邊都以頁碼加數值比對，`S07` 與 `S007` 視為同一號，`S00` 不合法                                                                                                               |
| 4   | 只增不重排怎麼驗                                                       | (b) 和 PR 的 base 比：新 ID 大於 base 最大號、消失的 ID 寫進 §變更紀錄                                                                                                                                             | 同意 (b)，擴成四條（A0 新頁帶 ID、A1 新號大於含變更紀錄的高水位、A2 刪除留紀錄、A3 不換號）；CI 以 `fetch-depth: 2` 加 `--base HEAD^1`                                                             |
| 5   | 有 ID 欄與沒有 ID 欄的頁怎麼並存；新頁要不要立刻帶 ID                  | 兩種表頭都接受，有 ID 欄的頁每列都要有 ID；`spec-writing` 範本與 writing-guide 本次改五欄，新頁一開始帶 ID；既有頁只在所屬推出批次才補                                                                             | 同意，新頁帶 ID 由 A0 在 CI 守住                                                                                                                                                                   |
| 6   | 補充層的測試要不要標 ID                                                | (a) 只有完整驗證該條 Then 的測試標；多層都完整驗證時兩邊都標、ledger 記 `owner`（01-01 約 6 筆 `owner` 加 1 筆豁免）                                                                                               | 同意 (a)；判斷靠實作角色與 code-reviewer                                                                                                                                                           |
| 7   | 一個測試涵蓋多條、迴圈與參數化的前綴寫法；檢查器在哪裡找               | 多條並列 `[a][b]`；迴圈與參數化把全部 ID 寫在 `describe` 標題或函式 docstring；檢查器只找完整標籤、不解析迴圈                                                                                                      | 大致同意，細化：每次迭代同一條時 ID 寫在標題字面部分；每次迭代不同條時 ID 以字面值放進迭代資料列；pytest 參數化全部 ID 並列在函式 docstring；ID 不得以運算組出；檢查器只認字串開頭引號後緊接的標籤 |
| 8   | ledger 放哪裡、什麼格式                                                | repo 根目錄，不需第三方套件即可解析，確切格式由 sd 定                                                                                                                                                              | repo 根目錄 `scenario-ledger.json`，欄位 `id`、`owner`、`status`、`issue`、`note`                                                                                                                  |
| 9   | CI 查 issue 狀態的權限與網路                                           | (a) 只給執行報告的 job 加 `issues: read`，用內建 token、不用 secret；查不到一律「無法判斷」；回歸測試不連網路                                                                                                      | 同意 (a)，放在獨立的 `scenario-coverage` job，不放 `specs` job                                                                                                                                     |
| 10  | 報告在哪裡跑、輸入壞掉算不算失敗                                       | 放 `specs` job 一步；涵蓋上的發現以成功結束，輸入壞掉以失敗結束；本次只進 CI 與 `pnpm` 指令，不進 pre-commit                                                                                                       | 與 sa 差一處：報告改放新的 `scenario-coverage` job（`issues: read` 只給需要的 job），`specs` job 改跑「只驗輸入」讓輸入壞掉在必要 job 失敗；`scenario-coverage` 在擋 CI 之前維持非必要檢查         |
| 11  | clarification、acceptance 移交時寫 ledger 的流程修改是否在本 change 做 | 本次就改，寫成「該頁已有 ID 欄時，在 ledger 寫一筆」；補上測試的那張單移除那一筆                                                                                                                                   | 同意；檢查器的 `EXEMPT_WITH_TESTS`、`EXPIRED` 會機械提醒該刪的筆數                                                                                                                                 |
| 12  | 01-01 加 ID 欄是否在本次授權內、用什麼形式寫                           | 把 #813 裁定第 2 項視為對「加欄並回填號碼、條文一字不改」的授權；依 writing-guide 不加變更標示、保留 #720 徽章、更新 `updatedAt`、§變更紀錄 記一列；由 `technical-writer` 依 `spec-writing` 執行；後續批次同樣適用 | 同意；只增不重排的規則只約束 ID 欄，不碰 Given／When／Then；是否越過 `docs/specs/` 的授權界線仍是維護者的決定                                                                                      |
| 13  | openspec spec delta 的「來源：」與 acceptance 覆蓋表要不要改用 ID      | 本次不改，維持名稱；ID 推出到多數頁後再決定                                                                                                                                                                        | 同意本次不改                                                                                                                                                                                       |
| 14  | Scenario ID 的完整流程寫回哪裡                                         | 寫進 `testing-agent-rules.mdx`（T3 加附錄採用說明），不寫進 `docs/specs/`                                                                                                                                          | 同意；T3 補主責層由 ledger 記錄與前綴文法，ID 編號規則寫進 `spec-writing` 的 writing-guide                                                                                                         |

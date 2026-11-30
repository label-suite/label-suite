# Proposal

本份是 change `scenario-ids-rollout`（Issue #820 第二批）的提案，摘要同目錄的 `system-analysis.md`（以下稱 sa）與 `system-design.md`（sd）；`ui-design.md` 與 `api-contract.md` 都是「本次無變更」（api-contract 另附檢查器命令列的附錄，非 HTTP 契約）。需求依據是 #820 的任務項目、維護者 2026-11-30 的裁定（認領留言），以及已歸檔試跑 change `openspec/changes/archive/2026-11-29-scenario-coverage/` 的 clarification 決議；沒有 `docs/specs/` 的規格可追溯（spec-migration D4 的技術 change）。

**範圍的前提**：維護者 2026-11-30 已裁定兩件事——ID 欄擴到**所有已定案的規格頁**（20 頁，01-01 已完成），以及對照檢查器**維持只回報、不擋 CI**。其餘的範圍切法與做法仍是 sa 待決問題 1～8 與 sd 技術待決問題 T1～T6，本份不替它們選答案；下文凡標「（視待決問題 N）」的項目，是否成立與成立時的形狀由 `clarification.md` 決定。

## Why

試跑（PR #850）只在 01-01 建立了 Scenario ID、測試前綴與薄 ledger，其餘 19 頁共 2,002 條驗收標準仍沒有機器讀得到的對應，對照報告只看得到 01-01；已實作的 7 頁（01-02、01-03、01-05、02-01、07-01、07-02、07-03，共 429 條）的「有沒有被測到、由哪一層負責、移出後誰接手」仍只能靠人逐條讀。維護者 2026-11-30 裁定第二批一次推出到全部已定案頁，同時要處理試跑留下的兩件事：推出後約 1,500 條「沒對到」會淹沒真正要處理的發現，以及 PR #850 code review 指出「同一張 PR 刪號又重發」`check-specs --base` 擋不下。

## What Changes

- **其餘 19 頁的 §驗收標準 加 ID 欄**（#820 §任務項目 第 2 項；2026-11-30 裁定；sa §範圍；sd §19 頁加 ID 欄時檢查器的資料流）：01-02～07-04 在 Scenario 欄前加 `ID` 欄，依現有列序回填 `NN-NN-S01` 起，超過 99 自然進位（03-02、03-03、04-01、04-02、05-02 會用到三位數；試跑 Q3）。依試跑 Q12 與 writing-guide 的寫法：條文一字不改、不加變更標示、保留既有徽章、更新 `updatedAt`、§變更紀錄 記一列「只加 ID 欄、無新決議」，寫法照 01-01 前例不列出 ID 範圍（sd T3）。屬 2026-11-30 裁定授權的格式變更，以 `spec-writing` 執行。規格結構檢查與流程圖檢查不必改（sd §設計摘要）
- **「加欄不改條文」的驗證**（sa §跨模組依賴；sd §加欄不改條文的驗證、T1）：2,002 列不適合人工核對，需要可重跑的逐列比對（列數相同、表頭去掉 ID 後相同、每列去掉 ID 格後逐格相同、ID 依列序連號）。採一次性比對命令或常駐規則，視 sd T1
- **已實作頁面的測試回填前綴**（2026-11-30 裁定；sa §現況盤點；sd §設計摘要「回填前綴」）：上述 7 頁（加上 01-04、06-02 的零星涵蓋）中完整驗證某條 Then 的測試，在 Playwright 標題、Vitest `it`／`describe`、pytest docstring 開頭帶 `[NN-NN-Snn]`，一個測試可並列不同頁的前綴；只改標題、`describe` 或 docstring，不改斷言。Vitest 元件測試要不要標，視待決問題 5；驗收記為「已驗證」卻找不到完整驗證測試的條目（含夾具頁、元件展示頁上的驗證算不算完整驗證），視待決問題 6
- **ledger 例外**（#820 §任務項目 第 4 項的格式；sd §歷次移交補寫的技術做法）：多層都完整驗證的條目寫 `owner`（粗估數十筆）。歷次已歸檔 change 的移出與部分驗證要不要補寫成 `moved`／`partial`、補多少，視待決問題 4（與 3、6 相連）；07-01 移給已關閉 #722、#725 的 6 列不能直接寫成 `moved`（會立刻豁免失效），處理方式隨待決問題 4、6
- **對照報告在大量「沒對到」時的呈現**（2026-11-30 裁定推出到 20 頁的後果；sa 待決問題 3；sd §報告在大量沒對到時的呈現）：選項 (a) 維持、(b) 頁面或範圍層級的豁免、(c) 自動判定未開始的頁、(d) 只改輸出（依頁收合並加篩選參數）、(e) 逐條補 `moved`，可組合，由待決問題 3 決定；選 (d) 時的 `--json` 篩選範圍另見 sd T5。任何選項都不得把未判斷或未涵蓋的條目呈現成已涵蓋
- **「同一張 PR 刪號又重發」的評估與補強**（#820 §任務項目 第 8 項；sa §同一張 PR 刪號又重發為什麼擋不下、待決問題 7；sd §刪號重發的補強）：評估結果與選項 (a) 只靠審查、(b) 改名要在這次新增的變更紀錄寫出 ID、(c) 固定寫法的刪除紀錄不得與表上的 ID 並存、(d) 相似度猜測、(e) 保留已刪除列，由待決問題 7 決定；選 (c) 時是否同時收緊 A2 見 sd T2。決定補強時，規格結構檢查、它的回歸測試與 writing-guide 的編號規則一起改；任何選項都承認同一張 PR 內各 commit 的中間狀態看不到
- **#820 第 7 項與 T3 Vitest 那條的處理**（#820 §任務項目 第 7 項；sa 需求矛盾 1、2）：本批對照報告不擋 CI、結束碼不變（2026-11-30 裁定）。這項裁定是第 7 項的最終結論還是本批暫定、第 7 項留在哪裡，視待決問題 2；`testing-agent-rules.mdx` T3 與決策紀錄怎麼改，視待決問題 5
- **spec delta「來源：」與 acceptance 覆蓋表要不要附 ID**（試跑 Q13 的觸發條件已到；sa 需求矛盾 4、待決問題 8）：是否納入本 change、改成什麼寫法，視待決問題 8；若納入，會擴大到 `openspec/config.yaml` 與 planner、acceptance-verifier、ops、clarify 範本等流程文件
- **切成幾個 change／幾張 PR**（#820 §附註；sa 待決問題 1、需求矛盾 6）：上列各項是一張 PR 依群組提交，或拆成數個 change，視待決問題 1；PR 寫 `Closes #820` 或 `Refs #820` 也取決於待決問題 1、2、7
- **不包含**：任何規格條文、驗收標準內容或 §業務流程 的修改；`docs/specs/00-prd.mdx`、`design/prototype/`；把對照報告改成擋 CI；任何產品程式行為的修改；未實作頁面的測試（各頁自己的 Feature issue）；為涵蓋而新寫的測試（是否例外視待決問題 6）
- **無 BREAKING 變更**：API、資料庫、錯誤碼、畫面與檢查器的結束碼都不變；api-contract 附錄的條件異動都是新增欄位、列舉值或參數，目前沒有程式讀 `--json`

## Capabilities

### New Capabilities

無。本批的行為都落在試跑建立的 `scenario-coverage` 邊界內，不另立 capability。

### Modified Capabilities

- `scenario-coverage`：
  - 確定修改：Requirement「01-01 是第一個帶 Scenario ID 的規格頁」改寫或另增 Requirement，使已定案的 20 頁 §驗收標準 都 SHALL 有 ID 欄、依列序連號，且加欄前後條文一字不差（試跑那條「01-01 加欄不改條文」的寫法擴到 19 頁）；01-01 試跑的摘要基準照舊或隨待決問題 3 的選擇改寫
  - 視待決問題 3：選 (b) 時「ledger 只記例外且結構固定」「豁免只在接手 issue 開著時有效」MODIFIED；選 (c) 時「對照報告列出每一種不一致」MODIFIED，連帶「01-01 試跑的摘要與基準一致」的 THEN 改寫；選 (d) 時「對照報告列出每一種不一致」與「對照報告只報告，輸入壞掉才失敗」MODIFIED（收合、篩選參數與其用法錯誤的結束碼）；選 (a)、(e) 時這幾條不改
  - 視待決問題 7：選 (b) 或 (c) 時「已發出的 ID 只增不重排」MODIFIED（新增改名要記 ID、記了刪除不得再出現的 Scenario；sd T2 選收緊時，既有「刪除並記錄」那條 Scenario 一併改寫）
  - 視待決問題 5、8：T3 寫法或流程文件改用 ID 時，「撰寫規則與移交流程反映 Scenario ID」MODIFIED

  來源：issue #820 §任務項目 第 2、4、7、8 項；#820「第二批認領」留言的維護者裁定（2026-11-30）；試跑 clarification Q3、Q4、Q12、Q13、Q15；testing-agent-rules T3。

不改：

- `ci-quality-gates`：`ci.yml` 與 `ci-workflow.test.mjs` 不必改，`scenario-coverage` job 的權限例外照舊，任何選項都不新增權限（sd §CI 接線、§權限檢查點）
- `e2e-testing`：只改測試標題，不改旅程、位置或等待方式
- `account-login`、`login-session`、`self-registration`、`password-reset`、`dashboard`、`app-shell-sidebar`、`workspace-tabs`、`denied-and-not-found-screens`、`auth-guard` 等以 Scenario 名稱引用規格的 capability：ID 欄不改名稱，「來源：」是否附 ID 視待決問題 8；即使採 (b)／(c)，也只在之後新寫的 delta 生效，不回頭改這些主規格（範圍以 clarification 為準）

## Impact

- **規格書**：`docs/specs/` 19 頁（01-02～07-04）的 §驗收標準 表頭與 ID 欄、`updatedAt`、§變更紀錄 一列；條文一字不改（2026-11-30 裁定授權，以 `spec-writing` 執行）
- **產品程式目錄（只改測試標題）**：`backend/tests/unit`、`backend/tests/integration`、`frontend/src/**` 的測試檔、`e2e/account/`、`e2e/dashboard/`、`e2e/app-shell/`、`e2e/system-health/` 中涵蓋上述 7 頁（與 01-04、06-02 零星）的測試；斷言與行為不改，各自的 lint、型別檢查與測試仍要通過。`backend/app`、`frontend/src` 的非測試程式不動
- **資料**：`scenario-ledger.json` 加 `owner`；`moved`／`partial` 的筆數視待決問題 4、6；選 3(b) 時結構擴充
- **腳本（條件）**：`scripts/check-scenario-coverage.mjs` 視待決問題 3；`scripts/check-specs.mjs` 視待決問題 7 與 sd T1；有改時對應的 `scripts/tests/` 回歸測試與 fixtures 一起改。三支照舊只用 Node 內建模組
- **規則與流程文件（條件）**：`docs/development/rules/testing-agent-rules.mdx`（視待決問題 2、5）；`.claude/skills/spec-writing/references/writing-guide.md`（視待決問題 7）；`openspec/config.yaml`、`.claude/skills/clarify/SKILL.md`、`openspec/schemas/label-suite-sdd/templates/clarification.md`、`.claude/agents/acceptance-verifier.md`、`.claude/agents/ops.md`（視待決問題 8）
- **CI**：`.github/workflows/ci.yml` 不改；三層測試改標題會觸發 `backend`、`frontend`、`e2e` 的條件 job。接手 issue 增加後，網路卡住時報告最壞耗時約七分鐘（sd T4），失敗一律報「無法判斷」不誤判
- **常駐文件**：`docs/diagrams/architecture/` 的 `backend-modules.mdx`、`frontend-routes.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、資料表字典與 ER 都不改（sd §常駐文件異動、§資料模型異動）
- **API 與資料庫**：無。`backend/openapi.json` 與前端產生型別不變（`api-contract.md`）
- **依賴**：不新增套件
- **Hard Rule 5（任務設定驅動）**：不適用，不碰任務類型（sa §範圍）
- **Hard Rule 6（測試集答案不外露）**：不適用，驗收標準、測試標題與 ledger 都不是標註任務的標準答案，也不出現在標記員能到達的地方（sa §範圍、sd §權限檢查點）
- **之後的工作**：推出後 20 頁都有 ID 欄，往後每張 change 的移出與部分驗證依現行規則寫 ledger；各頁 Feature（#726、#727、#730、#733 等）開工時直接帶前綴並移除 ledger 的對應那一筆

## 引用的需求來源

| 來源                                             | 章節                                                                                                                                                                              |
| :----------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Issue #820                                       | §任務項目 第 2、4、7、8 項；§附註；「試跑已合併」留言（2026-11-29）；「第二批認領」留言的維護者裁定（2026-11-30）                                                                 |
| 已歸檔試跑 change `2026-11-29-scenario-coverage` | `clarification.md` Q1、Q3–Q8、Q11–Q15；`system-design.md`                                                                                                                         |
| `docs/specs/`                                    | `index.mdx` 與各模組 `index.mdx` 的狀態徽章（20 頁已定案）；20 頁的 §驗收標準 與 §變更紀錄（01-01 為寫法前例）。只作格式變更對象，不引用為需求                                    |
| `.claude/skills/spec-writing/`                   | `references/writing-guide.md` §驗收標準「ID 欄的編號規則」、§變更標示「新增一列表格」                                                                                             |
| `docs/development/rules/testing-agent-rules.mdx` | T1、T3 與摺疊區塊「Scenario ID 前綴與 ledger」、文首 CI 檢查清單、決策紀錄 2026-11-29                                                                                             |
| `docs/development/rules/agent-rules.mdx`         | R1、R4、R7                                                                                                                                                                        |
| `openspec/config.yaml`                           | `context`（追溯格式）；`operations.apply.guidance` 覆蓋表；`operations.archive.guidance` 移交清單                                                                                 |
| 主規格                                           | `scenario-coverage`（12 條 Requirement）；`ci-quality-gates`；`e2e-testing`                                                                                                       |
| `AGENTS.md`                                      | Hard Rule 5、6；§Project Board and Dispatch（Size gate、Dispatch）；§Pull Requests；§What `/sdd` authorizes                                                                       |
| sa、sd                                           | sa §現況盤點、需求矛盾 1～6、待決問題 1～8；sd §設計摘要、§加欄不改條文的驗證、§報告在大量沒對到時的呈現、§歷次移交補寫的技術做法、§刪號重發的補強、§CI 接線、技術待決問題 T1～T6 |

## 待決問題

以下都由 `clarification.md` 決定，本份不選答案；選項與影響以 sa、sd 原文為準。

| #     | 題目                                                                           | 影響本份的位置                                         |
| :---- | :----------------------------------------------------------------------------- | :----------------------------------------------------- |
| sa 1  | 本批切成幾個 change／幾張 PR                                                   | What Changes 全部項目是否同屬本 change；PR 的關單寫法  |
| sa 2  | #820 第 7 項「是否擋 CI」在本批算不算定案、留在哪裡                            | #820 能否隨本 PR 關閉；testing-agent-rules 決策紀錄    |
| sa 3  | 大量「沒對到」的呈現方式（(a)～(e)，可組合）                                   | `scenario-coverage` 哪幾條 MODIFIED；對照檢查器是否改  |
| sa 4  | 歷次已歸檔 change 的移交要不要補寫 `moved`／`partial`                          | ledger 筆數；07-01 那 6 列的處理                       |
| sa 5  | T3「Vitest 元件測試不標 ID」本批怎麼處理                                       | 要改標題的 Vitest 測試；testing-agent-rules T3         |
| sa 6  | 驗收記為「已驗證」卻找不到完整驗證測試的條目；夾具頁與元件展示頁算不算完整驗證 | 是否新寫測試；`partial` 筆數                           |
| sa 7  | 「同一張 PR 刪號又重發」要不要補強、怎麼補                                     | 「已發出的 ID 只增不重排」是否 MODIFIED；writing-guide |
| sa 8  | spec delta「來源：」與 acceptance 覆蓋表要不要附 ID                            | 流程文件是否納入本 change                              |
| sd T1 | 加欄不改條文用一次性比對命令或常駐規則驗證                                     | `check-specs.mjs` 是否加規則                           |
| sd T2 | 選 7(c) 時 A2 是否同時收緊                                                     | 既有「刪除並記錄」Scenario 是否改寫                    |
| sd T3 | 加欄那一列 §變更紀錄 不列 ID 範圍（sd 建議的寫法約定）                         | 19 頁 §變更紀錄 的寫法                                 |
| sd T4 | 接手 issue 增加後的最壞耗時（sd 建議接受、不改逾時）                           | 無程式異動；Impact 的 CI 一項                          |
| sd T5 | 選 3(d) 時 `--page`／`--kind` 是否套用到 `--json`                              | 對照檢查器 `--json` 的行為                             |
| sd T6 | 效能（sd 評估不增加負擔）                                                      | 無                                                     |

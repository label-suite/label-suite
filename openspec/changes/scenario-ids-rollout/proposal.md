# Proposal

本份是 change `scenario-ids-rollout`（Issue #820 第二批）的提案，摘要同目錄的 `system-analysis.md`（以下稱 sa）與 `system-design.md`（sd）；`ui-design.md` 與 `api-contract.md` 都是「本次無變更」（api-contract 另附檢查器命令列的附錄，非 HTTP 契約）。需求依據是 #820 的任務項目、維護者 2026-11-30 的裁定（認領留言），以及已歸檔試跑 change `openspec/changes/archive/2026-11-29-scenario-coverage/` 的 clarification 決議；沒有 `docs/specs/` 的規格可追溯（spec-migration D4 的技術 change）。

**範圍**：維護者 2026-11-30 裁定 ID 欄擴到**所有已定案的規格頁**（20 頁，01-01 已完成），對照檢查器**維持只回報、不擋 CI**，且這是 #820 第 7 項的定案（`clarification.md` Q2）。sa 待決問題 1～8 與 sd 技術待決問題 T1～T6 已由 `clarification.md` Q1～Q8 與 T1～T6 定案，下文以題號引用。依 Q1，全部工作在這一個 change、一張 PR 完成，tasks 依「檢查器 → 各模組加欄 → 各模組回填前綴 → 規則文件」分組、每組獨立提交；PR 寫 `Closes #820`（Q2）。

## Why

試跑（PR #850）只在 01-01 建立了 Scenario ID、測試前綴與薄 ledger，其餘 19 頁共 2,002 條驗收標準仍沒有機器讀得到的對應，對照報告只看得到 01-01；已實作的 7 頁（01-02、01-03、01-05、02-01、07-01、07-02、07-03，共 429 條）的「有沒有被測到、由哪一層負責、移出後誰接手」仍只能靠人逐條讀。維護者 2026-11-30 裁定第二批一次推出到全部已定案頁，同時要處理試跑留下的兩件事：推出後約 1,500 條「沒對到」會淹沒真正要處理的發現，以及 PR #850 code review 指出「同一張 PR 刪號又重發」`check-specs --base` 擋不下。

## What Changes

- **檢查器改動先行**（Q1）：下面兩項檢查器改動排在 tasks 第一組，讓之後的加欄與回填都在新檢查器下驗證
- **對照報告依頁收合「沒對到」**（sa 待決問題 3；sd §報告在大量沒對到時的呈現；Q3、T5）：文字報告的「沒對到」依頁收合成一行，寫出條數與連號範圍（例 `S01–S20, S25`），其他種類照舊逐條列；新增 `--expand`（逐條印出「沒對到」）、`--page <NN-NN[,…]>`、`--kind <KIND[,…]>`，未知的種類、格式不合的頁碼或缺值屬用法錯，以 2 結束；有篩選時最後一行印 `N finding(s) shown of M`，總數一定印出。`--page`、`--kind` 同樣套用到 `--json`，`--json` 不收合（T5）。每條的判定、摘要計數、ledger 格式與結束碼都不變
- **補強「同一張 PR 刪號又重發」**（#820 §任務項目 第 8 項；sa §同一張 PR 刪號又重發為什麼擋不下；sd §刪號重發的補強；Q7、T2）：規格結構檢查新增 A4（同一個 ID 的 Scenario 名稱與 base 不同時，這次新增的 §變更紀錄 列要寫出該完整 ID）與 A5（這次新增的變更紀錄以固定寫法「刪除 `NN-NN-Snn`」記錄的 ID 不得再出現在表上），並把 A2 收緊為「刪除要以同一固定寫法記在這次新增的列」。三條都只在帶 `--base`、且該頁在 base 與現在都有 ID 欄時執行，所以本批第一次加欄的 19 頁不觸發。writing-guide 的編號規則同步寫入改名與刪除的兩種寫法，並寫明仍分不出真改名與換一條、同一張 PR 內各 commit 的中間狀態看不到
- **其餘 19 頁的 §驗收標準 加 ID 欄**（#820 §任務項目 第 2 項；2026-11-30 裁定；sd §19 頁加 ID 欄時檢查器的資料流）：01-02～07-04 在 Scenario 欄前加 `ID` 欄，依現有列序回填 `NN-NN-S01` 起，超過 99 自然進位（03-02、03-03、04-01、04-02、05-02 會用到三位數；試跑 Q3）。依試跑 Q12 與 writing-guide 的寫法：條文一字不改、不加變更標示、保留既有徽章、更新 `updatedAt`；§變更紀錄 記一列，照 01-01 前例寫「N 列依列序從 1 起填號」，不列 ID 範圍（T3）。屬 2026-11-30 裁定授權的格式變更，以 `spec-writing` 執行
- **「加欄不改條文」以一次性比對命令驗證**（sd §加欄不改條文的驗證；T1）：對照 `origin/main` 逐頁逐列比對——列數相同、表頭去掉 ID 後相同、每列去掉 ID 格後逐格相同、ID 依列序連號；命令寫進 tasks 與 acceptance，不加常駐規則
- **已實作頁面的測試回填前綴**（2026-11-30 裁定；sa §現況盤點；Q5、Q6）：上述 7 頁（加上 01-04、06-02 的零星涵蓋）中完整驗證某條 Then 的測試，在 Playwright 標題、Vitest `it`／`describe`、pytest docstring 開頭帶 `[NN-NN-Snn]`，一個測試可並列不同頁的前綴；只改標題、`describe` 或 docstring，不改斷言。Vitest 只在它是「唯一完整驗證該條 Then」的測試時帶 ID，已有 e2e 或後端測試完整驗證的不標（Q5）。夾具頁與元件展示頁上的 e2e 不算完整驗證：驗收記為「已驗證」卻找不到完整驗證測試的條目，不補測試、不寫 ledger、不帶前綴，以「沒對到」呈現，真實頁面的驗證由接手 issue 的移交清單負責（Q6）
- **ledger 只補 `owner`**（#820 §任務項目 第 4 項的格式；Q4）：多層都完整驗證的條目寫 `owner`（粗估數十筆）。歷次已歸檔 change 的移出與部分驗證不補寫成 `moved`／`partial`，以收合後的「沒對到」呈現；追蹤責任留在各接手 issue 本文「從 #N 移交的驗收」清單。07-01 移給已關閉 #722、#725 的 6 列同樣以「沒對到」呈現，不在本 change 另找去處
- **`testing-agent-rules.mdx` T3 改成一般規則**（sa 需求矛盾 2；Q5）：T3「Vitest 只在唯一完整驗證時標 ID」與決策紀錄拿掉「01-01 試跑期間」的限定
- **#820 第 7 項定案**（sa 需求矛盾 1；Q2）：對照報告只回報、不擋 CI 視為定案，#820 第 7 項隨本 change 勾掉，寫明日後要改成擋合併時另開 issue；第 8 項依上面的補強一併勾掉
- **不包含**：任何規格條文、驗收標準內容或 §業務流程 的修改；`docs/specs/00-prd.mdx`、`design/prototype/`；把對照報告改成擋 CI；任何產品程式行為的修改；未實作頁面的測試（各頁自己的 Feature issue）；為涵蓋而新寫的測試（Q6）；歷次移交補寫 ledger（Q4）；spec delta「來源：」與 acceptance 覆蓋表改用 ID，`openspec/config.yaml` 與各角色範本不改（Q8）
- **無 BREAKING 變更**：API、資料庫、錯誤碼、畫面與檢查器的結束碼都不變；對照檢查器只新增參數，目前沒有程式讀 `--json`。A2 收緊後，往後刪除驗收列必須用固定寫法記錄，這是撰寫規則的收緊，writing-guide 同步寫明

## Capabilities

### New Capabilities

無。本批的行為都落在試跑建立的 `scenario-coverage` 邊界內，不另立 capability。

### Modified Capabilities

- `scenario-coverage`（範圍依 `clarification.md` §交給後續產出，另加 design D4 列的四條連帶修改）：

  ADDED（5 條）：
  - 「已定案的規格頁都帶 ID 欄」：20 頁 §驗收標準 都 SHALL 有 ID 欄、依列序連號；19 頁加欄前後條文一字不差、變更紀錄不列 ID 範圍（2026-11-30 裁定；Q1、T1、T3）
  - 「文字報告依頁收合沒對到的條目」：沒有 `--expand` 時 `UNMATCHED` 依頁收合，判定與總數不變（Q3、Q4、Q6）
  - 「對照報告可依頁與種類篩選」：`--page`、`--kind`，篩選時的 `shown of M` 總數行，`--json` 套用篩選並附 `totalFindings`（Q3、T5）
  - 「改名時這次新增的變更紀錄要寫出 ID」：A4（Q7）
  - 「記為刪除的 ID 不得仍在表上」：A5（Q7）

  MODIFIED（7 條）：
  - 「已發出的 ID 只增不重排」：A2 收緊為以「刪除 `NN-NN-Snn`」記在這次新增的列；「改名不換 ID 照樣通過」補上 A4 要求的變更紀錄（Q7、T2）
  - 「對照報告只報告，輸入壞掉才失敗」：新參數的用法錯（含 `--page` 指到沒有 ID 欄的頁）以 2 結束；`--check-input` 下篩選無作用；`--json` 含 `totalFindings`（Q3）
  - 「01-01 是第一個帶 Scenario ID 的規格頁」：推出後全體發現不再是 0，改為「沒有屬於 01-01 的發現」並以 `--page 01-01` 驗證；基準數字照舊（Q3；design D1）
  - 連帶修改（design D4，只改與決議衝突的句子）：
    - 「對照報告列出每一種不一致」：逐條 `UNMATCHED` 的 THEN 改以 `--json`、`--expand` 驗證（Q3）
    - 「對照檢查在 CI 的位置」：「有涵蓋缺口的 PR 不被擋」改為驗收合行（Q3）
    - 「測試以 Scenario ID 前綴標出涵蓋的驗收標準」：Vitest 規則拿掉「01-01 試跑期間」，補「夾具頁、元件展示頁上的驗證不算完整驗證」（Q5、Q6）
    - 「撰寫規則與移交流程反映 Scenario ID」：writing-guide 的刪除與改名固定寫法、T3 的一般規則，各加一個 Scenario（Q5、Q7）

  來源：issue #820 §任務項目 第 2、4、7、8 項；#820「第二批認領」留言的維護者裁定（2026-11-30）；試跑 clarification Q3、Q4、Q12；testing-agent-rules T3；`clarification.md` Q1～Q7、T1～T5。

不改：

- `scenario-coverage` 的「ledger 只記例外且結構固定」「豁免只在接手 issue 開著時有效」：ledger 格式與豁免判定不變（Q3、Q4）
- `ci-quality-gates`：`ci.yml` 與 `ci-workflow.test.mjs` 不必改，`scenario-coverage` job 的報告步驟維持不帶參數，權限例外照舊（sd §CI 接線、§權限檢查點）
- `e2e-testing`：只改測試標題，不改旅程、位置或等待方式
- `account-login`、`login-session`、`self-registration`、`password-reset`、`dashboard`、`app-shell-sidebar`、`workspace-tabs`、`denied-and-not-found-screens`、`auth-guard` 等以 Scenario 名稱引用規格的 capability：「來源：」維持規格編號加 Scenario 名稱（Q8）

## Impact

- **腳本**：`scripts/check-scenario-coverage.mjs`（參數解析與文字輸出的收合，Q3）；`scripts/check-specs.mjs`（A2 收緊、A4、A5，Q7）；對應的 `scripts/tests/check-scenario-coverage.test.mjs`、`scripts/tests/check-specs.test.mjs` 與 `scripts/tests/fixtures/scenario-coverage/` 補正反例。三支照舊只用 Node 內建模組
- **規格書**：`docs/specs/` 19 頁（01-02～07-04）的 §驗收標準 表頭與 ID 欄、`updatedAt`、§變更紀錄 一列；條文一字不改（2026-11-30 裁定授權，以 `spec-writing` 執行）
- **產品程式目錄（只改測試標題）**：`backend/tests/unit`、`backend/tests/integration`、`frontend/src/**` 的測試檔、`e2e/account/`、`e2e/dashboard/`、`e2e/app-shell/`、`e2e/system-health/` 中涵蓋上述 7 頁（與 01-04、06-02 零星）的測試；斷言與行為不改，各自的 lint、型別檢查與測試仍要通過。`backend/app`、`frontend/src` 的非測試程式不動
- **資料**：`scenario-ledger.json` 只加 `owner`，結構不變（Q4）
- **規則文件**：`docs/development/rules/testing-agent-rules.mdx` T3 與決策紀錄（Q5）；`.claude/skills/spec-writing/references/writing-guide.md` 的編號規則與 §變更標示（Q7）。`openspec/config.yaml`、clarify 技能、clarification 範本、`acceptance-verifier`、`ops` 不改（Q8）
- **CI**：`.github/workflows/ci.yml` 不改；三層測試改標題會觸發 `backend`、`frontend`、`e2e` 的條件 job。接手 issue 數不因本批增加（Q4 不補寫），逐張查詢的耗時維持現狀，不改逾時、不並行（T4）；效能不受影響（T6）
- **常駐文件**：`docs/diagrams/architecture/` 的 `backend-modules.mdx`、`frontend-routes.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、資料表字典與 ER 都不改（sd §常駐文件異動、§資料模型異動）
- **API 與資料庫**：無。`backend/openapi.json` 與前端產生型別不變（`api-contract.md`）
- **依賴**：不新增套件
- **Hard Rule 5（任務設定驅動）**：不適用，不碰任務類型（sa §範圍）
- **Hard Rule 6（測試集答案不外露）**：不適用，驗收標準、測試標題與 ledger 都不是標註任務的標準答案，也不出現在標記員能到達的地方（sa §範圍、sd §權限檢查點）
- **acceptance**：覆蓋表列出 Q6 的替身頁條目與對應接手 issue；本 change 不實作任何規格頁的驗收條目，沒有移出本次的驗收標準
- **之後的工作**：推出後 20 頁都有 ID 欄，往後每張 change 的移出與部分驗證依現行規則寫 ledger；各頁 Feature（#726、#727、#730、#733 等）開工時直接帶前綴

## 引用的需求來源

| 來源                                             | 章節                                                                                                                                                     |
| :----------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Issue #820                                       | §任務項目 第 2、4、7、8 項；§附註；「試跑已合併」留言（2026-11-29）；「第二批認領」留言的維護者裁定（2026-11-30）                                        |
| 本 change `clarification.md`                     | Q1～Q8、T1～T6、§交給後續產出                                                                                                                            |
| 已歸檔試跑 change `2026-11-29-scenario-coverage` | `clarification.md` Q1、Q3–Q8、Q11–Q15；`system-design.md`                                                                                                |
| `docs/specs/`                                    | `index.mdx` 與各模組 `index.mdx` 的狀態徽章（20 頁已定案）；20 頁的 §驗收標準 與 §變更紀錄（01-01 為寫法前例）。只作格式變更對象，不引用為需求           |
| `.claude/skills/spec-writing/`                   | `references/writing-guide.md` §驗收標準「ID 欄的編號規則」、§變更標示「新增一列表格」                                                                    |
| `docs/development/rules/testing-agent-rules.mdx` | T1、T3 與摺疊區塊「Scenario ID 前綴與 ledger」、文首 CI 檢查清單、決策紀錄 2026-11-29                                                                    |
| `docs/development/rules/agent-rules.mdx`         | R1、R4、R7                                                                                                                                               |
| `openspec/config.yaml`                           | `context`（追溯格式）；`operations.apply.guidance` 覆蓋表；`operations.archive.guidance` 移交清單                                                        |
| 主規格                                           | `scenario-coverage`（12 條 Requirement）；`ci-quality-gates`；`e2e-testing`                                                                              |
| `AGENTS.md`                                      | Hard Rule 5、6；§Project Board and Dispatch（Size gate、Dispatch）；§Pull Requests；§What `/sdd` authorizes                                              |
| sa、sd                                           | sa §現況盤點、需求矛盾 1～6、待決問題 1～8；sd §設計摘要、§加欄不改條文的驗證、§報告在大量沒對到時的呈現、§刪號重發的補強、§CI 接線、技術待決問題 T1～T6 |

## 待決問題

無。sa 與 sd 留下的題目都已在 `clarification.md` 定案（Q2、Q3、Q5 由維護者 2026-11-30 拍板，其餘依授權採用建議）：

| 題目                           | 決議                                                      | 依據  |
| :----------------------------- | :-------------------------------------------------------- | :---- |
| sa 1 切幾個 change／PR         | 一個 change、一張 PR，依群組提交，檢查器那一組排最前      | Q1    |
| sa 2 #820 第 7 項是否擋 CI     | 只回報視為定案，勾掉第 7 項，PR 寫 `Closes #820`          | Q2    |
| sa 3 大量「沒對到」的呈現      | (d) 只改輸出：依頁收合，加 `--expand`、`--page`、`--kind` | Q3    |
| sa 4 歷次移交補寫 ledger       | 不補寫，以「沒對到」呈現；#722、#725 那 6 列同樣處理      | Q4    |
| sa 5 Vitest 標不標             | 只在唯一完整驗證時標；T3 與決策紀錄改成一般規則           | Q5    |
| sa 6 找不到完整驗證的測試      | 不補測試、不寫 ledger、不帶前綴；替身頁 e2e 不算完整驗證  | Q6    |
| sa 7 刪號重發                  | (b) 加 (c)：A4、A5，並收緊 A2；writing-guide 同步         | Q7    |
| sa 8 來源與覆蓋表改用 ID       | 維持規格編號加 Scenario 名稱，流程文件不改                | Q8    |
| sd T1 加欄不改條文的驗證       | 一次性比對命令，寫進 tasks 與 acceptance                  | T1    |
| sd T2 A2 是否收緊              | 收緊，併入 Q7                                             | T2/Q7 |
| sd T3 加欄那一列變更紀錄的寫法 | 不列 ID 範圍，照 01-01 前例                               | T3    |
| sd T4 查詢耗時                 | 接受，不改逾時、不並行                                    | T4    |
| sd T5 篩選是否套用到 `--json`  | 套用；`--json` 不收合                                     | T5    |
| sd T6 效能                     | 不受影響，無須處理                                        | T6    |

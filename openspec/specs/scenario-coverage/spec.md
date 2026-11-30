# scenario-coverage Specification

## Purpose

定義規格頁 §驗收標準 與三層測試之間的機械對照：每條驗收標準有一個只增不重排的 Scenario ID，測試以同一種前綴標出它涵蓋哪一條，例外記在一份薄 ledger，再由只報告的對照檢查器列出沒對到、重複與豁免失效的條目。

## Requirements

### Requirement: 驗收標準表依表頭讀取 Scenario 欄

規格結構檢查與流程圖檢查 SHALL 依 §驗收標準 表的表頭找出 `Scenario` 欄與（若有）`ID` 欄，再依欄位取每一列的值；`| Scenario | Given | When | Then |` 與 `| ID | Scenario | Given | When | Then |` 兩種表頭 MUST 都讀得到正確的 Scenario 名稱。表頭沒有 `Scenario` 欄時 MUST 以錯誤失敗，MUST NOT 退回讀第一格。兩支檢查 MUST NOT 讀進 MDX 註解裡的表格列。

來源：issue #820 §任務項目 第 1 項；#813「維護者裁定（2026-11-28）」第 2 項；agent-rules R1。

#### Scenario: 規格頁加上 ID 欄後結構檢查與流程圖檢查照樣通過

- **WHEN** 一頁規格的 §驗收標準 表頭是 `| ID | Scenario | Given | When | Then |`、每列 ID 都合格，且該頁流程圖「走查對應」引用的 Scenario 名稱都在表中
- **THEN** 規格結構檢查以 0 結束，流程圖檢查也以 0 結束，兩者都把第二欄當成 Scenario 名稱

#### Scenario: 沒有 ID 欄的規格頁照舊通過

- **WHEN** 一頁規格的 §驗收標準 表頭是 `| Scenario | Given | When | Then |`，其餘內容合格
- **THEN** 規格結構檢查以 0 結束，且不對該頁做任何 ID 檢查

#### Scenario: 表頭沒有 Scenario 欄時結構檢查失敗

- **WHEN** 一頁規格的 §驗收標準 表頭寫成 `| 名稱 | Given | When | Then |`
- **THEN** 規格結構檢查以非 0 結束，輸出指出該檔的驗收標準表沒有 Scenario 欄

#### Scenario: 表頭沒有 Scenario 欄時流程圖檢查也失敗

- **WHEN** 一頁有流程圖的規格，§驗收標準 表頭寫成 `| 名稱 | Given | When | Then |`
- **THEN** 流程圖檢查以非 0 結束，輸出指出該檔的驗收標準表沒有 Scenario 欄，而不是把第一格當成 Scenario 名稱去比對

#### Scenario: 註解裡的表格列不算進流程圖對應

- **WHEN** 一頁規格的 §驗收標準 只在 MDX 註解中有某個 Scenario 名稱的表格列，而流程圖「走查對應」引用了這個名稱
- **THEN** 流程圖檢查以非 0 結束，輸出指出這個名稱在驗收標準中找不到

### Requirement: Scenario ID 的格式與唯一

§驗收標準 表有 `ID` 欄時，每一列 SHALL 有一個 `NN-NN-S<n>` 的 ID：`NN-NN` MUST 等於本頁的規格編號，`<n>` MUST 至少兩位數字、數值從 1 起、超過 99 時位數自然增加。同一頁內 ID MUST 以頁碼加數值判斷唯一（`S07` 與 `S007` 視為同一號）。ID 那一格只能有 ID 本身。任一列不合格時規格結構檢查 MUST 以非 0 結束並指出檔名、行號與原因。

來源：issue #820 §任務項目 第 1 項；#813「維護者裁定（2026-11-28）」第 2 項。

#### Scenario: 有 ID 欄的頁某一列沒有 ID

- **WHEN** 一頁規格有 ID 欄，其中一列的 ID 格是空的
- **THEN** 規格結構檢查以非 0 結束，輸出指出那一列沒有 ID 與它的行號

#### Scenario: ID 位數不足或格式不合

- **WHEN** 一頁 01-01 的規格有一列 ID 寫成 `01-01-S7`，另一列寫成 `1-01-S08`
- **THEN** 規格結構檢查以非 0 結束，兩列各有一則錯誤，指出 ID 不是至少兩位數的 `NN-NN-S<n>`

#### Scenario: ID 從 S00 起號

- **WHEN** 一頁 01-01 的規格有一列 ID 是 `01-01-S00`
- **THEN** 規格結構檢查以非 0 結束，輸出指出 ID 必須從 1 起號

#### Scenario: ID 的頁碼不是本頁

- **WHEN** 規格 01-01 那一頁有一列 ID 是 `01-02-S03`
- **THEN** 規格結構檢查以非 0 結束，輸出指出這個 ID 屬於 01-02、本頁是 01-01

#### Scenario: 數值相同的兩個 ID 視為重複

- **WHEN** 一頁 01-01 的規格同時有 `01-01-S07` 與 `01-01-S007`
- **THEN** 規格結構檢查以非 0 結束，輸出指出後者與前者是同一號，並給出前者的行號

#### Scenario: 序號超過 99 照樣合格

- **WHEN** 一頁 03-03 的規格依序有 `03-03-S99`、`03-03-S100`、`03-03-S101`，其餘內容合格
- **THEN** 規格結構檢查以 0 結束

#### Scenario: ID 那一格帶變更標示

- **WHEN** 一頁 01-01 的規格有一列 ID 格寫成 `<mark>01-01-S05</mark>`
- **THEN** 規格結構檢查以非 0 結束，輸出指出這個 ID 不符合格式

### Requirement: 已發出的 ID 只增不重排

規格結構檢查在指定比較基準（一個 git ref）時，SHALL 對每一頁有 ID 欄的規格與基準版本比對：新出現的 ID 數值 MUST 大於本頁發過的最高號（基準版本表中的最大號，與本頁 §變更紀錄 提到過的本頁 ID 最大號，兩者取大）；基準有、現在沒有的 ID MUST 以固定寫法「刪除 `NN-NN-Snn`」記在這次新增的 §變更紀錄 列（現在的變更紀錄扣掉基準已有的列）；同一個 Scenario 名稱在兩版的 ID MUST 相同；基準中不存在的新規格頁 MUST 帶 ID 欄。任一條不符 MUST 以非 0 結束。

來源：issue #820 §任務項目 第 1 項（只增不重排）、第 8 項；#813「維護者裁定（2026-11-28）」第 2 項；規格 01-01 §待釐清 末段（題號只增不重排的慣例）；clarification Q7、T2。

#### Scenario: 新 ID 小於已發出的最高號

- **WHEN** 基準版本的 01-01 有 `01-01-S01`～`01-01-S51`，現在的版本加了一列 `01-01-S30` 的新 Scenario（原本的 S30 改編為其他號）
- **THEN** 帶基準執行的規格結構檢查以非 0 結束，輸出指出 `01-01-S30` 是新 ID 卻沒有大於本頁發過的最高號 `01-01-S51`

#### Scenario: 刪除的 ID 沒有寫進變更紀錄

- **WHEN** 現在的 01-01 少了基準版本有的 `01-01-S12`，這次沒有新增任何寫著「刪除 `01-01-S12`」的 §變更紀錄 列
- **THEN** 帶基準執行的規格結構檢查以非 0 結束，輸出含 ``ID "01-01-S12" was removed; record it as 刪除 `01-01-S12` in a new row of ## 變更紀錄``

#### Scenario: 刪除並記錄後的 ID 照樣通過

- **WHEN** 現在的 01-01 少了基準版本有的 `01-01-S12`，這次新增的一列 §變更紀錄 寫著「刪除 `01-01-S12`」加原名稱，其餘 ID 不變
- **THEN** 帶基準執行的規格結構檢查以 0 結束

#### Scenario: 只有舊的變更紀錄提過被刪的 ID 不算記錄

- **WHEN** 基準版本的 §變更紀錄 已有一列提到 `01-01-S12`，現在的 01-01 少了 `01-01-S12`，這次沒有新增寫著「刪除 `01-01-S12`」的列
- **THEN** 帶基準執行的規格結構檢查以非 0 結束，輸出要求以「刪除 `01-01-S12`」記在新的一列

#### Scenario: 不是固定寫法的刪除紀錄不算記錄

- **WHEN** 現在的 01-01 少了 `01-01-S12`，這次新增的一列寫的是「移除 01-01-S12」
- **THEN** 帶基準執行的規格結構檢查以非 0 結束，輸出要求以「刪除 `01-01-S12`」記錄

#### Scenario: 刪掉的最高號不能再發給新條目

- **WHEN** 基準版本的 01-01 最大號是 `01-01-S50`，§變更紀錄 記著已刪除的 `01-01-S51`，現在的版本新增一列 `01-01-S51`
- **THEN** 帶基準執行的規格結構檢查以非 0 結束，輸出指出新 ID 沒有大於 `01-01-S51`

#### Scenario: 同一個 Scenario 換了 ID

- **WHEN** 基準版本的「沒填密碼就送出」是 `01-01-S04`，現在的版本同名那一列是 `01-01-S05`
- **THEN** 帶基準執行的規格結構檢查以非 0 結束，輸出指出這個 Scenario 從 `01-01-S04` 換成 `01-01-S05`，已發出的 ID 不得更換

#### Scenario: 改名不換 ID 照樣通過

- **WHEN** 基準版本的 `01-01-S04` 叫「沒填密碼就送出」，現在的版本同一個 ID 改名為「密碼空白就送出」，這次新增的一列 §變更紀錄 寫出 `01-01-S04` 與新舊名稱，其餘不變
- **THEN** 帶基準執行的規格結構檢查以 0 結束

#### Scenario: 第一次加上 ID 欄時任何回填都通過

- **WHEN** 基準版本的 01-01 沒有 ID 欄，現在的版本加上 ID 欄並依列序回填 `01-01-S01`～`01-01-S51`
- **THEN** 帶基準執行的規格結構檢查以 0 結束

#### Scenario: 既有頁沒有 ID 欄不觸發只增不重排

- **WHEN** 基準版本與現在的版本都有 01-02，兩版都沒有 ID 欄，現在的版本在 §驗收標準 刪掉一列
- **THEN** 帶基準執行的規格結構檢查不對 01-02 報任何只增不重排的錯誤

#### Scenario: 新寫的規格頁沒有 ID 欄

- **WHEN** 現在的版本新增一頁規格，基準版本沒有這個檔案，而這頁的 §驗收標準 表頭是 `| Scenario | Given | When | Then |`
- **THEN** 帶基準執行的規格結構檢查以非 0 結束，輸出指出新規格頁要從 ID 欄開始

### Requirement: 沒有比較基準時不宣稱驗過只增不重排

規格結構檢查沒有指定比較基準時 SHALL 只做格式與唯一的檢查；只要有任何一頁有 ID 欄，輸出 MUST 多印一行說明只增不重排沒有檢查。指定的比較基準不是有效的 commit 時 MUST 以結束碼 2 結束並說明原因，MUST NOT 當成沒有基準而通過。參數前多一個 `--`（經套件管理器轉傳時常見）SHALL 被略過，其他未知參數仍是用法錯誤。

來源：issue #820 §任務項目 第 1 項；agent-rules R7。

#### Scenario: 沒有給基準時印出未檢查

- **WHEN** 01-01 有 ID 欄且全部合格，開發者不帶基準執行規格結構檢查
- **THEN** 檢查以 0 結束，輸出包含 `append-only rules not checked (no --base)` 一行

#### Scenario: 基準不是有效的 commit

- **WHEN** 開發者以一個不存在的 ref 當基準執行規格結構檢查
- **THEN** 檢查以結束碼 2 結束，輸出指出該 ref 不是一個 commit

#### Scenario: 參數前多一個 -- 照樣接受

- **WHEN** 開發者執行規格結構檢查時，在 `--base origin/main` 之前多帶一個 `--`
- **THEN** 檢查與不帶 `--` 時結果相同，以 `origin/main` 為比較基準執行只增不重排

### Requirement: 測試以 Scenario ID 前綴標出涵蓋的驗收標準

完整驗證某條驗收標準 Then 的測試 SHALL 在標題或說明的字串開頭帶 `[NN-NN-S<n>]`：Playwright 的 `test`／`test.describe` 標題、Vitest 的 `it`／`describe` 標題、pytest 測試函式 docstring，三層同一寫法；Vitest 元件測試只在它是唯一完整驗證該條 Then 的測試時才標；夾具頁或元件展示頁上的驗證不算完整驗證；涵蓋多條時並列成 `[a][b]`，標籤之間不留空白。每個 ID MUST 以完整字面值出現在原始碼。對照檢查器 SHALL 只在 `backend/tests/unit`、`backend/tests/integration`、`frontend/src` 的測試檔與 `e2e` 的 spec 檔中，認定字串開頭引號後緊接的標籤。

來源：issue #820 §任務項目 第 2、7 項；#813「維護者裁定（2026-11-28）」第 3 項；testing-agent-rules T1、T3；clarification Q5、Q6。

#### Scenario: 字串開頭的標籤計入涵蓋

- **WHEN** `e2e/account/login-page.spec.ts` 有一個標題為 `"[01-01-S03] 沒填 Email 就送出"` 的測試
- **THEN** 對照報告把 `01-01-S03` 算為在 `e2e` 位置有標註

#### Scenario: 並列的標籤各自計入

- **WHEN** 一個 pytest 測試函式的 docstring 以 `[01-01-S21][01-01-S22][01-01-S27][01-01-S28]` 開頭
- **THEN** 對照報告把這四個 ID 都算為在 `backend/tests/integration` 位置有標註

#### Scenario: 不在字串開頭的標籤不計入

- **WHEN** 一個測試的標題是 `"沒填 Email 就送出 [01-01-S03]"`，且沒有其他測試標 `01-01-S03`
- **THEN** 對照報告不把 `01-01-S03` 算為有標註，它出現在沒對到的條目中

#### Scenario: 格式不合的標籤被列出

- **WHEN** 一個 Vitest 測試的標題以 `[01-01-S7]` 開頭
- **THEN** 對照報告有一則 `MALFORMED`，指出檔名、行號與寫出的字樣

#### Scenario: 四個測試位置以外的標籤不計入

- **WHEN** `scripts/tests/` 底下的一個測試標題以 `[01-01-S03]` 開頭，四個測試位置都沒有 `01-01-S03` 的標籤
- **THEN** 對照報告不把 `01-01-S03` 算為有標註

#### Scenario: 迭代資料列的字面值標籤各自計入

- **WHEN** 一個 e2e 迴圈的迭代資料是 `{ mail: false, tag: "[01-01-S23]" }` 與 `{ mail: true, tag: "[01-01-S21]" }`，測試標題以該列的 `tag` 開頭
- **THEN** 對照報告把 `01-01-S21` 與 `01-01-S23` 都算為在 `e2e` 位置有標註

#### Scenario: 位數不同的同一號視為同一條

- **WHEN** 規格 ID 是 `01-01-S07`，一個測試的標題以 `[01-01-S007]` 開頭
- **THEN** 對照報告把 `01-01-S07` 算為有標註，不列出 `UNKNOWN_ID`

### Requirement: ledger 只記例外且結構固定

repo 根目錄的 `scenario-ledger.json` SHALL 只記例外：頂層只有 `$comment` 與 `entries`；每筆有 `id`（合格的 Scenario ID）與非空的 `note`，並至少有 `owner`（`unit`、`integration`、`e2e` 之一）或 `status`（`moved`、`partial` 之一）其中一項；有 `status` 時 MUST 有正整數 `issue`，沒有 `status` 時 MUST NOT 有 `issue`；同一個 `id` 只能一筆。檔案讀不到、不是合法 JSON 或違反任一條時，對照檢查器 MUST 以結束碼 2 結束並指出哪一筆、什麼原因。

來源：issue #820 §任務項目 第 3 項；#813「維護者裁定（2026-11-28）」第 4、5 項；testing-agent-rules T1、T3。

#### Scenario: ledger 不是合法 JSON

- **WHEN** `scenario-ledger.json` 的內容少了一個結尾的大括號
- **THEN** 對照檢查器以結束碼 2 結束，輸出指出 ledger 不是合法的 JSON

#### Scenario: moved 沒有接手 issue

- **WHEN** ledger 有一筆 `{ "id": "01-01-S46", "status": "moved", "note": "…" }`，沒有 `issue`
- **THEN** 對照檢查器以結束碼 2 結束，輸出指出該筆有 `status` 卻缺 `issue`

#### Scenario: owner 不是三層名詞之一

- **WHEN** ledger 有一筆 `owner` 為 `"component"`
- **THEN** 對照檢查器以結束碼 2 結束，輸出指出 `owner` 只能是 `unit`、`integration`、`e2e`

#### Scenario: 同一個 ID 有兩筆

- **WHEN** ledger 有兩筆 `id` 都是 `01-01-S08`
- **THEN** 對照檢查器以結束碼 2 結束，輸出指出 `01-01-S08` 重複

#### Scenario: 未知的欄位

- **WHEN** ledger 有一筆多了 `"layer": "e2e"` 這個欄位
- **THEN** 對照檢查器以結束碼 2 結束，輸出指出未知的欄位 `layer`

### Requirement: 對照報告列出每一種不一致

對照檢查器 SHALL 讀有 ID 欄的規格頁、四個測試位置的標籤與 ledger，為每頁印一行摘要（Scenario 數、涵蓋、部分、豁免、沒對到、無法判斷），並列出發現：`UNMATCHED`（沒有標註也沒有有效豁免；文字報告預設依頁收合）、`UNKNOWN_ID`（標了規格中沒有的 ID）、`MALFORMED`、`NO_OWNER`（兩個以上位置有標註而 ledger 沒寫 `owner`）、`OWNER_UNTAGGED`（`owner` 那一層沒有標註）、`OWNER_NOT_NEEDED`（只有一個位置有標註卻寫了 `owner`）、`LEDGER_UNKNOWN_ID`、`EXEMPT_WITH_TESTS`（`moved` 仍有效但已有標註）。

來源：issue #820 §任務項目 第 3、4 項；#813「維護者裁定（2026-11-28）」第 4、6 項；testing-agent-rules T3；ADR-007 D1；clarification Q3。

#### Scenario: 對照報告列出沒對到的驗收標準且不擋 CI

- **WHEN** 規格 01-01 有 `01-01-S12`，四個測試位置都沒有它的標籤，ledger 也沒有它
- **THEN** 對照檢查器以 0 結束，01-01 的摘要中沒對到的數量含這一條；`--json` 的 `findings` 有一則 `kind` 為 `UNMATCHED`、`id` 為 `01-01-S12` 的發現；帶 `--expand` 時文字報告有一行 `UNMATCHED 01-01-S12` 並印出它的 Scenario 名稱

#### Scenario: 測試標了規格中沒有的 ID

- **WHEN** `e2e/account/login.spec.ts` 有一個測試標題以 `[01-01-S99]` 開頭，01-01 沒有 `01-01-S99`
- **THEN** 報告有一則 `UNKNOWN_ID`，指出檔名、行號與 `[01-01-S99]`

#### Scenario: 同一條在兩層都有測試時要求 ledger 指定主責層

- **WHEN** `01-01-S08` 在 `backend/tests/integration` 與 `e2e` 都有標註，ledger 沒有 `01-01-S08` 的 `owner`
- **THEN** 報告有一則 `NO_OWNER 01-01-S08`

#### Scenario: 指定了主責層就沒有發現

- **WHEN** `01-01-S08` 在 `backend/tests/integration` 與 `e2e` 都有標註，ledger 寫 `01-01-S08` 的 `owner` 為 `e2e`
- **THEN** 報告沒有任何關於 `01-01-S08` 的發現

#### Scenario: 主責層沒有標註

- **WHEN** `01-01-S08` 只在 `backend/tests/integration` 與 `frontend/src` 有標註，ledger 寫它的 `owner` 為 `e2e`
- **THEN** 報告有一則 `OWNER_UNTAGGED 01-01-S08`

#### Scenario: 只有一層卻寫了主責層

- **WHEN** `01-01-S03` 只在 `e2e` 有標註，ledger 寫它的 `owner` 為 `e2e`
- **THEN** 報告有一則 `OWNER_NOT_NEEDED 01-01-S03`

#### Scenario: ledger 指向規格中沒有的 ID

- **WHEN** ledger 有一筆 `id` 為 `01-01-S88`，01-01 沒有這個 ID
- **THEN** 報告有一則 `LEDGER_UNKNOWN_ID 01-01-S88`

#### Scenario: 豁免還有效卻已經有測試

- **WHEN** ledger 記 `01-01-S46` 為 `moved` 到一張仍開著的 issue，而 `e2e` 有一個測試標了 `[01-01-S46]`
- **THEN** 01-01 的摘要把 `01-01-S46` 算為涵蓋，報告另有一則 `EXEMPT_WITH_TESTS 01-01-S46`

### Requirement: 豁免只在接手 issue 開著時有效

ledger 中 `moved`／`partial` 的豁免 SHALL 只在接手 issue 查得到且為開啟狀態時有效。issue 已關閉 MUST 報 `EXPIRED` 並提示補測試或改寫 ledger；issue 不存在或編號是 pull request MUST 報 `ISSUE_MISSING`；狀態查不到（離線、沒有查詢工具、未登入、權限不足、逾時、網路錯誤）MUST 報 `UNDETERMINED` 並附原因，該筆豁免 MUST NOT 算有效。豁免失效或無法判斷的條目沒有標註時，摘要分別算為沒對到或無法判斷。

來源：issue #820 §任務項目 第 3 項；#813「維護者裁定（2026-11-28）」第 5 項；agent-rules R7。

#### Scenario: 接手 issue 開著時算豁免

- **WHEN** ledger 記 `01-01-S46` 為 `moved`、`issue` 726，#726 是開著的 issue，且沒有測試標 `01-01-S46`
- **THEN** 01-01 的摘要把 `01-01-S46` 算為豁免，報告沒有關於它的發現

#### Scenario: 接手 issue 關閉後豁免失效

- **WHEN** 同上，但 #726 已關閉
- **THEN** 報告有一則 `EXPIRED 01-01-S46`，說明 #726 已關閉、請補測試或改寫 ledger；01-01 的摘要把它算為沒對到

#### Scenario: 接手編號不是 issue

- **WHEN** ledger 記 `01-01-S46` 的 `issue` 是一張 pull request 的編號，或是一個不存在的編號
- **THEN** 報告有一則 `ISSUE_MISSING 01-01-S46`；01-01 的摘要把它算為沒對到

#### Scenario: 查不到 issue 狀態時報無法判斷

- **WHEN** 對照檢查器以離線模式執行，或執行環境沒有查詢工具，ledger 記 `01-01-S46` 為 `moved`、沒有測試標它
- **THEN** 報告有一則 `UNDETERMINED 01-01-S46` 並附原因；01-01 的摘要中無法判斷為 1、豁免為 0；檢查器以 0 結束

#### Scenario: 由檔案提供 issue 狀態

- **WHEN** 對照檢查器以一份列出 `{ "726": "closed" }` 的 issue 狀態檔執行
- **THEN** 檢查器不對外發出任何查詢，報告有一則 `EXPIRED 01-01-S46`；狀態檔沒列到的編號一律為無法判斷

### Requirement: 對照報告只報告，輸入壞掉才失敗

對照檢查器在印出報告時 SHALL 一律以 0 結束，不論有多少則發現。用法錯誤（未知參數、缺值、同時指定離線與 issue 狀態檔、`--page` 不是 `NN-NN` 或不是有 ID 欄的頁、`--kind` 不是已知種類）、`docs/specs` 或任一測試位置不存在、ledger 或 issue 狀態檔讀不懂、有 ID 欄的頁 ID 解析失敗時 MUST 以結束碼 2 結束。檢查器 SHALL 提供只驗輸入的模式：只讀並驗證規格 ID、ledger 結構與測試位置，不查 issue、不印報告，通過時以 0 結束；此模式下格式正確的 `--page`、`--kind` 無作用，格式不合的值仍是用法錯誤。

來源：issue #820 §任務項目 第 4、7 項（只報告、不擋 CI）；#813「維護者裁定（2026-11-28）」第 6 項；agent-rules R7；clarification Q2、Q3。

#### Scenario: 有發現時照樣以 0 結束

- **WHEN** 對照報告有三則 `UNMATCHED` 與一則 `NO_OWNER`
- **THEN** 對照檢查器以 0 結束，第一行說明這是只報告、發現不會讓執行失敗，最後一行寫出發現的總數

#### Scenario: 用法錯誤時以 2 結束

- **WHEN** 開發者同時帶離線參數與 issue 狀態檔參數執行對照檢查器
- **THEN** 檢查器以結束碼 2 結束，輸出說明兩者不能同時使用

#### Scenario: 未知的種類以 2 結束

- **WHEN** 開發者帶 `--kind UNMATCHD` 執行對照檢查器
- **THEN** 檢查器以結束碼 2 結束，輸出指出 `UNMATCHD` 不是已知的種類，不印報告

#### Scenario: 頁碼格式不合或缺值以 2 結束

- **WHEN** 開發者分別帶 `--page 2-1` 與不帶值的 `--page` 執行對照檢查器
- **THEN** 兩次都以結束碼 2 結束，輸出分別指出頁碼不是 `NN-NN` 與缺少值

#### Scenario: 指定的頁沒有 ID 欄時以 2 結束

- **WHEN** 開發者帶 `--page 08-01` 執行對照檢查器，`docs/specs/` 沒有任何有 ID 欄的 08-01 頁
- **THEN** 檢查器在讀完規格頁後以結束碼 2 結束，輸出指出 08-01 不是有 ID 欄的規格頁，不印報告

#### Scenario: 只驗輸入時篩選參數無作用

- **WHEN** 規格 ID、ledger 與四個測試位置都合格，開發者帶 `--check-input --page 02-01 --kind NO_OWNER` 執行
- **THEN** 檢查器以 0 結束，只印一行 `check-scenario-coverage: inputs OK`

#### Scenario: 只驗輸入時格式不合的篩選仍是用法錯

- **WHEN** 開發者帶 `--check-input --kind UNMATCHD` 執行對照檢查器
- **THEN** 檢查器以結束碼 2 結束，輸出指出 `UNMATCHD` 不是已知的種類，不印 `inputs OK`

#### Scenario: ledger 讀不懂時檢查器以失敗結束

- **WHEN** 在只驗輸入的模式下執行，ledger 有一筆 `issue` 是字串 `"726"`
- **THEN** 檢查器以結束碼 2 結束，輸出指出該筆的 `issue` 不是正整數

#### Scenario: 只驗輸入通過

- **WHEN** 在只驗輸入的模式下執行，規格 ID、ledger 與四個測試位置都合格
- **THEN** 檢查器以 0 結束，只印一行 `check-scenario-coverage: inputs OK`，不查任何 issue

#### Scenario: 機器可讀的輸出

- **WHEN** 開發者以 JSON 輸出參數執行對照檢查器
- **THEN** 輸出是一個 JSON 物件，含 `pages`（每頁摘要）、`findings`（每則發現的種類、ID、檔名、行號、issue 與說明）與 `totalFindings`

### Requirement: 對照檢查在 CI 的位置

CI 的 `specs` job SHALL 在每張 pull request 執行對照檢查器的回歸測試、只驗輸入的模式，以及以合併前的基準版本為比較基準的規格結構檢查；三者任一失敗 MUST 讓 `specs` job 失敗。CI SHALL 另有一律執行的 `scenario-coverage` job 印出完整對照報告，報告中的發現 MUST NOT 讓它失敗。對照檢查器 MUST NOT 加進 pre-commit 路由。回歸測試 MUST NOT 連網路。

來源：issue #820 §任務項目 第 4、7 項；#813「維護者裁定（2026-11-28）」第 6 項；testing-agent-rules T9；`AGENTS.md` Hard Rule 8；clarification Q2、Q3。

#### Scenario: 檢查器回歸測試失敗時 specs job 失敗

- **WHEN** PR 讓對照檢查器在 ledger 缺 `issue` 時不再以 2 結束
- **THEN** CI 的 `specs` job 在對照檢查器回歸測試那一步失敗

#### Scenario: 重排 ID 的 PR 在 specs job 失敗

- **WHEN** PR 把 01-01 已發出的 `01-01-S04` 改發給另一個 Scenario
- **THEN** CI 的 `specs` job 在規格結構檢查那一步失敗，輸出指出換號的 Scenario

#### Scenario: ledger 壞掉的 PR 在 specs job 失敗

- **WHEN** PR 讓 `scenario-ledger.json` 不是合法 JSON
- **THEN** CI 的 `specs` job 在只驗輸入那一步以結束碼 2 失敗

#### Scenario: 有涵蓋缺口的 PR 不被擋

- **WHEN** PR 刪掉一個標了 `[01-01-S03]` 的測試，使 `01-01-S03` 沒對到，其餘檢查都通過
- **THEN** CI 的 `scenario-coverage` job 成功，job 的輸出有 01-01 的 `UNMATCHED` 收合行，其中的序號範圍含 `S03`

#### Scenario: 回歸測試不對外查詢

- **WHEN** 在沒有網路、沒有查詢工具的環境執行對照檢查器的回歸測試
- **THEN** 全部回歸測試通過，其中預設查詢方式在找不到查詢工具時把每筆豁免判為無法判斷

### Requirement: 01-01 是第一個帶 Scenario ID 的規格頁

規格 01-01 的 §驗收標準 SHALL 有 ID 欄，51 列依列序為 `01-01-S01`～`01-01-S51`，Given／When／Then 與 Scenario 名稱 MUST 與加欄前一字不差。01-01 每條驗收標準 MUST 有標註或有效豁免；在 S46 的接手 issue 仍開著、S46 尚無測試時，對照報告的 01-01 摘要 MUST 為 51 條、涵蓋 50、部分 0、豁免 1、沒對到 0、無法判斷 0，且沒有任何屬於 01-01 的發現。

來源：issue #820 §任務項目 第 1、2、5 項；#813「spike 結果」§盤點結果；#813「維護者裁定（2026-11-28）」第 2、6 項；clarification Q3。

#### Scenario: 01-01 試跑的摘要與基準一致

- **WHEN** #726 開著，在 repo 根目錄帶 `--page 01-01` 執行對照檢查器
- **THEN** 輸出含 `01-01  51 scenarios  covered 50  partial 0  exempt 1  unmatched 0  undetermined 0`，最後一行以 `check-scenario-coverage: 0 finding(s) shown of` 開頭，以 0 結束

#### Scenario: 01-01 加欄不改條文

- **WHEN** 比較 01-01 加上 ID 欄前後的 §驗收標準
- **THEN** 每一列去掉 ID 那一格後與加欄前完全相同，列數仍為 51

### Requirement: 撰寫規則與移交流程反映 Scenario ID

`spec-writing` 的規格頁範本 SHALL 以 `| ID | Scenario | Given | When | Then |` 為 §驗收標準 表頭，writing-guide SHALL 寫明 ID 的編號規則（只增不重排、刪除以「刪除 `NN-NN-Snn`」加原名稱記入 §變更紀錄、改名時在新增的變更紀錄列寫出完整 ID、新頁從 ID 欄開始）。`testing-agent-rules.mdx` SHALL 寫明前綴寫法、Vitest 只在唯一完整驗證時標 ID 的一般規則、主責層由 ledger 的 `owner` 記錄，附錄把 trendlink-portal 的 ledger 標為採用輕量版並附查證的 sha 與日期。clarification、驗收與歸檔的流程文件 SHALL 要求該頁已有 ID 欄時把移出或部分驗證寫進 ledger。

來源：issue #820 §任務項目 第 3、6、7、8 項；#813「維護者裁定（2026-11-28）」第 2、7 項；testing-agent-rules T3；clarification Q5、Q7。

#### Scenario: 新規格頁的範本帶 ID 欄

- **WHEN** 讀 `spec-writing` 規格頁範本的 §驗收標準
- **THEN** 表頭是 `| ID | Scenario | Given | When | Then |`，範例列的 ID 是 `NN-NN-S01` 的形式

#### Scenario: writing-guide 寫明刪除與改名的固定寫法

- **WHEN** 讀 writing-guide §驗收標準 的 ID 欄編號規則與 §變更標示 中只改名稱那一條
- **THEN** 刪除寫成「刪除 `NN-NN-Snn`」加原名稱、記在這次新增的 §變更紀錄 列；改名時新增的那一列寫出完整 ID 與新舊名稱；並寫明這兩條檢查分不出真改名與換了一條，也看不到同一張 PR 內各 commit 的中間狀態

#### Scenario: Vitest 標 ID 的規則不再限於試跑

- **WHEN** 讀 `testing-agent-rules.mdx` T3 摺疊區塊中關於 Vitest 的條文與決策紀錄
- **THEN** T3 摺疊區塊寫 Vitest 只在它是唯一完整驗證該條 Then 的測試時才標 ID、沒有「01-01 試跑期間」的限定；決策紀錄有一列寫明改為一般規則（2026-11-29 那一列保留為歷史）

#### Scenario: 附錄改為採用輕量版

- **WHEN** 讀 `testing-agent-rules.mdx` 附錄中 trendlink-portal `testing-ledger.yaml` 那一列
- **THEN** 它寫「採用輕量版：只借 owner layer 與 ledger 概念」，附一個 40 位的 commit sha 與查證日期，且不再寫「不採用」

#### Scenario: 移出本次的驗收標準要寫 ledger

- **WHEN** 讀 clarification 範本的「移出本次的驗收標準」段與 `clarify` 技能的對應說明
- **THEN** 兩處都寫明：規格頁已有 ID 欄時，為每條移出的驗收標準在 `scenario-ledger.json` 寫一筆 `status` 為 `moved`、`issue` 為接手 issue 的紀錄

#### Scenario: 部分驗證要寫 ledger

- **WHEN** 讀 `acceptance-verifier` 的覆蓋表說明
- **THEN** 它寫明：規格頁已有 ID 欄、標「部分驗證 → #N」時，在 `scenario-ledger.json` 寫一筆 `status` 為 `partial`、`issue` 為 N 的紀錄

### Requirement: 已定案的規格頁都帶 ID 欄

`docs/specs/` 中狀態為「已定案」的每一頁規格，§驗收標準 SHALL 以 `| ID | Scenario | Given | When | Then |` 為表頭，ID 依列序從 `NN-NN-S01` 起連號。01-02～07-04 這 19 頁加欄時，每一列的 Scenario 名稱與 Given／When／Then MUST 與加欄前一字不差，列數 MUST 不變；加欄那一次在 §變更紀錄 新增的那一列 MUST NOT 寫出本頁的任何 Scenario ID。

來源：issue #820 §任務項目 第 2 項；#820「第二批認領」留言的維護者裁定（2026-11-30）；試跑 clarification Q3、Q12；clarification Q1、T1、T3。

#### Scenario: 推出後已定案的規格頁都有 ID 欄

- **WHEN** 讀 `docs/specs/` 各模組 `index.mdx` 標為「已定案」的 20 頁規格
- **THEN** 每一頁的 §驗收標準 表頭都是 `| ID | Scenario | Given | When | Then |`，第 k 列的 ID 數值為 k（例：03-03 第 100 列是 `03-03-S100`，第 9 列是 `03-03-S09`）

#### Scenario: 19 頁加欄不改條文

- **WHEN** 以加欄前的 `origin/main` 為準，逐頁比較 01-02～07-04 的 §驗收標準
- **THEN** 每一頁的列數相同、表頭去掉 `ID` 後相同、每一列去掉 ID 那一格後逐格相同（比較前去掉每格前後空白）

#### Scenario: 19 頁第一次加上 ID 欄時結構檢查照樣通過

- **WHEN** 以加欄前的版本為比較基準執行規格結構檢查，19 頁都是第一次加上 ID 欄
- **THEN** 檢查以 0 結束，不對這 19 頁報任何只增不重排、改名或刪除紀錄的錯誤

#### Scenario: 加欄的變更紀錄不列 ID 範圍

- **WHEN** 讀 19 頁中任一頁在加欄那一次新增的 §變更紀錄 列
- **THEN** 該列寫明只加 ID 欄、無新決議、條文一字未改與列數，且不含任何 `NN-NN-S<n>` 形式的本頁 ID

#### Scenario: 推出後對照報告涵蓋全部 20 頁且不擋 CI

- **WHEN** 推出完成後，在 repo 根目錄執行對照檢查器
- **THEN** 報告有 20 行每頁摘要，每頁的 Scenario 數等於該頁 §驗收標準 的列數，檢查器以 0 結束

### Requirement: 文字報告依頁收合沒對到的條目

對照檢查器的文字報告在沒有指定 `--expand` 時，SHALL 把同一頁的 `UNMATCHED` 收合成一行，寫出頁碼、沒對到的條數、該頁總條數，以及以數值排序、連續號壓成範圍的 ID 序號（例 `S01–S20, S25`）；其他種類的發現 MUST 照舊逐則列出。指定 `--expand` 時 `UNMATCHED` MUST 逐則列出。收合只改行數：每條的判定、摘要計數與最後一行的發現總數（逐則計）MUST 與 `--expand` 時相同，`--json` MUST NOT 收合。

來源：issue #820 §任務項目 第 4 項（先只報告）；#820「第二批認領」留言的維護者裁定（2026-11-30）；clarification Q3、Q4、Q6。

#### Scenario: 同一頁的沒對到收合成一行

- **WHEN** 規格 02-01 有 90 條，其中 `02-01-S14`～`02-01-S20`、`02-01-S25`、`02-01-S31`～`02-01-S90` 沒有標註也沒有有效豁免，不帶 `--expand` 執行對照檢查器
- **THEN** 報告恰有一行以 `UNMATCHED` 開頭且屬於 02-01 的發現行，內容含 `02-01`、`68 of 90` 與 `S14–S20, S25, S31–S90`，報告中沒有 `UNMATCHED` 開頭、單獨寫出 `02-01-S14` 的行

#### Scenario: 其他種類照舊逐則列出

- **WHEN** 同一次執行中有兩則 `NO_OWNER`（`01-02-S07`、`01-02-S09`），不帶 `--expand`
- **THEN** 報告有兩行 `NO_OWNER`，分別寫出 `01-02-S07` 與 `01-02-S09`

#### Scenario: 指定 expand 時逐則列出沒對到的條目

- **WHEN** 規格 01-01 只有 `01-01-S12` 沒對到，帶 `--expand` 執行對照檢查器
- **THEN** 報告有一行 `UNMATCHED` 寫出 `01-01-S12` 與它的 Scenario 名稱，沒有收合格式的 `of 51` 那一行

#### Scenario: 收合不改變發現總數

- **WHEN** 在同一份 repo 上分別不帶參數、帶 `--expand`、帶 `--json` 執行對照檢查器
- **THEN** 前兩次最後一行的 `N finding(s)` 相同，且等於 `--json` 輸出中 `findings` 的長度；三次的每頁摘要計數相同

### Requirement: 對照報告可依頁與種類篩選

對照檢查器 SHALL 接受 `--page <NN-NN[,NN-NN…]>` 只看這些頁、`--kind <KIND[,KIND…]>` 只看這些種類的發現。`--page` 同時篩選每頁摘要與發現，`--kind` 只篩選發現、不影響摘要。發現的頁以其 ID 判斷；`UNKNOWN_ID` 以標籤的頁碼、`LEDGER_UNKNOWN_ID` 以 ledger 那筆 `id` 的頁碼判斷；`MALFORMED` 讀得出 `NN-NN` 頁碼時依該頁碼判斷，讀不出時一律保留。有任一篩選時，文字報告最後一行 MUST 為 `check-scenario-coverage: N finding(s) shown of M`，M 是篩選前的發現總數。篩選 MUST 同樣套用到 `--json`，`--json` 頂層 MUST 有 `totalFindings`（篩選前的總數）。篩選不改變結束碼。

來源：clarification Q3、T5；issue #820 §任務項目 第 4 項。

#### Scenario: 只看一頁

- **WHEN** 帶 `--page 02-01` 執行對照檢查器
- **THEN** 報告只有 02-01 的摘要列，發現只含 ID 屬於 02-01 的條目，最後一行是 `check-scenario-coverage: N finding(s) shown of M`，M 大於或等於 N，檢查器以 0 結束

#### Scenario: 只看某些種類

- **WHEN** 帶 `--kind NO_OWNER,EXPIRED` 執行對照檢查器
- **THEN** 每一頁的摘要都在，發現只有 `NO_OWNER` 與 `EXPIRED` 兩種，最後一行是 `N finding(s) shown of M`

#### Scenario: JSON 輸出套用篩選且附總數

- **WHEN** 帶 `--json --page 01-01` 執行對照檢查器，報告全體共有 M 則發現
- **THEN** 輸出的 `pages` 只有 01-01 一筆，`findings` 只含 ID 屬於 01-01 的發現且不收合，`totalFindings` 等於 M

#### Scenario: 沒有 ID 的發現依標籤歸頁

- **WHEN** 有一則 `UNKNOWN_ID`（測試標了 `[02-01-S999]`）、一則 `LEDGER_UNKNOWN_ID`（ledger 的 `id` 為 `01-01-S88`）、一則標籤寫成 `[1-1-S7]`、讀不出 `NN-NN` 頁碼的 `MALFORMED`，帶 `--page 02-01` 執行對照檢查器
- **THEN** 報告保留 `[02-01-S999]` 的 `UNKNOWN_ID` 與 `[1-1-S7]` 的 `MALFORMED`，不含 `01-01-S88` 的 `LEDGER_UNKNOWN_ID`

#### Scenario: 讀得出頁碼的格式不合標籤依頁篩選

- **WHEN** 有一則標籤寫成 `[01-01-S7]` 的 `MALFORMED`（頁碼 01-01 讀得出來），帶 `--page 02-01` 執行對照檢查器
- **THEN** 報告不含這則 `MALFORMED`；改帶 `--page 01-01` 時報告含這則 `MALFORMED`

#### Scenario: 沒有篩選時最後一行不變

- **WHEN** 不帶 `--page`、`--kind` 執行對照檢查器
- **THEN** 最後一行是 `check-scenario-coverage: N finding(s)`，沒有 `shown of`

### Requirement: 改名時這次新增的變更紀錄要寫出 ID

規格結構檢查在指定比較基準、且該頁在基準與現在都有 ID 欄時，若同一個 ID 的 Scenario 名稱與基準不同，這次新增的 §變更紀錄 列（現在的變更紀錄扣掉基準已有的列）SHALL 寫出該完整 ID；沒有寫出時 MUST 以非 0 結束，輸出指出 ID、舊名稱與新名稱。基準的變更紀錄早已提過同一個 ID，不算這次的紀錄。沒有指定比較基準時不執行此檢查。

來源：issue #820 §任務項目 第 8 項（PR #850 code review 殘留風險）；clarification Q7。

#### Scenario: 改名卻沒有在新增的變更紀錄寫出 ID

- **WHEN** 基準版本的 `02-01-S05` 叫「甲」，現在同一個 ID 改名為「乙」，這次新增的 §變更紀錄 列都沒有 `02-01-S05`
- **THEN** 帶基準執行的規格結構檢查以非 0 結束，輸出含 `Scenario 02-01-S05 was renamed from "甲" to "乙"; record 02-01-S05 in a new row of ## 變更紀錄`

#### Scenario: 改名並在新增的列寫出 ID 照樣通過

- **WHEN** 同上，但這次新增的一列 §變更紀錄 寫著 `02-01-S05` 由「甲」改名為「乙」
- **THEN** 帶基準執行的規格結構檢查以 0 結束

#### Scenario: 只有舊的變更紀錄提過該 ID 時仍要求記錄

- **WHEN** 基準版本的 §變更紀錄 已有一列提到 `02-01-S05`，這次又把 `02-01-S05` 改名，但沒有新增任何寫出 `02-01-S05` 的列
- **THEN** 帶基準執行的規格結構檢查以非 0 結束，輸出要求在新的一列記下 `02-01-S05`

#### Scenario: 沒給基準時不執行改名檢查

- **WHEN** 不帶比較基準執行規格結構檢查，某頁有一列與 `main` 相比改了名、沒有新增變更紀錄
- **THEN** 檢查不報改名的錯誤，輸出照舊含 `append-only rules not checked (no --base)`

### Requirement: 記為刪除的 ID 不得仍在表上

規格結構檢查在指定比較基準、且該頁在基準與現在都有 ID 欄時，這次新增的 §變更紀錄 列以固定寫法「刪除 `NN-NN-Snn`」記錄的本頁 ID，SHALL NOT 仍出現在現在的 §驗收標準 表上（以頁碼加數值判斷同號）；出現時 MUST 以非 0 結束，輸出要求改發新號。此檢查無法分辨沒有記錄刪除的重發，也看不到同一張 PR 內各 commit 的中間狀態。

來源：issue #820 §任務項目 第 8 項；clarification Q7。

#### Scenario: 記了刪除又重用同號

- **WHEN** 這次新增的一列 §變更紀錄 寫「刪除 `02-01-S05`」，而現在的 §驗收標準 仍有一列 ID 為 `02-01-S05`（名稱已換成另一條）
- **THEN** 帶基準執行的規格結構檢查以非 0 結束，輸出含 `ID 02-01-S05 is recorded as removed in ## 變更紀錄 but is still in the table; issue a new number instead`

#### Scenario: 位數不同的同號也算重用

- **WHEN** 這次新增的一列寫「刪除 `02-01-S05`」，現在的表上有一列 ID 為 `02-01-S005`
- **THEN** 帶基準執行的規格結構檢查以非 0 結束，指出 `02-01-S05` 已記為刪除

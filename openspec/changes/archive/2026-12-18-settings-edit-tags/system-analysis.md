# System Analysis

本文件是 change `settings-edit-tags`（issue #1114，`[Bug] 03-03: S336–S342 驗收列沒有對應的測試標籤`）的系統分析。規格 03-03 在 2026-12-16（#1092）新增 S336–S342 七條驗收列，對應的行為已由 #764（已歸檔 change `openspec/changes/archive/2026-12-17-task-settings-edit/`）實作並合併（PR #1113），但沒有任何測試帶這七個 ID。本 change **不新增行為**，只做三件事：逐列確認既有測試是否完整驗證 Then、補 ID 標籤、補缺的測試。以下逐列盤點的結果是 `sd`、`planner` 的脈絡基準。

## 需求依據

依 `openspec/config.yaml` 的需求依據順序：角色、權限上限以 PRD 為準；業務規則以規格 03-03 為準；其次是 issue 上的維護者裁定。

| 來源                                                          | 章節／編號                                                                                                | 摘要（一句）                                                       |
| :------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------- |
| `docs/specs/03-task-management/03-task-detail.mdx`            | §驗收標準 03-03-S336、S337、S338、S339、S340、S341、S342                                                  | 本 change 唯一的驗收對象，七列的 Then 逐字見「逐列盤點」           |
| 規格 03-03                                                    | §調整任務設定 › 設定分頁的區塊導覽與編輯 第 14 條（S336、S337、S338）、第 20 條（S339）、第 22 條（S342） | 未儲存離開的三種問法、影響確認只在改任務類型或資料集時問、必填紅星 |
| 規格 03-03                                                    | §調整任務設定 › 基本資料 第 10、11 條（S340）                                                             | 對話串存成「沒有」後再進編輯維持關閉、不自動打開也不預填           |
| 規格 03-03                                                    | §調整任務設定 › 標記設定 第 1 條（S341）、第 6 條（S342）                                                 | 檔名套用並儲存後寫入、手動改仍保留；摘要列必填欄位的紅星           |
| 規格 03-03                                                    | §已確認決議 Q63（S336–S338）、Q65（S339）、Q66（S342）、Q69（S340）、Q70（S341）                          | 維護者 2026-12-16 裁定，來源 #1092                                 |
| 規格 07-02                                                    | §驗收標準 07-02-S85「任務詳情的設定編輯算未儲存」                                                         | 與 S336 同一個行為的工作頁籤端規格，既有測試帶的是這個 ID          |
| 規格 03-03                                                    | §驗收標準 03-03-S87–S92、S100、S103、S111（既有已帶標籤的鄰近列）                                         | 判斷既有測試落在哪一列、避免重複標籤                               |
| `scenario-ledger.json`、`scripts/check-scenario-coverage.mjs` | 檔頭說明、`TAG_RE`、`LOCATIONS`、`KINDS`                                                                  | 標籤格式、掃描位置、例外項目規則                                   |
| `docs/development/rules/testing-agent-rules.mdx`              | T1（位置）、T3（Scenario 對照報告）                                                                       | 測試位置與對照報告是「只報告、不是 gate」                          |
| `openspec/changes/archive/2026-12-17-task-settings-edit/`     | `design.md` ledger 表（S95、S96、S114、S154 moved；S92、S93、S99、S115 partial）、`acceptance.md`         | 前一輪如何處理「部分驗證」，本 change 沿用同一做法                 |
| issue #1114 本文                                              | 驗收條件三項                                                                                              | 逐條確認、七條都帶標籤、03-03 實作進度格補上七條                   |
| `AGENTS.md`                                                   | Hard Rule 6、Size gate、Spec delivery progress                                                            | 本 change 7 條在 75 條門檻內；進度格由 `ops` 在同一 PR 更新        |

## 範圍

- 這次包含：
  - 03-03-S336–S342 七列：逐列確認既有 Vitest 與 e2e 是否完整驗證 Then，完整的補 ID 標籤，不完整或沒有的補測試。
  - 必要時在 `scenario-ledger.json` 為仍無法完整驗證的列補 `partial`／`moved` 項目（見待決問題 1、2）。
  - 03-03 模組索引「實作進度」格補上這七條（`ops` 依 AGENTS.md「Spec delivery progress」）。
- 這次不包含：
  - 任何產品程式變更：行為已由 #764 實作；若補測試時發現行為與 Then 不符，依「故障照樣停下」處理，另開 issue，不在本 change 內修。
  - `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`。
  - 資料集檔案讀取與對話串偵測（#737 範圍，見待決問題 1）。
  - 其他 03-03 未對應列（S29–S47 等 165 條 unmatched）。

## 業務流程

規格 03-03 的 §業務流程只有「進入任務詳情」「審核員看到的任務詳情」「看自己的工時」三段；**設定分頁的編輯、儲存、離開沒有業務流程章節**，這是既有缺漏（見待決問題 6），不在本文件另畫一份。本 change 不新增行為，也不涉及多份規格的串接，故不畫串接圖。

| 規格       | 業務流程                 | 本次涉及                                                             |
| :--------- | :----------------------- | :------------------------------------------------------------------- |
| 規格 03-03 | §業務流程 `進入任務詳情` | 不涉及（前置：專案負責人已進到設定分頁）                             |
| 規格 03-03 | 設定分頁編輯流程         | 規格書無此流程，行為出處為 §調整任務設定 第 11–20 條，詳見待決問題 6 |
| 規格 07-02 | §未儲存保護              | S336 的工作頁籤關閉問法與 S337 的切頁籤保留（引用，不重畫）          |

## 角色與權限

七列的 Given 都是「專案負責人」在草稿任務編輯；審核員沒有編輯入口（規格 03-03 §誰能編輯、什麼時候能編輯），不在本 change 驗證範圍（既有「審核員的設定分頁沒有編輯入口」等測試已涵蓋，見 `settings-tab.test.tsx:114`）。

| 動作                                                           | 專案負責人（草稿任務） | 審核員                   |
| :------------------------------------------------------------- | :--------------------- | :----------------------- |
| 進入區塊編輯、改內容                                           | 可                     | 不出現入口               |
| 關閉／切換工作頁籤、重新整理時被問或保留內容                   | 適用（S336–S338）      | 不會有編輯中內容，不適用 |
| 只改標記設定後儲存（S339）、對話串（S340）、設定檔檔名（S341） | 可                     | 不可                     |
| 看摘要列紅星（S342）                                           | 看得到（檢視狀態）     | 看得到（唯讀）           |

## 逐列盤點

標籤格式依 `scripts/check-scenario-coverage.mjs`：`[NN-NN-S<n>]` 寫在測試名稱字串開頭引號之後，可連寫多個（例：`"[07-02-S85][03-03-S336] …"`）；掃描位置為 `frontend/src/**/*.test.ts(x)`、`e2e/**/*.spec.ts` 與 `backend/tests/{unit,integration}/**/test_*.py`。一個 ID 出現在兩個以上位置時，ledger 要有 `owner`；完整驗證不足時才用 `partial`／`moved` 加 issue 編號。目前 `grep` 七個 ID 在 e2e、frontend/src、backend/tests 與 ledger 都是 0 筆，`node scripts/check-scenario-coverage.mjs --offline --page 03-03` 列 S336–S342 為 UNMATCHED。

判定：**完整** = 既有測試的斷言涵蓋 Then 的每個子句；**部分** = 只涵蓋其中一部分；**無** = 沒有測試涵蓋。

| ID         | Then（逐字）                                             | 既有測試                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 判定                   | 缺口                                                                                                                                                                                                                                                                                                                       |
| :--------- | :------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 03-03-S336 | 出現頁內確認對話框；選繼續編輯就留在這個頁籤，內容都還在 | e2e `e2e/task-management/task-settings-edit.spec.ts:228`（目前標 `[07-02-S85]`）：改名後關工作頁籤 → 對話框出現（:233）→ 按「取消」→ 頁籤仍在（:236）且 `nameField` 仍為改過的值（:237）；再關 → 「放棄變更」關閉。另有 `frontend/src/features/task-management/task-detail/settings/settings-leave-dialog.test.tsx:132`（單元，殼層關閉問題走同一對話框，確認放棄）                                                                                                                                                                                                                                                                                                                          | 完整                   | 無；補上 `[03-03-S336]` 標籤即可。需決定：與 07-02-S85 是否共用同一測試（待決問題 3）                                                                                                                                                                                                                                      |
| 03-03-S337 | 沒有詢問；切回來時編輯狀態與改過的內容都還在             | e2e `task-settings-edit.spec.ts:198`（無標籤，名稱「點側欄不問且切回時內容還在」）：改名 → 點側欄「儀表板」→ 無對話框（:204）→ 點回詳情頁籤 → `nameField` 為「改到一半」（:209）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 完整                   | 補 `[03-03-S337]` 標籤。「編輯狀態」只用欄位值仍在間接證明（輸入框還在即在編輯狀態），可加一條「儲存」按鈕可見的斷言讓 Then 的「編輯狀態」更直接                                                                                                                                                                           |
| 03-03-S338 | 由瀏覽器先問一次，沒有直接遺失內容                       | e2e `task-settings-edit.spec.ts:212`（無標籤，名稱「重新整理由瀏覽器先問」）：沒改過重新整理 → 問 0 次（:219–221）；改過重新整理 → `beforeunload` 問 1 次（:225–226）。單元 `frontend/src/pages/task-management-task-detail/use-task-detail-unsaved.test.ts:93`：只在有變更時註冊 `beforeunload`、無變更時不問                                                                                                                                                                                                                                                                                                                                                                               | 部分                   | `answerUnload`（:92–100）對話框一律 `accept`，所以只證明「問了一次」；Then 的「沒有直接遺失內容」（使用者選留在頁面時內容還在，即 `dismiss`）沒有任何斷言。需補一條 dismiss 後內容仍在的 e2e（可併入同一測試或另立）                                                                                                       |
| 03-03-S339 | 直接儲存，沒有出現影響確認                               | 單元 `frontend/src/features/task-management/task-detail/settings/label-settings/label-settings-section.test.tsx:102`：套用後儲存 → 回到檢視（焦點在「編輯標記設定」，:110–112）並通知「標記設定已更新」（:117–119），但**沒有斷言沒出現影響對話框，也沒有斷言沒呼叫影響檢查**。`label-settings/use-label-settings-save.ts:7` 註解「there is no impact question」，`impact-plan.test.ts:27` 驗名稱／欄位角色／對話串不觸發檢查（屬基本資料，不是標記設定）。`basic-info-section.test.tsx:147` 驗「只改名稱不問」（`impact.requests()` 長度 0，:158），同樣是基本資料。e2e 沒有「只改標記設定後儲存」的旅程（`task-settings-edit.spec.ts:398` 起的標記設定編輯測試只有錯誤路徑、套用、不儲存） | 部分                   | 標記設定的儲存路徑沒有斷言「無影響確認」。需補單元（沿用 `impactHandler`，斷言 `impact.requests()` 為 0 且無 `alertdialog`）；e2e 補一條改標籤→套用→儲存→直接回檢視、無影響對話框的旅程                                                                                                                                    |
| 03-03-S340 | 對話串開關是關的，沒有預填任何對應                       | e2e `task-settings-edit.spec.ts:310`（標 `[03-03-S100]`）：取消提議後儲存 → `threadFields` 為 null（:321）→ 再進編輯 → `dialogue-fields-block` 數量 0（:323）。單元 `basic-info/basic-info-editor.test.tsx:117`：沒存過對應不顯示確認區。實作 `basic-info/basic-info-editor.tsx:154`：`threadFields === null` 時整個確認區不渲染                                                                                                                                                                                                                                                                                                                                                             | 部分（且受 #737 限制） | Then 說「開關是關的」，實作卻是「整個區塊不出現」；規格 Given 是「資料**看起來像**對話串」，而偵測要讀資料列，屬 #737（`archive/.../design.md` S99 `partial`、S114 `moved`）。目前能驗的只有「存成沒有後再編輯不自動打開、不預填」的一半。見待決問題 1                                                                     |
| 03-03-S341 | 「設定檔」那一列仍然是那個檔名                           | `label-settings/label-settings-form.test.ts:73`：`labelConfigBody` 把傳入檔名放進儲存內容；`label-settings-section.test.tsx:123`：套用上傳檔後儲存送出 `configFileName: "labels.yaml"`；`label-settings-section.test.tsx:102`：未上傳時送出 `configFileName: null`。e2e `e2e/task-management/task-settings.spec.ts:234`（`[03-03-S103]`）：已存檔名 `labels.yaml` 時檢視顯示它，但那是檢視，沒有經過「編輯→儲存」。後端 `backend/app/modules/task/task_settings_rules.py:294` 註明檔名為 `None` 時保留既存的，但 `backend/tests/` 沒有測試鎖住這點（只有 `test_task_create_payload.py:174` 的建立端）                                                                                        | 無                     | 沒有任何測試走完「已存檔名 → 視覺設定手動改一個欄位 → 儲存 → 檢視仍是那個檔名」。注意前端編輯起點 `label-settings-section.tsx:42` 的 `fileName` 一律從 `null` 起算，「保留」完全靠後端把 `null` 當作不動；需補 e2e（可用 `e2e/shared/task-settings.ts:342` 的 `storeConfigFileName` 先存檔名）與後端整合測試。見待決問題 4 |
| 03-03-S342 | 只有含必填欄位的那一列標籤旁有紅色 `*`                   | 單元 `label-settings/settings-summary.test.ts:190`：`hasRequiredField` 只在宣告含必填欄位時為 true；實作 `label-settings/label-settings-view.tsx:68` 以它決定每列的 `required`。`settings-fixtures`／`task-new-fixtures.test-helper.ts:141,152` 有 required 為 false／true 的欄位。檢視元件的紅星渲染在 `basic-info/basic-info-view.test.tsx:60`（基本資料，不是標記設定）與 e2e `task-settings.spec.ts:180`（`[03-03-S94]`，基本資料）                                                                                                                                                                                                                                                      | 部分                   | 判斷函式與星號渲染各有測試，但**沒有一條在標記設定檢視狀態、兩種輸出類型（一含必填、一不含）下斷言只有一列有 `*`**。需補單元（`label-settings-view.test.tsx`，沿用 `settings-row-label` 斷言）與 e2e 一條；e2e 要能建出「含必填欄位的輸出類型」，見待決問題 5                                                              |

### 彙整

| 判定 | 列                     | 動作                                                    |
| :--- | :--------------------- | :------------------------------------------------------ |
| 完整 | S336、S337             | 只補標籤（S337 可加一條斷言）                           |
| 部分 | S338、S339、S340、S342 | 補缺的斷言／測試後再貼標籤；S340 的缺口取決於待決問題 1 |
| 無   | S341                   | 補 e2e 與後端整合測試                                   |

## 跨模組依賴

- **#764（已合併）**：所有被驗證的行為來源；本 change 的測試建立在 `settings-section-card`、`use-settings-leave`、`settings-edit-store`、`label-settings`、`basic-info` 既有元件與 `e2e/shared/task-settings.ts` 的 helper 上。
- **規格 07-02（工作頁籤）**：S336 與 07-02-S85 是同一行為；S337 切頁籤保留也屬 07-02 的狀態還原。測試若同時標兩個 ID，ledger 需有 `owner`（見待決問題 3）。
- **#737（資料集匯入）**：S340「資料看起來像對話串」的偵測要讀資料列，本 change 不依賴它完成，但會決定 S340 是否需要 `partial`（待決問題 1）。
- **#766、#1115**：`archive/.../design.md` 中 S157、S91、S121 等 moved／partial 的承接者，與本七列無共用測試。
- **共用資料**：`scenario-ledger.json`（唯一的例外登記處）、`docs/specs/03-task-management/index.mdx` 的實作進度格（`ops` 更新）。
- **同模組鄰近標籤**：`[03-03-S87]`–`[S92]`、`[S100]`、`[S103]`、`[S111]` 已存在於 `task-settings-edit.spec.ts` 與 `task-settings.spec.ts`；新標籤不得誤貼到它們的測試上，也不要複製同一斷言來湊標籤。

## 需求矛盾

- S340 的 Then「對話串開關是關的」與基本資料第 10 條「沒存過也偵測不到對話串的任務**不顯示這一區**」、第 11 條「開關維持關閉」在「存成沒有」的任務上沒有交代清楚：開關關閉的畫面是否仍要顯示確認區，規格只說在「資料看起來像對話串」時才有意義；現行實作在 `threadFields === null` 時整區隱藏（來源：規格 03-03 §基本資料 第 10、11 條、§已確認決議 Q69；`frontend/.../basic-info/basic-info-editor.tsx:154`）。是否為矛盾取決於維護者對 Q69 的原意，記為待決問題 1。
- 規格 07-02-S85 與 03-03-S336 描述同一個關閉頁籤的行為，兩份規格各一列驗收；沒有文件說明由誰擁有測試（見待決問題 3）。
- 其餘無。

## 待決問題

| #   | 問題                                                                                                                                                                                                                                                                                                                                                              | 影響                                                                                                                                                                                                                                                                                                                                                   | 狀態 |
| :-- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 1   | S340 的 Given 是「資料看起來像對話串」，但設定分頁讀不到資料列（偵測屬 #737），現行實作在存成「沒有」後整個確認區不出現，並非「開關是關的」。S340 要驗到什麼程度？（來源：規格 03-03 §驗收標準 S340、§基本資料 第 10、11 條、Q69；`openspec/changes/archive/2026-12-17-task-settings-edit/design.md` S99 `partial`、S114 `moved` → 737）                          | 三條路：(a) 只驗「存成沒有後再進編輯不自動打開也不預填」，貼 `[03-03-S340]` 並在 ledger 登記 `partial` → #737（沿用 S99 做法）；(b) 等 #737 後才完整驗，ledger 登記 `moved` → 737，本 change 不貼標籤；(c) 認定規格要求「顯示且關閉」而實作缺漏，另開 Bug。決定了 S340 的測試內容、ledger 是否新增項目，也牽動 `tasks.md` 與驗收報告的「部分驗證」記載 | 待決 |
| 2   | 「完整驗證」的門檻：S338 與 S339 目前是「部分」，補測試後是否以新測試為準貼標籤？若只想補標籤、不補測試，是否接受在 ledger 登記 `partial`？（來源：issue #1114 驗收條件第 1 項「完整的就補標籤，不完整的補測試」；`scenario-ledger.json` 檔頭）                                                                                                                   | 影響 S338、S339、S341、S342 要新增的測試數量與 change 大小（`tasks.md`、acceptance 的「完整」或「部分」）                                                                                                                                                                                                                                              | 待決 |
| 3   | S336 與 07-02-S85 由同一條 e2e（`task-settings-edit.spec.ts:228`）驗證。該測試要同時帶兩個標籤嗎？ledger 的 `owner` 欄怎麼記？（來源：`scripts/check-scenario-coverage.mjs` 的「兩個以上位置帶同一 ID 要有 owner」規則；規格 07-02 §驗收標準 S85；規格 03-03 S336）                                                                                               | 同一測試帶兩個 ID 在同一位置只算一處，不需要 owner；若另寫一條獨立測試分別標，兩處都要 `owner`。影響 e2e 檔案調整與 ledger 有無新增項目                                                                                                                                                                                                                | 待決 |
| 4   | S341 的「保留檔名」目前由後端把 `configFileName: null` 視為不動（`backend/app/modules/task/task_settings_rules.py:294`、`schemas/settings.py:212`），前端編輯起點固定送 `null`，沒有任何後端測試鎖住這個語意。補的測試放哪一層？只補 e2e，或加後端整合測試？（來源：規格 03-03 §標記設定 第 1 條、Q70；`label-settings-section.tsx:42`；`backend/tests/` 無對應） | 影響本 change 是否動到 `backend/tests/integration/task/`（需要 `backend-developer`）與雙資料庫測試；若只補 e2e，後端的「null 保留」仍無回歸保護                                                                                                                                                                                                        | 待決 |
| 5   | S342 的 e2e 需要一個「輸出類型含必填欄位、另一個不含」的任務；目前 e2e helper（`e2e/shared/task-settings.ts`）能建出的輸出類型組合是否有含必填欄位的？若沒有，只靠單元測試驗證（以 `OPTIONS_ZH` 與宣告資料構造）是否足夠？（來源：規格 03-03 S342 Given「兩種輸出類型，只有一種含必填欄位」；`task-new-fixtures.test-helper.ts:141,152`）                         | 影響 S342 是否需要 e2e，以及是否要擴充 e2e 共用 helper；若不足而又不補，S342 只能 `partial`                                                                                                                                                                                                                                                            | 待決 |
| 6   | 規格 03-03 §業務流程沒有「設定分頁編輯、離開、儲存」的流程，S336–S342 都屬於這段行為。是否建議用 `spec-writing` 補回？（來源：規格 03-03 §業務流程只有三段；本 change 依規則不另畫）                                                                                                                                                                              | 不影響本 change 的測試與標籤；影響後續維護者查證時沒有單一流程可引用。決定後由維護者另開 `spec-writing` 工作，不在此處處理                                                                                                                                                                                                                             | 待決 |
| 7   | 新標籤與 `scenario-ledger.json` 之外，「03-03 實作進度格補上這七條」（issue #1114 第 3 項驗收條件）的格式與判定：若 S340 或 S338 仍是「部分」，進度格寫「已驗」還是「部分，待 #737」？（來源：`AGENTS.md` §Spec delivery progress；`docs/specs/03-task-management/index.mdx` 規格一覽）                                                                           | 影響 `ops` 在同一 PR 填的進度內容與 `acceptance.md` 的規格頁驗收覆蓋表                                                                                                                                                                                                                                                                                 | 待決 |

## 參考檔案

- `docs/specs/03-task-management/03-task-detail.mdx`（§驗收標準 S336–S342；§調整任務設定 第 14、20、22 條；§基本資料 第 10、11 條；§標記設定 第 1、6 條；§已確認決議 Q63、Q65、Q66、Q69、Q70）
- `docs/specs/07-shared/02-workspace-tabs.mdx`（§驗收標準 07-02-S85）
- `scenario-ledger.json`、`scripts/check-scenario-coverage.mjs`、`docs/development/rules/testing-agent-rules.mdx`（T1、T3）
- `e2e/task-management/task-settings-edit.spec.ts`（:198、:212、:228、:310、:347）、`e2e/task-management/task-settings.spec.ts`（:180、:234）、`e2e/shared/task-settings.ts`
- `frontend/src/features/task-management/task-detail/settings/`：`settings-leave-dialog.test.tsx`、`impact-plan.test.ts`、`label-settings/label-settings-section.test.tsx`、`label-settings/label-settings-form.test.ts`、`label-settings/label-settings-view.tsx`／`.test.tsx`、`label-settings/settings-summary.test.ts`、`basic-info/basic-info-editor.tsx`／`.test.tsx`、`basic-info/basic-info-section.test.tsx`、`basic-info/basic-info-view.test.tsx`
- `frontend/src/pages/task-management-task-detail/use-task-detail-unsaved.test.ts`
- `backend/app/modules/task/task_settings_rules.py`、`backend/app/modules/task/schemas/settings.py`、`backend/tests/`（無 `configFileName` 保留的測試）
- `openspec/changes/archive/2026-12-17-task-settings-edit/`（`design.md` ledger 表、`acceptance.md`、`system-analysis.md`）
- issue #1114、#764、#737、#1092

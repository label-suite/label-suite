# Design

## Context

動機見 [proposal.md](./proposal.md)，行為見 `specs/`，裁定見 [clarification.md](./clarification.md)（Q1–Q5）。類別、檢查順序、重設規則與資料表在 [system-design.md](./system-design.md)（下稱 sd），端點在 [api-contract.md](./api-contract.md)，畫面在 [ui-design.md](./ui-design.md)。這裡只寫那幾份沒有寫的做法、取捨與落地順序。

影響做法的現況：

- `output_types.json` 沒有任何指標資料；測試裡有七個檔案自己組輸出類型目錄，欄位改成必填後全部要補。
- `service/settings_update.py` 不計空行與註解有 371 行、`task_settings_rules.py` 有 346 行，上限是 400 行。
- 前端的類型由 `backend/openapi.json` 產生。回應多一個必填欄，測試用的假資料就要跟著補，否則型別檢查不過。
- 目前的 migration head 是 `45b142204bb3`，三個測試檔把它寫死成唯一的 head。

## Goals / Non-Goals

**Goals:**

- #1146、#1147 只要呼叫 `effective_targets` 就得到生效的指標與門檻，不必知道登錄表的格式。
- 每一個 commit 都能建置並通過測試，不會有「舊前端存一次就清掉門檻」的中間狀態。

**Non-Goals:**

- 不替 #783、#784 預留登錄欄位；它們自己在同一個物件上加。
- 不改 `components/` 與 #1162 正在改的檔案（清單在 tasks.md 的共同約定）。

## Decisions

### D1 登錄表擴充既有的輸出類型目錄

`iaa_metric` 是 `output_types.json` 每一項的必填欄，三種狀態用三種寫法（sd D1、D2、§決定）。測試替身不要的時候寫 `None`，不由程式補值。

- **替代方案**：選填、缺了當成「沒有自動指標」。新增輸出類型時漏寫不會有人發現，不採用。
- **替代方案**：另開一個檔案。兩份輸出類型名單要對齊，不採用。

### D2 目錄的來源在依賴注入時決定

`TaskSettingsService` 的建構子多一個選填的 `catalog`，沒給就用正式的目錄；FastAPI 的依賴一律傳 `get_output_type_catalog`（sd §分層與類別）。`guideline_update.py`、`section_update.py`、`settings_update.py` 的組裝函式也會建立這個 service，三處都要傳同一份，否則替換目錄的測試會在讀回時看到正式的門檻。

- **為什麼要選填**：既有的故障注入測試以 `FailingReader(db)` 建立它，不必為此改簽章。

### D3 門檻的重設算在 `agreement_targets.py`

`ThresholdReset` 與「哪些門檻會變」的函式放 `agreement_targets.py`，`plan_resets` 只負責合成 `ResetPlan`（sd §重設）。`settings_update.py` 只收 `ResetPlan` 的結果，不自己算標記。

- **為什麼**：生效門檻的規則集中在一個檔案，兩個接近 400 行上限的檔案也不必拆。

### D4 畫面取兩位小數用 `Intl.NumberFormat`

三種格式都放 `settings/sampling/agreement-rows.ts`，都用 `Intl.NumberFormat`：

| 用在                 | 小數位數         | 例                            |
| :------------------- | :--------------- | :---------------------------- |
| 檢視、輸入框的提示值 | 剛好兩位         | 0.745 → `0.75`                |
| 影響確認             | 至少兩位、不進位 | 0.9 → `0.90`、0.798 → `0.798` |
| 輸入框的初值         | 不補也不進位     | 1e-7 → `0.0000001`            |

- **為什麼不用 `toFixed(2)`**：它把 0.745 寫成 `0.74`、0.285 寫成 `0.28`（clarification P3）。測試帶這兩個值。
- 「不進位」要把 `maximumFractionDigits` 設成 100。設 20 時 1e-22 會變成 `0`。100 是這個 API 的上限，小於 1e-100 的值仍會顯示成 `0`，接受。初值固定用 `en-US` 而且不分組，讓它一定通過自己的檢查。

### D5 草稿以輸出類型為鍵，送出時才變成清單

`SamplingValues` 多一個以輸出類型為鍵的字串表，存打的字。送出時依任務的順序只列「能填而且不是空的」類型；錯誤也以輸出類型為鍵。平台回的序號以**送出的那一份清單**對回輸出類型（api-contract §updateTaskSampling），所以儲存的流程要留著送出的內容，不能用目前的草稿重算。

- **哪些寫法算數字**：去掉前後空白後，只有數字與至多一個小數點，至少一個數字，也就是 `^(\d+(\.\d*)?|\.\d+)$`，而且值在 0 到 1。`.5`、`1.` 合格；`+0.5`、`-0`、`1e-1`、`0,5` 不合格。帶符號或指數的一律擋，不替使用者解讀。
- **替代方案**：草稿直接用陣列。第一個類型留空時序號會錯一格，不採用。

### D6 重設標示以屬性傳進指標列

`SamplingResetTag` 在 `sampling-view.tsx`，而 `sampling-view.tsx` 會用到 `AgreementMetricRows`。讓指標列自己 import 標示會形成循環，所以由 `SamplingView` 傳一個畫出標示的函式進去。元件位置不變（ui-design §元件樹）。

### D7 影響確認的類型名稱由呼叫端給

`impactRows` 多收一個「輸出類型 → 名稱」的查詢，由 `basic-info-section.tsx` 從設定選項組出來傳給 `SaveImpactDialog`。查詢用全部選項，不用任務目前的選擇，因為新勾的類型還不在任務裡（ui-design §影響確認與重設標示）。

### D8 契約與唯一的用戶端在同一個 commit 改

`agreementThresholds` 必填，所以加上它的那個 commit 也要改前端與 E2E 的呼叫。那時編輯畫面還沒有輸入框，前端先把讀到的目標門檻原樣送回，改抽樣筆數不會清掉門檻。`resets` 變成兩種項目時，影響確認對話框也在同一個 commit 畫出新的列，不留「有門檻被重設但沒列出來」的中間狀態。

### D9 測試策略

| 層                       | 驗什麼                                                                   |
| :----------------------- | :----------------------------------------------------------------------- |
| 後端 unit                | 登錄內容的檢查、`effective_targets`、門檻檢查、`plan_resets`             |
| 後端 integration（兩庫） | 欄位與 migration、讀寫、S127、全有或全無、重設、權限與答案隔離、替換目錄 |
| Vitest                   | 三種格式、三種狀態、草稿與序號對應、錯誤與焦點、對話框的列               |
| Playwright               | S121、S91、S125、S126、S148、S151、重設流程、兩種寬度、腳本量不到的樣式  |

- **S127** 只走 API，ID 標在後端 integration。
- **S128** 需要換一份登錄內容，真實環境做不到：後端以替換目錄驗「補登後就能讀到、存得進去」，畫面由 Vitest 以補登後的回應驗輸入框與提示值，ID 標在 Vitest。
- 標記員的負向測試帶可辨認的門檻 `0.4321`，並以負責人讀得到它當對照，證明搜尋會失敗。

### D10 文件

常駐文件已在規劃時寫入並標「規劃」，由寫那段程式的角色在自己的 task 內校正成現況。不另開文件群組。

## Risks / Trade-offs

- **[migration 退回會遺失已填的目標門檻]** → 結構可逆，資料不可逆；migration 的說明寫明，退回前先匯出 `task.id` 與 `target_agreement_overrides`。
- **[兩種資料庫的 JSON 數字不同]** → 在兩庫各存讀 `0`、`1`、`0.755`、`1e-7`；`-0.0` 在儲存前正規化成 `0.0`（sd §精度）。
- **[填過的門檻被清掉而沒有列出]** → clarification §接受的行為；spec 有兩條 Scenario 寫明。
- **[比對腳本還在 #1170，沒有合併]** → 合併後在本分支執行；仍未合併時，從那個 worktree 執行並指向本單的對照檔，不把腳本複製進本單。
- **[migration head 可能被別的單先用掉]** → 併入 `origin/main` 後確認只有一個 head，必要時改 `down_revision`。

## Migration Plan

1. 部署時先跑 migration：`task` 加一欄、伺服器預設 `{}`，兩種資料庫都不重建資料表。舊版程式不認得這一欄，照常運作。
2. 後端與前端一起上線。只上後端時，舊前端儲存抽樣設定會得到 `422`，不會清掉資料。
3. 退回：先退程式，再視需要 downgrade 一版。`reset_setting_keys` 裡多出來的鍵不清，舊版程式會略過。

# Spec Delta

## ADDED Requirements

### Requirement: 頭像候選滿二十四小時後才可回收

頭像回收 SHALL 以候選的解除引用時間起算 24 小時，只有期限已到且目前帳號未引用該物件時才可刪除實體檔。執行當下尚未滿 24 小時的候選 MUST 保留；任何重試 MUST NOT 提早期限。刪除前系統 SHALL 重新核對目前頭像參照。

來源：規格 01-04 §個人資料 › 頭像、Scenario「並行儲存或結果未確認」；Issue #916 驗收條件第 1、2 項；`clarification.md` Q2、Q3。

#### Scenario: 二十三小時五十九分時不刪除

- **WHEN** 在 SQLite 與 PostgreSQL 各以注入的時鐘執行一次：候選的解除引用時間距現在 23 小時 59 分，每日頭像回收工作執行
- **THEN** 候選與實體檔都仍存在，執行紀錄的刪除數為 0

#### Scenario: 滿二十四小時後刪除已解除引用的檔案

- **WHEN** 在 SQLite 與 PostgreSQL 各以注入的時鐘執行一次：候選的解除引用時間距現在恰好 24 小時，目前頭像參照不是候選物件，每日頭像回收工作執行
- **THEN** 候選與實體檔都不存在，執行紀錄的刪除數為 1

#### Scenario: 使用者把候選物件設回頭像時不刪除

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：每日頭像回收工作處理候選時，目前頭像參照等於候選物件
- **THEN** 實體檔仍存在且可由本人目前頭像讀取，該候選被移除
- **AND** 執行紀錄的刪除數為 0

### Requirement: 頭像實體檔只由每日維護工作回收

存檔請求 SHALL 只記錄候選，頭像實體檔 SHALL 只由既有每日維護工作回收。工作 SHALL 每批最多讀取 500 筆，並以 240 秒為開始處理新候選的時間預算；排程的 soft limit SHALL 為 270 秒、hard limit SHALL 為 300 秒。每個候選 SHALL 以獨立短交易確認。時間用完時 SHALL 保留已確認結果與未處理候選並回報未完成，下一次執行 SHALL 可接續且不重複傷害已完成結果。

來源：Issue #916 驗收條件第 1、3 項；既有 capability `daily-scheduler`「每日工作的執行界線」；backend-agent-rules B9；`clarification.md` Q1、§交給後續產出。

#### Scenario: 存檔成功不在請求內刪除舊檔

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：本人替換或移除頭像的存檔交易確認成功，但每日維護工作尚未執行
- **THEN** 舊物件的已提交候選存在，舊實體檔仍存在，使用者請求已依既有契約完成

#### Scenario: 時間預算用完保留未處理候選

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：有超過一批到期候選，注入的時鐘超過時間預算
- **THEN** 已確認候選的結果保留，尚未處理的候選與實體檔都保留，執行紀錄標示未完成
- **AND** 下一次執行接續處理剩餘候選，不重新建立或提早任何候選期限

#### Scenario: 同一天重跑不重複傷害已完成結果

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：每日頭像回收工作正常完成後於同一天重跑
- **THEN** 第二次不報錯，已完成候選不會重現，其他帳號的檔案與目前頭像都維持原狀

### Requirement: 回收失敗保留候選供下次重試

刪除實體檔時發生儲存故障，系統 MUST 只回滾該候選的短交易、保留候選供下一次工作重試，並在本次執行排除該候選後繼續處理其他候選。目標檔已不存在 SHALL 視為完成並移除候選。失敗或重跑 MUST NOT 把其他帳號、其他物件或目前頭像當成替代刪除目標。

來源：Issue #916 驗收條件第 2、3 項；backend-agent-rules B4、B9；`clarification.md` §交給後續產出。

#### Scenario: 儲存故障時保留候選

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：到期候選確認未被目前頭像引用，但刪除實體檔時發生儲存故障
- **THEN** 該候選仍存在且計入失敗，本次執行不再選取它，工作繼續處理其他候選並標示未完成
- **AND** 故障排除後下一次執行可再處理同一候選

#### Scenario: 一個候選失敗後繼續處理其餘候選

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：同一批到期候選中第一個發生儲存故障，後續候選可以安全刪除
- **THEN** 第一個候選的短交易回滾且候選保留，後續候選仍在本次執行完成
- **AND** 執行紀錄的失敗數與後續成功結果分別計數，下一次執行可重試第一個候選

#### Scenario: 檔案已不存在時移除候選

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：到期候選未被目前頭像引用，但對應實體檔已不存在
- **THEN** 該候選被移除，工作視該項為完成且不報錯

#### Scenario: 其他帳號檔案不因故障或重試被刪除

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：帳號 A 的候選處理先失敗後重試，帳號 B 有目前頭像與歷史物件
- **THEN** 帳號 B 的目前頭像與歷史物件都仍存在，帳號 A 的工作不產生任何帳號 B 的刪除結果

### Requirement: 並行儲存與回收以最新參照為準

每日工作與同一帳號的頭像替換或移除並行時，系統 SHALL 在刪除前依最新已提交的目前頭像參照判斷。若候選物件已再次成為目前頭像，MUST NOT 刪除；若仍未被引用，精確刪除與候選完成 SHALL 可安全重跑。未知提交結果本身 MUST NOT 產生可處理候選。

來源：規格 01-04 §邊界情況「同一個帳號同時從兩處送出改動，其中一筆因帳號剛被另一筆改過而沒有寫入」、Scenario「並行儲存或結果未確認」；Issue #916 驗收條件第 2 項；`clarification.md` Q3。

#### Scenario: 並行替換與回收保留最後提交的目前頭像

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：每日工作處理到期候選時，同一帳號同時提交替換或移除頭像
- **THEN** 依資料庫的實際提交順序得到一致結果，最後已提交的目前頭像實體檔仍存在且可讀
- **AND** 已解除引用的候選可由本次或下一次工作完成，不會刪除其他帳號的檔案

#### Scenario: 未知提交沒有候選時不掃描或刪檔

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：頭像存檔回報提交結果不明，資料庫中沒有該新物件或舊物件的已提交候選，每日工作執行
- **THEN** 工作不以該例外或檔案存在本身建立候選，也不列舉或刪除該新物件與舊物件

### Requirement: 頭像回收不經 API 且紀錄只有計數

頭像回收 SHALL 登記為既有每日工作，由每日觸發或部署者的既有立即觸發方式執行。任何角色 MUST NOT 經 API 觸發、查詢或查看結果。每次紀錄 SHALL 使用固定格式 `avatarReclaim processed=... deleted=... missing=... still_referenced=... failed=... batches=... complete=...`，各省略號位置只填入對應計數或布林完成狀態，MUST NOT 含帳號、物件參照、路徑、檔案內容或任何任務與答案資料。

來源：Issue #916 驗收條件第 3 項；既有 capability `daily-scheduler`「每日排程不經 API，任何角色都無法觸發或查看」；backend-agent-rules B9；AGENTS.md Hard Rule 6。

#### Scenario: 頭像回收登記為每日工作

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：列出已登記的每日工作並執行頭像回收
- **THEN** 清單包含頭像回收工作，工作使用 `default` 佇列與 300 秒上限

#### Scenario: 沒有觸發或查看頭像回收的端點

- **WHEN** 在 SQLite 與 PostgreSQL 的驗證環境各讀取一次匯出的 OpenAPI 文件
- **THEN** 沒有任何操作的路徑、參數或回應欄位能觸發、查詢或回報頭像回收

#### Scenario: 頭像回收紀錄不含識別資訊

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：每日工作處理包含成功、目前仍引用與儲存失敗的候選
- **THEN** `DELETED` 計入 `deleted`、`NOT_FOUND` 計入 `missing`、目前頭像仍引用候選物件計入 `still_referenced`、儲存故障計入 `failed`，每個嘗試處理的候選計入 `processed`
- **AND** 每行紀錄只含固定計數、批次數與完成狀態，不含帳號、物件參照、路徑、檔案內容、任務、資料集、標記、審核、標準答案或測試集辨識資訊

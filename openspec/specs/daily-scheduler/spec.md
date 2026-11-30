# daily-scheduler Specification

## Purpose

定義平台每天在固定 UTC 時刻觸發已登記背景工作的可測行為：觸發與登記的規則、單支工作的界線、失敗隔離、停機後的補觸發、沒有觸發者時的標示、手動觸發指令，以及部署者據以判斷排程狀態的 log 欄位。

## Requirements

### Requirement: 每天在設定的 UTC 時刻觸發每一支已登記的每日工作

系統 SHALL 在每天到達每日觸發時刻（`DAILY_JOBS_UTC_TIME`，以 UTC 計）時，把每一支已登記的每日工作各送出一次到雜務佇列（`default`），不帶任何參數；觸發時刻之前 MUST NOT 送出，同一天內 MUST NOT 對同一支工作送出第二次（停機補觸發與手動指令除外）。判斷「現在幾點」MUST 經過平台唯一的時鐘來源，使測試能以假時鐘驅動而不等真實時間。

來源：Issue #857 §需求目標 第 1 條、§驗收條件 第 1、3 條；ADR-008 D7；backend-agent-rules B9、B13；clarification T2。

#### Scenario: 到了每日觸發時刻，已登記的每日工作被送進佇列並執行

- **WHEN** 以 worker 的組裝點與假時鐘建立排程，假時鐘推進到每日觸發時刻、排程檢查一次，再由 worker 執行攔截到的每一則送出
- **THEN** 每一支已登記的每日工作各被送進 `default` 佇列一次、不帶參數
- **AND** log 出現 `dailyJob=daily_heartbeat outcome=started`、`dailyJob=daily_heartbeat outcome=alive` 與 `dailyJob=daily_heartbeat outcome=succeeded`

#### Scenario: 以假時鐘驅動，每日工作在設定時刻被觸發一次

- **WHEN** 每日觸發時刻設為 `03:00`，假時鐘依序設為 `02:59:00Z`、`03:00:00Z`、同一分鐘的 `03:00:30Z`、再推進到隔天 `03:00:00Z`，每一步各讓排程檢查一次
- **THEN** `02:59:00Z` 那一步沒有送出任何工作；`03:00:00Z` 那一步送出 `daily_heartbeat` 一次；`03:00:30Z` 那一步沒有再送出；隔天 `03:00:00Z` 那一步再送出一次
- **AND** 測試全程不連線佇列服務，攔截到的送出共 2 則，每則的工作名稱為 `daily_heartbeat`、佇列為 `default`、參數為空

#### Scenario: 預設時刻是 18:00 UTC

- **WHEN** 不設 `DAILY_JOBS_UTC_TIME`，假時鐘設為 `17:59:00Z` 再推進到 `18:00:00Z`，每一步各讓排程檢查一次
- **THEN** `17:59:00Z` 沒有送出，`18:00:00Z` 送出每一支已登記的每日工作各一次

### Requirement: 功能登記每日工作不必改排程核心

一支每日工作的登記 SHALL 只含名稱、對應的背景工作與時間上限；功能要讓自己的工作每天被觸發，SHALL 只需把自己的背景工作模組與一列登記加進後端的背景工作組裝點，MUST NOT 需要修改排程本身。登記名稱 MUST 符合 `^[a-z][a-z0-9_]{0,63}$` 且不得重複；違反時 worker、排程與觸發指令 MUST 在載入登記時失敗。每支登記的背景工作 MUST 是 worker 已註冊的工作。

來源：Issue #857 §需求目標 第 3 條；ADR-003 D15；backend-agent-rules B9、B12；clarification T5。

#### Scenario: 登記一列後就被排進每日觸發

- **WHEN** 在組裝點加入一支測試用背景工作的模組與一列登記，不改排程本身的任何檔案，以假時鐘推進到觸發時刻
- **THEN** 這支測試用工作與 `daily_heartbeat` 各被送出一次

#### Scenario: 排程表與登記清單一致

- **WHEN** 載入 worker 的組裝點
- **THEN** 排程表的項目名稱集合等於登記清單的名稱集合，每一列登記的背景工作都在 worker 已註冊的工作之中
- **AND** 每一列登記的背景工作都設定為不保存執行結果

#### Scenario: 名稱重複或不合格時拒絕

- **WHEN** 登記清單含兩列同名的登記，或某一列名稱為 `Daily-Job`
- **THEN** 建立排程表失敗，錯誤點出重複或不合格的名稱

### Requirement: 每日工作的執行界線

每支每日工作 SHALL 在雜務佇列（`default`）執行，MUST NOT 帶參數，MUST NOT 保存執行結果；每支的時間上限 MUST NOT 超過 300 秒，未指定時為軟上限 270 秒、硬上限 300 秒，登記超過 300 秒 MUST 被拒絕。晚到的觸發 MUST NOT 因過期被丟棄。每支每日工作 MUST 冪等：同一天執行兩次的結果與執行一次相同。

來源：backend-agent-rules B9；ADR-008 D10；`architecture.mdx` §非同步任務；clarification T1、T3。

#### Scenario: 每日工作帶上時間上限送出

- **WHEN** 以假時鐘推進到觸發時刻，攔截 `daily_heartbeat` 的送出
- **THEN** 送出的選項帶佇列 `default`、軟上限 270 秒、硬上限 300 秒，且沒有過期時間

#### Scenario: 時間上限超過 300 秒的登記被拒絕

- **WHEN** 登記一支硬上限為 301 秒的每日工作
- **THEN** 建立登記失敗，錯誤點出時間上限不得超過 300 秒

#### Scenario: 超過時間上限的每日工作記為失敗

- **WHEN** 一支測試用每日工作達到它的硬上限（測試中以在工作內丟出硬上限逾時的例外模擬）
- **THEN** worker 寫出一行 `ERROR` 的 `dailyJob=<名稱> outcome=failed attempts=1 excType=<逾時例外類別>`，該工作不再重試

### Requirement: 一支每日工作失敗不影響其他每日工作

每支每日工作 SHALL 以各自獨立的訊息送出與執行；一支工作失敗、重試或逾時，MUST NOT 阻止其他已登記的每日工作在同一次觸發中執行，也 MUST NOT 阻止下一次觸發照常送出該工作。

來源：backend-agent-rules B9；ADR-008 D7；clarification Q4、T1。

#### Scenario: 一支每日工作失敗不影響其他每日工作

- **WHEN** 登記工作 A（每次都丟出永久錯誤）與工作 B（正常完成），觸發一次
- **THEN** log 出現 `dailyJob=A outcome=failed` 與 `dailyJob=B outcome=succeeded` 各一行
- **AND** 以假時鐘推進到隔天觸發時刻，A 與 B 都再被送出一次

### Requirement: 停機跨過觸發時刻後補觸發一次

排程 SHALL 持久保存每支每日工作上次送出的時刻；啟動時若上次送出早於最近一個已過的觸發時刻，SHALL 立即補送一次，不論錯過幾天都只補一次，之後回到每天一次。保存的狀態不存在或無法讀取時 SHALL 視為剛送出過、不補送。

來源：規格 01-05 §規格 › 登入狀態紀錄的保留與到期清理 第 6 條、01-05-S44（消費者需求）；ADR-008 D7、D11；clarification Q2。

#### Scenario: 停機跨過觸發時刻，重新啟動後補觸發一次

- **WHEN** 保存的狀態記著兩天前的觸發時刻送出過 `daily_heartbeat`，假時鐘設為今天觸發時刻之後，排程啟動並檢查兩次
- **THEN** 第一次檢查送出 `daily_heartbeat` 一次，第二次檢查沒有再送出
- **AND** 推進到隔天觸發時刻時再送出一次

#### Scenario: 沒錯過觸發時刻時重啟不補送

- **WHEN** 保存的狀態記著今天觸發時刻已送出，假時鐘設為今天觸發時刻之後，排程重新啟動並檢查
- **THEN** 沒有送出任何工作

#### Scenario: 保存的狀態不存在時不補送

- **WHEN** 沒有保存的狀態（第一次啟動），假時鐘設為今天觸發時刻之後，排程啟動並檢查
- **THEN** 沒有送出任何工作，直到隔天觸發時刻才送出

### Requirement: 沒有每日觸發者的執行方式在啟動時標示

背景工作在後端行程內同步執行時（`CELERY_TASK_ALWAYS_EAGER` 為 true，本機開發與 e2e），後端 SHALL 在啟動時寫恰好一行 `WARNING`：`scheduler=disabled reason=in_process_tasks hint=run_daily_jobs`，並照常啟動、MUST NOT 因沒有排程而拒絕啟動。背景工作不在行程內執行時，後端 MUST NOT 寫這一行。

來源：Issue #857 §需求目標 第 2 條；backend-agent-rules B10（降級經維護者確認）；clarification Q3。

#### Scenario: 沒有每日觸發者的執行方式在啟動時標示未啟用

- **WHEN** 以 `CELERY_TASK_ALWAYS_EAGER=true` 與合法的 `CORS_ALLOWED_ORIGINS` 啟動後端
- **THEN** 啟動的 log 恰好有一行 `level=WARNING` 且含 `scheduler=disabled reason=in_process_tasks hint=run_daily_jobs`
- **AND** `GET /api/v1/health` 回覆 `200`

#### Scenario: 背景工作走佇列時不寫未啟用標示

- **WHEN** 以 `CELERY_TASK_ALWAYS_EAGER=false` 啟動後端
- **THEN** 啟動的 log 沒有任何含 `scheduler=disabled` 的行

### Requirement: 以指令立即觸發每日工作

`python -m app.scripts.run_daily_jobs` SHALL 立即觸發全部已登記的每日工作，帶 `--job <名稱>` 時只觸發那一支。背景工作在行程內執行時 SHALL 在指令自己的行程內執行完；否則 SHALL 送進 `default` 佇列、不等工作完成。送出時 SHALL 帶該支工作登記的時間上限。成功時 SHALL 寫一行 `dailyJobsTriggered=<依登記順序、逗號分隔的名稱> mode=queued|in_process` 並以 0 結束。指令不改變排程保存的上次送出時刻。

來源：clarification Q3；backend-agent-rules B9、B10；api-contract §命令列。

#### Scenario: 以指令立即觸發每日工作

- **WHEN** 在 Lite 層全部健康後執行 `docker compose run --rm --no-deps backend python -m app.scripts.run_daily_jobs --job daily_heartbeat`
- **THEN** 指令以 0 結束，log 含 `dailyJobsTriggered=daily_heartbeat mode=queued`
- **AND** 60 秒內 `docker compose logs worker` 出現 `dailyJob=daily_heartbeat outcome=succeeded`

#### Scenario: 行程內執行時指令自己跑完每日工作

- **WHEN** 以 `CELERY_TASK_ALWAYS_EAGER=true`、不帶參數執行指令
- **THEN** 指令以 0 結束，log 含 `dailyJob=daily_heartbeat outcome=succeeded` 與 `dailyJobsTriggered=daily_heartbeat mode=in_process`

#### Scenario: 指令送出的工作帶時間上限

- **WHEN** 以 `CELERY_TASK_ALWAYS_EAGER=false` 執行指令帶 `--job daily_heartbeat`，攔截送出
- **THEN** 送出一則，佇列為 `default`，軟上限 270 秒、硬上限 300 秒

### Requirement: 觸發指令的錯誤結束碼

觸發指令 SHALL 依錯誤種類結束：設定不合法、`--job` 不合格式或不是已登記的名稱、帶未知參數時以 2 結束；送不進佇列，或在行程內執行時任一支工作失敗時以 1 結束。錯誤輸出 MUST NOT 含任何設定值（含 `REDIS_URL`）、使用者輸入的名稱或堆疊；名稱錯誤時 SHALL 列出已登記的名稱。

來源：backend-agent-rules B10；security-agent-rules S9；api-contract §命令列 › 結束碼。

#### Scenario: 指定未登記的工作名稱

- **WHEN** 執行指令帶 `--job no_such_job`
- **THEN** 指令以 2 結束，輸出列出已登記的名稱（含 `daily_heartbeat`），不含 `no_such_job`，沒有送出任何工作

#### Scenario: 工作名稱不合格式

- **WHEN** 執行指令帶 `--job Bad-Name`
- **THEN** 指令以 2 結束，輸出列出已登記的名稱，不含 `Bad-Name`，沒有送出任何工作

#### Scenario: 設定不合法時指令拒絕執行

- **WHEN** 以 `DAILY_JOBS_UTC_TIME=CANARY-25:61` 執行指令
- **THEN** 指令以 2 結束，輸出含 `DAILY_JOBS_UTC_TIME`，不含 `CANARY-25:61` 與 `Traceback`，沒有送出任何工作

#### Scenario: 帶未知參數

- **WHEN** 執行指令帶 `--force=CANARY-arg`
- **THEN** 指令以 2 結束，輸出不含 `CANARY-arg`，沒有送出任何工作

#### Scenario: 佇列服務連不上

- **WHEN** 以 `CELERY_TASK_ALWAYS_EAGER=false`、`REDIS_URL=redis://canary-host-unreachable:6390` 執行指令
- **THEN** 指令以 1 結束，輸出有一行 `ERROR` 含 `reason=queue_unavailable`，不含 `canary-host-unreachable`、`Traceback`

#### Scenario: 行程內執行時有工作失敗

- **WHEN** 以 `CELERY_TASK_ALWAYS_EAGER=true` 執行指令，登記中有一支測試用工作丟出永久錯誤
- **THEN** 指令以 1 結束，輸出有一行 `ERROR` 含 `reason=job_failed` 與該工作名稱

### Requirement: 每日工作的執行結果寫成固定欄位的 log

worker SHALL 對每一支已登記的每日工作寫固定欄位的 log：開始為 `INFO` `dailyJob=<名稱> outcome=started`；成功為 `INFO` `dailyJob=<名稱> outcome=succeeded durationMs=<整數>`；排定重試為 `WARNING` `dailyJob=<名稱> outcome=retry attempt=<整數>`；最終失敗為 `ERROR` `dailyJob=<名稱> outcome=failed attempts=<整數> excType=<例外類別>`。工作不需自行撰寫這些行；未登記為每日工作的背景工作 MUST NOT 有 `dailyJob=` 行。這些行 MUST NOT 含工作的參數、結果、設定值或堆疊；結果 MUST NOT 寫進資料庫。

來源：ADR-008 D4；backend-agent-rules B9（每日工作比照寄信的例外）；clarification Q4。

#### Scenario: 成功的每日工作留下開始與成功兩行

- **WHEN** worker 執行 `daily_heartbeat` 並成功
- **THEN** log 依序有 `dailyJob=daily_heartbeat outcome=started` 與 `dailyJob=daily_heartbeat outcome=succeeded durationMs=<整數>` 各一行，等級都是 `INFO`

#### Scenario: 重試與最終失敗的紀錄

- **WHEN** 一支測試用每日工作第一次丟出暫時性錯誤並排定重試，之後丟出 `ValueError("CANARY-daily")` 而不再重試
- **THEN** log 有一行 `level=WARNING` 的 `outcome=retry attempt=1`，以及一行 `level=ERROR` 的 `outcome=failed` 且含 `excType=builtins.ValueError`
- **AND** worker 的整段輸出（含背景工作框架自己的紀錄）不含 `CANARY-daily` 與 `Traceback`

#### Scenario: 寄信工作不出現每日工作紀錄

- **WHEN** worker 執行一支寄信背景工作
- **THEN** log 沒有任何含 `dailyJob=` 的行

### Requirement: 背景工作框架對每日工作的紀錄不含例外內容

背景工作框架自己對已登記每日工作寫的失敗、重試與送出失敗紀錄，SHALL 只保留例外型別；這些紀錄 MUST NOT 含例外訊息文字與堆疊，worker 與排程兩種行程都一樣。未登記為每日工作的背景工作，其框架紀錄不在此列。

來源：security-agent-rules S9；ADR-008 D4；backend-agent-rules B9；daily-scheduler clarification Q4。

#### Scenario: 每日工作失敗時框架紀錄不含例外訊息

- **WHEN** worker 執行一支測試用每日工作，它先丟出可重試的 `ConnectionError("CANARY-retry")` 排定重試，之後丟出 `ValueError("CANARY-fail")` 而結束
- **THEN** worker 的整段輸出（含 `celery.app.trace` logger 的紀錄）不含 `CANARY-retry`、`CANARY-fail` 與 `Traceback`
- **AND** 框架對這支工作的失敗紀錄仍在，且只帶例外型別

#### Scenario: 排程送出失敗時框架紀錄不含例外訊息

- **WHEN** 排程到觸發時刻送出每日工作時，送出丟出訊息為 `CANARY-publish` 的例外
- **THEN** 排程的整段輸出（含 `celery.beat` logger 的紀錄）不含 `CANARY-publish` 與 `Traceback`，送出失敗的紀錄只帶例外型別

### Requirement: 示範用每日工作每天留下一行存活紀錄

平台 SHALL 登記一支示範用每日工作 `daily_heartbeat`：不收參數、不讀寫資料庫、不讀任何業務資料，每次執行寫一行 `INFO` `dailyJob=daily_heartbeat outcome=alive`，讓部署者確認「排程送出、worker 執行」每天通過一次。它 MUST NOT 重試，MUST NOT 保存執行結果。

來源：Issue #857 §驗收條件 第 3 條；ADR-008 D4；clarification Q4。

#### Scenario: 示範工作寫出存活紀錄

- **WHEN** 在測試中直接執行 `daily_heartbeat`
- **THEN** 寫出恰好一行含 `dailyJob=daily_heartbeat outcome=alive` 的 `INFO` 紀錄，執行期間沒有開啟任何資料庫連線

### Requirement: 排程啟動時寫出啟用紀錄

排程啟動時 SHALL 寫一行 `INFO`：`scheduler=enabled at=<HH:MM>Z jobs=<依登記順序、逗號分隔的名稱>`，其中時刻為生效的每日觸發時刻。

來源：Issue #857 §需求目標 第 2 條；ADR-008 D4；clarification Q3、Q4。

#### Scenario: 兩層的排程容器寫出啟用紀錄

- **WHEN** Lite 層與正式層各自以預設設定全部健康後，執行 `docker compose logs scheduler`
- **THEN** 兩層的輸出都含 `scheduler=enabled at=18:00Z jobs=daily_heartbeat`

### Requirement: 每日排程不經 API，任何角色都無法觸發或查看

每日排程 MUST NOT 提供任何 HTTP 端點；PRD §權限矩陣 的任何角色（含系統管理員與標記員）都 MUST NOT 能經 API 觸發、查看或修改每日排程與每日工作的結果。觸發只能由排程本身或能在主機、容器內執行指令的部署者發動。

來源：Issue #857 §使用情境；`AGENTS.md` Hard Rule 6；system-analysis §涉及的角色。

#### Scenario: API 契約沒有排程相關的路徑

- **WHEN** 匯出 `backend/openapi.json`
- **THEN** 內容與本 change 之前位元組相同，`paths` 沒有任何含 `schedul` 或 `daily` 的路徑

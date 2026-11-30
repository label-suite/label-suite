# Proposal

## Why

平台目前的背景工作只有寄信佇列，沒有任何「每天在固定時刻觸發一次」的機制；但 ADR-008 D7 已決定清除工作每天跑一次，規格 01-05 §規格 › 登入狀態紀錄的保留與到期清理 第 6 條也要求「最多多保留一天」。第一個消費者 #726（01-05-S39～S44）卡在這個缺口上，之後的稽核事件保留（06-02 第 4 條、ADR-008 D7）與三種暫存紀錄的全域清除也會用到，所以依 AGENTS.md §Size gate「Shared infrastructure first」先把每日排程獨立做成共用基礎設施，排在 #726 之前（Issue #857）。

## What Changes

- 新增每日排程能力：每天在 `DAILY_JOBS_UTC_TIME`（`HH:MM`，以 UTC 計，預設 `18:00`）觸發每一支已登記的每日工作，經既有的 `default` 佇列由 worker 執行；每支工作單一執行上限 300 秒（system-design §技術決定 T1、T2）
- 功能登記每日工作的方式：只在組裝點加入自己的 task 模組並登記一列每日工作，不改排程核心；每日工作不收參數、必須冪等（system-design §為什麼是新頂層套件、T5；B9）
- 停機跨過觸發時刻時，重新啟動後依排程自己持久化的狀態補觸發一次，錯過幾天也只補一次；狀態遺失時不補（維護者裁定 #3；system-design 情境「停機跨過觸發時刻，重新啟動後補觸發一次」）
- 兩層 Compose（Lite、正式）各新增一個 `scheduler` 服務，成為一個部署的第七個容器：與後端、worker 同一個映像、只依賴 Redis、不帶資料庫與寄信設定及 `AUTH_SECRET`、掛專用的狀態 volume、只能有一個副本、以存活心跳做容器健康檢查；worker 不嵌入排程（維護者裁定 #1；system-design §部署與 Compose 接線）
- 在後端行程內執行背景工作時（本機開發 `pnpm run dev` 與 e2e），後端啟動寫一行 `WARNING` 標示每日排程未啟用；另提供命令列指令 `run_daily_jobs` 立即觸發全部或指定的每日工作。這是 B10 要求維護者確認的降級做法，已確認（維護者裁定 #4、C1；api-contract §命令列）
- 每日工作的觀測只靠固定欄位的 log：排程啟動行、每支工作的開始／成功／重試／失敗行，加一支示範用的每日工作 `daily_heartbeat` 每天寫一行存活紀錄；結果不寫進資料庫，API 健康檢查不反映每日工作成敗（維護者裁定 #5、#15；api-contract §log 行）
- 新頂層套件以 import 契約隔離業務模組，排程與示範工作在 import 圖上到不了業務資料與測試集答案（system-design §為什麼是新頂層套件）
- CI `compose` job 加上 `scheduler` 的結構斷言，以及「以指令觸發 `daily_heartbeat` 後 worker 執行成功」的執行期檢查（system-design §部署與 Compose 接線、T7）
- 沒有 HTTP API 變更、沒有資料模型變更、沒有畫面變更（api-contract、system-design §資料模型異動、ui-design）；本 change **沒有 BREAKING**：既有部署更新編排檔後會多起一個 `scheduler` 容器，部署者不必改 `.env` 也能起服務

## Capabilities

### New Capabilities

- `daily-scheduler`：每日排程的可測行為——觸發時刻與設定、每日工作的登記與觸發、一支失敗不影響其他、停機後補觸發一次、同一部署只有一個觸發者、未啟用時的啟動標示、手動觸發指令的參數與結束碼、每日工作的 log 欄位、以假時鐘驅動的觸發

### Modified Capabilities

- `container-runtime`：兩層編排的服務清單加入 `scheduler`；`scheduler` 不發布主機埠、不帶 `CELERY_TASK_ALWAYS_EAGER`、不帶資料庫與寄信設定及 `AUTH_SECRET`、使用與後端相同的映像、只依賴 Redis、掛排程狀態的具名 volume、只能有一個副本；「容器健康檢查」加入 `scheduler` 的存活檢查，API 健康檢查不回報排程狀態
- `runtime-config`：新增 `DAILY_JOBS_UTC_TIME` 的格式驗證、預設與錯誤訊息（不回顯值）；worker 層讀取的設定加入它；兩層編排只把它傳給 `scheduler`，`LOG_LEVEL` 與 `REDIS_URL` 也傳給 `scheduler`
- `backend-code-boundaries`：新頂層套件列進三條入口契約的檢查來源；新增契約「Scheduler entry does not import modules」，契約集合的數量與名稱跟著增加一條
- `ci-quality-gates`：容器編排驗證比對的結構加入 `scheduler`，並加入「手動觸發示範每日工作、worker 執行成功」與「`scheduler` 啟動行」的執行期檢查
- `server-logging`：以本專案紀錄設定取代背景工作框架紀錄設定的要求，從 worker 行程延伸到 `scheduler` 行程，兩者都輸出一行 `key=value`

不變：`health-check`（`/api/v1/health` 回應不變）、`mail-delivery`（只作為背景工作慣例的參照）。

## Impact

- 後端程式：`app/core/config.py`、`config_shapes.py`、`celery_app.py`、`app/main.py`、`app/worker.py` 修改；新增 `app/scheduler/` 與 `app/scripts/run_daily_jobs.py`；`backend/pyproject.toml` 的 import 契約與對應的守門測試（system-design §元件清單）
- 部署：`docker-compose.yml`、`docker-compose.prod.yml` 加 `scheduler` 服務與排程狀態 volume；後端 Dockerfile 建立 `/app/beat`；CI `compose` job 的結構斷言與執行期檢查
- 依賴：不新增套件（Celery beat 隨既有 Celery 提供）
- 以下常駐文件、規則與決策文件都在 apply 階段更新（system-design §常駐文件異動）：
  - `docs/diagrams/architecture/backend-modules.mdx`：§目錄、§`core/` 各模組、§設定、每日排程小節（承接 system-analysis 的業務流程，並寫明資料庫備份不經每日排程）、§新增業務模組的檢查清單、§測試輔助、§已知限制、§決策紀錄；由寫該段程式的 `[@backend-developer]` 校正
  - `docs/development/adr/008-deployment-and-operations.mdx` 新增 **D11**：每日排程用獨立的 `scheduler` 容器（第七個容器），補觸發靠持久化狀態檔
  - `docs/development/architecture.mdx`：§容器視圖「六個容器」改「七個容器」、容器表加 `scheduler`、GeneratedFrame 提示詞改寫並重生互動圖；§後端分層「Celery task」列與 §非同步任務 參數表；§部署與維運「本機與 CI」「停機」列；§決策紀錄
  - `docs/development/rules/backend-agent-rules.mdx` B9：既定界線補「定時觸發的維護工作走 `default`、上限 300 秒」，並補一條比照寄信 task 的例外（每日工作的觸發與結果只留固定欄位的 log）
  - `docs/development/adr/003-backend-architecture.mdx` D15：決策紀錄記一列「第二個有 task 的共用基礎建設沿用 `include` 登記，做法仍適用」
  - `docs/development/workflow/local-development.mdx`：`pnpm run dev` 沒有每日觸發者、啟動 `WARNING`、`run_daily_jobs` 用法、走真佇列時如何另起 beat
  - `.env.example`：`DAILY_JOBS_UTC_TIME` 與說明（以 UTC 計，附台灣時間換算）
  - `docs/product/roadmap.mdx`：§排序依據 第 7 條的例子加入每日排程、§決策紀錄加一列「每日排程插在 #726 之前」（AGENTS.md §Dependencies）
  - `docs/diagrams/architecture/data-table-dictionary.mdx` §待決 第 1、4、5 列：逐列核對，只改因本 change 變成不成立的文字（預期沒有：第 4、5 列的「沒有全域排程」指那兩張表沒有全域清除排程，仍成立），三列本身的決定仍留給 #726（clarification Q5）
  - `error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`：不動（沒有端點、錯誤碼與路由）
- 不在範圍：任何清除或保留邏輯（01-05-S39～S44 由 #726、稽核事件 PII 墓碑化由 #757 之後的 change、資料表字典 §待決 第 1、4、5 列由 #726）；ADR-008 D9 的正式層備份與還原演練；worker 的同步資料庫 session（T6，由 #726 引入）；監控與告警（ADR-008 D4）
- 安全與 Hard Rule：Hard Rule 5 不涉及（與任務類型無關）；Hard Rule 6 無風險（`app/scheduler/` 以 import 契約隔離 `app.modules`，示範工作不讀資料，標記員能到達的端點與畫面不變）；Hard Rule 8：`scheduler` 不拿任何祕密
- 對下游的影響：#726 能登記第一支真正的每日工作；「最多多保留一天」在連續停機時只補觸發一次、排程狀態遺失時不補，#726 宣稱 01-05-S44 已驗證時要以此為前提

## 引用的需求來源

- Issue #857 §使用情境／功能範圍、§需求目標、§驗收條件、§依賴
- 規格 01-05 §規格 › 登入狀態紀錄的保留與到期清理 第 6 條（及其後「排程做法不屬於規格」）、§邊界情況「一段登入狀態剛好結束滿 13 個月」、§驗收標準 01-05-S39～S44（消費者需求的出處）
- 規格 06-02 §規格 第 4 條、§卡控機制「稽核紀錄保存不足 1 個曆年 → 違規」、06-02-S59（後續消費者的出處）
- ADR-008 D2、D4、D7（含 §決策紀錄 2026-11-26）、D9、D10；新增 D11
- ADR-003 D7、D8、D15
- `docs/development/rules/backend-agent-rules.mdx` B9、B10、B12、B13
- `docs/development/architecture.mdx` §容器視圖、§後端分層、§非同步任務、§部署與維運
- AGENTS.md §Project Board and Dispatch › Size gate「Shared infrastructure first」、Dependencies
- `docs/diagrams/architecture/data-table-dictionary.mdx` §待決 第 1、4、5 列
- system-analysis 待決 #1～#15 與需求矛盾 C1～C3：#1、#3、#4（含 C1）、#5、#15 由維護者於 2026-11-30 裁定；#2、#6～#10、#12、#13 由 system-design 技術決定 T1～T9 收斂並經維護者採用；#11、#14 依 system-design 同意 sa 的建議；C2 由 T1 與 B9 修訂收斂，C3 由 architecture §容器視圖修訂收斂

## 待決問題

- 資料表字典 §待決 第 1、4、5 列：system-design 計畫在本 change 改寫三列的前提文字（不動三列的決定），維護者給的範圍是「三列留給 #726」。兩者看來相容，但請 clarification 確認本 change 可以改那段前提文字，或整段都不動、交給 #726

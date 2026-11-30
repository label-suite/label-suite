# Design

## Context

動機見 `proposal.md` §Why。現況與限制：

- 背景工作已有佇列（Redis）與 worker，兩層 Compose 都起；本機開發與 e2e 以 `CELERY_TASK_ALWAYS_EAGER=true` 在後端行程內執行背景工作，沒有佇列與 worker（`runtime-config`「行程內同步執行背景工作只限 Lite 層」、`container-runtime`「容器內不同步執行背景工作」）
- ADR-008 D7 已寫明清除工作「每天跑一次（Celery beat）」，所以排程元件已決，本 design 只決定 beat 的放法與接法（system-design 開頭段）
- 平台牆上時間只從 `app/core/clock.py` 的單一入口取得（B13），worker 組裝點 `app/worker.py` 以 `TASK_MODULES` 登記 task（ADR-003 D15）
- 監控與告警本期不做，log 是部署者唯一的觀察管道（ADR-008 D4）
- 本 change 沒有 HTTP 端點、資料模型或畫面（`api-contract.md`、system-design §資料模型異動、`ui-design.md`）

## Goals / Non-Goals

**Goals:**

- 一個部署恰好一個每日觸發者，worker 擴充不會重複觸發
- 消費者 change（第一個是 #726）只改組裝點兩處就能登記每日工作
- 排程行為能在單元測試以假時鐘逐次驅動，不連 Redis、不等真實時間
- 停機跨過觸發時刻時補觸發一次，不新增資料表

**Non-Goals:**

- 不做 worker 的同步資料庫 session（T6，由 #726 引入）
- 不做逐支工作的觸發時刻、不做 Redis 互斥鎖、不另開佇列
- 不讓 API 健康檢查或容器健康檢查反映每日工作的成敗
- 不改 ADR-003 D8 的佇列方案、不給 Redis 加 volume

## Decisions

每項決策的完整設計在括號所指的段落，這裡只寫選擇與取捨。

### D1 獨立的 `scheduler` 容器（第七個容器）

選擇：兩份編排檔各加一個 `scheduler` 服務，與 `backend`、`worker` 同一個映像，只等 Redis 健康，不帶資料庫、寄信設定與 `AUTH_SECRET`，`restart: unless-stopped`；ADR-008 新增 D11 記錄（system-design §部署與 Compose 接線；clarification Q1）。

容器健康檢查用 beat 自己更新的存活心跳檔：beat 的遠端控制（`BeatPidbox`）存在但預設關閉，開啟要多一條 pidbox 連線與設定，心跳檔較簡單。`restart: unless-stopped` 是因為觸發時刻 Redis 連不上時，發布的 `OperationalError` 會讓 beat 行程結束（見 Risks）。

替代方案：worker 帶 `-B` 內嵌 beat（worker 擴充就重複觸發，健康檢查也分不出 beat 死活）；主機 cron 叫一次性指令（與 ADR-008 D7 的 Celery beat 不一致，Lite 層不再是一條指令起服務）。

### D2 補觸發只靠 beat 的持久化狀態檔

選擇：`celery.beat.PersistentScheduler` 的狀態檔放在每層一個專用具名 volume 的 `/app/beat`；`beat_cron_starting_deadline` 維持 `None`，讓 crontab 對錯過的時刻只補一次；狀態檔不存在或壞掉時等同第一次啟動、不補（system-design 情境「停機跨過觸發時刻……」、T4；clarification Q2）。

替代方案：不補觸發（01-05 S44 在停機時無法保證）；以資料庫執行紀錄判斷（多一張表與 `dba` 工作，Q4 已決定不落地）。狀態 volume 不與 `label-suite-data` 共用，因為正式層的後端沒有那個 volume。

### D3 新頂層套件 `app/scheduler/`，登記留在組裝點

選擇：`app/scheduler/` 放 `DailyJob`、`build_beat_schedule`、`LabelSuiteScheduler`、`install_daily_job_log` 與 `daily_heartbeat`；`app/worker.py` 持有 `DAILY_JOBS` 清單並把排程表、scheduler 類別、log signal 接上（system-design §元件清單、§為什麼是新頂層套件；clarification T5）。

`app.scheduler` 不是 B12 入口套件（不擁有任何第三方套件的單一入口），所以不進 `ENTRY_TOP_LEVEL_PACKAGES`，而是加進三條入口契約的 `source_modules`（比照 `app.worker`），另加契約「Scheduler entry does not import modules」；`tests/unit/import_tree.py` 的 `build_tree` 要寫出 `app/scheduler/__init__.py`，契約名稱集合加一條（spec `backend-code-boundaries`）。

替代方案：全放 `app/core/`（core 從此有 task，與 ADR-003 D15 文字相反）；示範工作只在測試裡（正式部署沒有每天跑過的證據）。

### D4 觸發時刻：單一 UTC 設定 `DAILY_JOBS_UTC_TIME`

選擇：`WorkerSettings` 加 `daily_jobs_utc_time`，格式檢查用 `config_shapes.py` 新增的 `is_plain_utc_time`，預設 `18:00`；Celery app 明寫 `timezone="UTC"`、`enable_utc=True`、`beat_max_loop_interval=60`（system-design §元件清單、T2；api-contract §設定）。

替代方案：當地時區或逐支設定（B13 牆上時間一律 UTC；逐支設定還沒有消費者需要）。

### D5 假時鐘接到 crontab 的 `nowfun`

選擇：`build_beat_schedule` 把 `Clock` 傳給每一支 `crontab(nowfun=...)`；測試用 `LabelSuiteScheduler(app, lazy=True, schedule_filename=tmp_path/...)` 逐次 `tick()`，以既有 `tests/support/mail.py` 的 `PublishSpy` 攔截發布。Celery 5.7.0 有三個前提（design-reviewer 以探針驗證過到點觸發、同一分鐘不重複、停機兩天只補一次）：

- `PersistentScheduler` 每次 sync 都把 entry pickle 進 shelve，`crontab.__reduce__` 連 `nowfun` 一起 pickle，帶狀態的時鐘實例會被複製成另一份。假時鐘因此寫成 `tests/support/clock.py` 的模組層函式讀模組層狀態（例 `fake_utc_now()` 與 `set_fake_now()`），以參照 pickle；正式的 `utc_now` 本來就是模組層函式
- `Scheduler.producer` 會呼叫 `_ensure_connected()` 真的連 broker，測試用的 app 設 `broker_url="memory://"`
- 每支每日工作 `ignore_result=True`（`DailyJob` 對應的 task 必須如此，組裝點測試逐支檢查），不碰 result backend

依據（system-design 情境「以假時鐘驅動……」、§測試；clarification 可行性面向：Celery 5.7 的 `BaseSchedule` 有 `nowfun`）。

替代方案：`freezegun` 之類全域凍結時間（繞過 B13 的單一入口，且多一個依賴）。

### D6 每日工作走 `default`、上限 300 秒、不設 `expires`

選擇：`DailyJob` 預設 soft 270／hard 300 秒，建構時拒絕超過 300 秒；送出選項帶 `queue="default"`；不設 `expires`（system-design T1；clarification T1）。300 秒是 worker 330 秒停機寬限能涵蓋的上限（ADR-008 D10）。

替代方案：另開佇列（要改 worker 指令與 CI 斷言）；設 `expires`（worker 停了幾天回來時會再拖一天）。

### D7 防重複觸發靠「只有一個 beat」加冪等

選擇：編排不設副本、worker 不帶 `-B`、CI 斷言；每支每日工作仍須冪等（system-design T3；spec `container-runtime`「scheduler 共用後端映像且一個部署只有一個」）。

替代方案：Redis 鎖（多一段程式與失效處理，而冪等本就是 B9 的要求）。

### D8 觀測只靠固定欄位 log 加 `daily_heartbeat`

選擇：`install_daily_job_log` 接 `task_prerun`／`task_success`／`task_retry`／`task_failure` signal，只對 `DAILY_JOBS` 的名稱寫行，並在 `celery.app.trace` 與 `celery.beat` 兩個 logger 裝 logging filter：Celery 對已登記每日工作寫的 `raised unexpected: …`、`retry: …`、`Message Error: …` 與堆疊，改寫成只剩例外型別、去掉 `exc_info`，避免例外文字進 log（S9；spec `daily-scheduler`「背景工作框架對每日工作的紀錄不含例外內容」）；`LabelSuiteScheduler` 在 `setup_schedule()` 寫 `scheduler=enabled`（不在 `__init__`，lazy 建構的測試才不會先寫）、每次 `tick` 更新存活心跳檔供容器健康檢查；B9 補一條比照寄信 task 的例外（api-contract §log 行、§容器；clarification Q4）。beat 的 log 經 Celery 的 `setup_logging` signal 用既有 `configure_logging`（spec `server-logging`）。

替代方案：資料庫執行紀錄表 `scheduled_job_run`、讓健康檢查反映最近一次成敗（等於開始做監控，超出 ADR-008 D4）。

### D9 沒有觸發者時：啟動 `WARNING` 加 `run_daily_jobs`

選擇：`create_app` 在 eager 時寫一行 `WARNING`；`app/scripts/run_daily_jobs.py` 以 `argparse` 收 `--job`，自訂 `ArgumentParser.error` 不回顯輸入；`app.worker` 在 `main()` 內的 try 裡才 import，`ConfigError` 時印「變數名：原因」以 2 結束、不印堆疊；送出時帶 `DailyJob` 的時間上限與 `queue=default`；eager 時先 `import_default_modules()` 再同行程執行。本機要以 `cd backend && uv run --env-file ../.env python -m app.scripts.run_daily_jobs` 執行，因為 `WorkerSettings` 不讀 `.env` 檔（api-contract §命令列；clarification Q3）。這是 B10 要求維護者確認的降級，已確認。

替代方案：只寫 log（開發與部署者沒有補救手段）；只有指令（沒有啟動標示，會靜默）。

### D10 CI `compose` 驗證範圍

選擇：結構斷言加 `scheduler` 各項（含 `restart: unless-stopped`）；兩層起好後查 `scheduler=enabled`，再以 `docker compose run --rm --no-deps backend python -m app.scripts.run_daily_jobs --job daily_heartbeat` 觸發並在 60 秒內查 worker log（system-design §部署與 Compose 接線；clarification T7）。不在 CI 等真實觸發時刻。

### D11 常駐文件分工

`backend-modules.mdx` 由寫後端程式的 `[@backend-developer]` 在同一個 task 校正（rules.tasks）；ADR-008 D11、B9、ADR-003 D15 決策紀錄、`architecture.mdx`、`local-development.mdx`、`.env.example`、資料表字典前提文字、roadmap 由 `[@technical-writer]`（clarification §交給後續產出、Q5）。各文件的異動內容見 system-design §常駐文件異動，這裡不重寫。`architecture.mdx` §容器視圖的互動圖依 GeneratedFrame 的元件規則改寫提示詞並重新產生，`.notecraft/components/00-prd.deck.tsx` 容器視圖那張投影片的標題同步改為七個容器（維護者 2026-11-30 決定，只改元件標題，不動 `docs/specs/00-prd.mdx`）；不在 worktree 執行 `notecraftapp build` 或 content-visualize 的 build／serve 驗證步驟，以 CI `docs-site` 為驗證。資料表字典 §待決 第 1、4、5 列依 Q5 只改因本 change 變成不成立的文字：第 1 列沒有「沒有排程」的前提，第 4、5 列的「沒有全域排程」指那兩張表沒有全域清除排程，本 change 後仍成立，所以預期不必改字，由 task 核對後記錄結果。B10 的「已確認的降級」清單加上本 change 確認的一例（行程內執行時的啟動 `WARNING` 加手動指令）。

## Risks / Trade-offs

- [觸發時刻 Redis 連不上：`tick` 先把 entry 標成已執行再發布，`OperationalError` 讓 beat 行程結束] → `restart: unless-stopped` 由 Docker 重起；重起後結束前狀態檔還沒記下這次就補觸發一次，已記下則當天遺失、隔天補上；寫進 `backend-modules.mdx` §已知限制與 ADR-008 D11
- [worker 只有 2 個並發，長的每日工作會擋住寄信數分鐘] → 目前只有毫秒級的 `daily_heartbeat`；`backend-modules.mdx` §已知限制寫明超過兩支長工作時錯開時刻或另開佇列
- [Redis 不掛 volume，發布後 worker 取走前 Redis 重啟會遺失當天觸發] → 隔天觸發補上；寫進 §已知限制，不重開 ADR-003 D8
- [狀態 volume 被刪或 shelve 檔壞掉時，第一次啟動不補觸發] → Celery 會重建狀態檔；§已知限制寫明；#726 宣稱 S44 時以此為前提
- [改 `DAILY_JOBS_UTC_TIME` 後重啟可能當天立即補觸發一次] → 每日工作冪等，無害；`.env.example` 與 `local-development.mdx` 寫明
- [每日工作失敗只有 log，可能連續多天沒人察覺] → 每天一行 `daily_heartbeat` 與 `outcome=failed` 的 `ERROR` 行；監控屬 ADR-008 D4 的後續
- [有人 `--scale scheduler=2` 造成重複觸發] → 編排不設副本、CI 斷言、工作冪等兜底
- [映像的 `/app` 屬 root，beat 寫不進預設路徑] → Dockerfile 以 `install -d -o app -g app /app/data /app/beat` 建目錄，指令以 `--schedule /app/beat/celerybeat-schedule` 指定路徑

## Migration Plan

- 沒有資料庫 migration、沒有 HTTP API 變更、沒有 `openapi.json` 變更
- 部署：更新映像與兩份編排檔後執行 `docker compose up -d --wait`（正式層加 `-f docker-compose.prod.yml`），多起一個 `scheduler` 與一個新的具名 volume；`.env` 不必改，未設 `DAILY_JOBS_UTC_TIME` 時用 `18:00`
- 第一次啟動沒有狀態檔，當天若已過觸發時刻不會補觸發，從下一個 `18:00` UTC 開始每天觸發
- 回滾：退回上一版映像與編排檔後 `docker compose up -d --remove-orphans` 移除 `scheduler`；`label-suite-beat`／`beat-state` volume 可留著（再次升級時沿用）或以 `docker volume rm` 刪除，刪除只代表下次升級的第一次啟動不補觸發。回滾後恢復成沒有每日觸發的現況，不影響任何資料

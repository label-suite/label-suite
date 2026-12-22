# Design

## Context

動機見 [proposal.md](./proposal.md) §Why，行為見 `specs/`。類別、方法簽章、狀態圖、交易表與 Sequence Diagram 都在 [system-design.md](./system-design.md)（下稱 sd），這裡只寫決策、取捨、測試策略與落地順序。裁定以 [clarification.md](./clarification.md) 的 Q1–Q3 為準。

形成做法的現況：

- `submission`、`task_trial_round` 已落地（revision `4ae0a68be1b3`），狀態欄與 CHECK 都在，但沒有任何寫入者；目前的 migration head 是 `cb38db9c3dd0`
- 背景工作只有寄信與每日工作。`scoring` 佇列與 worker 的 `-Q default,scoring` 已設好，還沒有任何工作使用它
- 試標完成的動作不存在，所以「呼叫端」在本 change 是測試
- `app/core/config.py` 不計空行與註解已有 393 行，B11 的上限是 400

## Goals / Non-Goals

**Goals:**

- #1147（試標完成與重試，由 #768 拆出）只要呼叫 `request`、`dispatch`、`retry` 三個方法，不必知道佇列、替身或結果表
- #784 只要新增一個 `IaaCalculator` 實作並在 `output_types.json` 指名，不改排入、重試與狀態推進
- 狀態推進的每一步都能用測試製造競爭與故障，不必等真實時間

**Non-Goals:**

- 不做通用的 outbox 或通用的評分工作框架；寄信的行為不變
- 不提供讀取計算狀態的 service：第一個讀的人是 #1146（試標回合表，由 #768 拆出），由它依畫面需要寫
- 不建 T10 的 IAA 關鍵路徑檢查（歸 #111），只在驗收時量一次數字（D11）

## Decisions

### D1 先搬 `core/` 的兩項，行為不變

`QUEUE_ERRORS` 由 `app/mail/service.py` 移到 `app/core/celery_app.py`，`dialect_insert` 由 `account` 的 `repository/avatar_reclaims.py` 移到 `app/core/db.py`，各一個 commit，先於任何使用它們的程式（sd §元件清單、§給使用者的介面說明）。`avatar_reclaims.py` 不留 re-export，`avatar_orphan_sweeps.py` 改從 `app.core.db` import。

- **為什麼**：兩者都要被第二個模組使用，而模組之間不得互相 import repository。分開提交，回歸時看得出是搬移還是新功能
- **替代方案**：在 `task` 複製一份。兩份例外集合或 `ON CONFLICT` 寫法會各自漂移，不採用

### D2 結果表獨立一個 revision，先於程式落地

`task_trial_iaa_result` 以一個接在 `cb38db9c3dd0` 之後的 revision 建立（sd §資料模型異動），約束名稱由既有命名規則產生，JSON 欄用 `JSON(none_as_null=True)` 加 `JSONB` variant，和 `annotation_record` 一致。CHECK 短名為 `result_schema_version_positive`。

釘住目前 head 或表清單的既有測試要跟著改，否則會紅：`test_annotation_work_migration.py`、`test_task_creation_migration.py`、`test_task_schema.py`、`tests/integration/task/test_annotation_work_schema.py`、`test_audit_events_schema.py`、`test_db_comments.py` 與它的 support 清單、`tests/integration/conftest.py` 的清理順序。新表不加進 `ANNOTATION_WORK_TABLES`：那個集合的意思是「revision `4ae0a68be1b3` 的九張表」。

- **替代方案**：把結果塞進 `submission`。一回合至多一份就不能由主鍵保證，字典也已定案分表

### D3 替身開關放 `WorkerSettings`，跨欄位檢查沿用既有的一處

`iaa_stand_in_enabled` 加在 `WorkerSettings`，和 `RESEND_API_BASE_URL` 一樣在 `_worker_combinations` 擋「有 `DATABASE_URL` 又打開」（Q1；sd §設定）。服務、worker、`scheduler` 與 `run_daily_jobs` 都由 `load_settings` 載入這一層或它的子類別，所以一處檢查四個入口都生效，不另寫四份。

`config.py` 剩 7 行額度，加欄位、說明與檢查會超過。在同一個 task 內濃縮 `WorkerSettings` 既有的欄位說明，不加豁免、不拆檔。

- **替代方案**：把設定拆成新檔。為了一個布林值拆檔，改動比濃縮說明大，不採用

### D4 Lite 層編排只傳給後端與 worker，範例檔的值是 `false`

`docker-compose.yml` 以 `${IAA_STAND_IN_ENABLED:-false}` 傳給 `backend` 與 `worker`；`scheduler` 不傳；`docker-compose.prod.yml` 不改（Q1、P1）。`.env.example` 寫 `IAA_STAND_IN_ENABLED=false`，本機開發要用時自己改成 `true`。

- **`scheduler` 為什麼不傳**：它只送出訊息、不計算；主規格 `runtime-config`「兩層編排只給 scheduler 它需要的設定」寫死它的環境鍵恰為三項，CI 的 `compose` job 也逐鍵比對。沒傳時它載入預設的 `false`
- **範例檔為什麼不是 `true`**：Lite 層就是拿 `.env.example` 複製成 `.env` 起的，範例檔寫 `true` 等於 Lite 層預設開啟，違反 Q1 的「預設關閉、明確打開」。`CELERY_TASK_ALWAYS_EAGER` 可以寫 `true`，是因為編排檔從不傳它
- **正式層的兩道防線**：編排檔不傳，`.env` 寫了 `true` 也進不了容器；直接在行程環境設定時，由 D3 的檢查拒絕啟動

CI 的 `compose` job 加結構斷言：Lite 層恰好 `backend` 與 `worker` 帶這個鍵且值為 `false`，正式層沒有任何服務帶它（spec ci-quality-gates「IAA 替身的設定傳錯時 CI 失敗」）。

### D5 由資料指名算法，替身優先

`IaaCalculatorSelector` 依「替身打開 → 目錄指名的實作 → 永久性失敗」選（sd §計算介面）。`output_types.json` 本 change 不改；`OutputTypeCatalog` 只多讀一個選填欄，值不是字串時照既有做法在 import 階段失敗。名稱對不到實作的檢查放在 `iaa_calculators.py` 的 import 階段，讓設定錯誤在啟動時出現，不在第一次計算時才出現。

- **替代方案**：以輸出類型為鍵寫死一張對照表。新增類型要改核心程式，違反 Hard Rule 5
- **替代方案**：替身只補沒有算法的類型。同一份結果會一半真一半假，不採用

### D6 狀態推進全部用條件式 `UPDATE`，工作先於回合

每一次推進都以「目前狀態」為條件，改不到列就是過期的嘗試，整筆 rollback（sd §交易與並發）。寫入順序固定 `submission` → `task_trial_round` → `task_trial_iaa_result`。

`run` 以 rollback（不是 commit）結束讀取用的交易，**共兩次**：讀完 `IaaJobContext`、進入逐類型的計算迴圈之前一次；迴圈結束、寫入之前再一次。最後的交易只含三個寫入。`IaaJobContext` 只放純值，rollback 之後仍可使用。

- **為什麼要兩次**：計算可能長達 270 秒，PostgreSQL 上不先結束就會在計算期間一直佔著交易；算法自己的查詢會再開一個交易，所以寫入之前還要再結束一次。計算介面只讀不 commit，rollback 不會丟資料
- **怎麼驗**：斷言 session 在第一次進入算法時、以及 `complete` 開始時都沒有進行中的交易。不以「另一條連線寫得進 SQLite」判斷：SQLite 驅動的預設模式不會為 `SELECT` 開交易，有沒有 rollback 都會通過
- **重新確認**：讀與寫不在同一個交易，靠 `WHERE status = 'running'` 判斷這次嘗試還算不算數，不靠快照
- **替代方案**：`SELECT … FOR UPDATE` 鎖住工作直到算完。每日收尾與重試都會被擋住，SQLite 也沒有列鎖

### D7 `request`、`retry` 不 commit，`dispatch` 在 commit 之後

兩個方法只在呼叫端的交易裡寫，讓 #1147 能和狀態轉換同時成立（B4、ADR-003 D14）。`dispatch` 另外呼叫，送不進佇列時自己開一個短交易記為算失敗並回傳狀態（Q3），不丟例外，因為呼叫端是系統的自動轉換，沒有使用者能接到這個錯誤。那個短交易接住的資料庫錯誤是 `SQLAlchemyError`、`OSError`、`TimeoutError`（連線被拒時驅動丟的是 `OSError`，不是 SQLAlchemy 的例外；既有的 `health/service.py` 也接這幾類），接到就 rollback、記一行 `ERROR`；其他例外是程式錯誤，照常往外丟。

派送以 `celery.tasks[<名稱>]` 取得 task 物件再 `apply_async`：`send_task` 不理會行程內執行的設定。所以 `app/main.py` 要 import `app.modules.task.tasks`，service 不 import `tasks`。

- **替代方案**：outbox 加排程補送。待派送與計算中在畫面上分不開，使用者沒有按鈕可按；SD-1 已定案不採用

### D8 task 只負責重試與 log，規則都在 service

`compute_round_iaa` 開 session、組選擇器、呼叫 `IaaComputationService.run`，把暫時性失敗換成 `self.retry`，用盡時呼叫 `fail`。**`self.retry` 要在 `worker_session` 離開之後才呼叫**：行程內執行時重試會在同一個呼叫堆疊裡立刻重跑，前一個 session 還開著就會和自己搶 SQLite 的寫入鎖。

**重試的訊息送不進佇列**：Celery 的 `Task.retry` 會接住送出時的錯誤，改丟 `celery.exceptions.Reject(requeue=False)`，訊息就此消失。所以 task 在 `self.retry` 外接住 `Reject`，另開一個 session 呼叫 `fail(submission_id, "queue_unavailable")`（可由「正在算」改起），再正常結束（Q3、B4）。`outcome=retry` 只在重試真的送出時才記。這次寫入也失敗時記一行 `ERROR`，由每日收尾處理。訊息其實有送達時，晚到的那次看到工作已是失敗，當成過期的嘗試結束。

觸發者的角色不重查（SD-2）；工作狀態、回合、執行與設定版本要重查。

### D9 每日收尾一份一個交易，上限 500

`fail_overdue_iaa_jobs` 依 `created_at`、`id` 讀出滿一小時的識別，每份各自一個短交易，和 worker 共用同一個 `fail_job`（sd §Scenario: 逾一小時沒有結束的計算由每日工作記為算失敗）。登記在 `DAILY_JOBS` 最後一列。時鐘可注入，測試不等真實時間。

- **替代方案**：一個 `UPDATE` 改全部。PostgreSQL 上會和正在完成的 worker 以不同順序鎖多列，一份失敗也會連累整批

### D10 答案隔離靠「沒有入口」，用負向測試守住

本 change 沒有端點，所以守的是既有端點沒有多帶東西：以標記員身分讀任務列表、任務詳情與儀表板，比對有沒有計算結果時欄位集合相同；另檢查匯出的介面描述沒有任何名稱含 `iaa`。檢查只看路徑、`operationId`、參數、schema 與屬性的**名稱**，不搜全文：現有文件已有狀態值 `waiting_iaa_confirmation` 與一段提到 IAA 的說明（api-contract；sd §權限檢查點）。

### D11 測試策略

| 對象                                 | 層與做法                                                                                                         |
| :----------------------------------- | :--------------------------------------------------------------------------------------------------------------- |
| 值物件、替身、選擇器、設定、log 欄位 | unit，不碰資料庫                                                                                                 |
| 排入、重試、推進、收尾               | integration，SQLite 與 PostgreSQL 都跑；數值、暫時性與永久性失敗由測試自己的 `IaaCalculator` 提供，不改替身      |
| 同時排入、同時重試                   | integration，只在 PostgreSQL 有真正的列競爭；SQLite 回合以依序確認驗同一組結果                                   |
| 送出的訊息                           | integration，以 `PublishSpy` 攔截，斷言佇列、`task_id` 與參數                                                    |
| 真佇列                               | integration，標 `redis`：真 Redis、同行程的真 worker、SQLite 檔案；由 `backend-redis` job 執行                   |
| 行程內執行                           | integration，只在 Lite 層成立：固定用 SQLite 檔案，不讀 `TEST_DATABASE_URL`，因此兩個資料庫 job 都執行、不略過   |
| 覆蓋率                               | 完成時量 `iaa_*` 各檔的分支覆蓋，目標 90%（T10 的 IAA 關鍵路徑）；`critical-coverage.json` 不改，納入檢查歸 #111 |

### D12 文件

`backend-modules.mdx` 由寫程式的角色依實作校正；字典與 ER 由 `dba` 校正（標已落地與 revision）。`backend-agent-rules.mdx` 的 B4、B9 各補一句並在決策紀錄加一列（SD-1、SD-2、P2），`local-development.mdx` §想走真佇列時 把 `IAA_STAND_IN_ENABLED` 加進後端與 worker 要設成同一組的清單，§環境變數 的表加它的一列（那一節承諾 `.env.example` 的每個設定都有一列），兩份由 `technical-writer` 寫：worker 不讀 `.env`，漏設時本機真佇列會全部算失敗。

## Risks / Trade-offs

- **#784 完成前，正式層的試標回合都是算失敗** → Q1 已接受。失敗代碼 `calculator_unavailable` 讓 #1146、#1147、#782 說得出原因；專案負責人仍可退回草稿
- **遺失的工作最久約一天才顯示為失敗** → 每日只觸發一次。部署者可用 `run_daily_jobs --job fail_overdue_iaa_jobs` 立即收尾；行程內執行沒有觸發者，只能用這個指令
- **重試訊息本身送不進佇列** → 立即記為算失敗 `queue_unavailable`（D8）；只有資料庫同時也寫不進去時，才停在「正在算」等每日收尾
- **真正的算法上線後排隊可能超過一小時** → 還沒開始的工作會被判失敗，重試不會產生第二份結果（SD-4）；由 #784 量過後調整
- **訊息重複送達時可能同時算兩次** → 只有一份寫得進去，另一份 rollback；代價是多一次計算
- **`config.py` 接近行數上限** → D3 濃縮說明；下一個設定要先拆檔
- **#1130 同時改前端共用層** → 本 change 不改 `frontend/` 任何檔案。後合併的一方先併入 `main`，再重跑完整 CI

## Migration Plan

1. 升級順序照既有編排：`migrate` 先完成，後端與 worker 才啟動。新表沒有既有資料要回填，舊版程式不讀它，升級期間不需要停機
2. 正式層不必新增任何環境變數。Lite 層不設時替身是關的；要走完試標流程，在 `.env` 設 `IAA_STAND_IN_ENABLED=true` 後重建 `backend` 與 `worker`
3. 回滾：先換回舊版映像，再視需要 `alembic downgrade cb38db9c3dd0`。舊版 worker 不認得佇列裡剩下的 `compute_round_iaa` 訊息，會丟棄並記錯；對應的工作停在等待中，重新升級後由每日收尾記為算失敗
4. **降版不還原結果內容**：已是算完的回合會沒有結果，再升版也不會自己補。#1147 接上之前，正式環境不會有這種回合

## Open Questions

無。

# System Design

本 change 對應 Issue #934：稽核紀錄 `audit_events` 裡標為個資的值（目前是姓名與 Email）自寫下起保留 13 個月，每天清除一次；只新增保護收窄成「只放行清除個資」；06-01 異動紀錄把被清除的值標成「已清除」。業務依據見 `system-analysis.md` §需求依據（規格 06-02 §稽核事件與保存期限 第 4 條、Q14；06-01 §異動紀錄、Q13），技術面是 ADR-003 D13、ADR-008 D6／D7／D11、backend-agent-rules B4／B5／B6／B7／B8／B9／B13、security-agent-rules S9。

**沒有新端點。** 唯一的 API 異動是既有 `listAccountChanges` 的回應多兩個欄位，見 `api-contract.md`。

主 session 對 `system-analysis.md` 待決問題 3、5、7、9 的技術決定，以及收窄觸發器的方向，本文照做並記成下方 §設計決定 的 D1～D9；其餘待決問題的處理方式在 §技術待決問題。

## 分層與類別

### 元件清單

| 元件                                                                                               | 位置                                              | 新增／修改／沿用                                                       | 職責                                                                                                                                                       |
| :------------------------------------------------------------------------------------------------- | :------------------------------------------------ | :--------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AuditEvent`                                                                                       | `app/core/audit.py`                               | 修改                                                                   | 加 `pii_values`（`JSON(none_as_null=True)`，可空）與部分索引 `ix_audit_events_pii_pending`；只畫屬性，欄位以字典為準                                       |
| `AuditRecorder.record`                                                                             | `app/core/audit.py`                               | 修改                                                                   | 簽章、例外與交易行為不變；組摘要時把標 `pii` 的非空值搬到 `pii_values`、原位留 `null`、加 `pii` 標記（D1）                                                 |
| `summary_view`、`AuditSummaryView`、`AuditChangeView`、`AuditSlot`、`AuditSummaryError`            | `app/core/audit.py`                               | 新增                                                                   | 讀摘要的唯一入口：把 `pii_values` 合回來，每一格回「值、是否已清除」；儲存形狀只有 `core` 知道（D1）                                                       |
| `AuditRetentionPolicy`、`AuditRetentionOutcome`、`AuditPersonalDataPurge`                          | `app/core/audit_retention.py`（新檔）             | 新增                                                                   | 每日清除：算界線、分批、每批一筆交易、時間預算（D3、D4）                                                                                                   |
| `due_personal_data(cutoff, limit)`、`clear_personal_data(event_ids)`                               | `app/core/audit_retention.py`                     | 新增                                                                   | 只產生 SQL 敘述、不做 I/O：挑出到期紀錄、清除一組紀錄的個資；後者是唯一會產生「放行的更新」的地方，日後帳號刪除也呼叫它（D3）                              |
| `months_before`                                                                                    | `app/core/clock.py`                               | **移入**（原 `app/modules/account/service/retention.py` 的模組內函式） | 日曆月回推；帳號紀錄與稽核個資兩套 13 個月共用（D5）                                                                                                       |
| `purge_audit_personal_data`                                                                        | `app/scheduler/tasks.py`                          | 新增                                                                   | 每日工作：`worker_session` → `AuditPersonalDataPurge(db).run()` → 一行只有計數的 `INFO`（D6）                                                              |
| `DAILY_JOBS`                                                                                       | `app/worker.py`                                   | 修改                                                                   | 加一列 `DailyJob(name="purge_audit_personal_data", task="app.scheduler.tasks.purge_audit_personal_data")`；`TASK_MODULES` 已含 `app.scheduler.tasks`，不改 |
| `AccountChangeFieldData`                                                                           | `app/modules/account/schemas/users.py`            | 修改                                                                   | 加 `before_removed: bool`、`after_removed: bool`（JSON `beforeRemoved`、`afterRemoved`）（D9）                                                             |
| `account_change_data`                                                                              | `app/modules/account/service/user_directory.py`   | 修改                                                                   | 改經 `summary_view` 取值；被清除的格回 `null` 加對應旗標                                                                                                   |
| `AccountRetentionService`、`RetentionPolicy`                                                       | `app/modules/account/service/retention.py`        | 修改                                                                   | `months_before` 改從 `app.core.clock` import，行為不變；`__all__` 拿掉 `months_before`，引用它的三個測試檔改從 `core` import                               |
| 新 Alembic revision（`down_revision = "5621efad6f67"`）                                            | `backend/alembic/versions/`                       | 新增                                                                   | 加欄、搬既有紀錄的個資值、部分索引、換更新觸發器（D2、D8）                                                                                                 |
| `UsersRouter.list_account_changes`、`UserDirectoryService.list_changes`、`AccountChangeRepository` | `app/modules/account/`                            | **沿用**（不改）                                                       | 讀路徑不變；repository 照舊 `select(AuditEvent, User.name)`，`pii_values` 隨實體載入                                                                       |
| `require_permission(admin.user_management.view)`                                                   | `app/core/authz.py`                               | **沿用**                                                               | 異動紀錄的授權第 1～3 步                                                                                                                                   |
| `worker_session`、`WorkerDatabase`                                                                 | `app/core/celery_app.py`、`app/core/worker_db.py` | **沿用**                                                               | task 的同步 Session；例外時 rollback 並原樣往上丟                                                                                                          |
| `DailyJob`、`build_beat_schedule`、`install_daily_job_log`、`run_daily_jobs`                       | `app/scheduler/`、`app/scripts/`                  | **沿用**                                                               | 排程、`dailyJob=` 行、手動觸發；預設時間上限 270／300 秒                                                                                                   |
| `AuditFieldSpec.pii`、`AUDIT_REGISTRY`                                                             | `app/core/audit_registry.py`                      | **沿用**                                                               | 哪些欄是個資；寫入當下依它決定搬哪些格                                                                                                                     |
| `Clock`、`utc_now`、`Base`、`UtcDateTime`                                                          | `app/core/clock.py`、`app/core/db.py`             | **沿用**                                                               | 時間來源（B13）、model 基底                                                                                                                                |

**先搜尋再新增（R1）**：

- 在 `backend/app` 搜 `months_before`、`retention`、`purge`：`account/service/retention.py` 已有 13 個日曆月的 `months_before` 與「一批一筆交易、預算用完就停」的 `_in_batches`。`core` 不得 import 模組（契約 `Core does not depend on modules`），所以把**純函式** `months_before` 移到 `core/clock.py` 給兩邊用；`_in_batches` 綁著 `AccountRetentionService` 的兩個計數，搬進 `core` 要改它的形狀，本次只沿用同一個寫法、不抽共用（避免為一個呼叫者做抽象）
- 搜 `cursor`、`scan`：`account_avatar_orphan_scan_cursor` 是「續跑位置存成一列」的先例；本次不需要，因為「還沒清」本身就是 `pii_values IS NOT NULL`，部分索引就是續跑位置（D4）
- 搜 `postgresql_where`：`users.is_seeder`、`account_registration_request`、`account_password_token` 的部分索引寫法沿用
- 搜 `core/` 各模組表（`backend-modules.mdx`）：沒有保留期或去識別化的元件；`audit.py` 擴充、清除另開 `audit_retention.py`（「每個檔案管一件事」）

### 跨模組取用

- `core` 仍**不 import 任何業務模組**。`account` 直接 `from app.core.audit import summary_view`、`from app.core.clock import months_before`；`app.scheduler.tasks` 只 import `app.core`。依 ADR-003 D13，`core` 可被任何模組 import，**不需要新增任何 `ignore_imports`**
- 稽核的寫入與清除都在 `app/core/`（D13），沒有模組自己寫 `audit_events`
- 權限檢查不變：`listAccountChanges` 照舊掛 `require_permission(admin.user_management.view)`（ADR-004 D6）；每日工作沒有使用者，不經授權
- 表與能力的歸屬照 `backend-modules.mdx` §預定模組與資料表歸屬：`audit_events` 在 `app/core/`

### 設計決定

#### D1 去識別化後的表示法：個資值另存一欄，清除就是把那一欄設成空值

寫入時，登錄標 `pii` 的欄位裡**值不是 `null` 的每一格**（`changes.<欄位>.from`、`changes.<欄位>.to`、`details.<欄位>`）不留在 `payload_summary`：原位寫 `null`，值搬到新欄 `pii_values`（形狀同摘要、只含搬過去的格），`payload_summary` 另加 `pii` 標記搬了哪幾格。清除只做一件事：`pii_values` 從有值改成 SQL `NULL`；`payload_summary` 與 `pii` 標記一字不動。

一筆 `user.updated`（改了姓名與 Email），寫入後：

```json
{
  "payload_summary": {
    "changes": {
      "email": { "from": null, "to": null },
      "name": { "from": null, "to": null }
    },
    "details": {},
    "pii": { "changes": { "email": ["from", "to"], "name": ["from", "to"] }, "details": [] }
  },
  "pii_values": {
    "changes": {
      "email": { "from": "amy@example.com", "to": "amy.chen@example.com" },
      "name": { "from": "Amy", "to": "Amy Chen" }
    },
    "details": {}
  }
}
```

清除後 `payload_summary` 不變，`pii_values` 為 `NULL`。一筆 `user.created` 的 `name.from` 本來就是 `null`，不搬、不標，所以清除後讀出來是「本來沒有值」，不是「已清除」。沒有任何個資值的紀錄（停用、啟用、角色變更、重發信）沒有 `pii` 標記，`pii_values` 為 `NULL`，永遠不會被清除選到。

讀的一方一律經 `summary_view(event)`：有標記的格，`pii_values` 有值就取原值（`removed=False`），已清除就回 `value=None, removed=True`；沒標記的格照 `payload_summary`。

理由：

- **資料庫能自己驗「只換掉個資」**：放行的更新只有「一欄從有值變空值、其餘十欄逐字相同」，兩層資料庫的觸發器都能用常數個欄位比較寫出來（D2）；個資以外的內容放在 `payload_summary`，任何更新碰到它都會被拒絕，06-02 第 4 條第 3 子項因此由資料庫保證，不只靠程式
- **逐值精確**：「已清除」只標在真的被清掉的那一格，滿足 06-01「被清掉的值，每一個都顯示已清除」，也能和「本來沒有舊值」（`before` 為 `null`）區分
- **不靠資料庫知道登錄**：哪些格是個資在寫入當下依登錄決定並存在列上（`pii` 標記），觸發器不必知道哪些欄位是個資，任務設定驅動（Hard Rule 5）不受影響；之後登錄改了某欄的 `pii` 也不回頭改已寫的紀錄
- **清除不可還原**：值從資料庫消失，對任何人都讀不回來；畫面不區分清除原因（06-01 Q13）

不採用：

| 做法                                        | 不採用的原因                                                                                                                    |
| :------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------ |
| 原位把值改成 `null`，不加標記               | 無法和「本來沒有值」區分                                                                                                        |
| 原位換成哨兵字串（例 `"[removed]"`）        | 使用者可以把姓名取成同一個字串，無法區分                                                                                        |
| 原位換成標記物件（例 `{"$removed": true}`） | 登錄欄位的值本來就允許物件，觸發器要比對巢狀 JSON 才能確認「只動了個資格」；SQLite 觸發器不能用 CTE、不能迴圈，寫不出通用的比對 |
| 加 `pii_removed_at` 時間欄                  | 規格不顯示也不區分清除時間與原因；`pii_values IS NULL` 加 `pii` 標記已足夠判斷，少一欄就少一個觸發器要核對的變化                |

#### D2 只新增保護收窄：唯一放行的 `UPDATE`

新 revision 把「拒絕所有 `UPDATE`」換成「只放行清除個資」，`DELETE` 照舊拒絕，PostgreSQL 的 `TRUNCATE`、SQLite 的沿用 `id` 與非正數 `id` 照舊拒絕。放行條件（兩層相同）：

- `OLD.pii_values IS NOT NULL` 而且 `NEW.pii_values IS NULL`（SQL `NULL`；寫成 JSON `null` 會被拒絕）
- 其餘十欄都不變：`id`、`actor_user_id`、`actor_role`、`action`、`task_id`、`target_type`、`target_id`、`request_id`、`occurred_at` 逐欄 `IS NOT DISTINCT FROM`（SQLite 用 `IS`），`payload_summary` **以文字逐字比較**（PostgreSQL `NEW.payload_summary::text IS NOT DISTINCT FROM OLD.payload_summary::text`，`json` 型別保留原文；SQLite 直接比 TEXT）

| 層         | 觸發器                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| :--------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL | 拆掉 `audit_events_reject_update_delete`；新增 `plpgsql` 函式 `audit_events_guard_update()` 與 `BEFORE UPDATE … FOR EACH ROW` 觸發器 `audit_events_guard_update`（條件不成立時 `RAISE EXCEPTION … USING ERRCODE = 'restrict_violation'`，成立時 `RETURN NEW`）；另建 `BEFORE DELETE … FOR EACH ROW` 觸發器 `audit_events_reject_delete` 沿用既有函式 `audit_events_reject_change()`；`audit_events_reject_truncate` 不動。`INSERT … ON CONFLICT DO UPDATE` 走同一個更新觸發器 |
| SQLite     | 拆掉 `audit_events_reject_update`；新增 `BEFORE UPDATE` 觸發器 `audit_events_guard_update`，`WHEN NOT (<放行條件>)` 時 `RAISE(ABORT, 'audit_events is append-only')`；`audit_events_reject_delete`、`audit_events_reject_id_reuse`、`audit_events_reject_non_positive_id` 不動                                                                                                                                                                                                |

兩層違反時都被 SQLAlchemy 包成 `IntegrityError`。觸發器**不檢查時間**：13 個月由每日工作決定，日後帳號刪除要能當下清除，資料庫層只保證「清除只換掉個資」。觸發器是 B5 第 (2) 種例外的原始 DDL，寫法比照 `bf7c320e6b58`。

**SQLite 的 DDL 會自動 commit**：migration 中途失敗時，已執行的 DDL 不會跟著 rollback，所以每一步都必須可重跑——拆觸發器用 `DROP TRIGGER IF EXISTS`（PostgreSQL 另用 `DROP FUNCTION IF EXISTS`），建觸發器用 `CREATE TRIGGER IF NOT EXISTS`（PostgreSQL 用 `CREATE OR REPLACE FUNCTION`，觸發器先 `DROP TRIGGER IF EXISTS` 再建），部分索引用 `if_not_exists`／`if_exists`；`downgrade` 同樣照這個原則寫。

#### D3 只做每日工作；清除邏輯以「一組紀錄」為單位，日後帳號刪除直接重用

（主 session 對 sa 待決問題 3 的決定）本次**不做**依帳號清除的入口或端點。清除寫成 `clear_personal_data(event_ids) -> Update`：輸入一組紀錄的 `id`，產生 `UPDATE audit_events SET pii_values = NULL WHERE id IN (…) AND pii_values IS NOT NULL`，不做 I/O。每日工作與日後的帳號刪除都只用它清除，差別只在「怎麼選出那一組 `id`」：每日工作用 `due_personal_data(cutoff, limit)`；帳號刪除日後自己決定「這個帳號的個資」怎麼選（sa 待決問題 3 的後半，留給那個 change），在它自己的 async 交易裡 `await session.execute(clear_personal_data(ids))`。只新增保護因此只有一條路。

#### D4 補做保證：分批、冪等、由舊到新、預算用完隔天接著做

（主 session 對 sa 待決問題 5 的決定，不改規格）

- **選取**：`due_personal_data(cutoff, limit)` = `SELECT id FROM audit_events WHERE pii_values IS NOT NULL AND occurred_at <= :cutoff ORDER BY occurred_at, id LIMIT :limit`，走部分索引 `ix_audit_events_pii_pending (occurred_at, id) WHERE pii_values IS NOT NULL`。清過的紀錄離開索引，所以每天只掃還沒清的列，不會隨歷史量變慢；最舊的先清
- **分批**：`AuditRetentionPolicy` 預設每批 500 筆、預算 240 秒（低於 `DailyJob` 預設的 270 秒軟上限與 300 秒硬上限，與 `account` 的每日清除同一組數字）；每批「選 500 個 `id` → 一句以主鍵 `IN` 的 `UPDATE` → commit」，預算在每批 commit 之後檢查
- **冪等**：條件含 `pii_values IS NOT NULL`，重跑或兩次執行同時跑（手動觸發撞上排程）只會讓後到的那句更新影響 0 列，不出錯、不重複；PostgreSQL 在 READ COMMITTED 下等前一筆 commit 後重新評估條件，SQLite 寫入本來就排隊
- **接續**：預算用完回 `complete=False`，已 commit 的批次保留；剩下的明天第一批就先清（最舊的在最前面）。停機跨過觸發時刻時，既有排程會補送一次（`daily-scheduler`）
- **預期吞吐**：一批是一次走部分索引的 `SELECT` 加一次以主鍵 `IN` 的 `UPDATE`，觸發器每列只做常數個欄位比較，每批遠低於 1 秒；以每批 1 秒的保守上限估，一次 240 秒可清 ≥ 120,000 筆。正常每日到期量 = 13 個月前那一天寫下的「新增帳號」「編輯帳號」紀錄數，預期是個位數到數百筆，一次一定跑完；`audit_events` 在 2026-12-04 才上線，第一批到期最早在 2028-01，不會有上線即積壓。實測數字由實作階段在兩層資料庫各量一次（見 §技術待決問題 T2）

#### D5 13 個月的算法與 `account-retention` 相同

（主 session 對 sa 待決問題 9 的決定）`AuditRetentionPolicy.cutoff(now) = months_before(now, 13)`，`occurred_at <= cutoff` 即到期，從紀錄寫下的時刻起算；月底沒有同一天時取該月最後一天（例：2027-03-31 執行時界線是 2026-02-28 同一時刻）。`months_before` 移到 `app/core/clock.py`，`account` 的 `RetentionPolicy` 改 import 它，兩套 13 個月是同一個函式。

#### D6 每日工作放在 `app/scheduler/tasks.py`

清除邏輯依 ADR-003 D13 在 `app/core/`；task 依 backend-agent-rules B9 的適用路徑「共用基礎建設的 task 落在它自己的頂層套件，或列在每條入口契約 `source_modules` 裡的非入口套件如 `app/scheduler/tasks.py`」放 `app/scheduler/tasks.py`。它不屬於任何業務模組，`app/core/` 也不放 task；契約 `Scheduler entry does not import modules` 照擋，task 只 import `app.core`。task 設定：`bind=True`、`ignore_result=True`、`max_retries=0`、不收參數；log 只有固定欄位 `auditRetention=personal_data cleared=<n> batches=<n> complete=<true|false>`（B9 每日工作例外）。

#### D7 文件同步

（主 session 對 sa 待決問題 7 的決定）本次一併改下列文件，讓上下位文件一致；規劃階段已改的標「已改」，其餘交給實作階段（`technical-writer`）：

| 文件                                                                                | 節                                                      | 要改成                                                                                                                                                                                                                                                                                                           | 狀態                       |
| :---------------------------------------------------------------------------------- | :------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------- |
| `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json` | §`audit_events`                                         | 加 `pii_values` 與部分索引；「不可變」「保留」改成紀錄一直保留、個資 13 個月清除、只放行清除個資的更新                                                                                                                                                                                                           | 已改，`pnpm check:er` 通過 |
| `docs/diagrams/architecture/backend-modules.mdx`                                    | 見 §常駐文件異動                                        | —                                                                                                                                                                                                                                                                                                                | 已改                       |
| `docs/diagrams/architecture/endpoint-authorization.mdx`                             | `listAccountChanges` 列                                 | 見 `api-contract.md` §常駐文件異動                                                                                                                                                                                                                                                                               | 已改                       |
| `docs/development/rules/security-agent-rules.mdx`                                   | S9                                                      | 禁止欄改成「刪除 `audit_events` 的列；以清除個資以外的方式更新它」；例外欄寫明唯一例外（`pii_values` 從有值改成空值、其餘欄不變，只經 `core.audit_retention.clear_personal_data`）；反例的 `UPDATE audit_events SET actor_id = NULL` 保留並說明為什麼仍是反例                                                    | 待實作                     |
| `docs/development/rules/backend-agent-rules.mdx`                                    | B8                                                      | 正例改成「稽核事件列永遠不刪；其中標 `pii` 的值自寫下起保留 13 個月，由每日工作清除，清除只能把 `pii_values` 改成空值」；決策紀錄加一列                                                                                                                                                                          | 待實作                     |
| `docs/development/adr/008-deployment-and-operations.mdx`                            | D6 決定與「變困難」第 3 條；D7 決定、匿名化細節表、後果 | D6：個資值另存、只放行清除個資的更新；D7：紀錄一直保留（「至少一個曆年」仍成立），個資 13 個月，刪除請求時這個帳號在稽核紀錄裡的個資當下清除。**D7 的標題不改**，`backend-modules.mdx` 等多處以它的錨點連過去                                                                                                    | 待實作                     |
| `docs/development/architecture.mdx`                                                 | §稽核與可追溯 摺疊區塊                                  | `payload_summary` 列改寫、加 `pii_values` 列；「保留至少一個日曆年，沒有自動刪除；任何封存或清除機制都要另外經過審核」改成紀錄一直保留、個資 13 個月每日清除；「另外經過審核」改寫成：本機制的審核以 PR 上的三項證據為準（維護者裁定、`design-reviewer` 規劃審閱、Codex 程式審查；clarification Q2，2026-12-05） | 待實作                     |

`data-field-inventory.mdx` 是凍結快照，不改。

#### D8 既有紀錄的搬移

新 revision 在換觸發器之前把既有紀錄改成 D1 的形狀（B5 第 (3) 種例外，docstring 寫明）：

- 範圍：`action` 為 `user.created`、`user.updated` 的列（這個 revision 當下登錄裡只有這兩個動作有個資欄，`name`、`email`，都在 `changes`）。migration 不 import 應用程式，這份清單以常數寫在 migration 裡，並註明它是寫 migration 當下登錄的快照
- 做法：拆掉舊更新觸發器 → `add_column` → 逐批讀這些列、搬值、加標記、寫回（以 SQLAlchemy Core 的 `select`／`update`，不拼字串）→ 建部分索引 → 建新觸發器。已有 `pii` 標記的列跳過，所以中途失敗重跑不會重複搬。因為 SQLite 的 DDL 自動 commit（見 D2），`add_column` 前先以 inspector 檢查 `pii_values` 是否已存在、存在就略過，拆與建觸發器、索引都用 `IF EXISTS`／`IF NOT EXISTS`，整個 `upgrade` 從任何一步中斷後重跑都能完成
- 量級：每個帳號一筆 `user.created` 加每次編輯一筆 `user.updated`；功能 2026-12-04 才上線，正式環境預期是數十到數百列，最多數千列
- 回復：`downgrade`，見 §資料模型異動

#### D9 06-01 回應怎麼告訴前端「已清除」

`AccountChangeFieldData` 加兩個必有的布林欄 `beforeRemoved`、`afterRemoved`。被清除的那一邊值為 `null`、旗標為真；其餘情況旗標為假、值照舊（`null` 仍表示「本來沒有值」）。這是**只加欄位**，既有欄位的型別與語意不變，不是破壞性變更；`openapi.json`、文件站副本與 Orval 產物要在同一個 commit 重產（api-agent-rules A5），前端的 `audit-log-entry-list.tsx` 改以旗標判斷，不以 `null` 判斷。細節見 `api-contract.md`。

### Class Diagram

```mermaid
classDiagram
  direction LR
  class UsersRouter {
    <<router account/router/users.py 沿用>>
    +list_account_changes(user_id UUID, limit int, offset int, service UserDirectoryService) ApiResponse~PaginatedResponse~AccountChangeData~~
  }
  class UserDirectoryService {
    <<service account/service/user_directory.py 沿用>>
    +list_changes(user_id UUID, limit int, offset int) PaginatedResponse~AccountChangeData~
  }
  class account_change_data {
    <<service 函式 修改>>
    +account_change_data(row AccountChangeRow) AccountChangeData
  }
  class AccountChangeRepository {
    <<repository account_changes.py 沿用>>
    +page_for_user(user_id UUID, limit int, offset int) list~AccountChangeRow~
    +count_for_user(user_id UUID) int
  }
  class AccountChangeFieldData {
    <<schema 修改>>
    +field AccountChangeField
    +before str | None
    +after str | None
    +before_removed bool
    +after_removed bool
  }
  class AuditRecorder {
    <<core.audit 修改>>
    +record(session AsyncSession | Session, entry AuditEntry) AuditEvent | None
    -_summary(spec AuditActionSpec, entry AuditEntry) tuple~dict, dict | None~ | None
  }
  class summary_view {
    <<core.audit 新增：純函式>>
    +summary_view(event AuditEvent) AuditSummaryView
  }
  class AuditSummaryView {
    <<core.audit 新增：frozen dataclass>>
    +changes Mapping~str, AuditChangeView~
    +details Mapping~str, AuditSlot~
  }
  class AuditChangeView {
    <<frozen dataclass>>
    +before AuditSlot
    +after AuditSlot
  }
  class AuditSlot {
    <<frozen dataclass>>
    +value AuditValue
    +removed bool
  }
  class AuditSummaryError {
    <<ValueError 新增>>
    +reason str
  }
  class AuditEvent {
    <<model: audit_events 修改>>
    +id int
    +actor_user_id UUID | None
    +actor_role str
    +action str
    +task_id UUID | None
    +target_type str
    +target_id str
    +payload_summary dict
    +pii_values dict | None
    +request_id str | None
    +occurred_at datetime
  }
  class purge_audit_personal_data {
    <<celery task app/scheduler/tasks.py 新增>>
    +purge_audit_personal_data(self Task) None
  }
  class AuditPersonalDataPurge {
    <<core.audit_retention 新增>>
    -_db Session
    -_policy AuditRetentionPolicy
    -_clock Clock
    +__init__(db Session, *, policy AuditRetentionPolicy | None = None, clock Clock = utc_now)
    +run() AuditRetentionOutcome
  }
  class AuditRetentionPolicy {
    <<core.audit_retention 新增：frozen dataclass>>
    +retention_months int = 13
    +batch_size int = 500
    +time_budget timedelta = 240s
    +cutoff(now datetime) datetime
  }
  class AuditRetentionOutcome {
    <<frozen dataclass>>
    +cleared int
    +batches int
    +complete bool
  }
  class audit_retention_statements {
    <<core.audit_retention 新增：純函式>>
    +due_personal_data(cutoff datetime, limit int) Select
    +clear_personal_data(event_ids Collection~int~) Update
  }
  class months_before {
    <<core.clock 移入>>
    +months_before(moment datetime, months int) datetime
  }
  class worker_session {
    <<core.celery_app 沿用>>
    +worker_session(app Celery) Iterator~Session~
  }
  class require_permission {
    <<core.authz 沿用>>
    +require_permission(key PermissionKey) Depends
  }
  class RetentionPolicy {
    <<account/service/retention.py 修改：改 import>>
    +session_cutoffs(now datetime) SessionCutoffs
  }
  UsersRouter ..> require_permission : admin.user_management.view
  UsersRouter --> UserDirectoryService : Depends
  UserDirectoryService --> AccountChangeRepository
  UserDirectoryService ..> account_change_data
  account_change_data ..> summary_view
  account_change_data ..> AccountChangeFieldData
  AccountChangeRepository ..> AuditEvent : select
  summary_view ..> AuditEvent : 讀
  summary_view ..> AuditSummaryView
  summary_view ..> AuditSummaryError : raises
  AuditSummaryView --> AuditChangeView
  AuditChangeView --> AuditSlot
  AuditRecorder ..> AuditEvent : add（payload_summary＋pii_values）
  purge_audit_personal_data ..> worker_session
  purge_audit_personal_data --> AuditPersonalDataPurge
  AuditPersonalDataPurge --> AuditRetentionPolicy
  AuditPersonalDataPurge ..> audit_retention_statements
  AuditPersonalDataPurge ..> AuditRetentionOutcome
  AuditRetentionPolicy ..> months_before
  RetentionPolicy ..> months_before
  audit_retention_statements ..> AuditEvent : 只改 pii_values
```

### 寫入時分開存個資

`AuditRecorder.record` 的驗證規則、順序與 `AuditEntryError` 都不變；只有組摘要的最後一步多做一件事。

```mermaid
sequenceDiagram
  participant S as 業務 service（例 UserAdminService）
  participant R as AuditRecorder
  participant G as AuditRegistry
  participant DB as Session
  S->>R: record(session, AuditEntry)
  R->>G: get(action)
  R->>R: 驗證（規則與順序不變）
  R->>R: 算出改變的欄位，完整摘要 ≤ 16384 位元組
  loop 登錄標 pii 的每一欄
    R->>R: 值不是 null 的格：值搬到 pii_values，原位寫 null，pii 標記記下這一格
  end
  alt 沒有任何個資值
    R->>R: 不加 pii 標記，pii_values = None（SQL NULL）
  end
  R->>DB: session.add(AuditEvent(payload_summary, pii_values, …))
  R-->>S: AuditEvent
```

### 一筆紀錄的個資狀態

```mermaid
stateDiagram-v2
  [*] --> 無個資 : 寫入時沒有任何 pii 值
  [*] --> 保留中 : 寫入時有 pii 值（pii_values 有值）
  保留中 --> 已清除 : clear_personal_data（每日工作：寫下已滿 13 個月）
  無個資 --> [*]
  已清除 --> [*]
  note right of 已清除 : pii_values 為 NULL，pii 標記留著；不能再改回有值
```

`無個資` 與 `已清除` 都沒有出口：觸發器拒絕任何其他更新，也拒絕刪除。

## 關鍵情境

標題用規格書驗收標準的名稱。每日工作的情境從 task 開始（沒有 HTTP），畫到 task 寫完 log 為止；06-01 的兩個情境畫到 router 回傳回應為止。

### Scenario: 滿 13 個月清除個資

06-02-S70。

```mermaid
sequenceDiagram
  participant B as scheduler 容器（beat）
  participant T as purge_audit_personal_data（task）
  participant P as AuditPersonalDataPurge
  participant DB as worker Session／DB
  B->>T: 每天 DAILY_JOBS_UTC_TIME 送進 default 佇列
  T->>DB: worker_session(self.app)
  T->>P: run()
  P->>P: now = clock()；cutoff = months_before(now, 13)
  P->>DB: due_personal_data(cutoff, 500)
  DB-->>P: 寫下已滿 13 個月、pii_values 不為 NULL 的 id（由舊到新）
  P->>DB: clear_personal_data(ids)：SET pii_values = NULL WHERE id IN (…) AND pii_values IS NOT NULL
  DB->>DB: audit_events_guard_update：舊值有、新值 NULL、其餘十欄不變 → 放行
  P->>DB: commit()
  P->>DB: due_personal_data(cutoff, 500)
  DB-->>P: 空
  P-->>T: AuditRetentionOutcome(cleared=n, batches=1, complete=True)
  T->>T: INFO auditRetention=personal_data cleared=n batches=1 complete=true
  alt 任何一批失敗（資料庫錯誤、觸發器拒絕）
    DB-->>P: 例外（IntegrityError 等）
    P-->>T: 原樣往上丟
    T->>DB: worker_session rollback 這一批；已 commit 的批次保留
    T-->>B: dailyJob=purge_audit_personal_data outcome=failed（不重試，明天再跑）
  end
```

時間、動作與操作者在 `payload_summary` 與其他欄，這次更新碰不到。

### Scenario: 未滿 13 個月保留個資

06-02-S69。

```mermaid
sequenceDiagram
  participant T as purge_audit_personal_data（task）
  participant P as AuditPersonalDataPurge
  participant DB as worker Session／DB
  T->>P: run()
  P->>P: cutoff = months_before(now, 13)
  P->>DB: due_personal_data(cutoff, 500)
  Note over DB: occurred_at > cutoff 的紀錄不在結果裡，即使 pii_values 有值
  DB-->>P: 空（或只有更舊的紀錄）
  P-->>T: AuditRetentionOutcome(complete=True)
  T->>T: INFO auditRetention=personal_data cleared=0 batches=0 complete=true
```

月底邊界照 `months_before`：例如 2027-03-31 10:00 執行時，2026-02-28 10:00 之後寫下的紀錄都還保留。

### Scenario: 個資最多晚一天清除

06-02-S71。剛滿 13 個月的紀錄在當天的執行之後才滿期，隔天的執行一定會把它選進來；這張圖畫預算用完、隔天接續的路徑（D4）。

```mermaid
sequenceDiagram
  participant T as purge_audit_personal_data（task）
  participant P as AuditPersonalDataPurge
  participant DB as worker Session／DB
  Note over T,DB: 第一天
  T->>P: run()
  loop 每一批
    P->>DB: due_personal_data(cutoff, 500)
    P->>DB: clear_personal_data(ids)
    P->>DB: commit()
    opt clock() − 開始時間 ≥ 240 秒
      P-->>T: AuditRetentionOutcome(complete=False)
    end
  end
  T->>T: INFO auditRetention=personal_data cleared=… complete=false
  Note over T,DB: 隔天（或停機後排程補送的那一次）
  T->>P: run()
  P->>DB: due_personal_data(新的 cutoff, 500)
  DB-->>P: 前一天剩下的最舊紀錄排在最前面，加上今天剛滿期的
  P->>DB: clear_personal_data(ids)，commit()，直到空
  P-->>T: AuditRetentionOutcome(complete=True)
```

### Scenario: 清除只換掉個資

06-02-S72。清除本身只改 `pii_values`；任何想順手改別的欄或刪整筆的寫法都被資料庫擋下（D2）。

```mermaid
sequenceDiagram
  participant C as 任何寫入者（ORM 或原始 SQL）
  participant DB as audit_events 觸發器
  C->>DB: UPDATE … SET pii_values = NULL（其餘欄不動）
  DB-->>C: 放行；筆數不變，payload_summary 逐字相同
  alt 同時改了其他欄（例 payload_summary、actor_user_id、occurred_at）
    C->>DB: UPDATE … SET pii_values = NULL, actor_user_id = NULL
    DB-->>C: 拒絕（PostgreSQL restrict_violation／SQLite ABORT → IntegrityError），整句不生效
  else 已清除的紀錄再改回有值
    C->>DB: UPDATE … SET pii_values = '{…}'
    DB-->>C: 拒絕
  else 寫成 JSON null 而不是 SQL NULL
    C->>DB: UPDATE … SET pii_values = 'null'
    DB-->>C: 拒絕
  else 刪除或清空
    C->>DB: DELETE FROM audit_events …（PostgreSQL 另含 TRUNCATE）
    DB-->>C: 拒絕
  end
```

### Scenario: 稽核紀錄本身一直保留

06-02-S68。每日工作只發 `UPDATE`，從不發 `DELETE`；就算有人想刪，上一張圖的觸發器也會拒絕。清除後的紀錄照常被讀到，見下一個情境。

```mermaid
sequenceDiagram
  participant T as purge_audit_personal_data（task）
  participant DB as worker Session／DB
  T->>DB: clear_personal_data(ids)（只有 UPDATE）
  DB-->>T: n 列更新，0 列刪除
  Note over DB: id、occurred_at、action、actor_user_id、actor_role、target、payload_summary 都還在
```

### Scenario: 被清除的值顯示已清除

06-01-S62。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal／require_permission
  participant Router as UsersRouter.list_account_changes
  participant Service as UserDirectoryService
  participant Repo as AccountChangeRepository
  participant DB
  Client->>Auth: GET /api/v1/users/{userId}/account-changes?limit&offset（httpOnly cookie）
  alt 沒有可通行的登入狀態
    Auth-->>Client: 401 AUTH_REQUIRED
  else 系統角色的格關閉（平台成員）
    Auth-->>Client: 403 PERMISSION_DENIED
  end
  Auth->>Router: Principal
  alt userId 不是 UUID 或分頁參數不合
    Router-->>Client: 422 VALIDATION_FAILED
  end
  Router->>Service: list_changes(user_id, limit, offset)
  Service->>DB: 帳號存在且未匿名化？
  alt 不存在或已匿名化
    Service-->>Router: NotFoundError
    Router-->>Client: 404 NOT_FOUND
  end
  Service->>Repo: count_for_user、page_for_user
  Repo->>DB: select(AuditEvent, User.name)…（pii_values 一併載入）
  DB-->>Repo: 列
  Repo-->>Service: AccountChangeRow 清單
  loop 每一筆
    Service->>Service: account_change_data(row) → summary_view(event)
    Note over Service: 有 pii 標記且 pii_values 為 NULL 的格：value=None, removed=True<br/>→ before／after = null、beforeRemoved／afterRemoved = true<br/>不回清除原因、request_id、actor_role、details
  end
  Service-->>Router: PaginatedResponse[AccountChangeData]
  Router-->>Client: 200 envelope（data.items[].changes[] 帶 beforeRemoved、afterRemoved）
```

時間、操作類型與操作者照舊：`occurredAt`、`action` 來自紀錄本身，操作者名稱來自 `users` 的連表，都不是 `pii_values`。

### Scenario: 其他異動不受清除影響

06-01-S63。

```mermaid
sequenceDiagram
  participant Client
  participant Router as UsersRouter.list_account_changes
  participant Service as UserDirectoryService
  participant DB
  Client->>Router: GET /api/v1/users/{userId}/account-changes（授權與錯誤同上一張）
  Router->>Service: list_changes(...)
  Service->>DB: 讀這個帳號的紀錄
  Note over DB: user.deactivated 只有 is_active，寫入時沒有 pii 值：<br/>沒有 pii 標記、pii_values 為 NULL，每日工作從未選到它
  Service->>Service: summary_view：每一格 removed=False
  Service-->>Router: changes = [{field: status, before: active, after: inactive, beforeRemoved: false, afterRemoved: false}]
  Router-->>Client: 200 envelope
```

### 本次不畫的驗收條目

- 06-02-S73「帳號刪除時一併清除個資」：依 clarification Q1（2026-12-05），規則留在規格 06-02、PRD 這次不改；S73 不在本次驗收，移到 #942（帳號刪除請求與就地匿名化），由它重用 `clear_personal_data(event_ids)`（D3）。本次沒有呼叫者，因此不畫
- 06-02-S74「操作紀錄不受個資清除影響」：角色權限頁還不寫稽核事件（#729）。設計上已保證：只要那些動作的欄位都登錄成 `pii=False`，寫入時就不會有 `pii_values`，每日工作永遠選不到（同 06-01-S63 的路徑）。怎麼驗收見 sa 待決問題 6
- 06-02-S59「稽核紀錄至少保留一個曆年」：紀錄一直保留，自然成立；本次不改

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                      | 異動         | 摘要                                                                                                                                                               |
| :---------------------- | :----------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §目錄                   | 修改         | `versions/` 加 `audit_events` 的個資欄與新觸發器；`scheduler/` 加 `purge_audit_personal_data`                                                                      |
| §`core/` 各模組         | 修改＋新增列 | `clock.py` 加 `months_before`；`audit.py` 加讀法（`summary_view` 等）與「唯一放行的更新」；新增 `audit_retention.py` 一列                                          |
| §稽核紀錄               | 修改         | 加「個資的保存」「清除個資」兩列；「只新增」改成只放行清除個資的更新；「讀取」改成經 `summary_view`；Class 圖加 `pii_values`、讀法與清除的類別；加每日清除的序列圖 |
| §背景工作與寄信         | 修改         | 註明 `purge_audit_personal_data` 開資料庫、只碰 `audit_events`                                                                                                     |
| §每日排程               | 修改         | 「示範工作」列改成「共用基礎建設的每日工作」並加 `purge_audit_personal_data`；Class 圖加它                                                                         |
| §account                | 修改         | `user_directory.py` 列：`account_change_data` 經 `summary_view`、回 `beforeRemoved`／`afterRemoved`；`retention.py` 列：`months_before` 改用 `core.clock`          |
| §新增業務模組的檢查清單 | 修改         | 稽核那一項加「讀自己的紀錄以 `summary_view` 取值」                                                                                                                 |
| §決策紀錄               | 新增         | 2026-12-05 一列                                                                                                                                                    |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`（§`audit_events`、統計 390 → 391 欄、決策紀錄）
- ER：`docs/diagrams/architecture/database-schema.er.json`（`audit_events` 加 `pii_values`、改 `payload_summary` 說明與表說明、meta 的欄數）；`pnpm check:er` 已通過

| 表             | 異動                               | 欄位／索引                                                                                                                                                                                                                                                                                                                                                                            | 波及的表（依字典 FK 與被參照）                                           | Alembic migration 可逆                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | SQLite 與 PostgreSQL 的差異                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| :------------- | :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audit_events` | 加欄、加索引、搬既有資料、換觸發器 | `pii_values`（`json`，可空，comment：`Registered personal-data values moved out of payload_summary; set to NULL once, when they are removed.`）；部分索引 `ix_audit_events_pii_pending (occurred_at, id) WHERE pii_values IS NOT NULL`（名稱明寫，`ix_%(column_0_label)s` 會撞到既有的 `ix_audit_events_occurred_at`）；`payload_summary` 的 `pii` 標記（不是欄位）；更新觸發器（D2） | 無：`audit_events` 只參照 `users`（`actor_user_id`，不變），沒有表參照它 | **可逆**。`downgrade`：拆新觸發器（PostgreSQL 另拆函式與 `audit_events_reject_delete`）→ 把 `pii_values` 有值的格搬回 `payload_summary`、拿掉所有 `pii` 標記 → 拆部分索引 → 拆欄 → 重建原本的 `audit_events_reject_update_delete`（PostgreSQL）或 `audit_events_reject_update`（SQLite）。升級前已存在的資料經 `upgrade → downgrade` 回到相同內容（JSON 相等）。**唯一不能還原的是每日工作已清掉的值**：它們在升級之後才被清除、本來就不可還原，降級後那些格是 `null` 且失去「已清除」標記；docstring 寫明 | ① 加欄：兩層都用 `op.add_column`（SQLite 原生 `ALTER TABLE ADD COLUMN`），**不用 batch 模式**，否則 SQLite 重建表會拿掉四個觸發器；降級拆欄用原生 `ALTER TABLE DROP COLUMN`（SQLite ≥ 3.35，本機 3.53），之前先拆掉引用它的部分索引與觸發器。② JSON：PostgreSQL 是 `json`（保留原文，觸發器以 `::text` 逐字比較），SQLite 是 TEXT；兩層都用 `JSON(none_as_null=True)`，ORM 的 `None` 寫成 SQL `NULL`，`clear_personal_data` 以 `sa.null()` 明寫。③ 部分索引：model 與 migration 都帶 `postgresql_where`／`sqlite_where` 同一個述詞。④ 觸發器：PostgreSQL 一個 `plpgsql` 函式加列觸發器，SQLite 一個 `WHEN` 觸發器（不能用 CTE，所以條件只用欄位比較）。⑤ 並發：PostgreSQL READ COMMITTED 下第二次更新重新評估 `pii_values IS NOT NULL`；SQLite 單一寫入者 |

### B7 兩層都要有的測試

下列行為牽涉兩層差異，`backend-sqlite` 與 `backend-postgres` 都要跑：

- 觸發器：放行的清除成功；同時改任一其他欄、改回有值、寫 JSON `null`、`DELETE`（PostgreSQL 另含 `TRUNCATE`）都 `IntegrityError` 且資料不變
- migration：`upgrade → downgrade → upgrade`（既有 `test_migrations.py`）；另有一個測試在舊 revision 寫入 `user.created`、`user.updated` 列，升級後確認形狀符合 D1、降級後與原本 JSON 相等
- 部分索引的述詞與 metadata drift（既有 `compare_metadata` 測試涵蓋）、新欄的 comment（既有 `test_db_comments*`）
- 每日清除：到期與未到期、月底邊界、`complete=False` 後下一次接續、兩次執行的冪等
- `summary_view` 與 `account_change_data` 對三種格（有值、本來就沒有值、已清除）的輸出

## 給使用者的介面說明

這次動到 `app/core/` 的 `audit.py`、`clock.py`，並新增 `audit_retention.py`。

| 元件                                       | 例外的分類                                                                                                                                                                                                                           | 同步／async                                                                                                                                                                        | 失敗後誰重試或清理                                                                                                                                          | 生命週期與可跨越的邊界                                                                                                  | 下一個已知呼叫者怎麼呼叫                                                                                                                                                                       |
| :----------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AuditRecorder.record`（修改）             | 不變：`AuditEntryError` 一律是呼叫端或登錄的程式錯誤（伺服器故障，`500`），不是使用者可修正的拒絕                                                                                                                                    | 同步、不做 I/O                                                                                                                                                                     | 不變：呼叫端交易 rollback                                                                                                                                   | 不變：一個實例可跨請求、event loop 與執行緒共用                                                                         | 不變；06-02 角色設定（#729）登錄自己的動作時每欄寫 `pii=False`，就不會產生 `pii_values`                                                                                                        |
| `summary_view(event)`（新增）              | `AuditSummaryError`（繼承 `ValueError`）：列上的 `pii` 標記與 `pii_values` 對不起來（標記了的格在 `pii_values` 有值時找不到），代表資料損毀或寫入程式有錯，是**伺服器故障**，呼叫端不接住（`500`）；訊息只帶固定原因代碼，不帶任何值 | 同步純函式，不做 I/O、不碰 session                                                                                                                                                 | 不重試；查資料                                                                                                                                              | 回傳值是不可變的 frozen dataclass，可跨執行緒；不持有 session，ORM 物件 detach 之後仍可呼叫（只讀已載入的兩個 JSON 欄） | `account_change_data` 逐筆呼叫；#729 的操作紀錄抽屜照樣呼叫                                                                                                                                    |
| `due_personal_data(cutoff, limit)`（新增） | `limit` 不在 1～1000、`cutoff` 不帶時區：`ValueError`，呼叫端程式錯誤                                                                                                                                                                | 只產生 `Select`，不做 I/O；sync 與 async session 都能執行                                                                                                                          | —                                                                                                                                                           | 純函式，回傳的敘述可重複執行                                                                                            | 只有 `AuditPersonalDataPurge`                                                                                                                                                                  |
| `clear_personal_data(event_ids)`（新增）   | 空集合或超過 1000 個、含非正整數：`ValueError`，呼叫端程式錯誤。執行時觸發器拒絕（`IntegrityError`）代表敘述被改壞，是**伺服器故障**，不接住                                                                                         | 只產生 `Update`，不做 I/O；呼叫端以 `session.execute`（sync）或 `await session.execute`（async）在**自己的交易**裡執行並自己 commit；`rowcount` 是實際清除的筆數，已清除的紀錄不計 | 呼叫端交易 rollback；它本身冪等，重跑安全                                                                                                                   | 純函式                                                                                                                  | 日後的帳號刪除 change：在匿名化帳號的同一個 async 交易裡選出「這個帳號的個資」的紀錄 `id`（怎麼選留給那個 change），`await session.execute(clear_personal_data(ids))`，與帳號匿名化一起 commit |
| `AuditRetentionPolicy`（新增）             | 建構時 `retention_months < 1`、`batch_size` 不在 1～1000、`time_budget` 不為正：`ValueError`，程式錯誤                                                                                                                               | 同步純值物件                                                                                                                                                                       | —                                                                                                                                                           | frozen，可共用                                                                                                          | 只有 `AuditPersonalDataPurge` 的預設值                                                                                                                                                         |
| `AuditPersonalDataPurge.run()`（新增）     | 不接住任何例外：資料庫錯誤與觸發器拒絕原樣往上丟，屬伺服器故障；那一批由 `worker_session` rollback，已 commit 的批次保留                                                                                                             | **同步阻塞**，只用 worker 的同步 `Session`，不得在 API 的 event loop 裡呼叫                                                                                                        | 不在本次重試（task `max_retries=0`）；明天的執行從還沒清的最舊紀錄接著做；連續失敗只會在 `dailyJob=… outcome=failed` 留痕（既有已知限制「每日工作的告警」） | 一次執行一個實例，不跨執行緒共用；`Session` 由呼叫端（task）開與關，本元件每批 commit 但不 close                        | 只有 `app/scheduler/tasks.py` 的 `purge_audit_personal_data`                                                                                                                                   |
| `months_before`（移入）                    | 不丟例外（輸入是帶時區的 `datetime` 與非負整數，由呼叫端保證）                                                                                                                                                                       | 同步純函式                                                                                                                                                                         | —                                                                                                                                                           | —                                                                                                                       | `RetentionPolicy.session_cutoffs` 與 `AuditRetentionPolicy.cutoff`                                                                                                                             |

## 權限檢查點

- **每日工作**：沒有使用者、沒有端點，不經授權四步；只能由 `scheduler` 容器或部署者以 `run_daily_jobs` 觸發。平台上**沒有任何角色**能觸發、延後或撤銷清除（PRD §權限矩陣「06」兩列沒有這種操作，本次也不開）
- **`listAccountChanges`**：授權不變，第 1 步 `get_current_principal`、第 3 步 `require_permission(admin.user_management.view)`（只有系統管理員的格開著），帳號不存在或已匿名化在 service 回 `404`。「已清除」不是依角色的遮蔽：值已從資料庫消失，對任何角色都是 `null` 加旗標，回應不帶清除原因（06-01 Q13）；欄位 allowlist 照舊由 `AccountChangeData` 明列，`pii_values` 與 `payload_summary` 不直接出現在回應裡
- **測試集答案隔離**：`audit_events` 的摘要本來就不收答案（`FORBIDDEN_FIELD_FRAGMENTS` 在登錄與寫入兩處擋）；`pii_values` 只裝登錄標 `pii` 的欄位值，是同一批已審查的登錄欄位的子集，不新增任何可存答案的地方。兩條路徑（每日工作、系統管理員專用端點）標記員都到不了

## 技術待決問題

### 本文的處理方式（`system-analysis.md` 待決問題）

| sa # | 處理                                                                                                                                                                                                  |
| :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | 延續，屬維護者（`spec-writing`）。本設計不依賴它：每日清除的流程以本文 D4 與 `backend-modules.mdx` §稽核紀錄 的序列圖為常駐描述                                                                       |
| 2    | **已裁定**（clarification Q1，2026-12-05）：規則留在規格 06-02，PRD 這次不改；06-02-S73 不在本次驗收，移到 #942（帳號刪除請求與就地匿名化），由它重用 `clear_personal_data`。本次的情境與測試不含 S73 |
| 3    | 已依主 session 決定處理（D3）：不做依帳號的入口；「這個帳號的個資」怎麼認定留給帳號刪除的 change                                                                                                      |
| 4    | **已裁定**（clarification Q2，2026-12-05）：PR 上的三項證據——維護者裁定、`design-reviewer` 規劃審閱、Codex 程式審查——即算「另外經過審核」；D7 表裡 `architecture.mdx` 那一句照此改寫                  |
| 5    | 已依主 session 決定處理（D4）：不改規格，設計保證分批、冪等、由舊到新、隔天接續，正常量一次跑完                                                                                                       |
| 6    | 延續。技術面已保證非個資動作永遠不被清除；`planner` 可用 06-01-S63 的路徑驗「清除不碰非個資動作」，S74 本身是否留給 #729 由 clarification 決定                                                        |
| 7    | 已依主 session 決定處理（D7）：列入本次的受影響文件                                                                                                                                                   |
| 8    | 延續（issue 本文補項），不影響設計                                                                                                                                                                    |
| 9    | 已依主 session 決定處理（D5）：沿用 `months_before`，從紀錄寫下的時刻起算                                                                                                                             |

### 新的技術項目

| #   | 問題                                                                                                                                                                                                     | 影響                                                                   | 建議                                                                                                                              |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| T1  | 交易邊界與 session：每日工作用 worker 的同步 `Session`，一批一筆交易、由 `AuditPersonalDataPurge` commit（它是這段流程的 service，B4）；API 讀路徑用 request 的 `AsyncSession`，不寫。兩者不共用 session | 無待決，記錄給實作                                                     | 照做；`clear_personal_data` 不 commit，由呼叫端決定交易                                                                           |
| T2  | D4 的吞吐是估計值                                                                                                                                                                                        | 06-02-S71 的「最多晚一天」以「正常量一次跑完」為前提                   | 實作階段在兩層資料庫各以 10,000 筆到期紀錄量一次 `run()` 的耗時，記在 `acceptance.md`；明顯低於估計時回頭調 `batch_size`          |
| T3  | 排程停機超過一天時，06-02「最多晚一天」守不住（與吞吐無關，是觸發者不在）                                                                                                                                | 營運面；既有 `daily-scheduler` 只補送一次                              | 不改規格（主 session 決定）；`acceptance.md` 的人工驗收步驟寫明停機後以 `run_daily_jobs --job purge_audit_personal_data` 立即補跑 |
| T4  | 與 `pytest-xdist`（#938）同動 `backend-agent-rules.mdx`                                                                                                                                                  | 不再適用：PR #939 已合併，本次改 B8 時以 `main` 的最新內容為基礎       | 無                                                                                                                                |
| T5  | 搬移既有紀錄（D8）在 migration 裡以常數寫死「`user.created`、`user.updated` 的 `name`、`email`」                                                                                                         | 若在本 revision 合併前另有 change 登錄了新的個資動作，那些舊列不會被搬 | 實作時以 `git log backend/app/core/audit_registry.py` 確認登錄仍只有六個 `user.*` 動作；若有新增，把它們加進常數                  |

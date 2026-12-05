# Design

## Context

動機見 proposal.md §Why。元件清單、類別圖、六個情境的序列圖、`audit_events` 的資料模型異動與兩層資料庫的差異都已寫在 system-design.md（§分層與類別、§關鍵情境、§資料模型異動、§給使用者的介面說明），`listAccountChanges` 的回應形狀在 api-contract.md §listAccountChanges，「已清除」的呈現在 ui-design.md §渲染規則。本文只記這些段落之上的決策、取捨、測試與遷移安排，不重抄。

決定本設計的限制：

- 稽核的寫入與清除屬於共用基礎建設，放 `backend/app/core/`，`core` 不得 import 任何業務模組（ADR-003 D13）
- 只新增保護要在 SQLite 與 PostgreSQL 都由資料庫成立（ADR-008 D6、security-agent-rules S9），SQLite 觸發器不能用 CTE 或迴圈
- 每日工作受 backend-agent-rules B9 的界線約束：單支 300 秒硬上限、冪等、做不完留給隔天、log 只有固定欄位
- clarification.md 的 Q1、Q2 與 §交給後續產出 已定案：06-02-S73 移交 #942、06-02-S74 移交 #729；`architecture.mdx` 的「另外經過審核」改寫成三樣證據

## Goals / Non-Goals

**Goals:**

- 交付 `audit-log` 與 `user-management` 兩份 spec delta 的每個 Scenario，對應規格 06-02-S68～S72 與 06-01-S62～S63
- 「只換掉個資」由資料庫保證，不只靠應用程式的寫法
- 06-01 面板能逐值分辨「已清除」與「本來沒有值」，且不透露清除原因
- 規則、ADR 與架構文件和新規則一致，不留上下位矛盾

**Non-Goals:**

- 依帳號清除的入口、端點或 service（system-design D3；06-02-S73 由 #942 接手，日後直接呼叫 `clear_personal_data`）
- 角色權限頁寫入稽核事件與 06-02-S74 的驗收（#729）
- 稽核紀錄的匯出、封存、讀取權限變更；06-02 稽核抽屜的任何畫面
- 修改 `design/prototype/`（Ready gate 已核可落差，ui-design 開頭）與 `docs/specs/` 的需求
- 新的 e2e spec：06-01-S62、S63 的畫面由前端 RTL 加 MSW 測試覆蓋，畫面對照由驗收以瀏覽器另做（見 D10）

## Decisions

### D1 個資值另存一欄，清除只把那一欄設成 SQL `NULL`

照 system-design D1。選它而不選「原位改 `null`」「哨兵字串」「標記物件」「加 `pii_removed_at`」的理由與比較表都在該段。對本文的影響：讀摘要必須經過 `summary_view`，任何讀 `audit_events` 的程式都不得直接讀 `payload_summary` 的個資格；`account_change_data` 是目前唯一的讀者（system-design §元件清單）。spec 對應：`audit-log`「登錄的每個欄位標明是否為個資」。

### D2 只新增保護收窄成唯一放行的 `UPDATE`

照 system-design D2：放行條件是 `pii_values` 由有值變 SQL `NULL`、其他十欄逐字不變（PostgreSQL 以 `::text` 比 `payload_summary`），`DELETE` 與 PostgreSQL 的 `TRUNCATE` 照舊拒絕；觸發器不檢查時間。spec 對應：`audit-log`「寫入後的紀錄無法修改或刪除」五個 Scenario。

- 替代方案：只靠應用程式只發 `SET pii_values = NULL`——一行錯誤的程式就能改到其他內容，06-02 第 4 條第 3 子項失去保證，拒絕
- 替代方案：觸發器同時檢查「寫下已滿 13 個月」——日後帳號刪除要當下清除（#942），會逼出第二條放行路徑，拒絕

### D3 清除以「一組紀錄」為單位，本次只有每日工作一個呼叫者

照 system-design D3。`clear_personal_data(event_ids)` 只產生敘述、不 commit，交易由呼叫端決定；每日工作以 `due_personal_data(cutoff, limit)` 選出那一組。不為 #942 預先做依帳號選取，因為「這個帳號的個資」怎麼認定屬於該 change 的需求。

### D4 分批、冪等、由舊到新、預算用完隔天接續

照 system-design D4：每批 500、預算 240 秒、每批一筆交易、部分索引 `ix_audit_events_pii_pending` 同時是續跑位置。`_in_batches` 不抽成共用，`AuditPersonalDataPurge` 沿用同一個寫法（system-design §先搜尋再新增）。spec 對應：`audit-log`「每天清除一次，最多晚一天」。測試以建構子注入小的 `batch_size` 與會前進的假時鐘重現「預算在第 2 批後用完」，不等真實時間（testing-agent-rules T5）；「第 2 批失敗」不 patch 任何 `app` 物件（T4），改在測試資料庫建一個暫時觸發器，對第 2 批裡指定 `id` 的更新丟錯（SQLite `RAISE(ABORT, …)`、PostgreSQL `plpgsql` 函式），測試結束時拆掉。

### D5 13 個月沿用 `months_before`，移到 `app/core/clock.py`

照 system-design D5。`account` 的 `RetentionPolicy` 改 import，`__all__` 拿掉 `months_before`，兩個 import 它的測試檔（`backend/tests/unit/account/test_retention_policy.py`、`backend/tests/integration/account/test_account_retention_tasks.py`）改從 `app.core.clock` import；`backend/tests/integration/account/test_account_retention.py` 不 import 它，不改；`account-retention` 的行為與 Scenario 不變。`months_before` 自己的單元測試搬進 `backend/tests/unit/test_clock.py`，含月底取最後一天（2027-03-31 → 2026-02-28）與閏年。

- 替代方案：在 `core` 另寫一份——兩套 13 個月可能分岔，違反 spec「13 個月的算法 MUST 與登入狀態紀錄的 13 個月相同」，拒絕

### D6 每日工作放 `app/scheduler/tasks.py`，登記進 `DAILY_JOBS`

照 system-design D6。task 只 import `app.core`，契約 `Scheduler entry does not import modules` 照擋，不新增 `ignore_imports`。log 只有 `auditRetention=personal_data cleared=<n> batches=<n> complete=<true|false>`。spec 對應：`audit-log`「清除登記為每日工作且不經 API」。

### D7 資料庫版本：加欄、搬既有紀錄、換觸發器，同一個 revision

照 system-design D8 與 §資料模型異動：`down_revision = "5621efad6f67"`；順序是拆舊更新觸發器 → `op.add_column`（不用 batch 模式）→ 逐批搬 `user.created`、`user.updated` 的 `name`、`email` → 建部分索引 → 建新觸發器。搬移範圍以常數寫在 migration 裡並註明是登錄快照（B5 第 (3) 種例外）。

**每一步都可重跑**：PostgreSQL 的 DDL 在交易內，失敗整個 revision 回復；SQLite（pysqlite）的 DDL 會提早 commit，中途失敗時前面的步驟已生效，所以每一步都寫成冪等：`DROP TRIGGER IF EXISTS`、`add_column` 前以 inspector 確認欄位不存在、`CREATE INDEX IF NOT EXISTS`／`CREATE TRIGGER IF NOT EXISTS`、搬移跳過已有 `pii` 標記的列。docstring 寫明「SQLite 的 DDL 會提早 commit，中途失敗後重跑同一個 revision 即可接續」。

**欄位說明**：model 的表說明與 `payload_summary` 欄說明改成新規則（個資另存、唯一放行的更新），`pii_values` 帶自己的說明；migration 只在 PostgreSQL 以 `op.alter_column(..., comment=)`／`op.create_table_comment` 改說明（SQLite 不存說明），downgrade 還原舊字面。既有的 `test_db_comments*` 會比對兩者。

**之後加欄的人要同步觸發器**：放行條件逐欄列出其他十欄，之後任何 migration 在 `audit_events` 加欄都必須同時更新 `audit_events_guard_update`，否則新欄可被清除那句更新順手改掉。這一句寫進 migration docstring 與資料表字典 §`audit_events`。

合併前以 `git log -- backend/app/core/audit_registry.py` 核對登錄仍只有六種 `user.*` 動作（system-design T5）。spec 對應：`audit-log`「既有紀錄升級後同樣受保留期管理」。

### D8 API 只加兩個必有布林欄，契約與型別同一個 commit 重產

照 api-contract.md §listAccountChanges 與 system-design D9。`AccountChangeFieldData` 加 `before_removed`、`after_removed`（JSON `beforeRemoved`、`afterRemoved`）；不是破壞性變更，路徑、授權、錯誤碼、`operationId` 不變，`error-codes.mdx` 不改。`pnpm run api:sync` 重產 `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與 `frontend/src/api/generated/`，與後端改動同一個 commit（api-agent-rules A4、A5）。spec 對應：`user-management`「異動紀錄不含敏感內容」「被清除的值顯示已清除」「其他異動不受清除影響」。

### D9 前端依旗標顯示，以具名插槽保留 i18n 語序

照 ui-design.md §元件樹、§渲染規則、§i18n key：`ChangeLines` 改以 react-i18next 的 `Trans` 具名插槽放入節點，同一條 `audit.change`／`audit.value` 模板決定語序。前端 i18n 設定是 `interpolation: { escapeValue: false }`（`frontend/src/lib/i18n/index.ts`），所以**每一個值的位置（有值或已清除）都以 React 子節點經 `Trans` 的 `components` 放入，不得經 `values` 插值**：值由 React 當文字節點輸出，名字裡的 `<strong>x</strong>` 會照字面顯示，不會變成標記（Hard Rule 9）；被清除的位置放同檔內部元件 `ClearedValue`（不匯出、不放 `components/`），文字取新 key `audit.removed`（zh-TW「已清除」、en「Removed」），樣式 `text-muted-foreground`。判斷只看 `beforeRemoved`／`afterRemoved`；只有旗標為假且 `before === null` 才走 `audit.value` 單值行。不新增 Badge 變體、共用元件、路由，`frontend-routes.mdx` 不改。

- 替代方案：把「已清除」字串直接塞進 `changeLine()` 回傳的字串——無法只對那個值上次要文字色，拒絕
- 替代方案：依 `null` 加動作類型推算——會把「新增」紀錄的 `before` 誤標為已清除，違反 06-01 逐值標示，拒絕

### D10 測試分層與 Scenario 標記

依 testing-agent-rules T1，共用基礎建設的測試放各層根目錄，`account` 的放 `account/`。完整驗證某個規格 Scenario 的測試，標題前置 `[06-02-S68]`～`[06-02-S72]`、`[06-01-S62]`、`[06-01-S63]`：

| 層                  | 檔案                                                                                            | 覆蓋                                                                                                                                      |
| :------------------ | :---------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| unit                | `backend/tests/unit/test_clock.py`                                                              | `months_before`（D5）                                                                                                                     |
| unit                | `backend/tests/unit/test_audit_recorder.py`                                                     | 寫入時分開存個資（三種格）                                                                                                                |
| unit                | `backend/tests/unit/test_audit_summary_view.py`（新）                                           | `summary_view` 對有值、本來沒有值、已清除三種格；標記對不起來丟 `AuditSummaryError`                                                       |
| unit                | `backend/tests/unit/test_audit_retention_policy.py`（新）                                       | `AuditRetentionPolicy` 的界線與建構驗證；`due_personal_data`、`clear_personal_data` 的參數驗證                                            |
| unit                | `backend/tests/unit/test_worker_assembly.py`、`test_run_daily_jobs.py`                          | `DAILY_JOBS` 含 `purge_audit_personal_data`；`DAILY_NAMES` 加它                                                                           |
| integration（兩層） | `backend/tests/integration/test_audit_events_pii_guard.py`（新）、`test_audit_events_schema.py` | D2 觸發器的放行與拒絕（其他十欄逐欄參數化，可空的 `task_id`、`request_id` 另測空值↔有值）；既有觸發器名、索引集合與重新插入語句隨新欄更新 |
| integration（兩層） | `backend/tests/integration/test_audit_retention.py`（新）                                       | `[06-02-S68]`～`[06-02-S72]`、接續、冪等、批次失敗、log 不含個資                                                                          |
| integration（兩層） | `backend/tests/integration/test_audit_retention_volume.py`（新）                                | 10,000 筆到期紀錄一次 `run()` 做完（system-design T2）                                                                                    |
| integration（兩層） | `backend/tests/integration/test_audit_pii_migration.py`（新）、`test_migrations.py`             | D7 搬移、`upgrade → downgrade → upgrade` 與唯一 head                                                                                      |
| integration（兩層） | `backend/tests/integration/account/test_user_create.py`、`test_user_update.py`                  | 既有稽核列斷言改成新形狀（個資格為 `null` 加 `pii` 標記、原值在 `pii_values`）                                                            |
| integration（兩層） | `backend/tests/integration/account/test_account_changes.py`                                     | `[06-01-S62]`、`[06-01-S63]` 的 API 半段、五鍵集合、`401`／`403`／`404`／`422`                                                            |
| 前端 integration    | `frontend/src/features/admin/audit-log/audit-log-sheet.test.tsx`                                | `[06-01-S62]`、`[06-01-S63]` 的畫面半段、英文 `Removed`、新增紀錄單值行                                                                   |

`[06-01-S62]`、`[06-01-S63]` 由後端與前端兩個測試各帶同一個標記；`pnpm check:scenarios --page 06-01,06-02` 回報重複標註時，在 `scenario-ledger.json` 加該 ID 的 `owner` 項目並寫明兩層各驗什麼（照既有 06-01-S50 等項目的寫法）。觸發器、搬移、清除與讀取的測試在 SQLite 與 PostgreSQL 各跑一輪，PostgreSQL 0 skipped（backend-agent-rules B7）。

### D11 10,000 筆量測是常駐測試，不是一次性腳本

system-design T2 要求兩層各量一次。寫成 `test_audit_retention_volume.py`：以 Core 批次 `INSERT` 建 10,000 筆寫下已滿 13 個月、含個資的紀錄，以預設 `AuditRetentionPolicy` 執行一次 `run()`，斷言 `complete is True`、`cleared == 10000`、`batches == 20`，並斷言耗時低於 240 秒。實際秒數以 `uv run pytest <檔> --durations=0` 取得，由驗收記進 `acceptance.md`。耗時明顯高於 system-design D4 的估計（每批 1 秒）時停下回報，不自行調 `batch_size`。

- 替代方案：一次性腳本——量完就沒有回歸保護，數字也無法由驗收重跑，拒絕

### D12 文件同步依 clarification Q2

照 system-design D7 的表與 clarification §交給後續產出：

- 規劃階段已改、實作時只依實作校正：`data-table-dictionary.mdx` 與 `database-schema.er.json`（`[@dba]`，加已落地與 revision）、`backend-modules.mdx`、`endpoint-authorization.mdx`（`[@backend-developer]`）
- 實作階段改寫（`[@technical-writer]`）：security-agent-rules S9、backend-agent-rules B8、ADR-008 D6／D7（D7 標題不改）、`architecture.mdx` §稽核與可追溯；後者把「任何封存或清除機制都要另外經過審核」改寫成：清除範圍與保留期由維護者裁定，實作經規劃審閱與不同模型家族的程式審查，三樣證據留在 PR 上
- `data-field-inventory.mdx` 是凍結快照，不改；`error-codes.mdx`、`frontend-routes.mdx` 不改

## Risks / Trade-offs

- [合併前另有 change 登錄新的個資動作，migration 的搬移常數漏掉它們] → 合併前核對 `audit_registry.py` 的歷史（D7）；有新增就把它們加進常數並補測試
- [清除量超過一次預算，或排程停機超過一天，06-02「最多晚一天」守不住] → 由舊到新、隔天接續（D4）；10,000 筆常駐測試守吞吐（D11）；停機時部署者以 `docker compose run --rm --no-deps backend python -m app.scripts.run_daily_jobs --job purge_audit_personal_data` 立即補跑，寫進 `acceptance.md` 的人工驗收步驟（system-design T3）
- [舊前端讀新回應時把已清除當成本來沒有值] → 前端與後端同一張 PR 交付；`api:sync` 讓型別缺旗標時編譯失敗
- [SQLite migration 中途失敗留下半套結構] → 每一步冪等、重跑接續（D7）
- [之後有人在 `audit_events` 加欄卻沒更新放行條件] → migration docstring 與資料表字典寫明加欄必須同步觸發器（D7）
- [`summary_view` 遇到標記與另存值對不起來] → 丟 `AuditSummaryError`，回通用 `500 INTERNAL_ERROR`、訊息不帶值（api-contract §錯誤）；不吞掉、不當成已清除
- [PostgreSQL `json` 與 SQLite TEXT 對 `payload_summary` 的逐字比較] → 兩層各有拒絕「改 `payload_summary`」的測試（D10），任何一層放行都會失敗
- [降級時已清除的值無法復原] → 這是清除的本意；migration docstring 寫明，正式環境不 downgrade 越過本 revision
- [`--color-ink-muted` 在 `bg-surface-subtle` 上的實際對比未量測] → 前端 task 以瀏覽器量一次；低於 4.5:1 時停下回報，不自創 token（ui-design 待決問題 2）

## Migration Plan

1. 部署新版本，`alembic upgrade head` 執行本 revision：拆舊更新觸發器、加 `pii_values`、搬既有 `user.created`／`user.updated` 的個資值、建部分索引、建新觸發器。已有 `pii` 標記的列跳過；PostgreSQL 中途失敗整個 revision 回復，SQLite 中途失敗時已完成的步驟留著，重跑同一個 revision 由冪等的各步接續（D7）
2. 新版應用程式寫入時就分開存個資；`scheduler` 容器啟動 log 的 `jobs=` 多 `purge_audit_personal_data`
3. 第一批到期最早在 2028-01（`audit_events` 於 2026-12-04 上線），上線當下不會有積壓
4. 回滾：`alembic downgrade 5621efad6f67` 拆新觸發器、把 `pii_values` 有值的格搬回 `payload_summary`、拿掉 `pii` 標記、拆索引與欄、重建原本的「拒絕所有 UPDATE」觸發器；升級前已存在的內容還原為相同 JSON。唯一無法還原的是升級後已被清除的值，降級後那些格是 `null`。應用程式需同時回到前一版，否則讀路徑會找不到 `pii_values`

## Open Questions

（無）S73、S74 的去處、`architecture.mdx` 的審核證據已由 clarification Q1、Q2 決議。

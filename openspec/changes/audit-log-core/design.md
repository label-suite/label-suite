# Design

## Context

動機見 proposal.md §Why。元件、類別圖與六個情境的 Sequence Diagram 已在 system-design.md（§分層與類別、§關鍵情境），資料表形狀與兩種資料庫的差異在 system-design.md §資料模型異動，不在這裡重寫。本 change 沒有端點與畫面（api-contract.md、ui-design.md）。

決定本設計的限制：

- 共用層不得 import 業務模組（ADR-003 D13、契約 `Core does not depend on modules`），所以 model、登錄與寫入函式都放 `backend/app/core/`，`actor_user_id` 的外鍵以字串宣告
- 稽核與業務異動同一交易（B4），交易邊界屬於呼叫端 service
- 只新增要在兩層資料庫都成立（ADR-008 D6、S9），而 SQLite 與 PostgreSQL 的觸發器寫法不同
- clarification.md 的 Q1～Q4 與技術預設已拍板，本文照寫不重新討論

## Goals / Non-Goals

**Goals:**

- 讓 #728、#729、#768 只要加一筆登錄、在自己的交易內呼叫一次寫入，就滿足 `audit-log` 的每條 requirement
- 只新增保護在資料庫層成立，應用程式的錯誤也繞不過去

**Non-Goals:**

- 過了保留期的去識別化與它需要的「收窄觸發器」（#934，Q2、T3）
- 共用的讀取函式與分頁（T9）；本 change 只建好讀取要用的三個索引
- 任何動作的登錄（T13）、`task_id` 的外鍵（T6）、`ai_run_id`（T8）
- 失敗也要留痕的獨立交易寫法（B4 例外，目前沒有規格要求）

## Decisions

### D1 個資照原值存，登錄的每個欄位必填 `pii` 標記（Q1）

摘要可以存 Email、姓名的原值；`AuditFieldSpec.pii` 是**沒有預設值的必填 keyword**，漏寫就在 import 時 `TypeError`，逼每一筆登錄的作者決定。`AuditRegistry` 提供依動作列出 `pii` 欄位的唯讀查詢（`pii_fields(action)`），給 #934 的去識別化用。ADR-008 D6、`architecture.mdx` §稽核與可追溯 與資料表字典 §三 `audit_events` 已在規劃階段依 Q1 改寫為「個資欄位在登錄上標記、存原值，過了保留期去識別化」；apply 不再改寫，只核對與實作一致（D9）。

- 替代方案：`pii` 預設 `False`——漏標的個資會悄悄躲過之後的清除，拒絕
- 替代方案：只存遮罩或雜湊——06-01-S51、S54 無法驗收，Q1 已否決
- 對應：system-design T1、§權限檢查點「個資」

### D2 一次呼叫至多一筆，同一交易可呼叫多次（Q3）

`AuditRecorder.record` 一次只建一個 `AuditEvent`；06-01 一次儲存同時改姓名與角色時，#728 在同一交易呼叫兩次（一筆編輯、一筆角色變更）。寫入函式不提供批次介面，因為「哪些欄位屬於哪個動作」是呼叫端的業務判斷。對應 system-design T4、§寫入規則。

### D3 `actor_role` 只記系統角色快照（Q4）

`AuditActor.user(user_id, role)` 的 `role` 由呼叫端從 `Principal` 帶入**系統角色**，只接受 `SYSTEM_ROLES`；`TASK_ROLES` 的值（如 `annotator`）一律以 `invalid_actor` 拒絕。`system()` 固定 `system`。任務內的作用角色由呼叫端（#768）放進登錄過的 `details` 欄位，與其他摘要欄位一樣要先登錄。資料庫維持不加值域 CHECK（字典既定），合法值由寫入函式驗證。對應 system-design §寫入規則 第 3 條、T10。

- 替代方案：兩層都記（加欄）——Q4 已否決

### D4 寫入規則與錯誤分類照 system-design

驗證順序、原因代碼、`change`／`event` 兩種形式、差異只留變了的欄位、16384 位元組上限，照 system-design §寫入規則 與 §給使用者的介面說明。`AuditEntryError` 繼承 `ValueError`、不繼承 `AppError`，對外只會是通用 `500 INTERNAL_ERROR`（api-contract）。值沒有變時回 `None`、不是錯誤（T5）。

### D5 登錄放 `app/core/audit_registry.py`，本 change 留空（T13、T14）

沿用 `permissions.py`、`notification_events.py` 的唯讀 tuple 寫法；`AUDIT_ACTIONS = ()`。登錄的載入驗證在 `AuditRegistry.__init__`：動作名重複、欄位名重複、欄位名含禁止片段、`max_length` 不在 1～1024，以及 `action` 與 `target_type` 為空字串或超過 64 字元。

`action`、`target_type` 兩欄在資料表是 `varchar(64)`（system-design §資料模型異動）；PostgreSQL 對超長值報錯，SQLite 不檢查長度、照存。若只靠資料庫，同一筆登錄在 SQLite 寫得進去、在 PostgreSQL 確認時才失敗，兩層行為不一致。所以長度在登錄載入時就擋，寫入端只會拿到 1～64 字元的值，兩層結果一致。測試以建構子注入測試專用的 `AuditRegistry`，不改全域登錄。

- 替代方案：在資料表加 `length()` CHECK——要在兩種資料庫各寫一份且錯誤只在寫入時才出現，登錄作者到測試跑上 PostgreSQL 才發現，拒絕

### D6 只新增保護用資料庫觸發器，無條件拒絕（T3）

PostgreSQL：plpgsql 函式 `audit_events_reject_change()` 掛 `BEFORE UPDATE OR DELETE FOR EACH ROW` 與 `BEFORE TRUNCATE FOR EACH STATEMENT`；SQLite：四個觸發器——`BEFORE UPDATE`、`BEFORE DELETE` 以 `RAISE(ABORT, ...)` 拒絕；`BEFORE INSERT WHEN NEW.id > 0 AND EXISTS (...)` 拒絕沿用既有正數 id；`AFTER INSERT WHEN NEW.id <= 0` 拒絕非正數 id（BEFORE INSERT 裡省略 id 的新增會看到 `NEW.id = -1`，所以非正數的檢查放在 AFTER）。都以 `op.execute` 寫在 migration（B5 例外 (2)，docstring 說明）。兩邊在 SQLAlchemy 都成為 `IntegrityError`。細節見 system-design §資料模型異動。

- 替代方案：資料庫權限（REVOKE UPDATE）——SQLite 沒有權限系統，兩層不一致，拒絕
- 替代方案：現在就做可收窄的觸發器——沒有去識別化的呼叫端就先開修改路徑，削弱保護，拒絕；#934 以新 migration 收窄

### D7 `audit_events` 的 model 與寫入函式同檔，受 B11 上限約束

`AuditEvent`、`AuditEntry`、`AuditActor`、`AuditEntryError`、`AuditRecorder` 放 `backend/app/core/audit.py`（system-design §元件清單）；登錄的資料類別放 `audit_registry.py`。兩檔各不得超過 400 計數行，函式不得超過 C901 10、PLR0915 30、PLR0912 10（B11）；`record` 的十步拆成私有 helper（`_validate`、`_summary`），`EXEMPTIONS` 不新增條目。`alembic/env.py` 與 `tests/support/db_comments.py` 另外 import `app.core.audit`，因為 `import_module_models()` 只掃 `app.modules`。

### D8 兩層資料庫的測試分工

會讀寫資料庫的 Scenario（`audit-log` 的同交易寫入、確認前不可見、同交易兩筆、請求追蹤編號、發生時間、角色快照、值沒變不寫、寫不進去一併失敗、系統身分與同步連線、CHECK、修改與刪除被拒；`database-migration` 的新 requirement）都在 `backend/tests/integration/` 以既有雙資料庫 fixture 跑，SQLite 與 PostgreSQL 各一輪、PostgreSQL 回合 0 skipped；TRUNCATE 只在 PostgreSQL 回合跑，SQLite 回合不建立這支測試（不以 skip 呈現）。純邏輯（登錄驗證、原因代碼、值與大小上限、差異計算、錯誤訊息不含值）只跑單元測試。另有兩支雙資料庫測試補純邏輯管不到的部分：64 字元的 `action` 與 `target_type` 寫入後在兩種資料庫讀回相同（D5）；含 `answer`、`ground_truth` 欄位的交付被拒後兩種資料庫的列數都不變（Hard Rule 6）。對應 system-design §B7 兩層都要有的測試、testing-agent-rules T1、T4。

**測試隔離。** 稽核列刪不掉，又以 RESTRICT 擋住 `clear_accounts` 刪 `users`；SQLite 回合每個資料庫檔各自獨立，問題只在 PostgreSQL 回合共用同一個資料庫。做法：

- 共用 helper `reset_audit_schema(engine)`：`downgrade 01a3ae43a139`（前一版，只刪 `audit_events` 與它的觸發器）→ 此時表不存在，以 `clear_accounts` 清帳號資料 → `upgrade head`。只動一個 revision，不做 `downgrade base`
- `backend/tests/integration/test_audit_events_schema.py` 與 `test_audit_recorder.py` 用**模組範圍**的 fixture：自己以 `tmp_path_factory` 建 async engine，進入與離開模組各呼叫一次 `reset_audit_schema`，fixture 與該模組的測試都標 `loop_scope="module"`。模組內的測試不刪列，以「操作前後的列數差」或「自己建的帳號、`target_id`」斷言，不假設表是空的；需要空表的 Scenario（「升到最新後有稽核紀錄表且沒有資料」、降回再升）在測試內自己呼叫 `reset_audit_schema`
- 需要函式範圍 `client` 的請求內測試（追蹤編號、`500 INTERNAL_ERROR`）放另一個檔 `test_audit_recorder_request.py`，用函式範圍 fixture，進出同樣呼叫 `reset_audit_schema`；只有一個 revision 的升降，成本可接受
- 用到 worker 同步連線的測試，`WorkerDatabase.dispose()` 寫在 fixture 的 `finally`，且在離開時的 `reset_audit_schema` 之前；async engine 也在最後 `dispose()`。否則 PostgreSQL 上未關的連線會讓 `DROP TABLE audit_events` 等鎖
- 不為測試關掉觸發器，也不另建測試專用 schema（Alembic 版本表與 `search_path` 都要跟著換，比只升降一版複雜）

### D9 常駐文件與決策文件的改寫分工

- `backend-modules.mdx`：system-design §常駐文件異動 已先改，由寫程式的 `[@backend-developer]` 依實作校正（含 D3 的角色收窄）
- 資料表字典與 ER：個資描述與 `actor_role` 定義已在規劃階段依 Q1、Q4 改寫；`[@dba]` 只標已落地、Alembic revision，核對與實作一致
- ADR-008 D6、`architecture.mdx` §稽核與可追溯、`.claude/agents/dba.md`：已在規劃階段依 Q1、Q4 改寫，apply 不另派改寫 task；最後的驗證 task 以搜尋確認沒有殘留「只放去識別化的內容」「不得含原始聯絡資料」這類與 Q1 矛盾的句子，以及沒有把任務角色寫成 `actor_role` 合法值的句子

## Risks / Trade-offs

- [呼叫端在並發下各自看到「有變」而寫兩筆] → 寫入函式無法判斷；`backend-modules.mdx` §稽核紀錄 與介面說明寫明呼叫端要鎖列或比對版本（system-design §給使用者的介面說明）
- [登錄審查漏掉一個實際內容是答案、但名稱無害的欄位] → 名稱片段只擋明顯的；每一筆登錄仍要經 code review，審查清單寫進 `backend-modules.mdx` 的新增業務模組檢查清單
- [個資原值存在只新增的表裡，去識別化前一直可讀] → 讀取權限由呼叫端限制在系統管理員；保留期與去識別化由 #934 承接
- [之後以 SQLite batch mode 重建 `audit_events` 時觸發器消失] → 字典 §`admin` 組的關聯與限制 已寫明重建後要重建觸發器；本 change 的測試在 up/down/up 之後驗觸發器仍有效
- [PostgreSQL 測試回合共用同一個資料庫，稽核列刪不掉，又以 RESTRICT 擋住既有 `clear_accounts` 刪 `users`，會讓後面的測試連鎖失敗] → D8「測試隔離」：碰到 `audit_events` 的測試只降回前一版 `01a3ae43a139`、在表不存在時清帳號、再升到最新，以模組範圍執行並釋放 worker 同步連線；驗證方式是 PostgreSQL 全套跑一次，再依序跑稽核的整合測試與 `tests/integration/account/`，確認帳號測試的 `clear_accounts` 不受影響
- [`action`、`target_type` 超過 64 字元時 SQLite 照存、PostgreSQL 拒絕] → D5 在登錄載入時擋下，並以雙資料庫測試驗 64 字元兩邊讀回相同
- [`compare_metadata` 看不到觸發器] → 由 D8 的雙資料庫整合測試驗
- [`AuditEntryError` 被呼叫端誤轉成 4xx] → 它不繼承 `AppError`，既有錯誤處理不會把它當業務拒絕；介面說明寫明 MUST NOT 接住

## Migration Plan

1. 部署新版後 `alembic upgrade head` 建 `audit_events`、CHECK、索引與觸發器；沒有資料搬移，既有表不動，可在服務運行中升級
2. 本 change 沒有任何寫入者（登錄為空），上線後表保持為空，直到 #728 起的呼叫端落地
3. 回滾：程式回到前一版即可，表留著沒有影響（沒有程式讀寫它）。`alembic downgrade` 越過這個 revision 會刪掉表與所有稽核列，**只用在開發與測試**；正式環境一旦有呼叫端寫入就不得 downgrade 越過它，migration docstring 寫明這一點
4. 兩層都走同一個 revision；SQLite 與 PostgreSQL 的 `down` 都先刪觸發器（與 PostgreSQL 的函式）再刪表

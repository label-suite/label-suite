# Design

## Context

動機見 `proposal.md` §Why。行為以本 change 的兩份 spec delta 為準（`permission-authorization`、`database-migration`）；元件、類別、序列圖、資料模型與介面說明以 `system-design.md` 為準，契約以 `api-contract.md` 為準（本次無 API 變更），裁定以 `clarification.md` 為準。本文件只寫那幾份沒寫、或寫了但實作前要定下取捨的部分，引用時寫段落名，不重抄。正文裡的 Q、D 編號都指本 change 的 clarification（例如 D3 是 clarification 的 D3），本文件自己的決策寫成「決策 N」；別處的決議寫成「#730 D27」「06-02 Q40」，system-design 的技術待決寫成「sd T2」。

現況與限制：

- `backend/app/core/authz.py` 已有 `TaskMembershipReader`（Protocol），但沒有實作者：`create_app` 不放 `app.state.task_membership_reader`，任務範圍的操作一律 `RuntimeError`（`500`）。任務範圍授權的整合測試以 `tests/support/authz.py` 的 `FakeTaskMembershipReader` 代替成員身分。
- `backend/app/core/permissions.py` 的 `PermissionSpec` 只有 `initial` 與 `fixed`，沒有 PRD 上限；第 3 步的 `_require_cell` 只看矩陣存的值。
- `app/core` 不得 import 業務模組（契約 `Core does not depend on modules`），業務模組彼此也不得 import。
- 檔案大小守 B11（400 計數行，`backend/tests/unit/test_size_limits.py`，`EXEMPTIONS` 為空）。目前 `backend/app/core/authz.py` 372 行、`backend/tests/integration/test_authz_task.py` 260 行、`backend/tests/integration/test_migrations.py` 恰好 400 行。
- 會讀寫資料庫的測試在 SQLite 與 PostgreSQL 都要跑（B7），PostgreSQL 回合 0 skipped；PostgreSQL 回合同一個 xdist worker 共用一個資料庫，測試前後要自己清乾淨。
- 本單與 #1012 都動共用層，不能並行：apply 在 #1012 合併、分支跟上 `main` 之後才開始（issue §依賴）。

## Goals / Non-Goals

**Goals:**

- 任務範圍授權的第 2 段改讀資料庫裡的成員資格，第 3 段與兩種回報都守住 PRD 上限，SQLite 與 PostgreSQL 行為相同
- #730 的任務列表一頁不論幾列，只多三次讀取（成員身分一次、矩陣兩次）
- 每個 Scenario 都有一支能在本機以隔離容器重跑的測試；既有測試在兩種資料庫照常全綠

**Non-Goals:**

- 不做任何端點、畫面與成員資格的寫入（proposal §What Changes「不在本次」）
- 不在角色設定擋上限外的格，也不改矩陣裡任何一格的值；那是 #1022
- 不讓任何測試冒充 06-02-S81 的完整驗證（決策 9）
- 不快取成員身分、矩陣或判定結果（S3、ADR-004 D6、sd T5）

## Decisions

### 決策 1：判定與讀取介面在 `app/core`，讀取的實作在 `task` 模組，由 `app/main.py` 組裝

依 clarification D5 與 system-design §元件清單、§用到別的模組時的取用方式。`TaskRoleReader`（`app/modules/task/service/memberships.py`）實作 `core` 的 `TaskMembershipReader`，`create_app` 把一個實例放進 `app.state.task_membership_reader`；`core` 只認 Protocol，不新增 `ignore_imports`。

替代方案：

- 讀取也寫在 `app/core`：要 import `task` 的 model，違反契約 `Core does not depend on modules`。
- 讀取放 `admin`：成員資格歸 `task`（`backend-modules.mdx` §預定模組與資料表歸屬），`admin` 讀它要跨模組 import。

### 決策 2：PRD 上限的唯一來源是 `PermissionSpec.ceiling`，判格只有一個函式

依 Q1、Q2、clarification §交給後續產出「design」，以及 system-design §給使用者的介面說明 `PermissionSpec.ceiling`、§權限檢查點「PRD 上限」逐格表。`_system`、`_task` 多一個必填的 `ceiling` 參數，24 個鍵逐格明寫；第 3 步的 `_require_cell`、`allows_system_role` 與新的 `TaskCells.allows` 都呼叫同一個 `_cells_pass`，取「矩陣存的值」與 `ceiling` 的交集。06-02 的固定格（#1024 已寫回）與角色設定的跟進（#1022）落地之後，交集仍保留，作為縱深防禦（sd T11）。

替代方案：

- 由 `initial` 推出上限：專案負責人 ×「以審核員身分審核」在上限內、初始為關（Q2），推不出來。
- 由 `fixed` 推出上限：任務層上限外的格要到 #1022 才是固定格，在那之前推出來是空的；之後兩份資料是否一致由 #1022 的測試守（sd T11、風險 R6）。
- 上限交給 `admin` 的矩陣提供者套用：第 3 步在 `core`，`core` 不能 import `admin`；提供者只回存的值（system-design §元件清單「矩陣（admin）」列）。
- 只靠資料庫 CHECK 擋：那是 #1022 角色設定那一端的事；判定這一側不依賴資料一定正確。

### 決策 3：有效成員只認「任務未封存而且成員狀態為啟用」，條件只寫在 `active_membership` 一處

依 D1、D3 與 system-design §元件清單 Repository 列、§成員資格的狀態。授權第 2 步、一批任務的回報，以及之後 #730 列表的可見範圍，三處都經 `active_membership(user_id)`：`membership_status = 'active'`，加上以 `EXISTS` 確認任務的 `archived_at` 為空。已移除只是 `membership_status` 的另一個值，讀不到；已封存與不存在、不是成員同一個回應。

替代方案「每個任務範圍的功能各自宣告已封存就找不到的資源條件」（sa 待決 4 的讀法 B）：D3 否決，因為漏一個功能就會讓已封存的任務在那裡看得到。代價是之後「復原封存」不能走任務範圍的授權，要走平台層（system-design §system-analysis 待決問題的定案 第 4 列）。

### 決策 4：一批任務的回報拆成兩次讀取，呼叫端以已讀出的生效角色判格；讀取失敗原樣往上傳

依 D4、#730 D27 與 system-design §給使用者的介面說明（`Authorizer.task_cells` 與 `TaskCells.allows`、`TaskRoleReader`）。呼叫端先以 `active_roles_by_task` 一次讀一頁的生效角色，再以 `task_cells(key, db)` 一次讀一個鍵在三個任務角色的格，逐列呼叫同步的 `allows`。`task_cells` 與 `TaskRoleReader` 都不接住資料庫例外。

替代方案：

- 單一的「一次授權一批任務」介面，內部自己讀成員身分：#730 同一份生效角色還要算 `canDelete` 與可見範圍（system-design §給使用者的介面說明「下一個已知呼叫者怎麼呼叫」），合成一個介面會讀兩次成員身分，或要把角色從回報裡帶出去，違反「回報只回布林」。
- 讀取失敗時回報為否：D4 否決；故障會偽裝成「看不了」，#730 的列表就不會走 03-01 §業務流程「進到任務列表」E1 的載入失敗，與平台層的 `allows_system_role` 也不一致。

### 決策 5：`app/core/authz.py` 守 B11，先把 Protocol 與跨 Protocol 傳遞的值搬到 `app/core/authz_types.py`

system-design §元件清單 要在 `authz.py` 加 `TaskCells`（含 `allows`）、`Authorizer.task_cells` 與 `_cells_pass`。照本專案的 docstring 寫法約 70 計數行，`authz.py` 會從 372 超過 400；B11 不加 `EXEMPTIONS`。

決定：第 3 組的第一個 task 先做純搬移、不改行為。把 `ConditionKind`、`MatrixLookup`、`AccessContext`、`AccessGrant` 與三個 Protocol（`PermissionMatrixProvider`、`TaskMembershipReader`、`AccessCondition`）共約 90 計數行搬到新檔 `backend/app/core/authz_types.py`；`authz.py` 從那裡 import，並照舊列在 `__all__`，所以每一處 `from app.core.authz import …` 都不改。`PermissionDeniedError`、`GroundTruthBarrier`、`Authorizer`、`get_authorizer`、`require_permission` 與路徑參數的 helper 留在 `authz.py`；system-design 指定的 `TaskCells`、`task_cells`、`_cells_pass` 也照它放在 `authz.py`。搬完約 290 行，三樣都加完約 360 行。

後備方案：4.1 完成後若 `authz.py` 仍超過 400 計數行，下一步把 `TaskCells` 與公開的 `cells_pass`（由私有的 `_cells_pass` 改名公開）一起搬到 `authz_types.py`，`authz.py` 仍從那裡 import 並列在 `__all__`，呼叫端不必改；這是第二次純搬移，不得改行為，也不加 `EXEMPTIONS`。`authz_types.py` 只 import `app.core` 與標準庫、SQLAlchemy 的型別。

同一個 task 把 `backend/app/core/authz_types.py` 加進 `critical-coverage.json` 的「授權與權限檢查」（同 role-settings 把 `admin/service.py` 拆成套件時改清單的做法），並在 `backend-modules.mdx` §`core/` 各模組 加一列、改 `authz.py` 那一列列出的名稱。

替代方案：

- 新元件另開一個檔：`Authorizer.task_cells` 仍是 `Authorizer` 的方法，`authz.py` 加上它與 import 之後仍在 400 上下，沒有餘裕；而且 `_cells_pass` 要被兩個檔共用，就不能是 system-design 寫的模組層私有函式。
- 搬 `require_permission` 與路徑參數的 helper：呼叫端最多，`authz.py` 要 re-export 就得在檔尾 import 回來，形成循環 import。
- 在 `EXEMPTIONS` 加一筆：B11 的豁免只給無法拆分的檔案。

### 決策 6：成員資格移除時保留那一列，唯一限制只算未移除的列；每筆都對到帳號

依 D1、D2 與 system-design §資料模型異動、§成員資格的狀態。`membership_status` 收 `invited`、`active`、`disabled`、`removed` 四個值；`(task_id, user_id, task_role)` 的唯一限制是部分唯一索引 `ix_task_membership_task_user_role_not_removed`，model 以 `postgresql_where` 與 `sqlite_where` 寫同一個條件（前例是 `users` 的 `is_seeder`）。`user_id` 必填，以 Email 邀請還沒有帳號的人交 #766。

替代方案「移除就刪列」：之後以成員資格記操作者的各表都以 RESTRICT 指向它，有紀錄之後就刪不掉；「再加入沿用同一列」：舊紀錄會串到新的那段資格（sa 待決 2）。

### 決策 7：Migration 依資料庫分兩條路，不用 batch 重建；`config_payload` 用 JSONB

依 system-design §關鍵情境「三張表在兩種資料庫都能升級也能還原」、§資料模型異動、sd T2 與 D10。新 revision 接在實作當時的 head（目前 `504d4e0682a9`）：PostgreSQL 先建三張表、最後以 `ALTER TABLE … ADD CONSTRAINT … DEFERRABLE INITIALLY DEFERRED` 加 `fk_task_id_task_config_version`，降級先刪這個 FK；SQLite 把複合 FK 直接寫在 `CREATE TABLE task` 裡。降級依序刪 `task_membership`、`task_config_version`、`task`，表內資料不保留，docstring 寫明。三個由程式推出的 CHECK（`task.status`、`task_membership.task_role`、`task_membership.membership_status`）的條件在 migration 寫成模組層字串常數，讓 `test_check_constraints_match_migrations.py` 以 `ast` 讀得到。`config_payload` 的 model 是 `JSON().with_variant(JSONB(), "postgresql")`。

替代方案「用 `batch_alter_table` 建延後 FK」：SQLite 重建一張已被 RESTRICT 指向、又有列的表時，刪舊表那一步會失敗（system-design §關鍵情境 圖下的說明）。

### 決策 8：測試改走真實資料，以及要改的既有測試、新增的測試與檔案切分

依 system-design T8「測試的改法」。表中第 1–3 列是規劃時另外找到、會因新 head 與新表而失敗的地方，system-design 沒有列；第 4、5 列 system-design T8 已列，這裡補上檔名與改法。

| #   | 既有測試                                                                                                                                         | 為什麼要改                                                                            | 改法                                                                                                                                                                                | 組  |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-- |
| 1   | `tests/integration/test_migrations.py` 的 `test_the_account_deletion_revision_sits_on_the_audit_pii_revision_as_the_only_head`                   | head 換成任務組的 revision                                                            | 原地改成「任務組 revision 接在 `504d4e0682a9` 之後，而且是唯一的 head」；該檔已是 400 計數行，不加新測試                                                                            | 1   |
| 2   | `tests/integration/test_audit_events_schema.py` 的 `test_downgrade_drops_only_the_audit_table_and_its_triggers`                                  | 降到稽核之下會連三張任務表一起刪                                                      | 預期的差集加上三張任務表                                                                                                                                                            | 1   |
| 3   | `tests/integration/conftest.py` 的 `clear_accounts`                                                                                              | `task`、`task_membership` 以 RESTRICT 指向 `users`，PostgreSQL 共用資料庫時刪不掉帳號 | 刪帳號之前，在同一個交易依序清 `task_membership`、`task_config_version`、`task`（延後 FK 在提交時才檢查）；三張表不存在時跳過，因為 `reset_audit_schema` 降到稽核之下時它們已被刪掉 | 1   |
| 4   | `tests/unit/test_db_comments.py` 的 `test_the_landed_baseline_is_the_thirteen_known_tables` 與 `tests/support/db_comments.py` 的 `LANDED_TABLES` | D12                                                                                   | 補 `user_deletion_request` 與三張任務表，共 17 張，測試改名                                                                                                                         | 1   |
| 5   | `tests/unit/test_check_constraints_match_migrations.py`                                                                                          | 三個新的 CHECK 由程式推出                                                             | 參數化加三列；另加 `TaskStatus` 與 `TASK_STATUSES`、`MembershipStatus` 與 `MEMBERSHIP_STATUSES` 值相同的兩支測試，比照既有的系統角色那一支                                          | 1   |
| 6   | `tests/unit/test_main.py` 的 `test_the_admin_matrix_provider_is_wired_and_no_membership_reader_is`                                               | `create_app` 接上 `TaskRoleReader`                                                    | 斷言 `app.state.task_membership_reader` 是 `TaskRoleReader`，測試改名                                                                                                               | 2   |
| 7   | `tests/integration/test_authz_task.py` 的 `test_a_task_scoped_operation_without_a_reader_is_an_internal_error`                                   | 同上                                                                                  | 先從 `app.state` 拿掉 `task_membership_reader`，再驗 `500 INTERNAL_ERROR`                                                                                                           | 2   |
| 8   | `tests/integration/test_authz_task.py` 其餘任務範圍的案例                                                                                        | S10：不得以替身取代真實授權路徑                                                       | `reader` fixture 與 `FakeTaskMembershipReader` 換成 `tests/factories/tasks.py` 寫進資料庫的任務與成員資格，斷言不變                                                                 | 2   |
| 9   | `tests/integration/test_authz_task.py` 的 `test_ground_truth_is_closed_to_every_role`                                                            | Q1：標記員 × `task.detail.view` 改成開也在第 3 步回 `403`                             | 照 system-design T8 表第 1 列：矩陣維持初始，標記員改走 `annotation.annotate` 與新的 `annotate_answer_path`                                                                         | 3   |
| 10  | `tests/unit/test_authorizer_conditions.py` 的 `test_the_barrier_refuses_every_role_after_the_cell_has_passed`                                    | 同上                                                                                  | 照 system-design T8 表第 2 列                                                                                                                                                       | 3   |
| 11  | `tests/unit/test_authorizer_conditions.py` 的 `test_an_annotator_reading_ground_truth_gets_a_plain_not_found_envelope`                           | 同上                                                                                  | 照 system-design T8 表第 3 列                                                                                                                                                       | 3   |

新增的測試與檔案（路徑相對於 `backend/`；每個檔守 400 計數行）：

| 檔案                                               | 層          | 涵蓋                                                                                                                                                                                                                                                        | 組  |
| :------------------------------------------------- | :---------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-- |
| `tests/integration/task/test_task_schema.py`       | integration | `database-migration` 的「升到最新後有三張任務表且沒有資料」「三張任務表的約束名稱在兩種資料庫相同」「三張表在兩種資料庫都能升級也能還原」，以及 model 與 migration 沒有落差（revision 接在前一個 head 之上由第 1 列的 `test_migrations.py` 驗，這裡不重複） | 1   |
| `tests/integration/task/test_task_constraints.py`  | integration | 「任務組三張表擋下不合法的值」「任務與第一份設定要在同一個交易寫完」「已移除的成員資格不擋同一個角色再加入」                                                                                                                                                | 1   |
| `tests/integration/task/test_task_role_reader.py`  | integration | `TaskRoleReader` 單一與批次讀取、只認啟用、停用／邀請中／已移除／已封存讀不到、移除後再加入、上限 100、空集合不查詢、100 個任務只有一次查詢                                                                                                                 | 2   |
| `tests/unit/task/test_task_role_reader.py`         | unit        | session 的 `execute` 丟例外時原樣往上傳                                                                                                                                                                                                                     | 2   |
| `tests/integration/test_authz_task_matrix.py`      | integration | 任務範圍第 3 步在真實矩陣上：「任務層的格關掉後下一次操作被拒」、任務範圍的白名單外鍵、任務層格缺列、矩陣版本不存在                                                                                                                                         | 2   |
| `tests/unit/test_authorizer_ceiling.py`            | unit        | 已啟用鍵在上限外的 15 格逐格參數化：存成開仍拒絕，`TaskCells.allows` 也一樣；聯集裡只有上限外的格為開時拒絕、專案負責人 ×「以審核員身分審核」在上限內、平台成員 × 系統管理類的格在替身裡設成開時第 3 步與 `allows_system_role` 仍當關                       | 3   |
| `tests/integration/test_authz_task_ceiling.py`     | integration | 「存檔被改壞時授權仍把上限外的格當關」「聯集不因上限外的格而放行」「專案負責人的以審核員身分審核打開就生效」                                                                                                                                                | 3   |
| `tests/unit/test_authorizer_task_cells.py`         | unit        | `TaskCells.allows` 的規則；`task_cells` 對認不得、待啟用、平台層的鍵不讀矩陣；提供者丟的例外原樣往上傳                                                                                                                                                      | 4   |
| `tests/integration/task/test_task_cells_report.py` | integration | `permission-authorization`「回報某個帳號在一批任務的任務層格開關」的全部 Scenario；讀取失敗經決策 13 的探測路由；查詢次數以 SQLAlchemy 的 `before_cursor_execute` 事件計數                                                                                  | 4   |

另外：

- `tests/unit/test_permission_registry.py` 加登錄表的不變式（第 3 組）：`ceiling` 的角色集合等於 `initial` 的角色集合；初始為開的格都在上限內；平台層上限外的格恰好是固定關的格；任務層上限外恰好是 system-design §權限檢查點 的 23 格；專案負責人 × `annotation.review` 在上限內而且初始為關。
- `tests/authz_probe.py`：第 4 組加會呼叫 `task_cells` 的探測路由（決策 13）；第 2 組加任務範圍、白名單外鍵的探測路由與 `unknown_task_key_path(task_id)`；第 3 組照 system-design T8「授權探測路由」加 `ANNOTATE_ANSWER_PATH` 與 `annotate_answer_path(task_id)`。兩條都直接加在 `probe_router` 上，`test_harness_parity.py` 不必改。
- `test_authz_task.py` 的登入與斷言 helper 搬到 `tests/support/task_authz.py`（沒有 `test_` 前綴，pytest 不收集），給 `test_authz_task*.py` 三個檔共用；成員資格一律以 `tests/factories/tasks.py` 寫入。
- `tests/factories/tasks.py` 由第 1 組的 `dba` 建立（`add_task` 在同一個交易寫任務與第一份設定、可指定封存；`add_membership` 可指定角色與狀態，含 `removed`），之後的組沿用、不另寫一套。
- `tests/unit/test_authorizer_task.py` 與 `tests/support/authz.py` 的兩個替身不改：單元測試繼續用替身（system-design §元件清單 測試輔助列）。

### 決策 9：06-02-S81 只驗授權那一半，測試不帶 Scenario ID

- 06-02-S81「存檔被改壞時授權仍把上限外的格當關」是 #1024 在 clarification 之後新增的驗收列（06-02 Q40），與本次的判定是同一個行為，所以 `permission-authorization` 的新 Scenario 沿用它的名稱（system-design §關鍵情境）。
- 那一列的 When 是「他開啟那個任務的任務詳情」。本次沒有任務詳情，以測試掛載、需要 `task.detail.view` 的任務範圍操作代替。依 testing-agent-rules T3「替身頁不算」，這支測試不帶 `[06-02-S81]`，`check:scenarios` 對 06-02-S81 維持「沒對到」。本次所有測試都不帶 Scenario ID 前綴，因為沒有實作任何規格頁。
- 驗收覆蓋表記 06-02-S81「部分驗證 → #763」：授權那一半由本次的證據驗過；以真實的任務詳情入口驗「進不了任務詳情」由 #763 接手，因為 #763 的任務詳情就是掛同一個 `task.detail.view` 的判定（system-design §給使用者的介面說明「下一個已知呼叫者怎麼呼叫」）。`scenario-ledger.json` 怎麼記照 `acceptance-verifier` 步驟 1 與 T3，移交清單由 `ops` 歸檔時寫進 #763。
- 06-02 同時新增的 S78–S80、S82、S83 是角色設定那一端，屬 #1022，本次不涵蓋，也不寫測試。

替代方案「把探測路由的測試標成 `[06-02-S81]`」：否決。探測路由不是任務詳情；#729 對 06-02-S42、S44 也是同一種處理（只以測試用操作驗過的記「部分驗證」，交 #763）。

### 決策 10：測試環境只用隔離容器

PostgreSQL 回合一律自己起容器：先以 `lsof -nP -iTCP:55019 -sTCP:LISTEN` 確認埠空著（被占用就換一個五位數的空埠），再

```bash
docker run --rm -d --name ls1019-pg -e POSTGRES_USER=ls_test -e POSTGRES_PASSWORD=ls_test -e POSTGRES_DB=ls_test -p 55019:5432 postgres:16
# TEST_DATABASE_URL=postgresql+asyncpg://ls_test:ls_test@127.0.0.1:55019/ls_test
```

`POSTGRES_USER` 是容器內的超級使用者，具備 `CREATEDB`，`tests/conftest.py` 可以為每個 xdist worker 建 `<base>_<worker>`。測試不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`；本次沒有 `redis` 標記的新測試，也沒有 e2e。結束後 `docker stop ls1019-pg`（`--rm` 自動移除）。

### 決策 11：關鍵路徑覆蓋率清單

依 clarification D11：`critical-coverage.json` 的「授權與權限檢查」加 `backend/app/modules/task/service/memberships.py` 與 `backend/app/modules/task/repository.py`，兩者同屬授權第 2 段，與已在清單上的 `admin/service/matrix_provider.py` 同一個理由（testing-agent-rules T10）。決策 5 搬出的 `backend/app/core/authz_types.py` 也加進同一項。本機以兩種資料庫回合合併的覆蓋率資料跑 `scripts/check-critical-coverage.mjs`，CI 的 `coverage` job 是最後的判準。

### 決策 12：常駐文件、字典與路線圖的分工

- 四份常駐文件中，`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 已在規劃階段依上游先改過（system-design §常駐文件異動，ee47613a 與 47371747），`frontend-routes.mdx` 不改（`ui-design.md`）。實作 task 是「依實作校正」：與實際程式不符的地方改成實際，一致就不動；三份文件 2026-12-10 那一列的「規劃，待實作後依程式校正」在最後一個實作組改成已實作。由寫那段程式的 `backend-developer` 在自己的 task 內完成（`openspec/config.yaml` rules.tasks）。
- 字典與 ER 由 `dba` 依實作標記三張表已落地與 revision，已落地 14 → 17 張（system-design §資料模型異動）。
- 路線圖 `docs/product/roadmap.mdx` 不是常駐文件，§排序依據 第 7 條與 §決策紀錄 的同步由 `technical-writer` 做（sd T10），在本 PR 完成，寫法比照 2026-11-30 每日排程、worker 資料庫連線那兩列。

### 決策 13：`task_cells` 的讀取失敗要用探測路由驗到端點的錯誤外層

裁定者：主 session，2026-12-10（回應 design-reviewer 阻擋 2）。Scenario「讀不到成員身分或矩陣時請求失敗而不是回報為否」的 THEN 保留「用在端點時整個請求以 `5xx` 的錯誤外層失敗」這半句。因此在 `backend/tests/authz_probe.py` 加一條會呼叫 `Authorizer.task_cells` 的探測路由，排進 4.1 的整合測試：讀不到成員身分、讀不到矩陣時，該路由回 `500 INTERNAL_ERROR`，`data` 為 `null`，不回任何任務為否的結果。路由依序呼叫 `TaskRoleReader().active_roles_by_task` 與 `Authorizer.task_cells`，照 #730 的呼叫順序。讀取失敗這樣造：成員身分讀不到，以 `app.dependency_overrides[get_db]` 換成包裝原本 session 的物件，只有讀 `task_membership` 的 statement 丟 `sqlalchemy.exc.OperationalError`，其他照常轉給真的 session（`get_current_principal` 也經 `get_db` 讀 `users`，一律丟例外的話請求會在登入那一步就 500，驗不到成員身分讀取失敗）；矩陣讀不到，換掉 `app.state.permission_matrix_provider` 為會丟例外的提供者。探測路由是 `GET /api/v1/authz-probe/task-cells?key=…&taskId=…`，只要求登入，回 `{"allowed": [bool…]}`，順序與傳入的任務相同，正式的 `create_app` 不掛它；它直接加在 `probe_router` 上，`test_harness_parity.py` 不必改（同決策 8「另外」）。

替代方案「把這半句從 Scenario 拿掉，只驗回報本身失敗」：否決，因為「失敗時不得偽裝成否」的意義就在端點最後看到的是 `5xx`，只驗到函式丟例外驗不到。

## Risks / Trade-offs

- **R1** [SQLite 反射讀不出 `DEFERRABLE`，model 與 migration 的比對可能誤報或漏報（sd T2）] → 結構比對測試在 SQLite 改以 `sqlite_master` 的建表 DDL、在 PostgreSQL 以 `pg_constraint` 的 `condeferrable`、`condeferred` 比對，並在測試的 docstring 寫明；不以略過處理。
- **R2** [SQLite 有資料時的降級，依賴三個 `DROP` 在同一個交易、延後的 FK 在提交時才檢查（sd T2）] → `test_task_schema.py` 寫入任務、設定與成員資格後降級；失敗時在 migration 裡修（例如先刪列再刪表），不改成只在空表時測。
- **R3** [`task` 第一批之後的 `NOT NULL` 欄位，SQLite 只能重建表補，有列指向時會撞上 RESTRICT（sd T3）] → 字典已寫明「後補的 `NOT NULL` 欄位要在第一筆任務寫入之前補齊」；交 03-02 建立任務的 change（#759 起）。正式環境在那之前沒有寫入任務的路徑。
- **R4** [#1022 落地之前，角色設定頁仍打得開上限外的格；06-02 改成固定格之後，已存成開的格會讓讀整份矩陣回 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`（sd T11）] → 判定一律當關，不放行；`backend-modules.mdx` §已知限制 記下；資料修正由 #1022 附上。
- **R5** [#1022 若以資料庫 CHECK 鎖住上限外的格，本單整合測試裡「把上限外的格存成開」的前提就寫不進資料庫] → 假設的順序：#1022 已設成 blocked-by #1019，主 session 於 2026-12-10 完成並把 sd T11 的兩項寫進 #1022 本文，所以本單先落地、#1022 才可能加 CHECK，本單的整合測試寫得進去。順序顛倒（#1022 先合併）時：上限外「存成開」的情境一律用單元測試的替身造前提（平台層固定格的做法，system-design §關鍵情境「存檔被改壞時授權仍把上限外的格當關」圖下第 2 點）；整合測試則在寫入前先確認資料庫沒有那條 CHECK，有就改走替身。
- **R6** [上限（`ceiling`）與固定格（`fixed`）是兩份資料，#1022 之後可能不一致（sd T11）] → 本單以單元測試守「初始值都在上限內」「平台層上限外的格恰好是固定關」「任務層上限外恰好 23 格」，以及雙向不變式「`fixed` 為關的格一定在上限外，`fixed` 為開的格一定在上限內」（逐格參數化）；寫死 23 格的那支測試，docstring 的來源是規格 06-02 §固定格不能改 第 6 條；#1022 加「任務層固定關的格等於上限外的格」。
- **R7** [#730 的分支改過同一批常駐文件段落（sd T9）] → #730 接續時以本單合併後的 `main` 為準，介面名稱改用本單的。
- **R8** [每個任務範圍的請求多一次 `SELECT`，列表一頁多三次讀取（sd T5）] → 不預先優化；出現實際瓶頸再另開 issue。
- **R9** [決策 5 的搬移讓審查多看一段沒有行為改動的 diff] → 搬移是第 3 組第一個獨立的 task，既有測試一支都不改就要全綠，審查時可以單獨看這一段。
- **R10** [共用層與 #1012 不能並行] → apply 在 #1012 合併後開始；開工前確認 alembic head，若不是 `504d4e0682a9`，新 revision 改接實際的 head，決策 8 第 1 列的測試一起改。

## Migration Plan

- **部署**：`cd backend && uv run alembic upgrade head` 建三張空表，遷移不寫任何資料；同一版程式在 `create_app` 接上 `TaskRoleReader`。正式環境目前沒有任何端點讀這三張表，部署順序不影響既有端點。
- **回滾程式**：回到前一版時 `app.state.task_membership_reader` 不再設定，任務範圍的授權回到一律 `500`；目前只有測試的探測路由走得到。
- **回滾結構**：`cd backend && uv run alembic downgrade <前一個 revision>`（目前是 `504d4e0682a9`）刪三張表，連同表內資料。現在沒有任何寫入這三張表的業務路徑，不會失去正式資料；03-02 開始寫入任務之後，越過本 revision 的降級會失去任務資料，migration 的 docstring 寫明。PostgreSQL 先刪延後的複合 FK 再刪表，SQLite 直接刪表，兩條路都不重建表（決策 7）。
- **兩種資料庫的差異**：見 system-design §資料模型異動 的「SQLite 與 PostgreSQL 的差異」欄。

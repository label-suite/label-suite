# System Design

本 change 是 #1049 的技術重構，處理三條架構審查發現，不改任何使用者看得到的行為、端點、錯誤碼或資料表。system-analysis 的八個待決問題在本份逐題給出候選設計、對 #1017 決議 12（執行時保證）與決議 13（反射的信任邊界）的影響、對主規格 `backend-code-boundaries` 的影響，並標出建議案。**八題已於 clarification Q1–Q8 全部決議，皆採本份標出的建議案**（依授權採建議案，維護者可事後推翻）；「分層與類別」與「關鍵情境」畫的就是決議後的設計。各題下的「已決」標記只記決議，候選分析保留供推翻時回查；若維護者日後推翻某題，planner 依該題的候選說明改寫 specs、design 與 tasks，並把本份對應段落列為 P 交回 sd 回修。

現況行號以 `origin/main` 的 `25b43b5f` 為準（與 system-analysis 相同）。

## 待決問題的候選設計

### 待決 1：core 的 worker session 與帳號列鎖之間的依賴方向（發現一）

> 已決（clarification Q1，採 A）

現況：`backend/app/core/worker_db.py` 為了讓 `backend/app/modules/account/repository/account_lock.py` 的 `_trusted`（`type(session) is not expected`）認得，直接建 `Session(engine, expire_on_commit=False)`，docstring 寫明理由是「帳號的列鎖只接受確切的 `Session`」。判斷式在 account，core 只能配合；import 圖沒有違規，`import-linter` 看不到這條語意依賴。

| 候選                                                      | 設計                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 決議 12                                                                                                                                                                                                                                                                                                                                      | 決議 13                                                                                                                 | 主規格 `backend-code-boundaries` 與其他 capability                                                                                                                                                                                                                                                                                                                                                                                           | 代價                                                                                                                             |
| :-------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| **A（建議）core 擁有判斷式，實作照舊是確切型別**          | `app/core/db.py` 新增公開函式 `is_core_session(session: object, kind: Literal["request", "worker"]) -> bool`：`"request"` 時回 `type(session) is AsyncSession`，`"worker"` 時回 `type(session) is Session`。docstring 宣告 core 的 session 契約：`get_db` 交出的 request session 與 `WorkerDatabase.session()` 交出的 worker session，型別恰為這兩個 SQLAlchemy 基底類別，而 `is_core_session` 是判斷「這是 core 交出的那一種 session」的唯一位置。`account_lock.py` 的 `_trusted` 改呼叫 `is_core_session`，不成立時照舊丟 `RuntimeError("account_lock_untrusted_session")`（錯誤訊息屬 account，不搬進 core）。`worker_db.py` 的 docstring 改寫成 core 自己的契約，不再提 account。core 之後若要改回 `sessionmaker`，判斷式與工廠都在 core，同一個 commit 一起改，account 不必動 | 不變弱：判斷式仍是 `type(...) is ...`，代理物件與子類別照樣被拒。新的風險是「core 日後把判斷式放寬，account 不會察覺」，由 account 端保留的拒絕測試（代理與子類別各一）守住：判斷式放寬時這兩個測試會失敗                                                                                                                                    | 不變。`is_core_session` 可以被 monkeypatch，與現在可以 monkeypatch `account_lock._trusted` 同類，仍屬「只靠審查」的反射 | Scenario「列鎖拒絕不是確切資料庫 session 型別的 session」的 WHEN／THEN 不變；AND 子句的括號改成「core 宣告的 worker session 型別，確切是資料庫 session 型別本身」。`worker-database` 新增一條 Requirement：worker session 的型別恰為同步 session 基底類別，由 core 宣告並以 `is_core_session` 判斷（把現在掛在 `test_worker_session.py:92`、docstring 寫「issue #1017」的斷言升為 core 自己的契約）。Requirement「共用層不依賴業務模組」不變 | 小：core 一個函式、account 一行、兩份 docstring；不改任何既有斷言                                                                |
| B core 宣告封閉的可信型別集合，worker 改回 `sessionmaker` | 介面同 A，但 `WorkerDatabase` 改回持有一個同步 `sessionmaker`，`is_core_session(..., "worker")` 回 `type(session) is <那個 sessionmaker 產生的類別>`。可信集合在 core 內固定，不提供任何登記函式；`sessionmaker` 產生的類別沒有覆寫任何方法，實例化它得到的就是真的 session                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 形狀不變，但多一個被信任的型別。它的子類別不是確切型別、照樣被拒；直接實例化它等於建一個真 session，與現在 `Session(...)` 能過相同。#1017 否決的是「可以登記的可信清單」（可冒用的接縫）；B 沒有登記入口，但每個 `WorkerDatabase` 實例各有一個產生的類別，判斷式要拿得到它，等於 core 內要保存一份「目前有效的類別」——仍是一個可被替換的屬性 | 多一個反射目標：改寫產生的類別的屬性，與改寫 `Session` 本身同類，列進 B16「檢查放過的」第 6 點                          | 同 A 的 delta，另需新的反冒用測試（產生的類別的子類別被拒、core 外無法加入可信集合）；`worker-database` 的 Requirement 寫法改成「型別由 core 宣告」而不是「恰為基底類別」                                                                                                                                                                                                                                                                    | 中：`WorkerDatabase` 的生命週期要多管一個類別；它與 fork 後重建 engine 的路徑交錯，`test_worker_session.py` 的 fork 測試要補斷言 |
| C 維持現況，只把語意依賴寫明                              | 程式不動；`worker_db.py` docstring、`backend-modules.mdx` §後端基礎建設、B16 寫明「core 的 worker session 型別受帳號列鎖約束」                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 不變                                                                                                                                                                                                                                                                                                                                         | 不變                                                                                                                    | 不出 delta                                                                                                                                                                                                                                                                                                                                                                                                                                   | 最小，但發現一沒有解：方向仍是 core 配合 account                                                                                 |

**sd 的建議：A。** 理由：發現一的病因是「判斷式在依賴方、被依賴方只能配合」，A 把判斷式搬進 core 就把方向扳正，而執行時的判斷一字不變，決議 12 與 13 都不受影響；B 是 A 之上「core 日後自己決定改工廠」的選項，留給 core 將來單獨做，不必在本單承擔 #1017 已否決過的可信型別風險。A 下 account 依賴 core（`account.repository → app.core.db`），符合 ADR-003 D3 與 B1，`import-linter` 不需新增放行。

另有一個不建議的候選，記下以免重提：在 session 上放可信標記（例如 `session.info["core_session"] = True`）。`info` 是可改的 dict，包住真 session 的代理可以照抄，會讓決議 12 的「代理無法假造鎖」變弱。

### 待決 2：專用 lint 入口的形狀（發現二之一）

> 已決（clarification Q2，採 甲）

T3 只說「放在獨立的 lint 工作並標成 lint」，檢查方式舉 `backend/tests/lint/` 為例；#1049 只說「移到專用的 lint 入口」。

| 候選                                                                                         | 設計                                                                                                                                                                                                                                                                                                                                                                                                                                       | 對 CI 與本機檢查                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 對主規格                                                                                                                                                                                                                                                            | 代價                                                                                                      |
| :------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------- |
| **甲（建議）pytest 的 `lint` 標記與 `backend/tests/lint/` 目錄，在 `backend-sqlite` 跑一次** | 架構檢查的測試移到 `backend/tests/lint/`，由該目錄的 `conftest.py` 對收集到的每個項目加上 `lint` 標記（`backend/pyproject.toml` 的 `markers` 登記 `lint`）。`backend-sqlite` 在 `Check the import contracts` 之後新增步驟 `Check the architecture lint`：`uv run pytest -m lint -p no:xdist tests/lint`，同樣受 `steps.record.outputs.cache-hit != 'true'` 控制；兩個資料庫 job 的 pytest 改成 `-m "not redis and not lint"`，不再各跑一次 | 改 `.github/workflows/ci.yml`（`backend-sqlite` 新增一步、兩個資料庫 job 的 `-m` 字串）、`scripts/check.mjs`（新增 `backend-arch-lint` 一步，指令與 CI 逐字一致；兩個資料庫步驟的 `-m` 同步）、`openspec/config.yaml` apply guidance 裡兩個資料庫測試指令的 `-m` 字串。本機 pre-commit 不加（`scripts/check-changed.sh` 的路由與 CI「The route set is unchanged」的固定文字都不動），理由：現行 hook 對後端只跑 ruff 與 mypy，pytest 類檢查一律留給 CI 與 `pnpm check` | `ci-quality-gates` 新增一條 Requirement「後端架構 lint 在 CI 以獨立步驟執行一次」，並修改 Requirement「後端測試在兩種資料庫各跑一輪」的指令字串；`backend-code-boundaries` Requirement「繞過帳號寫入入口時檢查失敗」的「後端檢查 SHALL…」不必改（它沒指名執行位置） | 中：三處指令逐字同步；`ci-backend-inputs.mjs` 的雜湊已涵蓋 `backend/` 與 `ci.yml`，pass record 不需額外改 |
| 乙 獨立的 CLI（`uv run python -m tests.lint`），與 `lint-imports` 並列                       | 檢查器包成一支模組入口，違規時以非 0 結束；R8 的樣本測試仍以 pytest 跑                                                                                                                                                                                                                                                                                                                                                                     | 同甲，但 CLI 要自己做輸出與結束碼；樣本測試仍在 pytest 裡，等於兩個入口                                                                                                                                                                                                                                                                                                                                                                                                | 同甲                                                                                                                                                                                                                                                                | 中偏大：多寫一層 CLI，且樣本測試的位置問題沒有解                                                          |
| 丙 獨立的 CI job `backend-lint`                                                              | 新 job 跑甲的指令                                                                                                                                                                                                                                                                                                                                                                                                                          | 多一個 job 要納入 `changes` 路徑判斷、pass record 與 required checks（required checks 由維護者在 GitHub 設定）                                                                                                                                                                                                                                                                                                                                                         | 同甲，另加 job 名                                                                                                                                                                                                                                                   | 大：牽動分支保護設定，超出本單                                                                            |

**sd 的建議：甲。** 它是 T3 檢查方式舉的例子，一個標記就把「功能驗收」與「lint」的計數分開，從兩個資料庫 job 各跑一次變成只跑一次；不新增 job，不碰分支保護。T9 表不多一列 gate：架構 lint 歸在既有第 3 列「import 邊界（前端分層、後端分層與單一入口）」，該列右欄補上新的步驟。T1 的位置表補一句「架構 lint 放 `backend/tests/lint/`，不屬三層」，否則與 T1「測試檔放在規定位置以外」相衝。

覆蓋率風險：lint 測試只以 `ast` 讀檔，另 import model 取 metadata，從覆蓋率量測拿掉後，`app/` 的行覆蓋理論上不受影響（被 import 的模組層程式其他測試也會執行）。T10「不得下降」仍要在實作時以 CI 的 `coverage` job 確認，降了就停下回報，不得調基準。

### 待決 3：搬到 lint 入口的範圍（發現二之一）

> 已決（clarification Q3，採 (b)）

| 候選                                | 範圍                                                                                                                                                                                                                                                              | 影響                                                                                                                                                                 |
| :---------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) 只搬對真實程式斷言零違規的測試  | `test_the_real_account_module_has_no_violation`、`test_the_real_app_fills_no_seam`、`test_the_real_tests_define_no_service_subclass`、`test_each_counter_example_*` 這類讀真實 `app/` 或反例檔的測試                                                              | 樣本測試（在 `tmp_path` 寫樣本再檢查）留在 unit，仍違反 T1「unit 不碰檔案」；同一個檢查器的測試分散兩處                                                              |
| **(b)（建議）帳號入口三個檔整組搬** | `backend/tests/unit/test_account_write_gate.py`、`test_account_write_gate_bypasses.py`、`test_account_write_gate_seam_checks.py` 移到 `backend/tests/lint/`，檔名不變；檢查器本體 `backend/tests/support/account_write_gate_{check,parse,seal,seams}.py` 留在原處 | R8 的樣本測試與零違規斷言一起在 lint 步驟跑，每一個繞過樣本、四份反例仍各自失敗；違規訊息不變。符合 #1049 第二條點名的範圍                                           |
| (c) 連同其他同類檢查一起搬          | (b) 再加 `test_password_parameters_boundary.py`（讀真實 `app/`），以及 `test_contract_exemptions.py`、`test_layer_boundaries.py`、`test_entry_contracts.py` 中讀真實 `pyproject.toml` 或 `app/` 的守門測試                                                        | 超出 #1049 工作項列的範圍，依「範圍鎖定」需維護者明確同意；後三個檔大多是對 import-linter 的樣本測試（暫存樣本樹），只有少數守門測試讀真實設定，要逐個拆，不是整檔搬 |

**sd 的建議：(b)。** 甲的 lint 入口建好之後，(c) 裡的 `test_password_parameters_boundary.py`（57 行、整檔都讀真實 `app/`）只是一次搬檔；若維護者同意擴範圍，建議只加這一個，其餘三檔的拆分另行處理。

### 待決 4：單一的帳號寫入範圍以哪個為準（發現二之二）

> 已決（clarification Q4，採 甲）

現況兩份清單的語意其實不同：G2 要的是「上層不得直接改的**欄名**」，取自七個帳號擁有資料的 model；寫入順序檢查要的是「鎖帳號之前不得寫的**表名**」，九張表，多了 `user_deletion_request` 與 `audit_events`。兩者重疊的七張表各自手抄，這是會漂移的部分。

| 候選                                                 | 設計                                                                                                                                                                                                                                  | 對 G2                                                                                                                                                                                         | 對寫入順序檢查                         | 對主規格與 B16                                                                               |
| :--------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------- | :------------------------------------------------------------------------------------------- |
| **甲（建議）一份來源、兩個視圖**                     | 一份 `ACCOUNT_OWNED_MODELS`（現行七個 model）加一份 `LOCK_ORDERED_EXTRA_MODELS`（`UserDeletionRequest`、`AuditEvent`），各帶一句理由；G2 的 `account_columns()` 由前者推導，寫入順序的 `ACCOUNT_TABLES` 由兩者的 `__tablename__` 推導 | 範圍不變（七個 model），不會冒出新違規                                                                                                                                                        | 範圍不變（九張表），斷言不放寬也不收窄 | 不出 delta；B16「欄名在執行時取自七張帳號表的 metadata」照舊成立，只在檢查方式補上清單的位置 |
| 乙 合成九張表，G2 也用九張                           | G2 的欄名擴到刪除申請與稽核事件                                                                                                                                                                                                       | 加入 `user_id`、`requested_at` 與稽核事件的欄名；`audit_events` 由 core 的 `AuditRecorder` 寫，帳號 service 不直接設它的欄位，但欄名如 `action`、`target_id` 可能撞到無關物件的屬性，產生誤報 | 不變                                   | B16 與 Requirement「改帳號的寫入只經帳號寫入入口」列舉的帳號擁有資料要改，出 delta           |
| 丙 一份來源，G2 擴到八個（含刪除申請，不含稽核事件） | 甲的形狀，但 `UserDeletionRequest` 移進 `ACCOUNT_OWNED_MODELS`                                                                                                                                                                        | 新增 `user_id`、`requested_at` 兩個欄名；以現況程式查過，帳號 service、router、`tasks.py` 沒有對這兩個名稱的指派（`email_change_verification.py:188` 是 `==` 比較，不算），預期不冒新違規     | 不變                                   | 帳號擁有資料從六類變七類，B16 首段與上述 Requirement 出 delta                                |

**sd 的建議：甲。** 發現二要解的是「同一事實抄兩份」，甲已經讓七張表只寫一次；刪除申請的 repository 寫入已由 G1 要求已鎖帳號，G2 不涵蓋它的代價只是「service 直接設 `UserDeletionRequest` 的屬性不會被靜態報出」，而那張表只有新增、沒有更新路徑。丙是合理的加強，但會改主規格列舉的帳號擁有資料，屬範圍擴大，交維護者決定。

### 待決 5：清單放在哪一層

> 已決（clarification Q5，採 甲）

| 候選                   | 位置                                                                                                                                                                                                                                                                                                                                                  | 影響                                                                                                                          |
| :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| **甲（建議）測試支援** | 新檔 `backend/tests/support/account_scope.py`，匯出 `ACCOUNT_OWNED_MODELS`、`LOCK_ORDERED_EXTRA_MODELS`、`account_columns()`、`ACCOUNT_TABLES`；`account_write_gate_parse.py` 的 `account_columns` 與 `write_order.py` 的 `ACCOUNT_TABLES` 改成從這裡 import（`write_order.py` 原本不 import `app`，改後會 import model，屬測試支援內部，無分層問題） | 正式程式不多任何只給檢查用的公開常數；`backend-modules.mdx` 的帳號模組介面不變                                                |
| 乙 正式程式            | `app/modules/account/models/__init__.py` 匯出 `ACCOUNT_OWNED_MODELS`；`AuditEvent` 屬 core，account → core 方向可行                                                                                                                                                                                                                                   | 新增 model 的人在同一處看得到清單；但 `app/` 多一個只有測試用的公開常數，帳號模組介面與 `backend-modules.mdx` §account 要更新 |

另外兩份同名清單（`backend/tests/integration/account/test_account_schema.py:38`、`backend/tests/integration/admin/test_admin_permission_schema.py:37`）講的是「遷移建立了哪些表」，與帳號寫入範圍語意不同，**sd 建議不納入本次收斂**；若要避免誤會，可在兩處加一句 docstring 說明語意，不改值。

**sd 的建議：甲。**

### 待決 6：發現三的介面靠什麼保證「漂移時會失敗」

> 已決（clarification Q6，採 甲）

現況：CI、`scripts/check.mjs` 與 `openspec/config.yaml` 的 apply guidance 都是 `uv run mypy --strict app`；`scripts/check-changed.sh` 只把 `backend/app/` 底下的檔交給 mypy。實測（本 worktree，`25b43b5f`）：`mypy --strict tests/support` 有 6 個既有錯誤、分布在 3 個檔；`mypy --strict tests` 有 130 個錯誤、54 個檔；`tests/support/sessions.py` 單檔目前 0 錯（因為 `__getattr__` 回 `Any`）。

| 候選                                       | 設計                                                                                                                                                                                                                           | 改動面                                                                                                                                                                                                                                                                                                 | 對 `ci-quality-gates`                                                               |
| :----------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------- |
| **甲（建議）型別檢查擴到 `tests/support`** | 指令改成 `uv run mypy --strict app tests/support`，修掉那 6 個既有錯誤；替身以**明示繼承** Protocol（`class FailingRevocation(GoogleSignInSessions)`）宣告它實作哪個介面，介面一變，mypy 就在 `tests/support/sessions.py` 報錯 | `ci.yml`「Check types」、`scripts/check.mjs` 的 `backend-typecheck`、`openspec/config.yaml` apply guidance、`scripts/check-changed.sh` 的 `PY_APP` 過濾（多收 `backend/tests/support/*`；路由清單的文字「ruff check, mypy --strict」不變，CI 的路由比對不受影響）、T9 表第 1 列、B2 若寫了指令也一併改 | 修改 Requirement「後端 lint、格式與型別檢查在 CI 執行」的型別檢查範圍               |
| 乙 只擴到替身那一檔                        | `uv run mypy --strict app tests/support/sessions.py`                                                                                                                                                                           | 同甲的四處，但不必修那 6 個錯誤                                                                                                                                                                                                                                                                        | 同甲                                                                                |
| 丙 型別檢查不擴，改以執行時比對            | `backend/tests/lint/` 加一個測試，以 `inspect.signature` 比對 Protocol 每個方法與 `SessionService`、`FailingRevocation` 的簽章                                                                                                 | 只加一個測試                                                                                                                                                                                                                                                                                           | 不出 delta；但這是「簽章存在」型的自證檢查，只能放 lint，且比對不到回傳型別的相容性 |
| 丁 整個 `tests/` 都做型別檢查              | `uv run mypy --strict app tests`                                                                                                                                                                                               | 修 130 個錯誤，遠超本單                                                                                                                                                                                                                                                                                | 同甲                                                                                |

**sd 的建議：甲。** 6 個錯誤的工作量小，`tests/support` 是所有測試共用的替身與 harness 所在，納入型別檢查本身就是 T4「harness 不得比 production 寬鬆」的落實；乙只解這一檔，下一個替身又回到沒人檢查。若 `pytest-xdist` change 尚未歸檔，它的 delta 也改 `ci-quality-gates`，兩份 delta 的歸檔順序由主 session 安排（不是維護者決策）。

### 待決 7：介面的範圍（發現三）

> 已決（clarification Q7，採 甲）

十個依賴 `SessionService` 的 service 實際呼叫的方法（`self._sessions.<method>`）：

| service                          | 用到的方法                        | 會收到失敗替身的測試                                                     |
| :------------------------------- | :-------------------------------- | :----------------------------------------------------------------------- |
| `EmailChangeVerificationService` | `revoke_all`                      | `test_email_change_atomicity.py`                                         |
| `GoogleAccountChangeService`     | `revoke_all`                      | `test_google_change_failures.py`                                         |
| `GoogleLinkService`              | `revoke_all`                      | `test_email_change_cancellation.py`                                      |
| `PasswordLinkService`            | `revoke_all`                      | `test_password_link_service.py`、`test_email_change_cancellation.py`     |
| `PasswordChangeService`          | `revoke_others`                   | `test_password_change_atomicity.py`、`test_email_change_cancellation.py` |
| `UserAdminService`               | `revoke_all`                      | 無                                                                       |
| `GoogleLoginService`             | `start`、`revoke_all`             | `test_email_change_cancellation.py:386`                                  |
| `UserDeletionService`            | `revoke_all`、`erase_source_info` | 無                                                                       |
| `PasswordLoginService`           | `start`                           | 無                                                                       |
| `RegistrationService`            | `end_on_this_device`、`start`     | 無                                                                       |

| 候選                                              | 設計                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 正式程式變更面                                                                                                                           | 對決議 12                                                                        |
| :------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------- |
| **甲（建議）兩個 Protocol，依「會收到替身」劃線** | `app/modules/account/service/session.py` 新增並匯出 `SessionRevocation(Protocol)`：`revoke_all(account, now) -> int`、`revoke_others(account, keep_session_id, now) -> int`；以及 `GoogleSignInSessions(SessionRevocation, Protocol)` 加 `start(account, source, now) -> IssuedSession`。前五列加 `UserAdminService` 的建構子參數改成 `sessions: SessionRevocation`，`GoogleLoginService` 改成 `GoogleSignInSessions`；`UserDeletionService`、`PasswordLoginService`、`RegistrationService` 維持 `SessionService`。`SessionService` 以結構相容實作兩者，不加繼承（它是 `@final`、`@sealed_service`，不動它的類別定義）。替身 `FailingRevocation` 改成明示繼承 `GoogleSignInSessions`，三個方法各自寫出：`start` 轉給真 service，`revoke_all`、`revoke_others` 依 `failing` 丟錯或轉給真 service；刪掉 `__getattr__` 與 `Any`；五個測試檔刪掉 `cast(SessionService, …)` | 7 個 service 的建構子型別、`backend-modules.mdx` §account 類別圖的 7 個建構子簽章；依賴工廠與 router 不變（仍注入真的 `SessionService`） | 見待決 8：建構子收介面後，`app/` 裡任何結構相容的物件都能通過 mypy，接縫比現在寬 |
| 乙 每個消費端各一個介面                           | 依上表各定一個最小 Protocol（例如只有 `revoke_others` 的給 `PasswordChangeService`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 型別數量多，`FailingRevocation` 要同時滿足好幾個                                                                                         | 同甲                                                                             |
| 丙 一個涵蓋四個寫入方法的介面                     | `start`、`revoke_all`、`revoke_others`、`erase_source_info` 合一，八個 service 都改收它                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 比甲多改兩個 service                                                                                                                     | 同甲，接縫更寬                                                                   |
| 丁 正式程式不動，替身改成明示轉送                 | 替身在 `tests/support` 明示寫出 `SessionService` 的每個公開方法並宣告一個測試端 Protocol；呼叫處仍 `cast(SessionService, …)`；另加一個 lint 測試比對替身與 `SessionService` 的公開方法簽章                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 正式程式零變更，待決 8 自然消失                                                                                                          | 不變；但 `cast` 還在，#1049 點名的「假冒 final service」只解一半                 |

**sd 的建議：甲。** 它照 #1049 的建議讓消費端依賴介面、去掉 `cast`，又只動到真的需要替身的七個 service；`GoogleLoginService` 多一個 `start` 是因為現有測試確實把替身交給它，不另寫替身。若維護者在待決 8 不接受接縫變寬，退回丁。

### 待決 8：收介面之後算不算決議 12 要擋的「替換協作者」接縫

> 已決（clarification Q8，採 丙）

現況：`SessionService` 是 `@final`，`app/` 裡要把別的物件交給這七個 service 的 `sessions`，只能用 `cast`，審查看得到。改收 Protocol 之後，任何寫了同名方法的類別都能通過 mypy。撤銷本身仍要已鎖帳號、寫不了別人的資料，但一個什麼都不做的實作可以讓「撤銷所有登入狀態」被跳過。依賴工廠一律以 `sessions=` 傳真的 `SessionService`，所以 G6 不能直接禁止 `sessions=` 這個關鍵字。

| 候選                                        | 設計                                                                                                                                                                                                                                                                                                                                                                                                             | 決議 12                                                                                                                                         | 決議 13                | 主規格 Scenario「傳替換協作者的參數或事後改入口時檢查失敗」                                        |
| :------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------- | :------------------------------------------------------------------------------------------------- |
| 甲 只靠審查                                 | B16「檢查放過的」新增一項：在 `app/` 自己定義的撤銷介面實作，由審查負責                                                                                                                                                                                                                                                                                                                                          | 靜態保證比現況弱（現況至少要寫 `cast` 才繞得過 mypy）                                                                                           | 擴大「只靠審查」的範圍 | 不出 delta                                                                                         |
| 乙 G6 檢查 `sessions` 引數的來源            | `app/` 裡對這七個 service 的建構呼叫，`sessions` 引數必須是標註為 `SessionService` 的參數名或 `SessionService(...)` 呼叫                                                                                                                                                                                                                                                                                         | 恢復到現況的強度                                                                                                                                | 不變                   | 出 delta；G6 要多解析位置引數（`GoogleLoginService` 的 `sessions` 是第二個位置參數），樣本測試要補 |
| **丙（建議）G6 禁止在 `app/` 另寫撤銷方法** | G6 新增一項：`backend/app/` 裡，除了 `SessionService` 與繼承 `typing.Protocol` 的類別，任何類別本體不得定義 `revoke_all` 或 `revoke_others`（以 `ClassDef` 名稱加完整路徑判斷，與現有 G6 的寫法一致）；違規訊息照舊以入口那句結尾。`start` 太常見，不列入：只寫 `start` 的類別本來就不滿足 `GoogleSignInSessions`。R8：補「另寫 `revoke_all` 的類別被回報」「Protocol 類別與 `SessionService` 不被回報」兩個樣本 | 回到現況的強度：`app/` 裡唯一能滿足介面的就是真的 `SessionService`；以 `SimpleNamespace` 之類動態組出物件屬於動態手法，與現有 G6 放過的寫法同類 | 不變                   | 出 delta：該 Scenario 的 WHEN 加「在 `app/` 另寫撤銷登入狀態的方法」；B16 的 G6 說明補一句         |

**sd 的建議：丙。** 判斷方式與既有 G6（以名稱與完整路徑判斷）一致，樣本少，且不必解析位置引數；它把甲造成的靜態保證缺口補回現況，決議 13 的信任邊界不動。

## 分層與類別

以下依 clarification Q1–Q8 的決議（A、甲、(b)、甲、甲、甲、甲、丙）畫。只畫這次新增或修改的類別；沿用的 `app/core/` 元件標 `<<core 沿用>>`，新增的標 `<<新增>>`。新增共用元件只有 `app/core/db.py` 的 `is_core_session`：已搜過 `app/core/db.py`、`app/core/worker_db.py`、`app/core/celery_app.py`（`worker_session`）、`app/modules/account/repository/locked_account.py`（`innermost_transaction`、`still_open`），沒有既有的「判斷 session 是不是 core 交出的」函式；`authz_types.py` 與 `auth.py` 的 Protocol 寫法是 Protocol 放置方式的先例（R1）。

```mermaid
classDiagram
  direction TB

  class db {
    <<core 沿用，新增一個函式>>
    +create_sessionmaker(engine AsyncEngine) async_sessionmaker~AsyncSession~
    +get_db(request Request) AsyncIterator~AsyncSession~
    +is_core_session(session object, kind Literal~request, worker~) bool
  }
  class WorkerDatabase {
    <<core 沿用，只改 docstring>>
    +session() Iterator~Session~
    +dispose() None
  }

  class AccountRowLock {
    <<account repository，改 _trusted 的判斷來源>>
    +__init__(session AsyncSession, *, pause AsyncLockPause | None)
    +acquire(user_id UUID) User | None
    +acquire_with_active_admins(user_id UUID) User | None
  }
  class SyncAccountRowLock {
    <<account repository，改 _trusted 的判斷來源>>
    +__init__(session Session, *, pause SyncLockPause | None)
    +acquire(user_id UUID) User | None
  }

  class SessionRevocation {
    <<Protocol，新增>>
    +revoke_all(account LockedAccount, now datetime) int
    +revoke_others(account LockedAccount, keep_session_id UUID, now datetime) int
  }
  class GoogleSignInSessions {
    <<Protocol，新增>>
    +start(account LockedAccount, source SourceInfo, now datetime) IssuedSession
  }
  class SessionService {
    <<final，結構相容兩個 Protocol，不改>>
    +start(account LockedAccount, source SourceInfo, now datetime) IssuedSession
    +revoke_all(account LockedAccount, now datetime) int
    +revoke_others(account LockedAccount, keep_session_id UUID, now datetime) int
    +erase_source_info(account LockedAccount) int
  }

  class PasswordChangeService {
    <<改建構子型別>>
    +__init__(db AsyncSession, *, sessions SessionRevocation, reauth ReauthLimitService, ...)
  }
  class PasswordLinkService {
    <<改建構子型別>>
    +__init__(db AsyncSession, *, sessions SessionRevocation, ...)
  }
  class EmailChangeVerificationService {
    <<改建構子型別>>
    +__init__(db AsyncSession, *, sessions SessionRevocation, authorizer Authorizer, ...)
  }
  class GoogleLinkService {
    <<改建構子型別>>
    +__init__(db AsyncSession, *, flow GoogleOidcFlow, sessions SessionRevocation, reauth ReauthLimitService, ...)
  }
  class GoogleAccountChangeService {
    <<改建構子型別>>
    +__init__(db AsyncSession, *, flow GoogleOidcFlow, sessions SessionRevocation, ...)
  }
  class UserAdminService {
    <<改建構子型別>>
    +__init__(db AsyncSession, *, sessions SessionRevocation, ...)
  }
  class GoogleLoginService {
    <<改建構子型別>>
    +__init__(db AsyncSession, sessions GoogleSignInSessions, flow GoogleOidcFlow, ...)
  }

  class FailingRevocation {
    <<tests/support，改寫>>
    +__init__(real SessionService, error BaseException, failing Iterable~str~)
    +start(account LockedAccount, source SourceInfo, now datetime) IssuedSession
    +revoke_all(account LockedAccount, now datetime) int
    +revoke_others(account LockedAccount, keep_session_id UUID, now datetime) int
  }

  class account_scope {
    <<tests/support，新增>>
    +ACCOUNT_OWNED_MODELS tuple
    +LOCK_ORDERED_EXTRA_MODELS tuple
    +ACCOUNT_TABLES frozenset~str~
    +account_columns() frozenset~str~
  }
  class account_write_gate_parse {
    <<tests/support，改 import>>
  }
  class account_write_gate_seams {
    <<tests/support，G6 加一項>>
    +check_seams(root Path) list~Violation~
  }
  class write_order {
    <<tests/support，改 import>>
    +assert_locked_first(writes Sequence~Write~, user_id UUID) None
  }

  AccountRowLock ..> db : is_core_session(s, "request")
  SyncAccountRowLock ..> db : is_core_session(s, "worker")
  WorkerDatabase ..> db : create_sync_engine
  GoogleSignInSessions --|> SessionRevocation
  SessionService ..|> GoogleSignInSessions : 結構相容
  FailingRevocation --|> GoogleSignInSessions : 明示繼承
  FailingRevocation --> SessionService : 轉送
  PasswordChangeService --> SessionRevocation
  PasswordLinkService --> SessionRevocation
  EmailChangeVerificationService --> SessionRevocation
  GoogleLinkService --> SessionRevocation
  GoogleAccountChangeService --> SessionRevocation
  UserAdminService --> SessionRevocation
  GoogleLoginService --> GoogleSignInSessions
  account_write_gate_parse ..> account_scope : account_columns
  write_order ..> account_scope : ACCOUNT_TABLES
```

分層說明：

- Router 與依賴工廠不變：仍以 `Annotated[SessionService, Depends(get_session_service)]` 注入真的 `SessionService`，再以 `sessions=` 交給 service；Router 不碰 Repository 的關係不變。
- 依賴方向：`account.repository.account_lock → app.core.db`，符合 B1 與 ADR-003 D3；`app.core` 仍不 import 任何業務模組。
- 不涉及別的模組：這次只動 `app/core/` 與 `app/modules/account/`，沒有跨模組呼叫，不新增 `ignore_imports`；稽核與權限檢查沒有變動。`AuditEvent` 只在測試支援的 `account_scope.py` 被引用（取 `__tablename__`），不經正式程式。
- 目錄：`backend/tests/lint/`（新）放三個由 `backend/tests/unit/` 搬來的檔，檔名不變；`backend/tests/lint/conftest.py`（新）加 `lint` 標記；`backend/tests/support/account_scope.py`（新）。

## 關鍵情境

本單沒有 `docs/specs/` 的新 Scenario；下列三張的標題取自本次要守住的既有 Scenario（主規格 `backend-code-boundaries` 兩條、規格 01-05 驗收標準一條），畫的是 clarification 決議（Q1–Q8）下的路徑。

### Scenario: 列鎖拒絕不是確切資料庫 session 型別的 session

```mermaid
sequenceDiagram
  participant Job as 每日頭像回收工作
  participant WDB as WorkerDatabase（core）
  participant Svc as AvatarReclaimService
  participant Gate as SyncAccountWriteGate
  participant Lock as SyncAccountRowLock
  participant Core as core.db.is_core_session
  participant DB as DB

  Job->>WDB: session()
  WDB-->>Job: Session（core 宣告：型別恰為 Session）
  Job->>Svc: AvatarReclaimService(db)
  Svc->>Gate: SyncAccountWriteGate(db, pause=None)
  Gate->>Lock: SyncAccountRowLock(db, pause=None)
  Lock->>Core: is_core_session(db, "worker")
  alt 型別恰為 Session
    Core-->>Lock: True
    Lock-->>Gate: 建構完成
    Svc->>Gate: enter(user_id, requirement)
    Gate->>Lock: acquire(user_id)
    Lock->>DB: UPDATE users SET updated_at=updated_at WHERE id=:id
    Lock->>DB: SELECT users（populate_existing）
    Lock-->>Gate: User
    Gate-->>Svc: LockedAccount
  else 代理物件或 Session 的子類別
    Core-->>Lock: False
    Lock-->>Gate: RuntimeError("account_lock_untrusted_session")
    Note over Lock,DB: 沒有送出任何語句，沒有簽發 LockedAccount
    Gate-->>Svc: 例外往上丟
    Svc-->>Job: 例外往上丟（WorkerDatabase rollback 並關閉 session）
  end
```

request 端相同：`AccountRowLock` 以 `is_core_session(db, "request")` 判斷 `get_db` 交出的 `AsyncSession`，失敗分支相同。

### Scenario: 改動中途失敗就全部回到原狀

規格 01-05 §驗收標準 01-05-S21，以改密碼為例（失敗由測試替身 `FailingRevocation` 在 `revoke_others` 注入）。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as 認證依賴（core）
  participant Router as account router
  participant Svc as PasswordChangeService
  participant Gate as AccountWriteGate
  participant Rev as sessions（SessionRevocation）
  participant Repo as UserRepository / PasswordTokenRepository / EmailChangeRequestRepository
  participant DB

  Client->>Auth: PUT /api/v1/current-password（cookie）
  alt 未登入或登入狀態失效
    Auth-->>Client: 401
  else 沒有改個人設定的權限
    Auth-->>Client: 403
  end
  Auth->>Router: Principal
  Router->>Svc: change(principal, current_password, new_password, now)
  Note over Svc: 驗現有密碼與雜湊新密碼在交易外（既有，不變）
  Svc->>Gate: enter(user_id, may_sign_in + credentials)
  alt 前提不成立
    Gate-->>Svc: AccountGateRefused
    Svc->>DB: rollback
    Svc-->>Router: 409
    Router-->>Client: 409 envelope
  end
  Gate-->>Svc: LockedAccount
  Svc->>Repo: set_password / invalidate tokens / delete_for_user（account）
  Repo->>DB: UPDATE / DELETE（ensure_held 先行）
  Svc->>Rev: revoke_others(account, keep_session_id, now)
  alt 正式路徑：Rev 是真的 SessionService
    Rev->>DB: UPDATE account_session（ensure_held 先行）
    Svc->>DB: commit
    Svc-->>Router: 完成
    Router-->>Client: 204（無 body，既有的 envelope 例外）
  else 測試替身 FailingRevocation 讓撤銷失敗
    Rev-->>Svc: 丟出注入的錯誤
    Svc->>DB: rollback（密碼、連結、Email 變更、登入狀態都不變）
    Svc-->>Router: 例外往上丟
    Router-->>Client: 500 envelope（不含堆疊與內部識別碼）
  end
```

本次只改 `sessions` 的型別（`SessionService` → `SessionRevocation`）與替身的寫法，這張圖的每一步與現況相同。

### Scenario: 帳號模組的現況通過入口檢查

架構 lint 的執行路徑（clarification Q2 採甲、Q3 採 (b)）。它不經 HTTP，參與者到 lint 步驟回報結果為止。

```mermaid
sequenceDiagram
  participant CI as backend-sqlite 步驟 Check the architecture lint
  participant Pytest as uv run pytest -m lint tests/lint
  participant Test as tests/lint/test_account_write_gate*.py
  participant Check as tests/support/account_write_gate_check / seams
  participant Scope as tests/support/account_scope
  participant Src as backend/app、backend/tests 原始檔

  CI->>Pytest: 執行（pass record 命中時略過）
  Pytest->>Test: 收集，conftest 加上 lint 標記
  Test->>Check: check_account_module(app 根目錄)
  Check->>Scope: account_columns()
  Scope-->>Check: 七個帳號擁有資料 model 的欄名
  Check->>Src: ast.parse 每個檔
  alt 真實程式零違規
    Check-->>Test: []
    Test-->>Pytest: passed
  else 有違規
    Check-->>Test: Violation 清單（訊息以 enter the account write gate first: ... 結尾）
    Test-->>Pytest: failed
  end
  Note over Test,Check: 同一步也跑 R8 樣本：四份反例與每個繞過樣本各自失敗
  Pytest-->>CI: 結束碼（非 0 時 job 失敗）
```

兩個資料庫 job 的 pytest 以 `-m "not redis and not lint"` 不再收集這些測試。

## 常駐文件異動

八題已由 clarification Q1–Q8 決議（皆採建議案），`backend-modules.mdx` 的寫法隨之確定，下表即為依決議要做的異動。本角色這一輪只提交 system-design 與 api-contract；由 planner 在 tasks 列出下表的異動，實作角色依程式校正（依 `openspec/config.yaml` rules.tasks「依實作校正常駐文件由寫那段程式的實作角色在自己的 task 內完成」）。

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                              | 異動（依決議） | 摘要                                                                                                                                                                                                               |
| :---------------------------------------------- | :------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §後端基礎建設 §`core/` 各模組 `db.py` 列        | 修改           | 公開名稱加 `is_core_session`                                                                                                                                                                                       |
| §後端基礎建設 `WorkerDatabase` 段（約 2596 行） | 修改           | 「不經 `sessionmaker`，因為帳號的列鎖只接受 `Session` 本身」改成 core 自己的契約：worker session 型別恰為 `Session`，由 `is_core_session` 判斷                                                                     |
| §account §帳號寫入入口（約 994 行）             | 修改           | 列鎖改以 `is_core_session` 判斷；`FailingRevocation` 改成明示實作 `GoogleSignInSessions`；G6 多一項（`app/` 只有 `SessionService` 能定義 `revoke_all`、`revoke_others`）；架構檢查的位置改為 `backend/tests/lint/` |
| §account §分層與類別                            | 修改           | 七個 service 的建構子 `sessions` 型別、新增兩個 Protocol 與 `SessionService` 的結構相容關係                                                                                                                        |
| 決策紀錄                                        | 新增一列       | 依據與異動；正文不寫 issue 編號                                                                                                                                                                                    |

同時要跟著改的規則與設定（不是 `docs/diagrams/architecture/` 的常駐文件，列出供 tasks 參考；對應決議為 Q1–Q8）：

- `docs/development/rules/backend-agent-rules.mdx`：B2「檢查方式」的 `mypy --strict app` 與「型別檢查的範圍只有 `app`」改為 `app` 與 `tests/support`（Q6）；B6／B7「檢查方式」的 `-m` 字串改為 `"not redis and not lint"`（Q2）；B16「檢查方式」（執行位置、G6 新項、清單位置，Q2–Q5、Q8）、B16 正文補一句列鎖判準來自 core 的 `is_core_session`（Q1）、B16 反例的樣本路徑改為 `backend/tests/lint/fixtures/account_write_gate/`（Q3）
- `docs/development/rules/testing-agent-rules.mdx`：T1 位置表補架構 lint 位置（Q2）、T3「檢查方式」由「待建置」改為已建置（Q2、Q3）、T4、T5「檢查方式」的 `-m` 字串（Q2）、T9 表第 1 列（mypy 範圍，Q6）、第 3 列（加架構 lint 步驟，Q2）、第 4 列（`-m` 字串，Q2）
- `docs/development/rules/agent-hook-contract.mdx` §H3「適用路徑／角色」的 mypy 範圍由「只有 `app/`」改為 `app/` 與 `tests/support/`（Q6）
- `docs/development/architecture.mdx` §部署與維運「本機與 CI」的 `-m "not redis"` 改為 `-m "not redis and not lint"`，並補一句架構 lint 在 `backend-sqlite` 執行（Q2）
- `docs/development/workflow/local-development.mdx` §跑測試：兩條本機重現指令的 `-m` 改為 `"not redis and not lint"`，並補一條架構 lint 的本機指令（Q2）
- `docs/diagrams/architecture/backend-modules.mdx`（上表所列各節）
- `openspec/config.yaml` apply guidance 的 mypy 與資料庫測試指令、`.github/workflows/ci.yml`、`scripts/check.mjs`、`scripts/check-changed.sh`、`backend/pyproject.toml` 的 `markers`（Q2、Q6）

## 資料模型異動

本次無資料模型異動。`docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json` 都不改；待決 4、5 的任何候選都只改測試支援或檢查器讀哪幾個 model，不改表、欄位、索引或 migration。

## 給使用者的介面說明

依 clarification Q1 採 A，`backend/app/core/db.py` 新增 `is_core_session`；`backend/app/core/worker_db.py` 只改 docstring，行為不變。

| 欄位               | 說明                                                                                                                                                                                                                                                                                                 |
| :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外的分類         | `is_core_session` 不丟例外，只回 `bool`；`kind` 不是 `"request"`／`"worker"` 由 mypy 的 `Literal` 擋在型別檢查。拒絕的決定與錯誤由呼叫端自己做：帳號列鎖收到 `False` 時丟 `RuntimeError("account_lock_untrusted_session")`，屬**伺服器故障**（程式錯誤，經錯誤外層變 `500`），不是使用者可修正的拒絕 |
| 同步或 async       | 同步、純函式、不阻塞、不碰 I/O；async 與 sync 呼叫端都直接呼叫                                                                                                                                                                                                                                       |
| 失敗後誰負責       | 沒有可重試的失敗。列鎖拒絕時沒有送出任何語句，session 與交易的清理照舊由擁有它的一方負責：request 端是 `get_db`（rollback 並關閉），worker 端是 `WorkerDatabase.session()`（rollback 並關閉）                                                                                                        |
| 生命週期與執行邊界 | 無狀態，不持有任何物件；可在 API 行程、worker 行程與 fork 後的子行程使用。`WorkerDatabase` 的生命週期不變：engine 以行程為單位、第一次 `session()` 才建立、fork 後重建                                                                                                                               |
| 下一個已知呼叫者   | `account_lock.py` 的 `_trusted`：`AccountRowLock.__init__` 以 `is_core_session(session, "request")`、`SyncAccountRowLock.__init__` 以 `is_core_session(session, "worker")` 判斷，不成立就丟上面的錯誤。之後任何「只信 core 交出的 session」的檢查都呼叫它，不自己寫 `type(...) is ...`               |

## 權限檢查點

不適用：本次不新增、不改變任何端點、角色或欄位遮蔽，授權四段順序與 PRD §權限矩陣都不受影響。測試集答案隔離（Hard Rule 6）不適用：三條發現只涉帳號模組與共用層的程式結構，不碰任務、資料集或標準答案。任務設定驅動（Hard Rule 5）同樣不適用。

## 技術待決問題

| #   | 問題                                                                                                              | 處理                                                                                                                                  |
| :-- | :---------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | 架構 lint 拿出兩個資料庫 job 後，覆蓋率是否下降（T10 不得下降）                                                   | 實作時以 CI 的 `coverage` job 確認；下降就停下回報，不得調基準                                                                        |
| 2   | `pytest-xdist` change 尚未歸檔，它的 delta 與本 change（待決 2、6，已決 Q2 採甲、Q6 採甲）都改 `ci-quality-gates` | 主 session 確認歸檔順序，非維護者決策                                                                                                 |
| 3   | 待決 6 甲要修的 6 個既有型別錯誤分在 3 個 `tests/support` 檔；修法若需改斷言，違反「斷言不放寬」                  | 實作時只改型別標註與窄化，不改斷言；做不到就停下回報                                                                                  |
| 4   | 交易邊界、async 與 sync session 分離                                                                              | 不變：request 端 async session 由 `get_db` 擁有、交易由 service 擁有；worker 端 sync session 由 `WorkerDatabase` 擁有、交易由工作擁有 |

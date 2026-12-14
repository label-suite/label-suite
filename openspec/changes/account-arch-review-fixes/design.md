# Design

## Context

動機見 `proposal.md` §Why；三條發現的現況、候選與比較見 `system-design.md` §待決問題的候選設計，八題都已在 `clarification.md` Q1–Q8 依授權採建議案（A、甲、(b)、甲、甲、甲、甲、丙）。本份只記決策落到實作時的界線、決議 12 與 13 為什麼不變弱、對覆蓋率與 CI 的影響，以及 system-design 沒寫到的同步範圍；類別圖、關鍵情境與 `is_core_session` 的介面說明不重抄，直接指回 system-design 的段落。

限制：

- 本次不改任何端點、錯誤碼、資料表或畫面（`api-contract.md`「本次無 API 變更」、`ui-design.md`「本次無 UI 變更」）。
- 動到共用層 `backend/app/core/`，依 `AGENTS.md` Dispatch 不與其他產品程式單並行。
- `openspec/changes/pytest-xdist/` 尚未歸檔，它的 delta 也改 `ci-quality-gates`（見下方 Migration Plan）。

## Goals / Non-Goals

**Goals:**

- 依賴方向回到「帳號依賴 core」，判斷 session 可不可信的判準只在 core 一處。
- 帳號寫入入口的三個架構檢查測試檔只在 `backend-sqlite` 的獨立 lint 步驟執行一次，帳號寫入範圍只有一份來源。
- 讓撤銷失敗的測試替身受型別檢查約束，介面變了就失敗。
- 決議 12（執行時保證）與決議 13（反射的信任邊界）都不變弱。

**Non-Goals:**

- 不搬其他同類的 unit `ast` 掃描（`test_password_parameters_boundary.py`、`test_layer_boundaries.py` 等），Q3。
- 不改帳號寫入範圍（刪除申請不納入 G2），Q4。
- 不收斂 `test_account_schema.py`、`test_admin_permission_schema.py` 兩份同名 `ACCOUNT_TABLES`（語意是「遷移建了哪些表」），Q5。
- 型別檢查不擴到整個 `backend/tests/`（130 個錯誤），Q6。
- `UserDeletionService`、`PasswordLoginService`、`RegistrationService` 仍收 `SessionService`；`test_google_login_clock.py:61` 的 `cast(SessionService, None)` 不是失敗替身，不在發現三的範圍，不改，Q7。
- 本機 pre-commit 不加架構 lint，`check-changed.sh` 的路由文字不變，Q2。

## Decisions

### D1. core 擁有 session 判準，判斷式仍是確切型別（Q1，system-design §待決 1 候選 A、§給使用者的介面說明）

`app/core/db.py` 新增 `is_core_session(session, kind)`，`"request"` 對 `AsyncSession`、`"worker"` 對 `Session`，都以 `type(...) is ...` 判定。`account_lock.py` 的 `_trusted` 改呼叫它，`RuntimeError("account_lock_untrusted_session")` 仍由 account 丟出。`worker_db.py` 的 docstring 改寫成 core 自己的契約，不再提 account；工廠行為不變（仍直接建 `Session`，不改回 `sessionmaker`）。

- 替代方案：可信標記（`session.info`）不採，`info` 是可改的 dict，代理可以照抄，正是 #1017 D12 否決的接縫；候選 B（封閉的可信型別集合）留給 core 將來單獨做；候選 C（只寫明依賴）沒有解發現一。
- **決議 12 為什麼不變弱**：執行時的判斷式一字不變，代理物件與 `Session`／`AsyncSession` 的子類別照樣被拒。新的風險是 core 日後放寬判準而 account 不察覺；`backend/tests/integration/account/test_account_write_gate_seams.py` 既有的拒絕代理（`_Proxy`）與拒絕子類別（`_AsyncSubclass`、`_SyncSubclass`）測試**保留不改**，判準一放寬它們就失敗。
- **決議 13 為什麼不變**：`is_core_session` 可被 monkeypatch，與現在可以 monkeypatch `account_lock._trusted` 同類，仍屬「只靠審查」的反射，範圍沒有擴大。
- 依賴方向 `account.repository → app.core.db` 符合 B1 與 ADR-003 D3，`import-linter` 不需新增放行。

### D2. 架構 lint 以 pytest 標記加目錄實作，在 `backend-sqlite` 跑一次（Q2，system-design §待決 2 候選甲）

- `backend/tests/lint/conftest.py` 以收集掛鉤對該目錄的每個項目加 `lint` 標記；`backend/pyproject.toml` 的 `markers` 登記 `lint`。
- `backend-sqlite` 在 `Check the import contracts` 之後新增 `Check the architecture lint`：`uv run pytest -m lint -p no:xdist tests/lint`，條件 `steps.record.outputs.cache-hit != 'true'`；不帶 `--cov`，不產生 JUnit。
- 兩個資料庫 job 的 pytest 改為 `-m "not redis and not lint"`，其餘參數不變（仍是 `-n auto`、`--cov=app --cov-branch`、各自的 `--junitxml`）。
- `scripts/check.mjs` 新增 `backend-arch-lint` 一步，位置在 `backend-imports` 之後，指令與 CI 逐字相同；兩個資料庫步驟的 `-m` 同步。
- `ci-backend-inputs.mjs` 的雜湊已涵蓋 `backend/` 與 `ci.yml`，通過紀錄不必改。
- 替代方案：獨立 CLI（乙）多一層輸出與結束碼且樣本測試仍在 pytest；獨立 job（丙）牽動分支保護的必過清單，超出本單。

### D3. 帳號入口三個檔整組搬到 `backend/tests/lint/`（Q3，system-design §待決 3 候選 (b)）

`git mv` 三個檔，檔名不變；檢查器本體 `backend/tests/support/account_write_gate_{check,parse,seal,seams}.py` 留在原處。搬移不改任何斷言、樣本或違規訊息；搬前以 `--collect-only` 記下 105 個測試，搬後 lint 步驟收集到的數目必須相同。

### D4. 一份來源、兩個視圖，放在測試支援（Q4、Q5，system-design §待決 4、5 候選甲）

新檔 `backend/tests/support/account_scope.py`：`ACCOUNT_OWNED_MODELS`（現行七個 model）、`LOCK_ORDERED_EXTRA_MODELS`（`UserDeletionRequest`、`AuditEvent`，各帶一句理由）、`account_columns()`（由前者推導）、`ACCOUNT_TABLES`（由兩者的 `__tablename__` 推導）。`account_write_gate_parse.py` 的 `account_columns` 與 `write_order.py` 的 `ACCOUNT_TABLES` 改為從這裡匯入，刪掉手抄清單。釘住範圍的測試以字面寫出七個 model 與九個表名，確認推導結果與本次之前相同。

### D5. 型別檢查擴到 `tests/support`，修既有錯誤時不改斷言（Q6，system-design §待決 6 候選甲）

- 指令改為 `uv run mypy --strict app tests/support`：`ci.yml`「Check types」、`check.mjs` 的 `backend-typecheck`、`openspec/config.yaml` apply guidance。
- `scripts/check-changed.sh` 的 `PY_APP` 過濾多收 `backend/tests/support/*`，NA 訊息同步；CI `hooks` job 的「The route set is unchanged」固定文字不動。
- 既有 6 個錯誤（`google_oidc.py:83`、`worker_db.py:44,53,64`、`users.py:140,149`）只改型別標註與窄化。**不得改動任何測試斷言**；做不到時停下回報。

### D6. 兩個 Protocol，依「會收到替身」劃線（Q7，system-design §待決 7 候選甲、§分層與類別）

`app/modules/account/service/session.py` 新增並匯出 `SessionRevocation`（`revoke_all`、`revoke_others`）與 `GoogleSignInSessions`（再加 `start`）。六個 service 的建構子 `sessions` 改為 `SessionRevocation`：`EmailChangeVerificationService`、`GoogleAccountChangeService`、`GoogleLinkService`、`PasswordLinkService`、`PasswordChangeService`、`UserAdminService`。`GoogleLoginService` 改為 `GoogleSignInSessions`。`SessionService` 類別定義不動（`@final`、`@sealed_service`），以結構相容滿足兩者。依賴工廠與 router 不變，仍注入真的 `SessionService`。`backend/tests/support/sessions.py` 的 `FailingRevocation` 明示繼承 `GoogleSignInSessions`，三個方法各自寫出，刪掉 `__getattr__` 與 `Any`；五個整合測試檔刪掉 `cast(SessionService, …)`。

### D7. G6 禁止在 `app/` 另寫撤銷方法（Q8，system-design §待決 8 候選丙）

`backend/tests/support/account_write_gate_seams.py` 新增一項：`backend/app/` 裡除了 `SessionService`（以類別名稱加完整路徑 `app/modules/account/service/session.py` 判斷）與繼承 `typing.Protocol` 的類別，任何類別本體不得定義 `revoke_all` 或 `revoke_others`；違規訊息照舊以入口那句結尾。`start` 不列入。R8 樣本至少兩個：另寫 `revoke_all` 的類別被回報、Protocol 類別與 `SessionService` 不被回報（另加同名不同路徑的 `SessionService` 被回報）。

- **決議 12 為什麼不變弱**：建構子改收 Protocol 後，任何結構相容的物件都能過 mypy；這條檢查讓 `app/` 裡唯一能滿足介面的就是真的 `SessionService`，靜態保證回到現況（現況要寫 `cast` 才繞得過）。撤銷本身仍要已鎖帳號，執行時保證不受影響。
- **決議 13 為什麼不變**：以 `SimpleNamespace` 之類動態組出物件屬於動態手法，與現有 G6 放過的寫法同類，仍由審查負責；信任邊界沒有移動。
- 替代方案：只靠審查（甲）靜態保證比現況弱；檢查 `sessions` 引數來源（乙）要解析位置引數，樣本多。

### D8. 覆蓋率的量測範圍不受影響（system-design §技術待決問題 1）

主規格 Requirement「覆蓋率的量測範圍」合併三份後端覆蓋率、分母只含 `backend/app/`，條文不變，不出 delta。lint 測試只以 `ast` 讀檔並 import model 取 metadata；被 import 的模組層程式其他測試也會執行，理論上 `app/` 的行覆蓋不下降。T10「不得下降」以 PR 的 CI `coverage` job 實測確認；下降就停下回報，不得調基準、不得加 `coverage-baseline-lower` 標籤。

### D9. 引用指令的規則文件一併同步（system-design §常駐文件異動 末段）

system-design 列了 B16、T1、T9 第 1、3 列與 `openspec/config.yaml`。實際 grep 另有幾處逐字引用了會改的指令，跟著同步，避免規則文件與 CI 不一致：

- `backend-agent-rules.mdx`：B2 的「型別檢查的範圍只有 `app`」，以及 B6／B7 的 `-m "not redis"`。
- `testing-agent-rules.mdx`：T4、T5 的 `-m "not redis"`，以及 T9 表第 4 列。

`agent-rules.mdx` 只引用 `lint-imports`，不變。

## Risks / Trade-offs

- [lint 測試移出資料庫 job 後覆蓋率下降] → D8：以 CI `coverage` 實測，下降就停下回報，不調基準。
- [兩個資料庫 job 漏測或多排除] → 驗證 task 比對兩個 job 的 JUnit 測試數：與 `main` 相比只少 105 個（搬走的 lint 測試）；PostgreSQL 輪仍 0 skipped。
- [lint 步驟因通過紀錄命中而沒有實際執行] → 本 PR 第一次執行時雜湊是新的，驗證 task 確認 `backend-sqlite` log 有 `Check the architecture lint` 執行且 105 passed。
- [修 `tests/support` 型別錯誤時改到斷言] → D5：只改標註與窄化；做不到就停下回報。
- [core 日後放寬 `is_core_session`，account 不察覺] → D1：拒絕代理與子類別的既有測試保留。
- [建構子改收 Protocol 打開替換協作者的接縫] → D7 的 G6 新項。
- [`scripts/tests/ci-workflow.test.mjs` 以 `-m "not redis"` 的 regex 比對指令] → 改指令的同一個 task 先改這些 regex 與步驟順序斷言（TDD），`pnpm test:scripts` 通過。
- [`pytest-xdist` 的 ADDED Requirement「兩個資料庫 job 平行執行後端測試」字面寫 `-m "not redis"`] → 見 Migration Plan 第 3 點。

## Migration Plan

1. 無資料庫遷移、無 API 或前端變更，部署不需特別步驟；Alembic 不動，SQLite 與 PostgreSQL 都無差異。
2. 回滾：revert 本 PR 的 merge commit 即可恢復；三處指令（`ci.yml`、`check.mjs`、`openspec/config.yaml`）在同一個 PR 內改，revert 時一起回去，不會出現一半同步的狀態。
3. 歸檔順序（clarification「交給後續產出」）：主 session 先以另一張小 PR 歸檔 `openspec/changes/pytest-xdist/`；本 change 歸檔時，以合併後的主規格為基準。屆時 pytest-xdist 加入的 Scenario「兩個資料庫 job 依 CPU 數決定行程數」寫的「仍帶 `-m "not redis"`」與本 change 的指令字面不符，本 change 在歸檔前須補一份該 Requirement 的 MODIFIED delta，把字面改成 `-m "not redis and not lint"`。本份不先寫，因為該 Requirement 還不在主規格，現在寫 MODIFIED 會讓歸檔失敗。

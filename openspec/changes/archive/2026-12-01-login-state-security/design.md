# Design

## Context

動機見 `proposal.md` §Why；行為以 `specs/login-lockout`、`specs/account-retention`、`specs/account-login` 為準。本文件只寫實作的取捨與 `system-design.md`、`api-contract.md`、`ui-design.md` 沒有定下、或需要依 `clarification.md` 修正的部分；那三份已寫的元件、序列圖與 SQL 形狀不重抄，以段落指回。

現況與限制：

- 登入由 `PasswordLoginService.login` 一筆交易完成，router 經 `get_password_login_service` 注入；`app/` 裡唯一用 Redis 的是 Celery broker（`/0`）與 result（`/1`），`/2` 沒有使用者（system-design §新增共用元件前搜過的地方）
- 每日排程（#857，`daily-scheduler`）與 worker 的同步 session（#862，`worker-database` 的 `worker_session(self.app)`）已在 `main`；本 change 只登記與消費，不改核心（system-design §依賴：worker 的同步資料庫連線 R1–R4）
- 沒有資料模型異動與 migration（system-design §資料模型異動）；`createSession` 多一個 `429`，不是 BREAKING（`api-contract.md` 開頭）
- 整合測試不得 monkeypatch 本專案的物件、不得寫 `dependency_overrides`、不得用 mock 物件（`.semgrep/test-boundaries.yml`，testing-agent-rules T4、T6）；只能替換外部邊界
- 測試設定的 `REDIS_URL` 是 `redis://localhost:6379`（`backend/tests/conftest.py` `make_test_settings`）；若 CI 或本機的 Redis 開在 6379，這個位址會連到真的 Redis，計數跨測試累積（D7 因此把測試用的 Redis 開在 6380）
- `backend-postgres` job 有「Fail on skipped tests」一步（`scripts/check-junit-skips.mjs`），任何 skipped 都讓 job 失敗；`backend-sqlite` job 沒有 Redis，也不加
- `pnpm run dev` 與 e2e 不起 Redis（system-design §部署與設定）

## Goals / Non-Goals

**Goals:**

- 鎖定的判斷只有一處、在查帳號之前，回應與帳號存在與否無關
- 計數的「檢查並計入」是原子的，並發不能多試
- 測試不靠 monkeypatch：鎖定的計數服務與清除的引用判定都有明確的注入點
- 四支清除冪等、分批、可在時間上限內停下，隔天接著做

**Non-Goals:**

- 不提供解除鎖定、查看失敗次數或名單的任何操作
- 不持久化計數（Redis 重啟歸零是接受的風險，Q2）
- 不實作標記作業對登入狀態的引用判定（04-02，T6）
- 不改 `daily-scheduler`、`worker-database` 的核心與 `login-session` 的 Requirement 文字
- 不在 e2e 起 Redis，也不在 e2e 驗鎖定

## Decisions

### D1 capability 的切法

選擇：新增 `login-lockout`（鎖定的計次與回應）與 `account-retention`（四支每日清除）；修改 `account-login`（ADDED「被擋住時錯誤橫幅顯示鎖定句」，MODIFIED「登入失敗一律同一句且不設憑證」加上「未被擋住時」的前提與一個被擋住的 Scenario）。`login-session` 不改：01-05-S22 依 Q7 以程式為準，既有 Requirement「多個分頁同時延續不互相踢掉」已寫「兩次都回覆成功」，本單只補測試標籤（clarification §交給後續產出）。

替代方案：把鎖定放進 `account-login`——那份 spec 已有 16 條 Requirement，且鎖定的規則來源是 01-05 不是 01-01；把清除放進 `login-session`——延續憑證、註冊申請、重設申請三種紀錄不屬於登入狀態。

### D2 鎖定在查帳號之前，以原子的「檢查並計入」實作

選擇：照 system-design §為什麼這樣設計（鎖定）與 §Scenario: 登入連續失敗十次被擋：`PasswordLoginService.login` 在正規化 Email 之後呼叫 `LoginLockoutService.admit()`，Lua 腳本一次完成「已達上限就拒、否則 INCR 並設 TTL」；commit 成功後 `succeeded()` 刪鍵。被擋住的那一次不 INCR、不動 TTL，所以不延長 30 分鐘（`specs/login-lockout`「被擋住期間的嘗試不延長三十分鐘」）。

取捨：先計入再驗密碼，所以「成功的那一次」也被算進去再刪掉；commit 失敗（`500`）時那一次照樣算一次，不補償（`api-contract.md` §錯誤 `500` 列）。替代方案「失敗後才加一」在並發時可多試，不採用（`specs/login-lockout`「同時送出多筆不能多試」）。

### D3 計數放 Redis `/2`，鍵是 HMAC，TTL 管一切

選擇：`Settings.lockout_redis_url()` 取 `REDIS_URL` 的 `/2`（clarification Q3）；鍵 `login-lockout:v1:` 加 `HMAC-SHA256(TokenKeys.lockout, fold_email(Email) + "\n" + 來源位址)`，`TokenKeys` 加第四把用途金鑰，用途標籤 `label-suite/login-lockout/v1`（與既有 `label-suite/access-jwt/v1` 等三把同一個寫法；system-design §元件清單 `TokenKeys.lockout`、§計數鍵不放個資）。

正規化：`app/core/email_identity.py` 新增 `fold_email(raw)`，只做去頭尾空白、NFKC、casefold、再 NFKC，不檢查長度；`normalize_email` 改成呼叫 `fold_email` 再檢查 254 字上限，行為不變。鎖定的計數鍵用 `fold_email` 的結果，所以正規化後超過 254 字的 Email 也照樣計數（`specs/login-lockout`「正規化後超過上限的 Email 同樣計次」），且 `user@example.com` 與 `USER@Example.com` 共用同一個鍵；正規化規則仍只有一處（system-design §元件清單 `fold_email`）。未滿 10 次 TTL 30 天、每次計入重設；第 10 次改 1800 秒（clarification Q5，system-design §狀態：一個計數鍵）。

連帶修正：`docs/development/architecture.mdx` §非同步任務「快取 DB 的淘汰策略是 `allkeys-lru`；共用實例不設 `maxmemory`」互相矛盾，改成與 ADR-003 D8 一致：整個實例不淘汰、快取範圍只靠每個 key 的 TTL 管，`/2` 寫明給登入失敗計數（clarification Q3）。

接受的風險（clarification Q2）：Redis 重啟或資料被清時計數歸零，攻擊者最多多試 10 次；寫進 `architecture.mdx` §非同步任務 與 `backend-modules.mdx` §已知限制，不另做持久化。

### D4 計數服務不可用時放行並記 `WARNING`

選擇：照 clarification Q1 與 system-design §計數服務無法使用時放行：store 把連線、逾時與 `RedisError` 轉成沒有文字的 `LoginFailureStoreUnavailable`，service 放行並回 `counted=False`，寫 `loginLockout=unavailable step=<admit|succeeded> excType=<型別>`；連線與讀寫逾時各 0.5 秒。log 不含 Email、位址、鍵與 Redis 位址（backend-agent-rules B9）。

例外放的位置：`LoginFailureStoreUnavailable` 定義在 `app/modules/account/repository/login_failures.py`（與丟出它的 `RedisLoginFailureStore` 同檔），`service/lockout.py` 從那裡 import；`LoginFailureStore` 這個 Protocol 仍放 `service/lockout.py`。原因是 `backend/pyproject.toml` 的 layers 契約 `router > service > repository > (models) > schemas` 只允許上層 import 下層，例外若放在 service，repository 要丟它就得 import service，`lint-imports` 會失敗。這修正 system-design 原本把例外與 Protocol 放同一檔的寫法（system-design §元件清單 已改）。

這個放行是可選整合的降級，依 backend-agent-rules B10「可選整合的降級要維護者確認」，由 clarification Q1 確認；`[@technical-writer]` 把它補進 B10「例外」欄的已確認例子，並在 ADR-004 D7 §後果 補一句「Redis 重啟或資料被清時失敗計數歸零」（接受的風險，clarification Q2；那一節現在寫「重啟也不會讓次數歸零」，指的是後端 worker 重啟）。

### D5 注入點：store 在 `create_app` 建立、放 `app.state.login_failure_store`

選擇：`create_app` 以 `create_login_failure_store(settings)` 建 `RedisLoginFailureStore`（`redis.asyncio` 延遲連線，建立時不開連線，與 `app.state.mail_service` 同一個做法），放進 `app.state.login_failure_store`；lifespan 關閉時對 `create_app` 建立的那一個實例呼叫 `aclose()`（測試換掉 `app.state` 上的值也照樣關閉原實例）。`get_login_lockout_service(request)` 每個請求從 `app.state.login_failure_store` 與 `app.state.token_keys.lockout` 組服務。

這修正 system-design §元件清單 `_lifespan` 一列「啟動時建立」：改在 `create_app` 建立，是為了讓整合測試在第一個請求之前就能把 `app.state.login_failure_store` 換成 `FakeLoginFailureStore`。這是替換外部邊界（Redis，testing-agent-rules T6），與既有 `test_authz_task.py` 設 `app.state.task_membership_reader` 同一個做法；不寫 `dependency_overrides`、不 `monkeypatch.setattr` 本專案的物件，semgrep `test-boundaries` 不需要豁免。

替代方案：lifespan 建立（測試只能在 startup 之後換，與 `TestClient` 的時序綁死）；`dependency_overrides` 換 `get_login_lockout_service`（違反 `label-suite-test-dependency-overrides`）；`create_app` 多收一個參數（改了 app factory 的公開簽章，只為測試）。

### D6 測試的三種計數服務

選擇：

- **既有與新的 HTTP 層測試**：`backend/tests/conftest.py` 的 `app` fixture 與 `backend/tests/integration/conftest.py` 自建 app 的 fixture，一律把 `app.state.login_failure_store` 設成 `tests/support/lockout.py` 的 `FakeLoginFailureStore`（預設可用、依同一套規則模擬兩種 TTL、時間取自注入的假時鐘 `tests/support/clock.py`）。這是必要的：測試設定的 `redis://localhost:6379` 在本機若剛好有 Redis 會連到真的 Redis，計數會跨測試累積而互相鎖住（CI 的兩個後端 job 沒有 Redis，`backend-redis` 的 Redis 開在 6380）。30 分鐘與 30 天的情境以推進假時鐘驗，不睡眠
- **計數服務不可用**：以 `make_test_settings` 為底、把 `redis_url` 換成一個沒有服務的位址（例如 `redis://127.0.0.1:1`）建 app，不換 store，讓真的 `RedisLoginFailureStore` 走連線被拒那條路（`specs/login-lockout`「計數服務無法使用時放行登入、不計數並留下紀錄」）
- **Lua 腳本**：`tests/integration/test_login_failure_store_redis.py` 直接以 `TEST_REDIS_URL` 建 `RedisLoginFailureStore`，每個測試用隨機鍵並在結束時刪除；斷言 TTL 數值（約 2592000、1800、被擋時不變），不等 TTL 過期。登記一個 `redis` pytest marker；**沒設 `TEST_REDIS_URL` 時跳過，有設卻連不上時失敗**；CI 由獨立的 `backend-redis` job 以 `-m redis` 執行（D7），`backend-sqlite` 與 `backend-postgres` 以 `-m "not redis"` 排除

這修正 system-design §技術待決 T4 的「`CI=true` 而沒設 `TEST_REDIS_URL` 時失敗」：`backend-sqlite` job 也在 CI 上跑、沒有 Redis，照原寫法會失敗。改由獨立的 `backend-redis` job 設 `TEST_REDIS_URL`，並以同一支跳過檢查（`check-junit-skips.mjs`，任何 skipped 即失敗）保證這些測試一定執行；連不上時測試失敗、不跳過，維持 clarification §依授權採用的技術決議 的「CI 連不上時失敗不跳過」。原計畫把 Redis 放進 `backend-postgres` 會與主規格 `ci-quality-gates`「後端測試不需要佇列服務」及 `scripts/tests/ci-workflow.test.mjs` 衝突，維護者以 clarification Q12 裁定改為獨立 job。

### D7 CI：獨立的 `backend-redis` job

選擇（clarification Q12）：`.github/workflows/ci.yml` 新增 `backend-redis` job，與 `backend-sqlite`、`backend-postgres` 同一個 `needs: changes` 與 `if` 條件（`code` 輸出）：

- `services` 起 `redis:7-alpine`，埠對應 `6380:6379`、`redis-cli ping` 健康檢查（間隔與重試比照 postgres service）；不起 PostgreSQL，`redis` 標記的測試只用 `TEST_REDIS_URL`
- 一步 `uv run pytest -m redis --cov=app --cov-branch --junitxml=test-results/junit-redis.xml`，`env` 設 `COVERAGE_FILE: .coverage.redis` 與 `TEST_REDIS_URL: redis://localhost:6380/2`
- 一步 `node ../scripts/check-junit-skips.mjs test-results/junit-redis.xml`（不帶 `--summary`，任何 skipped 即失敗）；一步上傳 `.coverage.redis`（`include-hidden-files: true`、`if-no-files-found: error`，比照另兩個 job）
- `backend-sqlite` 與 `backend-postgres` 的 pytest 指令加 `-m "not redis"`，兩者仍不起 Redis（`ci-quality-gates`「後端測試不需要佇列服務」不變、`ci-workflow.test.mjs` 的「the backend test jobs start no Redis and no worker」不變）；`backend-postgres` 的「Fail on skipped tests」因此不會被 redis 測試的跳過觸發
- `coverage` job 的 `needs` 與 `if` 加 `backend-redis`，下載 `coverage-backend-redis` 並 `coverage combine` 三份資料：兩個既有 job 排除 redis 測試後，`RedisLoginFailureStore` 只剩這個 job 會跑到，不合併覆蓋率基準線會被拉低
- 本機的 `scripts/check.mjs` 與 CI 同一組指令（`scripts/tests/check.test.mjs` 的 `assertSameAsCi` 強制）：兩輪指令同步加 `-m "not redis"`，新增 `backend-redis` 步驟（`requiresEnv: "TEST_REDIS_URL"`，沒設時印跳過說明，比照 PostgreSQL 步驟）
- 必要檢查：repo 內沒有必要檢查（required status checks）的清單檔，註冊在 GitHub 的分支保護設定，不在這個 change 的實作範圍；需維護者把 `backend-redis` 加進 `main` 的必要檢查，否則它紅了也不擋合併。`scripts/tests/ci-workflow.test.mjs` 的 `CONDITIONAL_JOBS` 與「coverage 的 `if`」測試是 repo 內唯一列舉這些 job 的地方，同步更新

開在主機 6380 而不是 6379 的理由：測試的預設設定 `make_test_settings` 的 `REDIS_URL` 是 `redis://localhost:6379`，若 Redis 開在 6379，沒有換掉 store 的 app（例如 D6 第二種、或日後漏設 fixture 的測試）會連到真的 Redis，計數跨測試累積；開在 6380 讓預設位址在 `backend-redis` 裡也連不上，只有明確讀 `TEST_REDIS_URL` 的 Lua 腳本測試碰得到 Redis。本機照同一個埠起 Redis（`docker run --rm -p 6380:6379 redis:7-alpine`）。

替代方案：把 Redis 放進 `backend-postgres`，被否決，因為要改掉主規格「兩個後端 job 不起 Redis」，且那條保護的是「寄信與背景工作不靠佇列服務」；獨立 job 讓兩者並存。

### D8 清除以「結束時刻」的三個比較判斷，不加欄位

選擇：照 system-design §清除：以「結束時刻」的三個條件判斷：`revoked_at <= cutoff`、`started_at <= cutoff - 90 天`、`last_seen_at <= cutoff - 7 天` 任一成立，`cutoff = months_before(now, 13)`；只選 `source_info IS NOT NULL` 的列，所以重跑冪等。兩種資料庫都只做「欄位對參數」比較，`DELETE` 一律寫成 `WHERE id IN (SELECT … LIMIT :n)`（system-design §資料模型異動 兩種資料庫的差異表）。

取捨：不為自然到期補寫 `revoked_at`，清除不產生新狀態（`specs/account-retention`「清除不讓已失效的登入狀態復活」）。

### D9 分批、時間預算與 Lite 層等鎖逾時

選擇：`RetentionPolicy` 的 `batch_size = 500`、`time_budget = 240 秒`；每一批一筆交易、由 `AccountRetentionService` commit；每批之間檢查預算，用完就回 `complete=False`（system-design §交易邊界、§Lite 的等鎖上限與清除批次、T5）。Lite 層某一批等寫鎖超過 5 秒時丟 `OperationalError`，`worker_session` rollback 這一批並往上丟，這支工作照 `daily-scheduler` 記 `outcome=failed`；已 commit 的批次保留，隔天接著做。service 不接住、不重試。

測試注入：`AccountRetentionService` 建構子收 `policy`、`references`、`clock`，整合測試直接建構 service（`batch_size=2`、推進的假時鐘），不經 task、不 monkeypatch。「某一批失敗時之前的批次保留」在 service 層驗可觀察的結果：第 1 批已 commit、第 2 批的列與執行前相同、例外原樣往上丟；「這支清除記為失敗」是既有 `daily-scheduler` 的 Requirement（task 丟出例外即記 `outcome=failed`），本單引用、不重驗。

### D10 被引用的判定是可注入的 Protocol，預設沒有引用

選擇：`SessionReferenceChecker.referenced(db, session_ids) -> set[UUID]`，預設 `NoSessionReferences` 回空集合；四支 task 以預設建構 service。S41 以測試替身（實作同一個 Protocol 的測試類別，放 `tests/support/`）傳進建構子驗證（system-design §仍被引用的判定是可注入的 Protocol，clarification §依授權採用的技術決議 第 2 項）。

04 接上時的責任（system-design T6）：04-02（工時區間）與歷程事件的 change 實作這個 Protocol、查自己的表，並在 `app/worker.py` 的組裝或 `tasks.py` 的建構處接線，同時在 `backend-modules.mdx` §預期的跨模組呼叫 記一條。接上之前的安全網：那兩張表對 `account_session` 的 FK 是 `RESTRICT`，漏接時 `DELETE` 被資料庫拒絕、整批 rollback、工作記 `failed`，不會靜默刪掉。

### D11 延續憑證只清已結束登入狀態的

選擇：照 system-design §refresh token 只清已結束登入狀態的：所屬登入狀態有 `revoked_at` 即清；自然到期的過結束時刻 1 天再清（以 `started_at <= now - 90 天 - 1 天` 或 `last_seen_at <= now - 7 天 - 1 天` 表達）；進行中的不動，保留盜用偵測所需的舊 token。

### D12 repository 拆成套件，清除條件只寫一處

選擇：`app/modules/account/repository.py` 改成 `repository/` 套件，`__init__.py` re-export，既有 import 不變；新增 `repository/purge_statements.py`，請求內順手清除（`RegistrationRequestRepository.purge_expired`、`PasswordResetRequestRepository.purge_before`）與 `RetentionRepository` 共用同一組條件（system-design §元件清單 `purge_statements.py`、`repository.py → repository/ 套件`）。這一步先做、不改行為，後面兩組才加新檔。

### D13 四支每日工作的登記與 log

選擇：`app/modules/account/tasks.py` 四支 `@shared_task(bind=True, ignore_result=True, max_retries=0)`，以 `with worker_session(self.app) as db:` 建 service；`app/worker.py` 的 `TASK_MODULES` 加模組、`DAILY_JOBS` 加四列（預設 270／300 秒）。每支結束寫 `accountRetention=<種類> removed=… scrubbed=… batches=… complete=…`，只有數量（system-design T7）。

這一行由 `tasks.py` 的模組內純函式產生（輸入種類與 `RetentionOutcome`、輸出 log 字串），task 只呼叫它再寫出。測試的分工：task 一律以預設的 `NoSessionReferences` 建 service，經 task 執行時 `scrubbed` 只會是 0，所以「清除的執行紀錄不含個資」經 task 的整合測試斷言 `removed=2 scrubbed=0` 的那一行與不含識別碼、Email、位址；`scrubbed=1` 的格式由這個純函式的 unit 測試驗（輸入 `RetentionOutcome(removed=2, scrubbed=1, batches=…, complete=True)`）。不為了測試讓 task 收引用判定。

### D14 前端依錯誤碼對到 `locked`

選擇：`frontend/src/features/auth/notice.ts` 的 `loginNoticeValues` 加 `locked`，`noticeForSignInError` 在 `code === "ACCOUNT_LOGIN_LOCKED"` 時回 `locked`，其餘不變；`auth` 語言檔中英各加 `login.error.locked`（`api-contract.md` §前端對應、`ui-design.md` §狀態與觸發、§i18n 鍵）。元件位置照 `ui-design.md` §元件樹：沿用 `frontend/src/features/auth/form-error-banner.tsx`（底層 `frontend/src/components/ui/alert.tsx`）、`login-view.tsx`、`use-login-controller.ts`、`notice.ts`，不新建元件、不新增共用元件。不自動重試 `429`（mutation 預設不重試）。

### D15 Scenario 標籤放在哪一層

選擇：

- 01-05-S45、S48～S56 標在後端整合測試（`test_login_lockout.py`，經 `POST /api/v1/sessions`）；S52 的 Google 登入走既有的 Google 替身（`tests/support/google_oidc.py`）
- 01-01-S46、S53 的後端那一半（連續十次後第 11 次回 `429 ACCOUNT_LOGIN_LOCKED`；沒註冊與已註冊的 Email 回應逐字相同）也在 `test_login_lockout.py` 標 `[01-01-S46]`、`[01-01-S53]`，因為兩邊都完整驗證了該 Scenario 自己那一層的 Then；依 testing-agent-rules T1、T3 與 `scenario-coverage`，`scenario-ledger.json` 為 `01-01-S46`、`01-01-S53` 各加一筆 `"owner": "integration"`，指定前端 `login-view.test.tsx` 為主責層（橫幅文字是使用者看到的 Then）。`owner` 記錄主責測試的層級，不是測試檔案的位置；前端測試以 Vitest、RTL 與 MSW 驗到網路邊界，依 testing-agent-rules T1 屬整合測試。兩筆 note 都寫「前端 `login-view.test.tsx` 驗橫幅文字，是主責；後端 `test_login_lockout.py` 驗 `429` 回應」
- 01-01-S46、S52、S53 的 Then 是錯誤橫幅的文字，標在前端 `frontend/src/features/auth/login-view.test.tsx`（以 MSW 回 `429 ACCOUNT_LOGIN_LOCKED`）：e2e 沒有 Redis、無法真的鎖住，Vitest 是唯一看得到橫幅的地方（scenario-coverage「測試以 Scenario ID 前綴標出涵蓋的驗收標準」的元件測試例外）；「連續十次」與「與已註冊的一字不差」的後端那一半由 `test_login_lockout.py` 驗（見上一點）
- 01-05-S39～S41、S43、S44 標在 `test_account_retention.py`；S42 只驗資料面，標 `partial` 不標完整驗證標籤
- 01-05-S22 與 S03、S04、S05、S10、S29、S30、S32、S33、S35 在既有測試補標（system-analysis §範圍 的檔名對照），補標時確認 Then 每一句都有斷言，缺的補斷言，不改行為
- 01-05-S31（管理員用大小寫不同的 Email 邀請）、S38（帳號被停用而失效不記成登出）**不在本單**：Given 的觸發事件是管理員邀請與停用帳號，屬規格 06-01，由 #728 交付（system-analysis §範圍「不在本單」同列 S11、S18），現在沒有可呼叫的路徑可驗；兩條各在 `scenario-ledger.json` 加一筆 `{"status": "moved", "issue": 728}`，因此 `check:scenarios` 的 01-05 剩餘沒對到條目不再列 S31、S38。S33、S35 的後端邏輯（`fold_email` 與註冊路徑）本單已驗，不能代替 S31 的邀請路徑
- `scenario-ledger.json`：刪 `01-01-S46` 的 `moved` 那筆；加 `01-05-S42` 的 `{"status": "partial", "issue": 781}`，note 寫明本單驗了時間欄位保留、耗時顯示由 #781 驗（clarification P2、§移出本次的驗收標準）；另為 `01-05-S31`、`01-05-S38` 各加一筆 `{"status": "moved", "issue": 728}`，note 分別寫「規格 06-01：管理員用大小寫不同的 Email 邀請，由 #728 接手」與「規格 06-01：帳號被停用而失效，由 #728 接手」。同一個 ID 若在兩個測試位置都完整驗證，依 scenario-coverage 加一筆 `owner`

### D16 常駐文件由寫程式的角色校正

選擇：依 clarification §交給後續產出，`backend-modules.mdx`、`error-codes.mdx`（規劃階段已先加 `ACCOUNT_LOGIN_LOCKED`，實作後校正並拿掉決策紀錄的「規劃，待實作後校正」）、`data-table-dictionary.mdx`（只改四張表的「保留」與刪 §待決 第 1、4、5 列，ER 不變）由寫那段程式的 `[@backend-developer]` 在自己的 task 內校正；`frontend-routes.mdx` 由 `[@frontend-developer]` 校正；`endpoint-authorization.mdx` 只在 `createSession` 列最後一欄的 `openspec/specs/` 來源加上 `login-lockout`（授權、矩陣格與遮蔽不變），由寫登入接線的 `[@backend-developer]` 校正。這取代 system-design §常駐文件異動 開頭「由 `technical-writer` 修改」的寫法，各節的異動內容仍以那兩張表為準。`docs/development/architecture.mdx`、`docs/development/rules/backend-agent-rules.mdx` 與 ADR-004 不是常駐文件，D3 的修正與 D4 的 B10 降級例子、ADR-004 D7 §後果 的補句由 `[@technical-writer]` 做。

## Risks / Trade-offs

- [共用出口位址（NAT、公司網路）下，攻擊者能以某人的 Email 從同一個出口把他鎖住 30 分鐘] → 規格接受的取捨（01-05 Q21）；本人可改用 Google 登入或換網路，鎖定只擋 30 分鐘
- [Redis 重啟歸零，最多多試 10 次] → 接受（Q2），寫進 `architecture.mdx` 與 `backend-modules.mdx` §已知限制
- [Redis 掛掉時鎖定失效、每次登入多一行 `WARNING`，最多慢約一秒] → 接受（Q1、T9）；`WARNING` 可供監控發現
- [`pnpm run dev` 與 e2e 沒有 Redis，鎖定在那裡永遠放行] → 寫進 `backend-modules.mdx` §已知限制；鎖定以後端整合測試與 CI 的 Redis 驗
- [沒接上引用判定就刪了被引用的登入狀態] → FK `RESTRICT` 讓刪除失敗、整批 rollback、工作記 `failed`（D10）
- [清除連續多天 `complete=false`，超過「最多多留一天」] → 規格以「正常跑完」為前提（Q22）；log 的 `complete=false` 是訊號，處理方式是調批次或錯開時刻（T5）
- [Lite 層 API 與 worker 搶寫鎖] → 一批最多 500 列、寫鎖持有時間遠低於 5 秒；worker 等超過 5 秒則該批失敗、隔天續做（D9）
- [整合測試的 `app.state` 替換被誤用到計數服務以外的物件] → 只替換 `login_failure_store` 這個外部邊界，與既有 `task_membership_reader` 同類；semgrep `test-boundaries` 照常全跑

## Migration Plan

- **資料庫**：無 migration，無 Alembic revision；`database-schema.er.json` 不變
- **部署**：不新增環境變數，不改 Compose；兩層的 `backend` 已依賴健康的 `redis`，`worker` 已有資料庫設定。部署後第一次每日觸發起四支清除開始執行；已累積超過 13 個月的紀錄會在第一次（或接下來幾天，視 `complete`）被處理
- **回滾**：revert 本 PR 即可。Redis `/2` 上的 `login-lockout:v1:*` 鍵最多 30 天自然過期，不影響舊版；清除已刪的列無法還原，這是保留政策本身的結果（規格 01-05 Q17），回滾不需要也不應補回
- **暫停清除而不回滾**：從 `DAILY_JOBS` 拿掉對應的列並重新部署 worker 與 scheduler

## Open Questions

無。所有待決已在 clarification 裁定或依授權採用；D5、D6 對 system-design 的兩處修正是實作層的注入點與測試條件，不改 specs 與範圍。

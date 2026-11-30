# Proposal

## Why

規格 01-05（登入狀態）與 01-01（登入）有四件事還沒落地：登入失敗連續 10 次要擋 30 分鐘（#719 的 sa-3 移交，沒有任何程式與驗收）、登入狀態紀錄「最短一年、最長 13 個月」的到期清理（沒有清除工作，紀錄會永遠留著，違反最長 13 個月）、延續憑證與兩種申請紀錄沒有全域清除（資料表字典 §待決 第 1、4、5 列標「追蹤於 #726」），以及 01-05 有 9 條行為早已實作、測試卻沒帶 Scenario ID，`check:scenarios` 一直判為未覆蓋。每日排程（#857）與 worker 的同步資料庫連線（#862）已合併，清除工作現在可以直接掛上去，所以這張單現在做。

## What Changes

- **新增登入失敗鎖定**：同一個正規化 Email 加同一個來源位址連續失敗 10 次，第 11 次起 30 分鐘內擋住，正確密碼也擋；成功登入一次歸零；30 分鐘過後從 0 重算；未滿 10 次的計數 30 天沒再失敗歸零；帳號不存在、沒有本地密碼、已停用的失敗一律計數；Google 登入、延續、`422` 不受影響不計數。計數放在既有 Redis 的 `/2`；Redis 連不上時放行登入、不計數、記 `WARNING`（不含 Email 與位址）。
- **`POST /api/v1/sessions` 多一種錯誤**：`429 ACCOUNT_LOGIN_LOCKED`，訊息鍵 `account.login_locked`，不送 `Retry-After`，五種帳號情況的回應逐字一致；`201`、`401`、request 形狀、operationId 都不變，**不是 BREAKING**。前端 `noticeForSignInError` 在同一個 PR 把這個碼對到登入頁既有錯誤橫幅的新文案（中文「登入嘗試次數過多，請 30 分鐘後再試」、英文 `Too many sign-in attempts. Try again in 30 minutes.`，維護者 2026-11-30 經 Ready gate 核可）；版面、元件、路由不變。
- **新增登入狀態紀錄的每日清除**：結束未滿一年不動；結束滿 13 個月且沒被標記作業引用的整筆清除（連同延續憑證）；仍被引用的只清登入來源資訊，開始時間、登出時間、所屬帳號、是否已失效保留；清除不讓已失效的登入狀態復活、不改登出時間；冪等、分批、單次觸發跑完時最多多留一天（以清除正常跑完為前提）。自然到期而沒人再回來的登入狀態，結束時刻取兩條期限中較早到的那一刻。
- **新增三種暫存紀錄的每日清除**：延續憑證（所屬登入狀態已撤銷即刪，自然到期者過結束時刻 1 天再刪）、過期的註冊申請、超過一小時的重設申請，共四支每日工作登記在 `DAILY_JOBS`，不改排程核心。
- **補標 9 條已實作未標的 Scenario**：01-05-S03、S04、S05、S10、S29、S30、S32、S33、S35 在既有測試補 ID 標籤並確認 Then 全部驗到；另為 01-05-S22 補標（維護者裁定以程式為準：兩個分頁同時延續都取得新的、第三個才被拒）。只改測試，不改行為。
- **不做**：裝置清單與遠端登出某一台（01-05 Q5，S03 只驗沒有這個操作）；改密碼、換 Email、連結 Google 三種撤銷事件（#727）；停用、管理員改 Email、管理員邀請（#728）；標記作業對登入狀態的引用（04-02，#777～#781，`SessionReferenceChecker` 本單只提供預設實作與介面，S42 在 ledger 記 `partial`）；Redis 計數持久化；全域速率限制；任何 `docs/specs/` 與 `design/prototype/` 的修改（01-05、01-01 的改寫已由維護者指定的 `spec-writing` 完成）。
- **無資料模型異動**：沒有新表、欄位、索引、約束，沒有 Alembic migration；字典只改「保留」文字與 §待決。

## Capabilities

### New Capabilities

- `login-lockout`: 登入失敗鎖定：計數鍵、10 次與 30 分鐘、正確密碼也擋、成功歸零、30 天歸零、哪些失敗計數、Google 與延續不受影響、`429 ACCOUNT_LOGIN_LOCKED` 的回應一致性與不送 `Retry-After`、Redis 不可用時放行並記 log
- `account-retention`: 帳號模組的每日清除：登入狀態紀錄的 13 個月保留與到期清理（整筆清除、只清個資、不復活、冪等、分批）與延續憑證、註冊申請、重設申請三種暫存紀錄的清除；工作掛在 `daily-scheduler` 上，沒有 HTTP 介面

### Modified Capabilities

- `account-login`: 登入頁在被鎖定時於既有錯誤橫幅顯示新的一句（中英各一，不論 Email 有沒有註冊都相同）、`createSession` 多宣告 `429`；`noticeForSignInError` 依 `code` 而非狀態或訊息字串對應
- `ci-quality-gates`: 新增一條 Requirement「Redis 整合測試在獨立的 backend-redis job 執行」（ADDED，原有「後端測試不需要佇列服務」不改）

`login-session` 不列為修改：多分頁延續（01-05-S22）以現行程式為準，既有 Requirement「多個分頁同時延續不互相踢掉」已寫「兩次都回覆成功」，與改寫後的 01-05 一致；9 條補標的行為都已在既有 Requirement 內，本單只補測試標籤，不改任何 Requirement 的文字。`daily-scheduler`、`trusted-proxy-client-ip` 只被使用，不改。

## Impact

- **後端**（`backend/app/modules/account/`）：`PasswordLoginService.login` 在正規化 Email 之後、查帳號之前接 `LoginLockoutService`；新增 `LoginFailureStore`（Redis 實作）、`AccountRetentionService`、`RetentionRepository`、`tasks.py` 四支每日工作與 `DAILY_JOBS` 登記；repository 拆成套件；`core/` 加 `lockout_redis_url()` 與第四把用途金鑰 `TokenKeys.lockout`；`create_app` 建立 `LoginFailureStore`，lifespan 關閉該實例；`errors.py` 加 `LoginLockedError`（`429`）；i18n 加 `account.login_locked` 兩語系。
- **API**：`createSession` 多回 `429`（`ErrorResponse`）；重新匯出 `backend/openapi.json`、文件站副本與 Orval 產物，與契約同一個 commit。
- **前端**：`frontend/src/features/auth/notice.ts`、登入頁 `LoginNotice` 由五種變六種（`locked`）、`login.error.locked` 兩語系；不改 `frontend-routes.mdx` 的路由與守門。
- **CI 與測試**：`.github/workflows/ci.yml` 新增獨立的 `backend-redis` job（`redis:7-alpine`、主機埠 6380、`TEST_REDIS_URL`，只跑 `redis` 標記的測試、任何 skipped 即失敗），`backend-sqlite`、`backend-postgres` 不起 Redis 並排除 `redis` 測試，`coverage` job 合併三份覆蓋率；`scripts/check.mjs` 與 `scripts/tests/` 的兩個測試檔同步；`tests/support/lockout.py` 的 `FakeLoginFailureStore`；`scenario-ledger.json` 登記 S42 `partial` 並移交 #781。
- **文件**：`backend-developer` 依實作校正 `backend-modules.mdx`、`error-codes.mdx` 與 `data-table-dictionary.mdx`，`frontend-developer` 依實作校正 `frontend-routes.mdx`；`endpoint-authorization.mdx` 不改。`technical-writer` 負責 `docs/development/architecture.mdx` §非同步任務（修正「Redis 分區與 Celery 參數」的 `allkeys-lru` 與「共用實例不設 `maxmemory`」矛盾，改成與 ADR-003 D8 一致：快取範圍只靠每個 key 的 TTL 管）、`backend-agent-rules.mdx` B10 與 ADR-004 D7。
- **相依**：blocked-by #725、#857（每日排程）、#862（worker 資料庫連線）皆已關閉。被本單依賴的後續：#727、#728（撤銷事件需寫下失效時間，保留期限才能起算）、04-02（需接上引用判定）。
- **部署**：不新增環境變數與編排檔異動；`pnpm run dev` 與 e2e 不起 Redis，鎖定永遠走放行並記 `WARNING`，列為已知限制。

## 引用的需求來源

- 規格 01-05 `docs/specs/01-account/05-login-state.mdx`：§登入狀態紀錄的保留與到期清理 第 1–6 條；§多個分頁同時延續登入狀態 第 1 條；§登入與申請的嘗試次數 第 3、5 條與「登入」列；§卡控機制、§邊界情況；驗收標準 01-05-S03、S04、S05、S10、S22、S29、S30、S32、S33、S35、S39～S45、S48～S56；§已確認決議 Q3、Q5、Q13、Q17、Q20～Q23
- 規格 01-01 `docs/specs/01-account/01-login.mdx`：§用 Email 與密碼登入 第 12、15 條；驗收標準 01-01-S46、S52、S53；§已確認決議 Q1、Q13、Q17
- 規格 04-02 §耗時 第 8、10 條、04-01 §已確認決議 Q18：到期後耗時需要的欄位仍在
- PRD `docs/specs/00-prd.mdx`：§權限矩陣「01 帳號」列、§跨模組流程
- ADR-004 D7（鎖定計數放 Redis）、ADR-008 D7 與 D11（保留與每日工作）、ADR-003 D8（Redis 分區）；`backend-agent-rules.mdx` B9；`api-agent-rules.mdx` A5、A7
- 既有 capability：`account-login`、`login-session`、`daily-scheduler`、`trusted-proxy-client-ip`、`ci-quality-gates`
- testing-agent-rules T6；`clarification.md` Q12
- 上游產出：`system-analysis.md`（待決 #1～#10 與 C1～C4）、`system-design.md`（T2、T4～T7、T9）、`ui-design.md`、`api-contract.md`

## 待決問題

無。所有原待決問題都已在 `clarification.md` 裁定或依授權採用；其中 S42 記 `partial` 並移交 #781。

# Design

## Context

動機與範圍見 `proposal.md` §Why、§What Changes；行為以 `specs/` 為準。本文只寫把上游四份產出接成可實作計畫時需要的決策、取捨、風險與遷移，`system-design.md` 與 `api-contract.md` 寫過的不重寫，只指回段落。

現況與限制：

- `account` 模組已有 Google 登入（`GoogleLoginService`、`app/oidc/google.py`）、登入狀態的撤銷全部（`SessionService.revoke_all`）、一次性連結作廢（`PasswordTokenRepository.invalidate_open_for_user`）與授權四步的 `require_permission`（`account.profile.view`／`account.profile.edit` 已在白名單且啟用）；沒有「保留一段、撤銷其餘」，也沒有通知事件清單（`system-design.md` §元件清單、§為什麼放 core）。
- `account/router.py` 加上七個 handler 會超過 B11 的 400 行（`system-design.md` §元件清單 Router 列）。
- 前端已有 `PROFILE_HREF`、工作頁籤的 `profile` 頁面種類與 `/dev/tabs/pages/profile` 夾具；`/account/google/callback` 包在 `PublicOnlyRoute` 裡（`ui-design.md` §頁面與路由、§常駐文件異動）。
- 後端整合測試受 `.semgrep/test-boundaries.yml` 約束：不 monkeypatch 本專案物件、不寫 `dependency_overrides`、不用 mock、不自建 app factory；Google 以 `tests/support/google_oidc.py` 的 `FakeGoogle` 在網路邊界替換。
- 本機 `localhost:6379` 有一個正式用途的 Redis；`tests/conftest.py` 與 `tests/integration/conftest.py` 的 app 一律設 `app.state.login_failure_store = FakeLoginFailureStore()`，`redis` 標記的測試只讀 `TEST_REDIS_URL`（6380 埠）。本 change 另加 `app.state.reauth_attempt_store`（現有密碼的嘗試次數，與登入失敗鎖定共用同一個 store 實例），測試 app 要一起換成假 store（`system-design.md` §元件清單 `create_app` 列、§測試）。
- 規劃審閱後維護者另加三項裁定（規格 01-04 Q37–Q40，驗收列 `01-04-S92`～`S104`）：有本地密碼時連結 Google 前先驗現有密碼、現有密碼以登入狀態為範圍合計輸錯 10 次暫停 30 分鐘、同時寫入衝突沿用「平台暫時沒有回應」那一句；設計在 `system-design.md` D10–D12，契約在 `api-contract.md` §共用約定、§updateCurrentPassword、§createGoogleLinkAuthorization、§createGoogleLink。
- 常駐文件 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`data-table-dictionary.mdx`、`database-schema.er.json` 已在規劃階段改好（`system-design.md`、`api-contract.md` §常駐文件異動）；`frontend-routes.mdx` 還沒改（`ui-design.md` §常駐文件異動 明寫不編輯它）。

## Goals / Non-Goals

**Goals:**

- 七個新端點與 `createGoogleSession` 的兩處行為改變照 `api-contract.md` 落地，`openapi.json` 與前端生成型別在同一個 commit 同步（api-agent-rules A5）
- 改密碼保留這一台、連結 Google 撤銷全部、兩者各自全有全無，可在 SQLite 與 PostgreSQL 兩輪測試中驗證
- 一個 Alembic revision 在兩種資料庫都能 up → down → up，SQLite 的 down 不重建 `users`
- 前端個人設定頁、回程頁分流、共用開關元件、#725 的偶發測試修正
- #867 的 65 列（拆單時 52 列，加上規劃審閱後新增的 `01-04-S92`～`S104`）與五條移交 Scenario 都有標上 `[NN-NN-Snn]` 的測試；`scenario-ledger.json` 的對應條目同步

**Non-Goals:**

- 不新增環境變數、背景工作、每日工作或套件（`system-design.md` §部署與設定）
- 不改 `docs/specs/`、`design/prototype/`、`00-prd.mdx`
- 不改既有 capability `workspace-tabs`、`appearance-mode`、`frontend-i18n`、`password-reset` 的契約；它們的行為由本頁沿用
- 不做匿名化對 `google_email` 的清除（`system-design.md` T4）、不做換 Email 與頭像（#868、#866）

## Decisions

### 沿用 system-design 與 api-contract 的決策

下列決策照原文實作，本文不重寫理由：

| 決策                                                                                                                                                                                        | 出處                                                                                                                                                        | 落到哪個 task 群組 |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------- |
| 改密碼不加 `credential_version`，只撤銷其他段（D1）；連結 Google 加一並撤銷全部（D2）                                                                                                       | `system-design.md` §為什麼這樣設計 D1、D2；T7                                                                                                               | 5、7               |
| 流程 cookie 帶 `intent` 與綁定，`state` 的 `link.` 前綴（D3、T1）                                                                                                                           | `system-design.md` D3、T1；`api-contract.md` §createGoogleLinkAuthorization `state` 的形狀                                                                  | 7                  |
| 外部呼叫在交易外（D4）                                                                                                                                                                      | `system-design.md` D4；§交易邊界                                                                                                                            | 7                  |
| 兩個 `204` 例外與 cookie 處理（D5、D6）                                                                                                                                                     | `system-design.md` D5、D6；`api-contract.md` §updateCurrentPassword、§createGoogleLink Response                                                             | 5、7               |
| 通知偏好整份覆寫、PostgreSQL 撞主鍵重做一次（D7）                                                                                                                                           | `system-design.md` D7；§交易邊界 存通知偏好                                                                                                                 | 6                  |
| Email 遮蔽在後端（D8、T3）                                                                                                                                                                  | `system-design.md` D8；`api-contract.md` §getCurrentProfile Email 遮蔽規則                                                                                  | 3                  |
| 開始連結用 `POST` 加 CSRF（D9）                                                                                                                                                             | `system-design.md` D9                                                                                                                                       | 7                  |
| 通知事件放 `app/core/notification_events.py`、六個鍵（T6）                                                                                                                                  | `system-design.md` §為什麼放 core、T6；`api-contract.md` §通知事件鍵                                                                                        | 6                  |
| `_IRREGULAR_SINGULARS` 加 `preferences`                                                                                                                                                     | `api-contract.md` §端點總覽 operationId 第 2 點                                                                                                             | 6                  |
| 錯誤碼：`ACCOUNT_CURRENT_PASSWORD_INVALID`、`ACCOUNT_GOOGLE_LINK_FAILED`、`ACCOUNT_REAUTH_LIMITED`（`429`）、`ACCOUNT_UPDATE_CONFLICT`（`409`）四個新碼；完成連結除同時寫入衝突外一律 `400` | `api-contract.md` §共用約定、§updateCurrentPassword、§createGoogleLinkAuthorization、§createGoogleLink 錯誤；clarification P1（以 api-contract 為準）       | 4、5、7            |
| 現有密碼的嘗試次數以登入狀態計、10 次後暫停 30 分鐘、與登入失敗鎖定共用 store 但分開鍵前綴與金鑰、store 連不上時放行並寫 `WARNING`（D10）                                                   | `system-design.md` D10、§元件清單 `ReauthLimitService`、§關鍵情境「現有密碼輸錯 10 次後兩處都暫停 30 分鐘」；`api-contract.md` §共用約定 現有密碼的嘗試次數 | 4、5、7            |
| 開始連結的判斷順序：沒設定 Google → 已連結 → 有本地密碼才驗現有密碼 → 建立流程（D11）                                                                                                       | `system-design.md` D11；`api-contract.md` §createGoogleLinkAuthorization 判斷順序                                                                           | 7                  |
| 同時寫入衝突：改密碼與完成連結的條件式 `UPDATE` 受影響列數 0 回 `409 ACCOUNT_UPDATE_CONFLICT`，前端顯示 `profile.error.unavailable`（D12）                                                  | `system-design.md` D12、§交易邊界；`api-contract.md` §共用約定 同時寫入衝突                                                                                 | 5、7、11、12       |
| 頁面、元件位置、資料來源、狀態與語言檔鍵                                                                                                                                                    | `ui-design.md` §元件樹、§資料來源、§畫面狀態、§語言檔鍵                                                                                                     | 8–13               |

### P-D1 先拆套件、行為不變，再加功能

`account/router.py` 與 `account/schemas.py` 先各拆成套件（`router/auth.py`、`router/__init__.py`；`schemas/auth.py`、`schemas/__init__.py`），既有十二個 handler 與 schema 搬過去不改行為，`router/__init__.py` 合成單一 `router` 給 `app.main`，`schemas/__init__.py` re-export 既有公開名稱。這一步獨立成第 2 群組（緊接在第 1 群組的 migration 之後；兩者互不依賴，migration 先行是為了讓 model 屬性先到位），先跑 `uv run lint-imports` 與全部既有測試、契約漂移為 0。

- 理由：`system-design.md` T5 要求先驗 import 契約；若 `Only the assembly point imports routers`（protected）擋下套件內部 import，必須在加任何功能之前停下回報，不以放寬契約或行數上限繞過。
- 替代：一邊加功能一邊拆——一旦契約擋下，已寫的功能程式要跟著搬，回報點也變模糊。

### P-D2 `DisplayName` 共用型別在第 2 群組抽出

註冊的 `name` 驗證抽成 `schemas` 套件內的 `DisplayName`（`system-design.md` §元件清單 Schema 列），在套件化同一群組（第 2 群組）完成並以既有註冊測試證明行為不變；第 3 群組的 `ProfileUpdateRequest.name` 直接用它。

- 替代：在 `ProfileUpdateRequest` 再寫一份 1–100 字的驗證——違反 01-04 Q3「三處同一個規則」的單一來源。

### P-D3 migration 由 `[@dba]` 先行，model 屬性隨 migration 一起加

`User.google_email` 與 `AccountNotificationPreference` model 跟 Alembic revision 在同一個 `[@dba]` task 落地（`system-design.md` §資料模型異動），之後的 service 才能 import。down 的 SQLite 做法採原生 `DROP COLUMN`（clarification §決議「SQLite 的 down 用原生 `DROP COLUMN`（T2）」）：down 寫 `op.drop_column("users", "google_email")` 且在 batch 之外，SQLite 會送出原生 `ALTER TABLE DROP COLUMN`；up 的 `add_column` 不用 `batch_alter_table`。revision docstring 寫明這是 B5 例外 (1) 的 DDL 與理由。

- 替代：`batch_alter_table(..., recreate="never")`——效果相同，但 clarification 已採原生 `DROP COLUMN`，不另選。

### P-D4 測試的注入點

所有整合測試沿用 `tests/conftest.py`、`tests/integration/conftest.py` 已有的 fixture：預設 `app`（沒有寄信服務、沒有設定 Google）、`google_client`（有設定 Google）、`registration_app`（有寄信服務），三者都已設 `app.state.login_failure_store = FakeLoginFailureStore()`。需要新組合時照 `google_client` 的寫法，以 `make_test_settings(tmp_path).model_copy(update=...)` 傳給 `create_app`，並同樣設 `FakeLoginFailureStore`，不新寫 app factory。

| 要驗的情況                                                        | 注入點                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 依據                                                                                           |
| :---------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------- |
| Google 回應（成功、驗證不過、`email_verified=false`、別的 `sub`） | `FakeGoogle`（`tests/support/google_oidc.py`），只換 `httpx.AsyncClient.send` 的 Google 端點                                                                                                                                                                                                                                                                                                                                                                                                                                     | `system-design.md` §測試                                                                       |
| 改密碼中途失敗（01-05-S21）                                       | 直接建構 `PasswordChangeService`，從建構子注入 `revoke_others` 會丟例外的 `SessionService` 子類別                                                                                                                                                                                                                                                                                                                                                                                                                                | `system-design.md` §關鍵情境「改動中途失敗就全部回到原狀」                                     |
| 流程 cookie 到期                                                  | `GoogleOidcFlow` 建構子的 `clock`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `system-design.md` §Class Diagram                                                              |
| 角色權限被關掉                                                    | `tests/integration/conftest.py` 的 `matrix_db` fixture：把 `user` 角色 `account.profile.view`／`account.profile.edit` 那一格改成關閉，fixture 前後還原初始矩陣                                                                                                                                                                                                                                                                                                                                                                   | `tests/integration/test_authz_platform.py`「a cell turned off refuses the next request」的寫法 |
| 連錯不鎖定                                                        | 既有 `FakeLoginFailureStore`；現有密碼連錯 11 次（第 11 次是現有密碼的 `429`）後，同一個來源以正確密碼登入回 `201` 不是 `429 ACCOUNT_LOGIN_LOCKED`                                                                                                                                                                                                                                                                                                                                                                               | 01-04 Q15、Q38；`specs/login-lockout`                                                          |
| 現有密碼的嘗試次數（10 次、30 分鐘、各登入狀態分開）              | fixture 建一個 `FakeLoginFailureStore()`，同時設給 `app.state.login_failure_store` 與 `app.state.reauth_attempt_store`（與正式環境同一個實例的形狀）；30 分鐘以 `tests.support.clock.set_fake_now` 移動；store 連不上以假 store 的 `available = False`                                                                                                                                                                                                                                                                           | `system-design.md` D10、§測試                                                                  |
| 同時寫入衝突（`409`）                                             | 直接建構 `PasswordChangeService`／`GoogleLinkService`，從建構子注入 `UserRepository` 子類別：讀取帳號之後、條件式 `UPDATE` 之前，以另一條資料庫連線改寫該帳號的 `credential_version` 或 `hashed_password`。HTTP 層沒有不替換 `app` 物件就能在讀與寫之間插入另一筆寫入的方式，所以 service 的 `409` 以錯誤類別的單元測試驗；完成連結的 router 以同一個分支捕捉 `GoogleLinkFailedError` 與 `AccountUpdateConflictError` 並清除流程 cookie，另以 router-level 測試注入 `AccountUpdateConflictError`，斷言 `409` 也會清除流程 cookie | `system-design.md` D12、§測試 `test_password_change_atomicity.py`、`test_google_link.py`       |

本機 `localhost:6379` 的正式 Redis 不會被碰到：所有測試 app 的兩個 store 屬性都是假 store，`tests/unit/test_test_apps_use_the_fake_lockout_store.py` 擴充到 `reauth_attempt_store`；唯一新增的 Redis 測試是擴充既有 `tests/integration/test_login_failure_store_redis.py` 的 `reauth-limit:v1:` Lua 測試，帶 `redis` 標記、只讀 `TEST_REDIS_URL`（6380 埠），沒設時跳過。

### P-D5 回程頁移出 `PublicOnlyRoute`，登入用途仍把已登入者送去儀表板

`/account/google/callback` 移出 `PublicOnlyRoute`，`GoogleCallbackPage` 自己依 `state` 前綴分流（`ui-design.md` §畫面狀態 Google 回程）。`ui-design.md` 對登入用途寫「已登入者的處理與現在一致」；現在的行為是 `PublicOnlyRoute` 把已登入者送去 `/dashboard/dashboard`、不送出完成登入的請求，所以頁面在登入用途時沿用同一份守門查詢結果，已登入就 `replace` 到儀表板（`specs/auth-guard`「Google 回程頁不經過守門」）。

- 替代：登入用途時已登入者也照樣送 `createGoogleSession`——會在已登入的瀏覽器上換掉登入狀態，與既有守門語意不同，不採。

### P-D6 個人設定頁的瀏覽器標題取自 `profile.title`

瀏覽器標題沿用 `common.documentTitle` 的「Label Suite — <頁名>」，頁名用 `profile.title`（「個人設定」／`Profile Settings`），與 prototype 的 `<title>` 與 `pageTitle` 一致（clarification P2；`specs/frontend-routing`）。工作頁籤的頁名仍是 `appShell` 的 `workspaceTabs.pageName.profile`（「個人設定」／`Profile`），兩者不合併。

- 替代：另開 `profile.pageName` 鍵——值與 `profile.title` 相同，只多一份要同步的字串。

### P-D7 `/dev/tabs/pages/profile` 夾具保留

正式頁上線後，開發用的頁籤夾具 `/dev/tabs/pages/profile` 保留不動，`frontend-routes.mdx` 該列註明與 `/account/profile` 並存（`ui-design.md` §常駐文件異動 把這件事交給實作決定）。

- 理由：夾具是 `workspace-tabs` 既有 Scenario 與測試的對象，移除要改那個 capability，超出本 change；兩者路徑不同、正式建置會剪掉 `/dev/`，不衝突。

### P-D8 共用開關元件

`frontend/src/components/ui/switch.tsx` 新建（shadcn/ui Switch，`ui-design.md` §元件樹 ToggleSwitch、待決 4），補 `:focus-visible` 外框（`--color-primary`），`/dev/gallery` 加各狀態與完整性測試；通知表的十二個開關用它。其餘元件位置一律照 `ui-design.md` §元件樹，本文不另選。

### P-D9 Scenario 標籤與驗收帳本

測試名稱開頭標 `[01-04-Snn]`、`[01-05-Snn]`、`[02-01-S83]`（`scripts/check-scenario-coverage.mjs` 的格式）。`scenario-ledger.json` 的 `01-05-S13`、`S14`、`S19`、`S21` 四筆 `moved` 在對應測試標好後刪除；`01-05-S15` 那一筆的 `issue` 由已關閉的 727 改為 868、note 同步，否則 `check:scenarios` 會報 EXPIRED。

### P-D10 現有密碼的嘗試次數獨立成第 4 群組，排在改密碼之前

`ReauthLimitService`、`TokenKeys.reauth_limit`、`app.state.reauth_attempt_store`、兩個錯誤類別（`CurrentPasswordInvalidError`、`ReauthLimitedError`）、測試 fixture 的假 store 與守門測試、`redis` 標記的 Lua 測試放在同一個群組（第 4 群組），先於改密碼（第 5 群組）與連結 Google（第 7 群組）；兩個 service 都經它驗現有密碼（`system-design.md` §元件清單、D10）。`CurrentPasswordInvalidError` 因此在第 4 群組定義，`AccountUpdateConflictError` 在第 5 群組定義、第 7 群組沿用。改密碼與開始連結合計的那條整合測試（`01-04-S97`）要兩支端點都在，放在第 7 群組；只涉及改密碼的 `S99`～`S102` 放在第 5 群組。

- 理由：兩個 service 共用同一個驗證入口，先落地才不會在改密碼群組裡寫一份、連結群組再搬；fixture 先換好，第 5 群組起任何測試都不會碰到真的 Redis。
- 替代：放進改密碼群組——第 5 群組會同時改 `core.tokens`、`app.main` 與測試基礎建設，回報點變模糊。

### P-D11 連結 Google 前的現有密碼確認放在 Google 區塊內

確認步驟（現有密碼欄、說明、「確認並前往 Google」「取消」）是 `features/account-profile/google-link-section.tsx` 的一部分，子元件的拆法與位置照 `ui-design.md` §元件樹 GoogleLinkSection，本文不另選；密碼欄沿用 `features/auth/password-input.tsx`。錯誤對應照 `api-contract.md` §createGoogleLinkAuthorization 錯誤：`ACCOUNT_CURRENT_PASSWORD_INVALID` → `profile.password.wrongCurrent`、`ACCOUNT_REAUTH_LIMITED` → `profile.reauth.limited`，都在確認欄下；`ACCOUNT_UPDATE_CONFLICT` 與 `5xx` → `profile.error.unavailable`。回程頁收到完成連結的 `409`、`5xx` 時回個人設定並帶一次性的 unavailable 標記（`api-contract.md` §回程頁的分流），與失敗標記分開。

## Risks / Trade-offs

- **[T2] SQLite 的 down 重建 `users` 會被外鍵擋下或連帶刪資料** → down 用原生 `ALTER TABLE users DROP COLUMN google_email`（SQLite 3.35 起；該欄沒有索引與限制）；`test_migrations.py` 在已有 `account_session` 與 `account_password_token` 列的資料庫做 up → down → up，斷言那些列還在。CI 的 SQLite 版本低於 3.35 時測試會失敗，屆時停下回報，不改成重建表。
- **[T5] 套件化後 import 契約不通過** → P-D1 讓它在第 2 群組、任何功能之前就暴露；失敗就停，不放寬契約。
- **[T7] 改密碼不加 `credential_version`，其他裝置手上的 access token 在 15 分鐘內仍通過簽章** → ADR-004 D2 已定每個請求從資料庫重讀登入狀態，`revoked_at` 在下一個請求就擋下；`specs/login-session`「改密碼只讓其他裝置的登入狀態失效」以 B 的下一個請求 `401` 驗證。
- **[風險] 部署當下還在 10 分鐘內的舊登入流程 cookie 沒有 `intent`** → 當成 `login`（`system-design.md` D3），`test_google_flow.py` 驗。
- **[風險] 同時送出的改密碼、補設密碼與連結 Google** → 改密碼的條件式 `UPDATE` 帶 `credential_version` 與 `hashed_password` 都等於讀到的值（補設時 `IS NULL`），完成連結的帶 `google_subject IS NULL` 且 `credential_version` 等於讀到的值；受影響列數 0 整筆 rollback、什麼都不寫，回 `409 ACCOUNT_UPDATE_CONFLICT`，前端顯示「平台暫時沒有回應，請稍後再試。」、表單保留（`system-design.md` D12；規格 01-04 Q40、`01-04-S104`）。`409` 不觸發 A6 的延續。完成連結時在讀取前就已被別人連結的情況仍歸 `400 ACCOUNT_GOOGLE_LINK_FAILED`（呼叫者已連結）。
- **[風險] 計數服務連不上時現有密碼不受次數限制** → 放行（照常驗密碼、不回 `429`）並寫一行不含鍵與帳號的 `WARNING`，與登入失敗鎖定連不上時的取捨一致；不因 Redis 故障擋下本人改密碼（`system-design.md` D10）。
- **[風險] 兩種計數共用同一個 Redis database 2 與同一支 Lua** → 鍵前綴（`reauth-limit:v1:`／`login-lockout:v1:`）與 HMAC 用途金鑰都不同，鍵不可能互相對上；`test_reauth_limit_service.py` 驗鍵不同，`redis` 標記的測試驗兩種鍵的 TTL 互不影響。
- **[取捨] 補設密碼不另確認身分** → 規格 01-04 Q14、Q39 列為已知限制；補設密碼不經過計數。
- **[風險] PostgreSQL 兩個並發的通知偏好儲存撞主鍵** → rollback 後重做一次，再撞回 `500`（D7）；接受極少數的 `500`，前端顯示可重試的說明。
- **[取捨] 完成連結的 `400` 不分原因** → 使用者只看到同一句，除錯靠 server log 的步驟欄位（不含 Email 與 `sub`）；這是 01-04 Q20、Q27 的要求。
- **[取捨] 通知事件鍵加一個可設定事件會改變 `PUT` 的必要列數** → 屬 BREAKING，照 A10 處理（`api-contract.md` §通知事件鍵）；本 change 不加。
- **[風險] 正式建置帶進 `/account/profile` 後 bundle 變大** → 頁面元件在既有的路由切分內，不另設門檻；`pnpm --filter frontend build` 必須通過。

## Migration Plan

1. **部署**：不新增環境變數；現有密碼的計數沿用 `REDIS_URL` 的 database 2，鍵前綴 `reauth-limit:v1:`。一個新的 Alembic revision（`users.google_email` 可空欄、`account_notification_preference` 新表），up 在兩種資料庫都不重建既有表、不寫資料列（偏好缺列即全開）。部署順序照既有流程：先 `alembic upgrade head`，再起新版 API；舊版 API 不讀新欄與新表，所以 migration 先上不影響舊版。
2. **前端**：與後端同一次發佈。`/account/google/callback` 的分流只依 `state` 前綴，舊版後端發的登入 `state` 不帶前綴，新前端照舊走登入。
3. **回滾**：
   - 程式回滾到前一版：新欄與新表留著無害（舊版不讀）；Redis 裡 `reauth-limit:v1:` 的鍵舊版不讀，最長在閒置 30 天的 TTL 後自行過期，不需清理；已連結的帳號、已清掉的本地密碼與存好的通知偏好都保留，重新上新版時接著用。
   - schema 回滾：`alembic downgrade -1` 刪 `account_notification_preference`（偏好回到全開）並移除 `google_email`（顯示用 Email 遺失，下次 Google 登入時重新寫入）；不影響 `google_subject` 與登入。
   - 回滾期間已從個人設定連結 Google 的帳號仍是已連結、沒有本地密碼，可用 Google 登入或重設密碼連結補設，不需人工處理。
4. **給 #868 的接縫**（照 `system-design.md` §給 #868 的接縫，本 change 不實作）：新 Email 驗證成功的交易沿用 `PasswordTokenRepository.invalidate_open_for_user` 與 `SessionService.revoke_all` 加 `credential_version + 1`（做法同 `GoogleLinkService`）；端點與 schema 放 `router/profile.py`、`schemas/profile.py`；`ProfileData` 加待驗證欄位屬增加欄位；`revoke_others` 只供「保留這一台」的事件使用，#868 不用它。

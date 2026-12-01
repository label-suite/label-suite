# Design

## Context

動機與範圍見 `proposal.md`；行為以本 change 的 `specs/` 為準。分層、類別、交易與序列已在 `system-design.md` 寫定（D1–D14、技術待決 T1–T10），端點、欄位、錯誤碼與遮蔽已在 `api-contract.md` 定案，畫面、元件位置與文案在 `ui-design.md`（已依 clarification P1–P3 修正）。本份只記錄實作時要依循的決策索引、它們之間的取捨，以及 migration、回滾與風險；不重寫上述三份。

現況限制：

- `account` 模組已有作廢一次性連結（`invalidate_open_for_user`）、撤銷全部登入狀態、現有密碼三處合計的計數（`ReauthLimitService`）與 Redis 計數 store；本次全部沿用，不另做一套（`system-design.md` §給 #868 的接縫，歸檔的 #867）。
- 系統管理員改 Email 與停用（06-01，#728）尚未實作，匿名化也尚未實作；本次只提供取消的掛點（`system-design.md` T8、T9）。
- 這台開發機的 `localhost:6379` 是正式用的 Redis，任何測試都不得連它（`system-design.md` §測試）。

## Goals / Non-Goals

**Goals:**

- 換 Email 的送出、重新寄送、驗證三條路全部在 `account` 模組內完成，沒有跨模組呼叫，不加 `ignore_imports`
- 驗證成功的四件事（換 Email、刪待驗證列、作廢一次性連結、撤銷全部登入狀態）在一筆交易內生效或全部不生效
- 四個既有交易（改密碼與補設密碼、用一次性連結設定密碼、個人設定連結 Google、Google 登入自動連結）各多一步取消，與既有寫入同生同死
- 前端只多一條路由與個人設定頁內的兩個畫面狀態，沿用既有的一次性連結面板

**Non-Goals:**

- 系統管理員改 Email、停用時呼叫取消（#728）；匿名化時刪待驗證列（之後的匿名化 change）
- 通知舊 Email（Q36 不做）、使用者自己換 Email 的異動紀錄（SA 待決 12，不在本次）
- 修改 `docs/specs/`、PRD、`design/prototype/`；規格 01-01 §用 Google 帳號登入 補「自動連結取消待驗證」那一句由 `spec-writing` 另做（`api-contract.md` §給 01-01 的移交）

## Decisions

| #   | 決策                                                                                                                                                            | 依據段落                                                                                                                          | 考慮過的替代方案與不採用的理由                                                                                                                                                                         |
| :-- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 新表 `account_email_change_request` 以 `user_id` 為主鍵、每帳號只留一列；取代、重新寄送、用掉、取消都在這一列上做                                               | `system-design.md` D1、§資料模型異動                                                                                              | 字典的候選設計（自己的 `id`、`verified_at`、部分唯一索引）：失效面板不分原因、規格不要求歷程，部分唯一索引在 SQLite 與 PostgreSQL 寫法不同；主鍵擋「同時只一筆」兩邊一致                               |
| 2   | 重新寄送的冷卻與「蓋掉前一封」寫成一個條件式 `UPDATE`                                                                                                           | `system-design.md` D2                                                                                                             | 先讀再寫：兩個同時的重新寄送會都寄出                                                                                                                                                                   |
| 3   | 送出的檢查順序：部署檢查 → 現有密碼 → 每小時 5 次 → 已被使用 → 取代並 commit → 排信；排信失敗時還原前一列                                                       | `system-design.md` D3、D4、T1、T4；`api-contract.md` §共用約定 換 Email 的次數                                                    | 次數放在已被使用之後：「已被使用」就沒有上限，可用來逐一探查 Email；排信失敗只刪新列（同自行註冊）：會讓前一封連結與待驗證提示一起消失                                                                 |
| 4   | 每小時 5 次用固定時間窗，沿用既有 Redis store 與 database 2，只加一支 `hit` Lua；store 連不上時放行                                                             | `system-design.md` D10、T2                                                                                                        | 沿用登入鎖定的 `attempt`：每次計入重設 TTL，變成「最後一次之後一小時」，比規格嚴；泛化 `LoginLockoutService`：鍵與錯誤語意不同                                                                         |
| 5   | 驗證連結一筆交易：條件式 `DELETE` 用掉連結 → 檢查帳號可登入 → 條件式 `UPDATE users` 換 Email 並把 `credential_version` 加一 → 作廢一次性連結 → 撤銷全部登入狀態 | `system-design.md` D5、D6；specs `login-session`「換 Email 的各項後果全部生效或全部不生效」                                       | 分開 commit：中途失敗會留下 Email 換了但其他裝置還登入著的狀態，違反規格 01-05 §這些改動要麼全部生效                                                                                                   |
| 6   | 點連結成功回 `204`，只在這一台 refresh cookie 屬於被換 Email 的帳號時清三個 cookie                                                                              | `system-design.md` D7；`api-contract.md` §createEmailChangeVerification                                                           | 一律清 cookie：會把另一個帳號在這個瀏覽器的登入一起踢掉（Q50）                                                                                                                                         |
| 7   | 送出、重新寄送用 `201` 加 `Location: /api/v1/current-profile`，不用 `202`                                                                                       | `api-contract.md` §共用約定 成功狀態                                                                                              | `202`：A1 限於回應不得確認建立了什麼；這裡使用者已登入、要看到結果。`system-design.md` §測試 表內 `test_email_change.py` 那一列殘留的「照常 `202`」以本份與契約的 `201` 為準                           |
| 8   | 待驗證狀態與「能不能自行換 Email」併在 `getCurrentProfile`（`pendingEmailChange`、`emailChangeAvailable`）                                                      | `system-design.md` D11、T5；`api-contract.md` §getCurrentProfile（修改）                                                          | 另開讀取端點：多一個請求與一份快取；沿用 `getAuthOptions.selfRegistrationEnabled`：把換 Email 綁在自行註冊的語意上，被 `409` 拒絕後也拿不到新狀態                                                      |
| 9   | 取消做成 `EmailChangeRequestRepository.delete_for_user`，不 commit，由四個既有交易與之後的 06-01 在自己的交易內呼叫                                             | `system-design.md` D9、T3、T8                                                                                                     | 另做 service：呼叫端都在同一模組，與作廢一次性連結同一做法即可                                                                                                                                         |
| 10  | 過期列由第五支每日工作 `purge_email_change_requests` 分批刪除                                                                                                   | `system-design.md` D14；specs `account-retention`                                                                                 | 請求內順手清：每帳號只一列，送出時本來就會取代；剩下的過期列只能靠排程清                                                                                                                               |
| 11  | CSRF 放行 `createEmailChangeVerification`，另兩個寫入照預設驗                                                                                                   | `api-contract.md` §共用約定 CSRF；specs `csrf-protection`                                                                         | 不放行：已登入的人點信中連結會被擋                                                                                                                                                                     |
| 12  | 前端：兩個新畫面狀態是 `/account/profile` 內的純 UI 狀態；落地頁放 `features/auth/`，個人設定上的元件放 `features/account-profile/`，沒有新的共用元件           | `ui-design.md` §頁面與路由、§元件樹；`frontend-routes.mdx`                                                                        | 另開 `/account/profile/email` 路由：規格要求同一頁切換，原型也是 `setState`（`ui-design.md` 待決 8）                                                                                                   |
| 13  | 收到 `429 ACCOUNT_EMAIL_CHANGE_COOLDOWN` 時重讀 `getCurrentProfile` 取剩餘秒數；送出與重寄成功都使 `getCurrentProfile` 失效、倒數以回應秒數立即起算             | `ui-design.md` §資料來源、§狀態管理（clarification P2、P3）                                                                       | 錯誤回應帶秒數：A7 規定錯誤外層 `data` 一律 `null`                                                                                                                                                     |
| 14  | 三顆主按鈕靠右與「修改密碼」停用例外只在前端 task 與驗收的畫面對照處理，不進 spec                                                                               | clarification P7；`ui-design.md` §版面與控制項對照 區塊一、二                                                                     | 寫成 `account-profile` 的 requirement：依據是原型與 Ready gate，不是規格條文                                                                                                                           |
| 15  | Google 登入自動連結的取消寫進 `account-login` delta，只以後端整合測試覆蓋，不新增 01-01 的 Scenario 與 E2E                                                      | clarification P6；`api-contract.md` §給 01-01 的移交                                                                              | 不寫 requirement：行為會沒有契約可測                                                                                                                                                                   |
| 16  | `mutator.test.ts` 的偶發失敗只修測試：該案例自己建立並清理 fake timers，不依賴前一個測試留下的計時器                                                            | Issue #868「從 #867 移交」                                                                                                        | 改 `mutator.ts`：失敗來自測試順序，產品行為沒有錯                                                                                                                                                      |
| 17  | 重新寄送時，`EmailChangeLimitService.admit` 放在 `rotate_if_cooled` 寫入成功之後、commit 之前；被擋時 rollback，前一封連結照常可用                              | specs `account-email-change`「每個帳號每小時送出加重新寄送最多五次」（冷卻被擋不計）；`api-contract.md` §共用約定 換 Email 的次數 | 照 `system-design.md` 序列圖把 `admit` 放在 `rotate_if_cooled` 之前：兩個同時的重新寄送，落敗那一次被冷卻擋下卻已經計次，違反「冷卻被擋不算」；送出新 Email 仍照 D3 在已被使用之前計次（已被使用要算） |

`account-profile` 的 MODIFIED requirement 保留原本的 Scenario 名稱「個人資料的回應只含六個欄位」（`account-retention` 的「四支清除都登記為每日工作」同理），內容已改成八欄、五支：`openspec validate` 不接受在 MODIFIED 裡改名或刪掉既有 Scenario。名稱與內容的落差留給之後專門整理 spec 名稱的 change。

## Risks / Trade-offs

- [Redis 連不上時每小時 5 次放行] → 與登入鎖定、現有密碼次數同一取捨（ADR-004 D7）；寫一行不含鍵與帳號的 `WARNING`，可由紀錄察覺
- [排信失敗不退還換 Email 次數] → 規格只要求「寄不出可重試」，5 次之內足夠；Redis 沒有原子退還，接受多算一次（`system-design.md` T1）
- [「已被使用」讓已登入的人知道某個 Email 已有帳號] → 規格 01-05 §Email 的識別規則 明文接受；每小時 5 次限制探查速度
- [匿名化尚未實作，待驗證列存著還沒驗證的新 Email] → 每日清除刪過期列；字典已寫匿名化時刪除，由之後的匿名化 change 做（`system-design.md` T9）
- [#728 上線前，系統管理員改 Email 不會取消待驗證變更] → 本次沒有系統管理員改 Email 的入口；`ops` 歸檔時在 #728 本文加移交項目，S89 標部分驗證
- [PostgreSQL 上兩個同時送出撞主鍵] → 重做一次，仍撞回 `409 ACCOUNT_UPDATE_CONFLICT`；SQLite 寫入互斥不會撞（`system-design.md` §資料模型異動）
- [測試或 e2e 誤連 `localhost:6379`] → 三層防護：`_use_fake_stores` 把 `app.state` 的三個 store 位置都換成 `FakeLoginFailureStore`，直接建構的計數 service 一律注入它；`make_test_settings` 的預設 `redis_url` 與 e2e 自起後端的 `REDIS_URL` 都是關閉的埠，漏換的地方走連不上時放行的路；守門測試 `test_test_apps_use_the_fake_lockout_store.py` 另外確認 `test_login_failure_store_redis.py` 以外沒有測試建立真的 store，`e2e-static-checks.test.mjs` 確認 e2e 的 `REDIS_URL`。真 Redis 只在 `redis` marker 下用 `TEST_REDIS_URL`，沒設就跳過。這兩處預設原本就會連到正式 Redis，本次的計數會走到那條路，依 ADR-001 D2 在本次修（tasks 2.2、8.3）

## Migration Plan

1. 新增一支 Alembic revision，接在 `31d64e7c8477` 之後：建 `account_email_change_request`（主鍵 `user_id`、FK → `users.id` ON DELETE CASCADE、`token_hash` 唯一、`expires_at` 索引），不改 `users`。
2. 部署：先跑 migration 再換後端；新表為空，舊後端不讀它，順序反過來也不會壞。前端隨後換版；舊前端不讀新欄位，照常運作。
3. 不新增環境變數；`TokenKeys` 多一把從 `AUTH_SECRET` 衍生的金鑰；每日工作清單多一支，排程不需設定。
4. 回滾：後端退回前一版後執行 `alembic downgrade -1`，只 `DROP TABLE account_email_change_request`，不碰 `users`，SQLite 不會重建 `users`。代價是還沒驗證的變更全部消失，已寄出的連結點開為失效面板，使用者重新送出即可；已完成的換 Email 留在 `users.email`，不受回滾影響。
5. 驗證：`test_migrations.py` 在 SQLite 與 PostgreSQL 都跑 up → down → up，down 時 `users` 與其他帳號表的資料列還在。

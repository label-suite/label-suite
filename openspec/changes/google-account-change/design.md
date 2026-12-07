# Design

## Context

動機見 `proposal.md` §Why；行為以本 change 的三份 spec delta 為準（`google-account-link`、`account-login`、`login-session`），端點形狀以 `api-contract.md` 為準，元件、類別、序列、交易邊界與權限檢查點以 `system-design.md` 為準，畫面以 `ui-design.md` 為準，裁定以 `clarification.md` 為準。本文件只寫那幾份沒寫、或寫了但需要在實作前定下取捨的部分，引用時寫段落名，不重抄。

現況與限制：

- `account` 已有個人設定的第一次連結（`createGoogleLinkAuthorization`、`createGoogleLink`，handler 在 `router/profile.py`）與登入頁的 Google 登入（`createGoogleSession`）；自動連結已只對 `google_subject` 為空的帳號發生，但沒有稽核紀錄，`account-login` 的 requirement 也沒有寫這個條件（system-analysis §跨模組依賴）。
- `router/profile.py` 現在 348 計數行，B11 上限 400（`backend/tests/unit/test_size_limits.py`），再加兩個 handler 與 import 會超過。
- `core.audit_registry.AUDIT_ACTIONS` 有七種 `user.*` 動作，`account/repository/account_changes.py` 的 `ACCOUNT_CHANGE_ACTIONS` 就是這七種；使用者管理的異動紀錄只讀它們。
- 帳號刪除（#942）已建立「先鎖列重讀再寫」的寫法 `session.lock_for_sign_in`，與「在讀與鎖之間插入另一個交易」的併發測試寫法（`backend/tests/integration/account/test_sign_in_after_deletion.py`、`test_user_delete_concurrency.py`）。
- Google 回程頁的邏輯在 `frontend/src/features/auth/google-callback-handler.tsx`，`frontend/src/pages/google-callback/google-callback-page.tsx` 只是把它掛上路由（`frontend-routes.mdx` §頁面元件表 `GoogleCallbackPage` 列）。
- 前端型別由 `backend/openapi.json` 經 Orval 生成（api-agent-rules A5）；本 change 只新增端點、不改既有形狀，生成的新函式沒有呼叫端時前端仍能 build。
- 測試不得連本機 `5432` 的 PostgreSQL 與 `6379` 的 Redis（沿用 account-deletion design D12）。
- 文件站不在本機建置：`openspec/config.yaml` 的 apply guidance 寫了動到 `docs/` 時跑 `pnpm exec notecraftapp build docs --rebuild`，但從 worktree 建置會污染主倉庫共用的建置快取，worktree 刪掉之後主倉庫的建置就一直失敗；本 change 一律在 worktree 內工作，所以文件改動以 `pnpm check:specs` 驗本機，建置以 CI 的 `docs-site` job 為閘門（clarification §交給後續產出 最後一條）。

## Goals / Non-Goals

**Goals:**

- 更換的連結改寫、取消待驗證的 Email 變更、撤銷所有登入狀態與 `user.google_changed` 在一筆交易同進同退；通知信在交易之外，寄不出去不影響結果
- 與停用、刪除、另一筆憑證改動同時發生時，更換不會在已停用或已刪除的帳號寫回任何東西，SQLite 與 PostgreSQL 行為相同
- 45 條驗收標準每一條都有以 `[NN-NN-SNN]` 標記的測試，`pnpm check:scenarios --page 01-04,01-05,01-01` 沒有缺漏

**Non-Goals:**

- 不提供只解除、不換新（01-04 第 6 條、Q52）；不在任何畫面或端點讀出連結與更換的稽核紀錄（Q57）；不補寄通知信（Q59）
- 不處理受邀者設好密碼後再被 Google 自動連結、密碼被清掉但畫面沒有提示（Issue #953 現況段明示暫不處理）
- 不改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`
- 不改 `getCurrentProfile` 的回應、不新增路由、不新增共用元件、不動 `frontend/src/components/`（ui-design §元件樹 表下）
- 不新增 schema、Alembic migration 或 ER 異動（system-design §資料模型異動）

## Decisions

### D1–D10. 採用 system-design §技術決定 的十項提案

clarification §決議 已覆核 D2–D4，其餘照 sd 提案採用，本文不重寫理由，只列落點：

| #   | 決定（摘要）                                                                                  | 依據段落                                                                                | 實作群組 |
| :-- | :-------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------- | :------- |
| D1  | 更換用兩個新端點與新的流程用途 `change`（`state` 前綴 `change.`），不擴充連結端點             | system-design §技術決定 D1；api-contract §端點總覽、§共用約定 `state` 的形狀            | 1、3     |
| D2  | 選到目前連結的那一個回 `409 ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED`                                 | clarification §決議 D2；api-contract §createGoogleLinkChange 錯誤                       | 3        |
| D3  | `user.google_linked`、`user.google_changed` 登錄成 `event`，兩個 Email 欄放 `details`、標個資 | clarification §決議 D3；api-contract §共用約定 稽核紀錄                                 | 2        |
| D4  | `GoogleFlowResult.recorded_email`：稽核「之後」與通知信一定有值，截到 1024 字                 | clarification §決議 D4；system-design §關鍵情境 01-04-S171 列                           | 1        |
| D5  | 完成更換以 `lock_for_sign_in` 鎖列重讀後才寫；第一次連結維持條件式 `UPDATE`                   | system-design §技術決定 D5、§交易邊界與 session                                         | 3        |
| D6  | 通知信在 commit 與回應送出之後以 `BackgroundTasks` 排進既有 `send_mail`，排不進只記 warning   | system-design §技術決定 D6、§Scenario「通知信寄不出去時更換照樣生效」                   | 4        |
| D7  | 連結與更換的四個 handler 放新檔 `router/google_link.py`                                       | system-design §技術決定 D7；本文 D13                                                    | 3        |
| D8  | 通知信時間用固定 `UTC+8`，中文 `2026-12-07 14:05（UTC+8）`、英文 `2026-12-07 14:05 (UTC+8)`   | system-design §技術決定 D8                                                              | 4        |
| D9  | 登入頁自動連結在 `SessionService.start` 之後、commit 之前寫稽核紀錄，角色取鎖住重讀那一列     | system-design §技術決定 D9、§Scenario「Google 登入自動連結寫稽核紀錄」                  | 2        |
| D10 | 登入的自動連結條件不改，也不記被換掉的 Google 帳號                                            | system-design §技術決定 D10、§Scenario「更換 Google 帳號後舊的不能登入」；sa 待決問題 1 | 2、5     |

替代方案已在 system-design 比較過（D1 對 `PUT /google-links`、D2 對 `2xx`、D3 對 `change` 型別），這裡不再展開。

### D11. 通知信走既有寄信機制，「不重寄」指失敗後不另外補寄（T1）

通知信由新的 `GoogleChangeMailComposer` 組信、`GoogleAccountChangeService.notify` 經 `MailService.enqueue` 排進既有的 `send_mail` 工作，與重設密碼信同一套（`PasswordResetService.deliver` 的做法）。`send_mail` 對暫時失敗的有限重試屬既有機制，不算規格 01-04 Q59 的「重寄」；本 change 不加任何補寄路徑，也不交給 unsent-link 通道（信裡沒有連結）。替代方案「在請求內同步寄出、失敗就回錯」被否決：01-05 §這些改動要麼全部生效 第 4 條明定通知信不屬於這件事。

### D12. ADR-004 D5 整段改寫（T2）

`docs/development/adr/004-auth-and-security.mdx` D5 的背景寫「綁定時丟掉本地帳號持有的所有憑證，不讓密碼與 Google 兩個入口並存」，「什麼情況要重新討論」寫「改成不清掉本地密碼之後，重看丟掉本地憑證這一步」；規格 01-05 Q24、01-04 Q53 已讓更換保留本地密碼，01-01 Q18 定自動連結只限還沒連結的帳號，重新討論的條件已成立。改寫範圍是整段（決定、背景理由、什麼情況要重新討論），寫出：自動綁定只限還沒連結任何 Google 帳號的帳號、第一次連結清本地密碼而更換不清、兩個入口在更換之後並存的理由（更換只開給有本地密碼的帳號，帳號始終保有一種登入方式）。**D5 的標題不改**，`#d5-google-登入綁定既有帳號的條件` 這個錨點被 `data-table-dictionary.mdx`、`architecture.mdx` 引用。由 `technical-writer` 做（群組 8）。

### D13. `router/profile.py` 拆出 `router/google_link.py`

拆的理由是 B11：`profile.py` 已 348 計數行，加兩個 handler 與它們的 import 會超過 400，且 B11 不接受新增 `EXEMPTIONS`。切法依職責：Google 連結與更換四個 handler 共用流程 cookie、`GoogleAuthorizationData` 與「失敗只清流程 cookie」的 `response_hook`，放同一檔；個人資料、密碼、通知設定留在 `profile.py`。`google_link.py` 從 `profile.py` import `REQUIRE_EDIT`（同層），不 import `app.mail`（import-linter「Routers do not import the mail entry」）。operationId 由路徑算出，搬檔不影響契約；既有測試 `backend/tests/unit/account/test_google_link_router.py` 從 `router.profile` import `REQUIRE_EDIT`，搬檔後仍可用。替代方案「把兩個新 handler 放 `profile.py`、把通知設定搬走」被否決：通知設定與 Google 無關，搬它只為了湊行數（R4）。搬移與新增分成兩個 task（3.1 只搬、行為不變；3.3 才加新 handler），讓搬移那一步可以單獨以既有測試證明沒有改變行為。

### D14. 前端：更換掛在既有的區塊與回程處理

- 元件位置照 ui-design §元件樹：`google-link-section.tsx`（`LinkedState` 加更換按鈕、`NoPasswordHint`、兩種橫幅）、`google-link-confirmation.tsx`（`purpose` prop）、`use-google-link.ts`（`purpose`、呼叫 `useCreateGoogleLinkChangeAuthorization`）、`use-google-link-notice.ts`（`changeFailed`、`changeSame`，router state 鍵 `googleChangeFailed`、`googleChangeSame`）。
- 回程分流寫在 `frontend/src/features/auth/google-callback-handler.tsx`：ui-design §頁面與路由 寫的是 `GoogleCallbackPage`，那個頁面檔只掛上 `GoogleCallbackHandler`，分流邏輯本來就在 handler（`LINK_STATE_PREFIX`、`linkFlagFor`）；這不是另選位置，`frontend-routes.mdx` §頁面元件表 的 `GoogleCallbackPage` 列也寫在 `features/auth/`。`features/auth` 只寫 router state 旗標，不 import `features/account-profile`（F1）。
- 回程的錯誤對應照 api-contract §回程頁的分流：`400`／`422` → `googleChangeFailed`；`409 ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED` → `googleChangeSame`；其他 `409`、`5xx`、逾時、網路錯誤 → 既有 `googleLinkUnavailable` 加 trace id；Google 帶回 `error` 或沒有 `code` 不送請求。
- i18n 五個鍵（`google.change`、`google.changeConfirmHint`、`google.noPasswordHint`、`google.changeSame`、`google.changeFailed`）中英字面逐字照 ui-design §i18n 鍵，與規格 01-04 第 11、12、15、16 條相同；測試以畫面上的完整字串斷言，不只比對鍵存在。
- 資訊橫幅用既有 `frontend/src/components/ui/alert.tsx` 的 `variant="info"`（`alertVariantValues` 已含 `info`，design-gaps G-07 已在前端補完），錯誤橫幅用 `variant="error"`；不改 `alert.tsx`。

### D15. 生成契約的順序

後端群組 3 的最後一個 task 在 repo 根目錄執行 `pnpm run api:sync`（`backend` 的 `export_openapi` 加 `frontend` 的 `api:generate`），核對兩個新 operationId、request schema 與錯誤，連同 `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated/` 一起提交（api-agent-rules A4、A5）。新增的是純加法，前端沒有呼叫端也能 typecheck 與 build，所以前端群組 6 在群組 3 提交之後開始，使用已提交的生成型別；群組 6 結束時再跑一次契約漂移檢查。群組 1、2、4、5 若沒有改 API 形狀，最後一個 task 跑 `pnpm run api:sync` 確認沒有差異。

### D16. Scenario 的測試層與標記

完整驗證某個 Scenario 的測試，名稱或 docstring 前置 `[01-04-S136]` 這類標記。兩個以上測試位置（後端整合、後端單元、前端、E2E）帶同一個 ID 的，在 `scenario-ledger.json` 加 `owner`（`scripts/check-scenario-coverage.mjs` 的 `LAYERS`；前端測試屬 `unit`／`integration`）。

| Scenario                                                                                       | 後端整合（`backend/tests/integration/account/`） | 後端單元 | 前端（Vitest） | E2E（`e2e/account/google-change.spec.ts`） | ledger `owner`                 |
| :--------------------------------------------------------------------------------------------- | :----------------------------------------------- | :------- | :------------- | :----------------------------------------- | :----------------------------- |
| 01-04-S64                                                                                      | 是（既有 `test_profile.py`）                     | —        | 是（改寫）     | —                                          | `integration`（既有，改 note） |
| 01-04-S136、S137、S139、S141、S144、S155、S159、S160、S161、S162、S167、S172、S173             | —                                                | —        | 是             | —                                          | 不需要                         |
| 01-04-S138                                                                                     | —                                                | —        | 是             | 是（沒有密碼的提示）                       | `integration`                  |
| 01-04-S140、S145、S146、S148、S149、S150、S152、S153、S163、S164、S165、S166、S168、S170、S171 | 是                                               | —        | —              | —                                          | 不需要                         |
| 01-04-S142、S143、S157、S158、S169                                                             | API 半段                                         | —        | 畫面半段       | —                                          | `integration`                  |
| 01-04-S147                                                                                     | API 半段                                         | —        | 回程頁半段     | 是（更換成功）                             | `integration`                  |
| 01-04-S151                                                                                     | 排進佇列的信                                     | 組信內容 | —              | —                                          | `integration`                  |
| 01-04-S154                                                                                     | API 半段                                         | —        | 回程與橫幅半段 | 是（選到同一個）                           | `integration`                  |
| 01-04-S156                                                                                     | —                                                | —        | 是             | 是（失敗）                                 | `integration`                  |
| 01-05-S20、01-05-S57、01-01-S54、01-01-S55、01-01-S56                                          | 是                                               | —        | —              | —                                          | 不需要                         |
| 01-01-S26                                                                                      | 是（既有，加「還沒連結」前提的斷言）             | —        | —              | 是（既有）                                 | `integration`（既有，改 note） |

`01-04-S160` 的 When 是在 Google 那一側取消，回程頁不送任何請求，所以只由前端回程測試驗證；完成請求回 `400` 時登入狀態不變另立 spec「完成更換被拒時登入狀態不變」，由後端整合測試驗證，不帶 S160 的標記。`01-04-S168` 的畫面只畫 `listAccountChanges` 回來的動作，所以後端 API 層的負向測試就是完整證據，只在後端帶標記（主 session 決定）。

`01-04-S64` 與 `01-01-S26` 的既有 ledger note 隨 Then 與前提改寫更新文字（proposal §Impact 驗收追蹤）。前端的 `integration` owner 指 Vitest 的元件或流程測試；E2E 以 stub 完成端點的回應走瀏覽器旅程（同 `e2e/account/google-callback.spec.ts` 的做法），Google 那一側不連線，所以伺服器端的結果一律由後端整合測試擁有。

### D17. 併發與競態測試沿用 #942 的寫法

`backend/tests/integration/account/test_google_change_concurrency.py` 比照 `test_sign_in_after_deletion.py` 與 `test_user_delete_concurrency.py`：以建構子注入的 `UserRepository` 子類別，在 `GoogleAccountChangeService.complete` 讀完帳號（`get_by_id(fresh=True)`）之後、`lock_for_sign_in` 之前暫停，用另一個資料庫 session 提交干擾，再放行。四種干擾：

1. 同一帳號在另一台改密碼（`credential_version`／`hashed_password` 變了）→ `409 ACCOUNT_UPDATE_CONFLICT`，連結、密碼、登入狀態、稽核紀錄、寄信佇列都不變
2. 系統管理員停用帳號 → 同上 `409`，帳號維持停用、連結不變
3. 系統管理員停用後刪除帳號 → 同上 `409`，已匿名化那一列的 `google_subject`、`google_email` 仍為空，沒有未撤銷的登入狀態、沒有 `user.google_changed`
4. 另一個帳號在讀與寫之間先連上同一個新的 Google 帳號 → 撞 `google_subject` 唯一限制，rollback 回 `400 ACCOUNT_GOOGLE_CHANGE_FAILED`，兩個帳號各自的連結維持先寫入的那一方

不 patch `app` 物件（testing-agent-rules T4、T5）；SQLite 的放行時間在 busy timeout 之內。每一條都先在「沒有鎖列重讀」的寫法下確認會紅，再實作到綠（#942 的 commit 說明同樣這樣驗證）。第一次連結與登入的自動連結沿用既有的條件式 `UPDATE` 與 `lock_for_sign_in`，它們的競態已由 #942 的測試涵蓋；本 change 只補「稽核紀錄隨 rollback 一起消失」的斷言（群組 2）。

### D18. 測試環境只用隔離容器

本機 PostgreSQL 回合一律開 `--rm` 容器在 5432 以外的埠：

```bash
docker run --rm -d --name ls953-pg -e POSTGRES_USER=ls_test -e POSTGRES_PASSWORD=ls_test -e POSTGRES_DB=ls_test -p 55432:5432 postgres:16
# TEST_DATABASE_URL=postgresql+asyncpg://ls_test:ls_test@127.0.0.1:55432/ls_test
```

本 change 沒有新的 `redis` 標記測試，`redis` 測試以 CI 的 `backend-redis` 驗證。E2E 依 `e2e/playwright.config.ts` 用 SQLite 與關閉的 Redis 埠。結束後 `docker stop ls953-pg`。下文 tasks 寫「兩種資料庫各跑」即指 SQLite（不設 `TEST_DATABASE_URL`）與這個容器各一次，PostgreSQL 回合 0 skipped（backend-agent-rules B7）。

### D19. 常駐文件的校正誰做

規劃階段已由 sd、ui-ux 先改並標「規劃，待實作後校正」。依 `rules.tasks`，校正由寫那段程式的角色在自己的 task 內完成：

| 文件                                                                                                | 校正者               | 群組 |
| :-------------------------------------------------------------------------------------------------- | :------------------- | :--- |
| `docs/diagrams/architecture/backend-modules.mdx`（core 稽核動作）                                   | `backend-developer`  | 2    |
| `docs/diagrams/architecture/backend-modules.mdx`（account 其餘各節）                                | `backend-developer`  | 3    |
| `docs/diagrams/architecture/error-codes.mdx`                                                        | `backend-developer`  | 3    |
| `docs/diagrams/architecture/endpoint-authorization.mdx`                                             | `backend-developer`  | 3    |
| `docs/diagrams/architecture/data-table-dictionary.mdx`（`users` 寫入者敘述，沒有欄位異動、ER 不變） | `backend-developer`  | 3    |
| `docs/diagrams/architecture/frontend-routes.mdx`                                                    | `frontend-developer` | 6    |

clarification §交給後續產出 要求 `technical-writer` 核對五份常駐文件與實作一致：群組 8 的 8.2 是**唯讀核對**，發現不一致時不自己改，交回上表的校正者在原群組另開 commit 修正（`technical-writer` 只負責 ADR，常駐文件由實作角色校正）。

## Risks / Trade-offs

- [兩個 Google 帳號回報同一個 Email 時，稽核紀錄的前後值相同，看起來像沒有換] → 用 `event` 型別每次都寫一筆（D3）；紀錄不在任何畫面顯示，只供日後稽核比對時間與操作者
- [`recorded_email` 截到 1024 字，與 `users.google_email` 的 254 字顯示值不同] → 只有 Google 回報超過 254 字的 Email 才會不同；這種情況個人設定只顯示「已連結」（spec「新的 Google Email 太長時只顯示已連結」），稽核與通知信仍有值（D4）
- [通知信排不進佇列時使用者收不到告知] → 規格 Q59 接受；只記一行不含收件人的 warning，稽核紀錄照樣寫下（D6、D11）
- [舊的 Google 帳號 Email 剛好等於另一個還沒連結的帳號時，用它登入會自動連結並登入那個帳號] → 規格 01-04 Q60 明定照一般規則；登入程式不改條件（D10），由 01-01-S56、01-04-S170 的測試固定行為
- [SQLite 鎖整個資料庫寫入，併發更換的後到者等鎖超過 busy timeout] → 回 `409 ACCOUNT_UPDATE_CONFLICT`、什麼都不寫，畫面顯示可重試的那一句；更換的交易只有數個 SQL，D17 的測試在 busy timeout 之內放行
- [`router/profile.py` 搬檔讓 git blame 斷開] → 3.1 只搬不改，commit 說明寫明是原封搬移

## Migration Plan

1. 沒有 schema 異動、沒有 Alembic migration，部署不需要資料庫步驟；`audit_events.action` 沒有 CHECK，新動作值由程式內的登錄管理
2. 前後端同一個 PR、同一個映像部署；`getCurrentProfile` 與既有 Google 端點的形狀不變，舊前端碰到新後端仍可用（只是沒有更換入口）
3. 回滾：直接回退程式。已寫下的 `user.google_linked`、`user.google_changed` 紀錄留在 `audit_events`，舊程式不讀它們（`listAccountChanges` 只讀七種動作），13 個月清除與帳號刪除時的個資清除只看 `pii_values`、不依登錄，照常運作；已更換過的帳號保留新的 Google 連結與本地密碼，舊程式照常能用兩種方式登入

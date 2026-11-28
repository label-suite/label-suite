## 驗收：reset-password

結論：**通過**（第 9 組 Q10 重試狀態：實作已驗證，維護者 2026-11-29 已確認畫面）

驗收對象是 `feat/reset-password` 的 `31bb0b49`，加上本次補的 e2e（`7356eeaf`，只改 `e2e/account/forgot-password.spec.ts` 與 `e2e/account/reset-password.spec.ts`）。spec delta 的 169 個 Scenario、規格 01-03 §驗收標準的 53 列、01-05 本次碰到的 3 列、#719 移交的「點忘記密碼前往重設」都已驗證通過，沒有產品缺陷。06-01 移到 #728 的 4 列只驗了使用端，見下方。

**Q10 重試狀態（tasks 9.1）**：行為已驗證。開頁檢查回 `503` 或連線失敗時，畫面顯示重試狀態：卡片標題與頁籤一律是「重設密碼」，副標「連結尚未確認」，橫幅「平台暫時沒有回應，請稍後再試。」內有「重試」。「重試」用同一個 body 重送；仍沒有回應時留在重試狀態，按鈕恢復可按，焦點在橫幅。受邀者連結重試成功後，標題才換成「設定密碼」。證據是 FE-R 的 Q10 七條、E2E-R＋ 兩條，以及截圖 `724-acc-10-retry-R1.png`。畫面還沒有經維護者在 Issue #724 確認 artifact（https://claude.ai/artifact/6Hb2kG6X8mLkMKBUqF6jN4 的 R1、R2、R4），所以 9.1 **不勾**。照 tasks 的合併閘門，維護者確認前 PR 不合併。這一項記為「實作已驗證，待維護者確認畫面」，**不是**核可。

### 證據來源與代號

| 代號    | 來源                                                                                                                                                                                                                                  | 層                                |
| :------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------- |
| BE-REQ  | `backend/tests/integration/test_password_reset_request.py`                                                                                                                                                                            | integration（真路由、兩種資料庫） |
| BE-TIME | `backend/tests/integration/test_password_reset_request_timing.py`                                                                                                                                                                     | integration                       |
| BE-CHK  | `backend/tests/integration/test_password_link_check.py`                                                                                                                                                                               | integration                       |
| BE-RED  | `backend/tests/integration/test_password_link_redemption.py`                                                                                                                                                                          | integration                       |
| BE-FLOW | `backend/tests/integration/test_password_link_flow.py`                                                                                                                                                                                | integration                       |
| BE-SVC  | `backend/tests/integration/test_password_link_service.py`（回滾那一條直接建構服務、注入會失敗的 `SessionService`）                                                                                                                    | integration                       |
| BE-REPO | `backend/tests/integration/test_password_repository.py`、`test_password_tables_schema.py`                                                                                                                                             | integration（兩種資料庫）         |
| BE-REG  | `backend/tests/integration/test_registration_submit_paths.py`                                                                                                                                                                         | integration                       |
| BE-UNIT | `backend/tests/unit/test_password_{link_schemas,link_service,link_purposes,reset_mail,reset_policy,reset_router,reset_service}.py`、`test_registration_mail.py`、`test_csrf_middleware.py`、`test_db_comments.py`、`test_openapi*.py` | unit                              |
| FE-F    | `frontend/src/features/auth/forgot-password-view.test.tsx`                                                                                                                                                                            | integration（RTL 加 MSW）         |
| FE-R    | `frontend/src/features/auth/reset-password-view.test.tsx`                                                                                                                                                                             | integration（RTL 加 MSW）         |
| FE-RT   | `frontend/src/app/router.test.tsx`                                                                                                                                                                                                    | integration                       |
| FE-UNIT | `one-time-link-token.test.ts`、`set-password-rules.test.ts`、`set-password-variant.test.ts`、`one-time-link-retry-panel.test.tsx`、`state-panel.test.tsx`、`form-error-banner.test.tsx`、`lib/i18n/{index,locales}.test.ts`           | unit                              |
| E2E-F   | `e2e/account/forgot-password.spec.ts`（**＋** 表示本次驗收新增的旅程）                                                                                                                                                                | e2e（真前後端加收信替身）         |
| E2E-R   | `e2e/account/reset-password.spec.ts`（**＋** 同上）                                                                                                                                                                                   | e2e                               |
| E2E-REG | `e2e/account/register.spec.ts`（已有帳號那條斷言唯一的連結是申請頁）                                                                                                                                                                  | e2e                               |
| PROBE   | 本次驗收的黑箱 API 探測：對真實後端用 httpx 打 HTTP，走真的 `POST /api/v1/sessions` 登入，帳號用 `e2e/shared/account_db.py` 建立（見 §API 驗收）                                                                                      | 手動（驗收者）                    |
| VIS     | 本次的截圖，對照 `ui-design.md` §畫面狀態（見 §畫面核對）                                                                                                                                                                             | 目視                              |

### Scenario 結果

#### 規格 01-03 §驗收標準（53 列）

| #   | 規格書驗收標準（= spec delta Scenario 名稱） | 證據                                                                                                                                                                                                                | 結果 |
| :-- | :------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| 1   | 申請頁顯示 Email 欄與返回登入                | FE-F 同名；E2E-F「點忘記密碼前往重設」、三種寬度；VIS 01                                                                                                                                                            | 通過 |
| 2   | 沒填 Email 就申請                            | FE-F「申請頁只檢查 Email 有沒有填」（空白與只有空白兩種，沒有送出請求）                                                                                                                                             | 通過 |
| 3   | 申請成功顯示通用訊息                         | FE-F 同名；E2E-F「從申請到用新密碼登入…」；VIS 02                                                                                                                                                                   | 通過 |
| 4   | 申請成功不透露帳號是否存在                   | FE-F 同名；E2E-F「沒有帳號的 Email 畫面相同且不寄信」、E2E-F＋「申請端點…回應位元組相同」；BE-REQ `test_both_email_paths_answer_the_same_bytes`；PROBE（6 種帳號狀態位元組相同）                                    | 通過 |
| 5   | 成功面板有返回登入                           | FE-F 同名；E2E-F 三種寬度（成功面板的「返回登入」可點）                                                                                                                                                             | 通過 |
| 6   | 連結有效時顯示兩個密碼欄                     | FE-R 同名（清掉 fragment、只檢查一次）；E2E-F 旅程；E2E-R 三種寬度；VIS 03                                                                                                                                          | 通過 |
| 7   | 新密碼沒填                                   | FE-R 同名                                                                                                                                                                                                           | 通過 |
| 8   | 確認密碼沒填                                 | FE-R 同名                                                                                                                                                                                                           | 通過 |
| 9   | 兩次密碼不一致                               | FE-R 同名（新密碼欄不報錯）                                                                                                                                                                                         | 通過 |
| 10  | 重設成功顯示成功面板                         | FE-R 同名；E2E-F 旅程（點「前往登入」後以新密碼登入）；VIS 04                                                                                                                                                       | 通過 |
| 11  | 連結已經不能用                               | FE-R 同名；E2E-R 用過、過期兩種；VIS 06                                                                                                                                                                             | 通過 |
| 12  | 作廢的連結不會顯示成功                       | BE-RED `test_an_invalidated_link_never_sets_the_password`、`test_a_link_opened_then_invalidated_is_refused_on_submit`；FE-R「送出時連結已失效就換成失效面板」                                                       | 通過 |
| 13  | 同一個連結被點開兩次                         | BE-CHK `test_a_used_link_cannot_be_checked_again`；E2E-R「用過的連結再開顯示失效面板…」；PROBE                                                                                                                      | 通過 |
| 14  | 改完密碼後再點舊連結                         | BE-RED `test_the_old_link_after_a_change_is_refused_and_the_new_password_stays`；E2E-R 同上；PROBE（繞過畫面送出回 400，新密碼仍能登入）                                                                            | 通過 |
| 15  | 從失效面板重新申請                           | FE-R 同名；E2E-R「…點重新申請前往申請頁」                                                                                                                                                                           | 通過 |
| 16  | 送出中全頁不可互動                           | FE-F 同名；E2E-F＋「申請頁的送出中與平台沒有回應…」（語言切換停用）                                                                                                                                                 | 通過 |
| 17  | 送出中重複點擊只送出一次                     | FE-F 同名與同一個 tick 內兩次送出；E2E-F＋ 同上（`calls === 1`）                                                                                                                                                    | 通過 |
| 18  | 送出中點返回登入沒反應                       | FE-F 同名；E2E-F＋ 同上                                                                                                                                                                                             | 通過 |
| 19  | 連續申請很多次都看到同一句話                 | FE-F 同名；PROBE（同一個 Email 連送 6 次，回應位元組都相同）                                                                                                                                                        | 通過 |
| 20  | 送出中顯示進行中的指示                       | FE-R 同名（兩欄、兩顆切換鈕、語言切換停用，只送一次）                                                                                                                                                               | 通過 |
| 21  | 新密碼可切換顯示                             | FE-R 同名                                                                                                                                                                                                           | 通過 |
| 22  | 兩個密碼欄各自獨立切換                       | FE-R 同名                                                                                                                                                                                                           | 通過 |
| 23  | 密碼顯示中切換語言                           | FE-R 同名                                                                                                                                                                                                           | 通過 |
| 24  | 切換語言整頁即時更新                         | FE-R 同名；FE-F「switches the whole card…」                                                                                                                                                                         | 通過 |
| 25  | 失效面板的文字也換語言                       | FE-R 同名；E2E-R 三種寬度（英文失效面板）                                                                                                                                                                           | 通過 |
| 26  | 切換語言會清掉欄位錯誤                       | FE-R 同名；FE-F「clears the field error and the banner」                                                                                                                                                            | 通過 |
| 27  | 切換語言後回到登入頁仍是同一種語言           | FE-F 同名                                                                                                                                                                                                           | 通過 |
| 28  | 第一次來的訪客看到繁體中文                   | FE-F 同名                                                                                                                                                                                                           | 通過 |
| 29  | 記住的語言值無效時用繁體中文                 | FE-F 同名（`fr`）                                                                                                                                                                                                   | 通過 |
| 30  | 點返回登入                                   | FE-F 同名                                                                                                                                                                                                           | 通過 |
| 31  | 送出後平台沒有回應                           | FE-R 同名；FE-F「申請頁平台沒有回應時保留 Email」「申請頁收到 422 也當成平台沒有回應」；E2E-F＋（503，後端 `message` 不上畫面，焦點在橫幅）                                                                         | 通過 |
| 32  | 寄不出信也顯示同一句                         | FE-F 同名；BE-REQ `test_a_refused_queue_changes_nothing_in_the_answer_and_still_counts`；BE-UNIT `test_a_refused_queue_is_logged_without_the_recipient_or_the_link`                                                 | 通過 |
| 33  | 新密碼不符組成規則                           | FE-R 同名；BE-RED `test_a_non_compliant_password_is_refused_and_the_link_stays_usable`；PROBE                                                                                                                       | 通過 |
| 34  | 連結不能用不分原因                           | FE-R 同名；BE-CHK `test_failed_checks_look_the_same_and_carry_no_purpose`；PROBE（查不到、過期、已用、作廢的受邀者連結四種，400 位元組相同、不帶用途）                                                              | 通過 |
| 35  | 再申請讓先前的連結作廢                       | BE-FLOW `test_requesting_again_makes_the_first_mails_link_unusable`                                                                                                                                                 | 通過 |
| 36  | 每小時申請超過五次被擋                       | BE-REQ `test_the_sixth_request_within_the_hour_is_answered_but_not_mailed`；PROBE（第 6 次 202、位元組相同、沒有第 6 封信、第 5 條連結仍可用）                                                                      | 通過 |
| 37  | 連結有效期三十分鐘                           | BE-CHK `test_a_reset_link_works_until_thirty_minutes_have_passed`；BE-SVC `test_a_link_is_usable_until_the_moment_it_expires`；E2E-R 過期的重設連結                                                                 | 通過 |
| 38  | 成功面板說所有裝置會被登出                   | FE-R「重設成功顯示成功面板」；E2E-F 旅程（另一台被帶回登入頁）；VIS 04                                                                                                                                              | 通過 |
| 39  | 英文介面的所有裝置那一句                     | FE-R 同名；VIS 05                                                                                                                                                                                                   | 通過 |
| 40  | 受邀者開啟可用連結看到設定密碼文案           | FE-R 同名；E2E-R「受邀者用設定密碼連結設定密碼後登入」、E2E-R＋「受邀者連結：只送一次檢查…」；VIS 07                                                                                                                | 通過 |
| 41  | 英文介面的受邀者文案                         | FE-R 同名                                                                                                                                                                                                           | 通過 |
| 42  | 受邀者設定成功顯示設定完成                   | FE-R 同名；E2E-R 同 40；VIS 08                                                                                                                                                                                      | 通過 |
| 43  | 受邀者設定成功後所有裝置重新登入             | BE-RED `test_an_invitee_signed_in_with_google_is_signed_out_by_the_set`；畫面那一側沿用守門（`401` 帶回登入頁），E2E-F 旅程已在重設那條路驗過                                                                       | 通過 |
| 44  | 受邀者的失效連結與重設同一面板               | FE-R 同名；E2E-R 過期的受邀者連結（標題與頁籤「重設密碼」，沒有「設定密碼」）                                                                                                                                       | 通過 |
| 45  | 受邀者從失效面板重新申請收到重設信           | BE-REQ `test_an_account_without_a_local_password_still_gets_the_mail`；E2E-R＋「受邀者申請重設讓設定密碼連結作廢…」；PROBE                                                                                          | 通過 |
| 46  | 受邀者用重設連結設定成功即完成設定密碼       | BE-FLOW `test_an_invitee_who_resets_has_set_a_password_and_the_invite_link_dies`；E2E-R＋ 同上                                                                                                                      | 通過 |
| 47  | 只用 Google 登入的帳號也收到重設信           | BE-REQ 同 45；BE-FLOW `test_a_google_only_account_can_sign_in_with_the_password_it_set`；PROBE                                                                                                                      | 通過 |
| 48  | 停用中的帳號申請不寄信                       | BE-REQ `test_an_account_that_may_not_sign_in_gets_no_mail_and_no_link`；PROBE（沒有信、沒有連結列）                                                                                                                 | 通過 |
| 49  | 已匿名化的帳號申請不寄信                     | 同上                                                                                                                                                                                                                | 通過 |
| 50  | 重設密碼信是中英雙語                         | BE-UNIT `test_the_mail_is_bilingual_with_chinese_first`、`test_the_mail_holds_exactly_one_link_without_query_or_purpose`；BE-REQ `test_the_reset_mail_is_bilingual_whatever_the_page_language`；PROBE（見下方說明） | 通過 |
| 51  | 桌機能完整操作這兩頁                         | E2E-F、E2E-R「…在三種寬度都能完整操作 (desktop 1280×800)」                                                                                                                                                          | 通過 |
| 52  | 平板能完整操作這兩頁                         | 同上（tablet 768×1024）                                                                                                                                                                                             | 通過 |
| 53  | 手機能完整操作這兩頁                         | 同上（phone 375×667，含重設成功面板與英文失效面板不截斷）                                                                                                                                                           | 通過 |

第 50 列的說明：純文字內文裡，同一條連結在中文段與英文段各出現一次，HTML 也是按鈕加上可複製的網址各一次。內文裡只有**一條不同的連結**，符合「只含一條 `…#token=<權杖>` 形式的連結」。#723 的驗證信也是這種寫法（`test_registration_mail.py` 斷言 `[link, link]`），已在 self-register 驗收通過，所以這裡照同一個解讀判通過，不記成缺陷。

#### 規格 01-05 本次碰到的 3 列

| 規格書驗收標準                       | 證據                                                                                                                                                                                                                                             | 結果 |
| :----------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 申請重設密碼每小時五次               | BE-REQ `test_the_sixth_request_within_the_hour_is_answered_but_not_mailed`、`test_over_the_limit_an_account_and_no_account_look_the_same`；BE-TIME `test_requests_resume_once_an_hour_has_passed_since_the_first`；PROBE                         | 通過 |
| 密碼重設成功後所有裝置重新登入       | BE-RED `test_a_reset_signs_out_every_device_without_recording_a_logout`；E2E-F「從申請到用新密碼登入，舊的登入狀態全部失效」；PROBE（另一台 `current-session` 401 `AUTH_REQUIRED`、延續 401 `ACCOUNT_SESSION_INVALID`、`logged_out_at` 是 NULL） | 通過 |
| 受邀者設定密碼成功後所有裝置重新登入 | BE-RED `test_an_invitee_signed_in_with_google_is_signed_out_by_the_set`                                                                                                                                                                          | 通過 |

#### #719 移交

| Scenario           | 證據                                                                       | 結果 |
| :----------------- | :------------------------------------------------------------------------- | :--- |
| 點忘記密碼前往重設 | E2E-F 同名（不攔截任何請求，從登入頁點「忘記密碼？」到申請頁）；FE-RT 同名 | 通過 |

#### 06-01 移到 #728 的 4 列（只驗使用端，不計入本次覆蓋）

照 `clarification.md` §移出本次的驗收標準，這 4 列的產生與寄出由 #728 驗。本次用 `account_db.py` 產生的連結驗設定密碼頁那一側：

| 規格書驗收標準         | 使用端證據                                                                                                            | 結果                        |
| :--------------------- | :-------------------------------------------------------------------------------------------------------------------- | :-------------------------- |
| 受邀者在期限內設定密碼 | BE-CHK `test_an_invitee_link_works_for_twenty_four_hours`；E2E-R「受邀者用設定密碼連結設定密碼後登入」                | 使用端通過；端到端 → #728   |
| 開啟過期的連結         | E2E-R「過期的受邀者連結顯示同一個失效面板與重設密碼標題」；BE-CHK 24 小時那條                                         | 使用端通過；端到端 → #728   |
| 連結使用兩次           | E2E-R＋「受邀者連結：…用過再開顯示失效面板」；PROBE                                                                   | 使用端通過；端到端 → #728   |
| 重發後開啟舊連結       | E2E-R＋「受邀者申請重設讓設定密碼連結作廢…」（作廢後的受邀者連結顯示失效面板）；BE-CHK 四種失敗之一是作廢的受邀者連結 | 使用端通過；重發本身 → #728 |

#### 其他 capability 的 spec delta Scenario

| capability           | Scenario 數 | 證據                                                                                                                                                                                                                                                                                                                                                                                                                            | 結果 |
| :------------------- | :---------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| `password-reset`     | 96          | 上面 01-03 那張表，加上：端點層的欄位驗證（BE-UNIT schemas、BE-REQ `test_an_invalid_body_gets_422_and_writes_nothing`、PROBE）、回應只有用途（BE-RED `test_an_invitee_check_and_set_answer_only_the_invite_purpose`、BE-FLOW、PROBE）、權杖不進一般紀錄（BE-REQ、BE-FLOW、PROBE 掃後端 log）、回滾（BE-SVC）、兩個分頁同時送出（BE-RED，PostgreSQL 回合實際並行）、骨架與 D24（FE-R、E2E-R＋）、網址與儲存空間（FE-R、E2E-R＋） | 通過 |
| `login-session`      | 8           | BE-RED（重設、受邀者、自己的 cookie、連結不能用）；既有三條不記登出照樣通過                                                                                                                                                                                                                                                                                                                                                     | 通過 |
| `csrf-protection`    | 9           | BE-UNIT `test_the_header_name_and_the_exempt_list_are_fixed`（七條）；BE-RED、BE-CHK（舊 cookie、只收 JSON）；「帶登入 cookie 送出重設申請要帶 CSRF 標頭」由 E2E-F＋ 與 PROBE 驗（403 `CSRF_FAILED`、沒有記次、沒有信）                                                                                                                                                                                                         | 通過 |
| `auth-guard`         | 5           | FE-RT 同名五條；E2E-F＋「已登入的人開申請頁被帶去儀表板」；E2E-R＋「已登入的人點開重設連結…連結不被檢查，登出後連結仍可用」                                                                                                                                                                                                                                                                                                     | 通過 |
| `database-migration` | 9           | BE-REPO `test_password_tables_schema.py` 十條（兩種資料庫）；BE-UNIT `test_db_comments.py`（底線 8 張）；§DoD Alembic 來回                                                                                                                                                                                                                                                                                                      | 通過 |
| `frontend-routing`   | 14          | FE-RT「browser titles」「createAppRouter in a production build」；FE-R「設定密碼頁的瀏覽器標題」                                                                                                                                                                                                                                                                                                                                | 通過 |
| `frontend-i18n`      | 10          | FE-UNIT `locales.test.ts`、`index.test.ts`；FE-R「設定密碼頁的橫幅與面板不顯示後端訊息」                                                                                                                                                                                                                                                                                                                                        | 通過 |
| `self-registration`  | 7           | BE-REG（位元組與工作量相同、停用與只用 Google 收已有帳號信、雙語、唯一連結是申請頁、姓名跳脫）；BE-UNIT `test_registration_mail.py`；E2E-REG 已有帳號那條                                                                                                                                                                                                                                                                       | 通過 |
| `e2e-testing`        | 11          | E2E-F、E2E-R、E2E-REG 對應的旅程；檔案位置由 `pnpm --filter e2e test:static` 驗                                                                                                                                                                                                                                                                                                                                                 | 通過 |

#### 部分驗證

無。Q10 的行為已完整驗證，只是畫面核可在維護者手上（見開頭）。

#### spec 沒描述但實作出現的行為

1. 帶著**壞掉或過期的** `__Host-ls_at` cookie、沒有 CSRF 標頭的呼叫端送出申請，會收到 `403 CSRF_FAILED`（PROBE 實測）。`csrf-protection` 規定「帶 `__Host-ls_at` 的寫入 MUST 驗證」，所以這和 spec 一致。畫面上會顯示「平台暫時沒有回應」（`ui-design.md` 把 `403 CSRF_FAILED` 當成沒有回應）。self-register 驗收對註冊端點記錄的也是同一個行為。
2. 開頁時，守門會先打 `GET /current-session`（401），再打一次 `POST /session-refreshes`（401），之後才顯示頁面。這是 `login-auth-guard` 已經規定的行為。E2E＋ 收集錯誤時，把這兩個 401 與 StrictMode 中止的 GET 排除在外，並寫明了原因。

### Decision Table

| 系統角色／登入狀態                 | 任務成員身分 | 動作                           | 資料狀態                                                       | 輸入                                                        | 預期                                                                                  | 驗證方式                  | 結果 |
| :--------------------------------- | :----------- | :----------------------------- | :------------------------------------------------------------- | :---------------------------------------------------------- | :------------------------------------------------------------------------------------ | :------------------------ | :--- |
| 訪客（沒有 cookie）                | 不適用       | `createPasswordResetRequest`   | 啟用帳號／只用 Google／受邀者（沒有密碼）                      | 有效                                                        | 202 `{}`，作廢舊連結、寫一條 `reset` 連結、回應後寄 1 封信                            | 自動（BE、E2E）＋PROBE    | 通過 |
| 訪客                               | 不適用       | `createPasswordResetRequest`   | 沒有帳號／停用／匿名化                                         | 有效                                                        | 202，位元組相同，不寫連結、不寄信（仍記次）                                           | 自動＋PROBE               | 通過 |
| 訪客                               | 不適用       | `createPasswordResetRequest`   | 一小時內已受理 5 次（有帳號與沒有帳號）                        | 有效                                                        | 202，位元組相同，不記次、不寄信、不作廢第 5 條連結                                    | 自動＋PROBE               | 通過 |
| 訪客                               | 不適用       | `createPasswordResetRequest`   | 寄信佇列收不下／沒有設定寄信服務                               | 有效                                                        | 202，位元組相同；照樣計次；沒設定時連結只進專用管道                                   | 自動（BE）                | 通過 |
| 訪客                               | 不適用       | `createPasswordResetRequest`   | 任何                                                           | 缺值、只有空白、1025 字、多欄位、不是 JSON                  | 422 `VALIDATION_FAILED`，`errors` 逐欄位，什麼都不寫                                  | 自動＋PROBE               | 通過 |
| 訪客                               | 不適用       | `createPasswordResetRequest`   | 任何                                                           | 邊界：正規化後 255 字；`  not-an-email  `；大小寫與前後空白 | 202 不記次／202 照常受理／比對到正規化後的帳號                                        | 自動＋PROBE               | 通過 |
| 已登入（`user`）                   | 不適用       | `createPasswordResetRequest`   | 任何                                                           | 有效，沒帶／帶了 `X-CSRF-Token`                             | 403 `CSRF_FAILED`、不記次、不寄信／202                                                | E2E＋＋PROBE              | 通過 |
| 登入已失效（壞掉的 access cookie） | 不適用       | `createPasswordResetRequest`   | 任何                                                           | 有效，沒帶 CSRF                                             | 403 `CSRF_FAILED`                                                                     | PROBE                     | 通過 |
| 任何人（含帶舊 cookie）            | 不適用       | `createPasswordLinkCheck`      | 連結可用（`reset`／`invite`）                                  | 正確權杖                                                    | 200 `{"purpose": …}`，不消耗，可重複，不發 cookie                                     | 自動＋PROBE               | 通過 |
| 任何人                             | 不適用       | `createPasswordLinkCheck`      | 查不到／過期／已用／已作廢／帳號停用或匿名化                   | 1–512 字權杖                                                | 400 `ACCOUNT_LINK_UNUSABLE`，`data: null`，位元組相同，不帶用途                       | 自動＋PROBE               | 通過 |
| 任何人                             | 不適用       | `createPasswordLinkCheck`      | 任何                                                           | `{}`、空字串、513 字、多欄位 `purpose`、form-encoded        | 422                                                                                   | 自動＋PROBE               | 通過 |
| 任何人（含帶自己的 cookie）        | 不適用       | `createPasswordLinkRedemption` | 連結可用                                                       | 合格密碼                                                    | 200 `{"purpose": …}`，寫密碼、作廢其餘連結、撤銷全部登入狀態（不記登出），不發 cookie | 自動＋PROBE               | 通過 |
| 任何人                             | 不適用       | `createPasswordLinkRedemption` | 連結可用                                                       | 6 字、缺大寫、1025 字、`confirmPassword`                    | 422（`password_policy`／`extra_forbidden`），連結仍可用                               | 自動＋PROBE               | 通過 |
| 任何人                             | 不適用       | `createPasswordLinkRedemption` | 已用／作廢／過期／帳號停用；兩個請求同時送出                   | 合格密碼                                                    | 400，密碼不變；並行時恰好一個 200                                                     | 自動＋PROBE               | 通過 |
| 任何人                             | 不適用       | `createPasswordLinkRedemption` | 撤銷登入狀態那一步失敗                                         | 合格密碼                                                    | 例外往上丟，密碼、連結、登入狀態全部不變                                              | 自動（BE-SVC 兩種資料庫） | 通過 |
| 訪客                               | 不適用       | 開 `/account/forgot-password`  | 預設／送出中／成功／503／422                                   | 空白、只有空白、任意字串                                    | 表單／凍結轉圈／通用訊息／橫幅保留 Email／同 503                                      | 自動（FE、E2E＋）＋VIS    | 通過 |
| 已登入                             | 不適用       | 開 `/account/forgot-password`  | —                                                              | —                                                           | 前往儀表板，看不到表單                                                                | 自動（FE-RT、E2E＋）      | 通過 |
| 訪客                               | 不適用       | 開 `/account/reset-password#…` | 檢查中／可用（重設、受邀）／不能用／沒有回應／重試中／重新整理 | 有效、空、513 字、fragment 另帶 `purpose=invite`            | 骨架＋重設標題／兩種文案／失效面板＋重設標題／重試狀態＋重設標題／停用／失效面板      | 自動（FE、E2E＋）＋VIS    | 通過 |
| 已登入                             | 不適用       | 開 `/account/reset-password#…` | 連結可用                                                       | —                                                           | 前往儀表板，不送檢查；登出後同一條連結仍可用                                          | 自動（FE-RT、E2E＋）      | 通過 |

三個端點都不分系統角色與任務成員身分（`endpoint-authorization.mdx` 三列都寫「不檢查」），所以任務成員身分這一欄都是「不適用」。

### API 驗收（黑箱探測）

- **部署**：後端用本次的 `31bb0b49`，SQLite 放在 scratchpad，`CELERY_TASK_ALWAYS_EAGER=true`，寄信服務指向收信替身 `127.0.0.1:4319`，`PUBLIC_BASE_URL=http://localhost:5173`。設定和 e2e 預設模式相同。登入一律走真的 `POST /api/v1/sessions`，帳號用 `e2e/shared/account_db.py` 寫入（只寫帳號與一次性連結列，不發 cookie）。**沒有用任何繞過認證的方式**。
- **結果**：三支探測腳本共 69 項檢查，真正的行為全部符合 spec。第一支腳本有 6 項失敗，都是探測本身的問題，換了寫法重跑後都通過：
  - httpx 在 http 上不會送回 `Secure` 的 `__Host-` cookie，所以「登入後」的四項其實是以未登入身分送出的。第二支腳本改成自己帶 Cookie 標頭，四項都通過：登入時不帶 CSRF 送出申請回 `403 CSRF_FAILED`、不記次、不寄信；另一台在重設後回 401。
  - 延續請求沒帶 `{}` body，所以回 422。第三支腳本補上 body 後，重設前回 201，重設後回 `401 ACCOUNT_SESSION_INVALID`。
  - OpenAPI 文字比對命中的是說明文字裡的英文單字 "answer"（"the answer never reveals an account"），不是欄位。
  - 「信裡只有一條連結」：我原本數的是出現次數，見上方第 50 列的說明。
- **位元組相同**：申請端點在啟用、沒有帳號、停用、匿名化、只用 Google、受邀者六種狀態下，回應去掉 `timestamp` 與 `traceId` 後都是 `{"success":true,"code":"OK","message":"成功","data":{},…}`，沒有 `Set-Cookie`，也沒有 `Location`。第 6 次（超過上限）與正規化後 255 字的回應也一樣。檢查端點對四種不能用的連結，回應位元組相同，message 是「連結無法使用，請重新申請」。
- **遮蔽**：三個端點沒有依角色遮蔽的欄位。成功回應的 `data` 剛好是 `{}`／`{"purpose": …}`。我掃過回應，Email、姓名、`hashedPassword`、`credentialVersion`、`expiresAt`、`"id"`、權杖原文都沒有出現。後端 log 裡也沒有權杖原文與收件者 Email。
- **端點授權與常駐文件一致**：`endpoint-authorization.mdx` 第 55–57 列寫的是「系統角色不檢查、任務成員身分不檢查、無依角色遮蔽」，CSRF 放行清單是七條（含檢查與設定，不含申請）。訪客、已登入、登入已失效三種身分的實測結果都和這三列相同。
- **404 與 403**：三個端點都不是用識別碼讀資源。連結不能用時一律回同一個 400，所以不會從 status 洩漏連結或帳號存在。
- **寫入後回讀**：設定成功後，新密碼登入回 201、舊密碼回 401。DB 裡，被撤銷的 `account_session` 有 `revoked_at`，`logged_out_at` 是 NULL。停用與匿名化的帳號沒有 `account_password_token` 列。`account_password_reset_request` 對有帳號與沒有帳號的 Email 各記 5 列，第 6 次不記，正規化後 255 字的那次也不記。
- **`audit_events`**：本 repo 還沒有這張表，本 change 也沒有規定要寫稽核事件，所以不適用。

### 畫面核對（VIS）

截圖存在 scratchpad（`/private/tmp/claude-501/-Users-mandy610425-project-label-suite-oss/06c86cc0-619f-464f-88ff-58192a17dc21/scratchpad/724-acc-*.png`），桌機 1280×800，繁體中文。我逐張對照 `ui-design.md` §畫面狀態：

| 截圖                                                    | 對照                                                                                                                                                                                             | 結果                                          |
| :------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------- |
| `724-acc-02-request-success.png` 申請成功面板（A4）     | 標題「忘記密碼」、副標換成「請查看你的信箱」；綠色面板有打勾圖示、「若此電子郵件已註冊，重設連結已寄出，請查收信箱。」、前面有 ArrowLeft 的「返回登入」；畫面上沒有 Email                        | 符合                                          |
| `724-acc-04-reset-success.png` 重設成功面板（B8）       | 標題「重設密碼」、副標「密碼已更新」；打勾圖示、「密碼重設成功，請重新登入。」，下一行是「所有裝置上的登入狀態都已失效，請用新密碼重新登入。」，再來是「前往登入」；`-05-…-en.png` 是英文那一句  | 符合                                          |
| `724-acc-07-invitee-form.png` 受邀者表單（D1）          | 標題「設定密碼」、副標「設定密碼以啟用你的帳號」；新密碼欄下方常駐規則提示；確認新密碼；全寬「設定密碼」；前面有 ArrowLeft 的「返回登入」；兩欄預設遮住、各有切換鈕；畫面上沒有姓名與 Email      | 符合                                          |
| `724-acc-08-invitee-success.png` 受邀者成功面板（D2）   | 副標「密碼已設定」、「密碼設定完成，請登入。」、「前往登入」，**沒有**所有裝置那一句                                                                                                             | 符合                                          |
| `724-acc-06-dead-link.png` 失效面板（C1）               | 標題與頁籤是「重設密碼」、副標「連結無效」；紅色面板有驚嘆號圖示、「連結無法使用，請重新申請」、「重新申請」；沒有密碼欄                                                                         | 符合                                          |
| `724-acc-10-retry-R1.png` 重試狀態（UQ-3、artifact R1） | 標題與頁籤是「重設密碼」、副標「連結尚未確認」；錯誤橫幅「平台暫時沒有回應，請稍後再試。」，句子下方的橫幅內有前置 RefreshCw 的「重試」；沒有失效面板，也沒有密碼欄；`-11-…-phone.png` 是 375 寬 | 行為符合 ui-design，**待維護者確認 artifact** |

另外還有 `724-acc-01-forgot-form.png`、`-03-reset-form.png`、`-09-checking-skeleton.png`（骨架，標題「重設密碼」、沒有副標）。三種狀態的瀏覽器標題，失效、檢查中、重試都是「Label Suite — 重設密碼」（D24）。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 結果 |
| :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 本 change 只碰帳號模組，沒有任何任務類型的路徑，所以「換一種 `input_type` 加 `outputs[]` 組合」這一步不適用。程式裡唯一的「種類」是一次性連結的用途 `reset`／`invite`，定義在 `PasswordLinkPurpose` 型別與由它取出的 `PASSWORD_LINK_PURPOSES` 常數元組，CHECK 約束也取自這裡（BE-UNIT `test_password_link_purposes.py`）。`lint-imports` 的 11 個 contract 都成立（含「Modules do not import each other」），`backend/pyproject.toml` 沒有為 `app.modules.account` 新增豁免（BE-FLOW `test_the_account_module_has_no_import_exemption`）                                                                                                                                                                                                                                                                                                                     | 通過 |
| 6 測試集答案不外露 | 標記員在平台上就是 `role=user` 的已登入帳號，或者還沒登入的訪客。我用這兩種身分打過標記員到得了的每個本次端點，含成功、失敗與錯誤回應：`createPasswordResetRequest`（202、422、403）、`createPasswordLinkCheck`（200、400、422）、`createPasswordLinkRedemption`（200、400、422）。成功的 `data` 鍵集剛好是 `{}`／`{purpose}`。`openapi.json` 裡三個端點的 request 與 response schema 都沒有任務、資料集、標記或答案欄位（BE-FLOW `test_the_three_operations_have_no_task_field`；PROBE）。寄信工作參數的鍵集只有信件識別碼與內容欄位（BE-FLOW）。重設密碼信的內文也沒有這類字樣。畫面方面，E2E-R＋ 確認權杖不在網址、歷史紀錄、`localStorage`、`sessionStorage`、`document.cookie`，`__Host-ls_at`／`__Host-ls_rt` 是 `httpOnly`、`document.cookie` 讀不到，頁面上也沒有帳號 Email。前端 build 產物裡沒有 `groundTruth`、`goldAnswer`、`testSet` 之類的字串 | 通過 |

### DoD

全部在 `7356eeaf`（= `31bb0b49` 加本次 e2e）上跑。工具版本：Python 3.12、uv、Node 22.23（`package.json` 宣告 `>=26`，pnpm 有警告但能執行，和 CI 的 Node 26 不同）、pnpm 10.18、Playwright 1.65、PostgreSQL 16（docker `postgres:16`，資料庫名 `labels`，port 55724）、semgrep 1.186.0（docker）。

| #   | 項目                                      | 指令與結果摘要                                                                                                                                                                                                                                                                                                                                           | 結果 |
| :-- | :---------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 1   | 每個 Scenario 都驗證通過                  | 見 §Scenario 結果；Q10 待畫面核可                                                                                                                                                                                                                                                                                                                        | 通過 |
| 2   | 後端 pytest（SQLite）                     | `cd backend && uv run pytest`：exit 0，**1874 passed、5 skipped**（這 5 個只在 PostgreSQL 跑）                                                                                                                                                                                                                                                           | 通過 |
| 3   | 後端 pytest（PostgreSQL）                 | `TEST_DATABASE_URL=postgresql+asyncpg://…@127.0.0.1:55724/labels uv run pytest -rs`：exit 0，**1879 passed、0 skipped**                                                                                                                                                                                                                                  | 通過 |
| 4   | Alembic 來回（SQLite）                    | `upgrade head → downgrade base → upgrade head → downgrade -1 → upgrade head`：exit 0，`alembic current` 是 `93afc46933b9 (head)`                                                                                                                                                                                                                         | 通過 |
| 5   | Alembic 來回（PostgreSQL）                | 同上，加 `DATABASE_URL=postgresql+asyncpg://…/alembic_acc`：exit 0，`93afc46933b9 (head)`                                                                                                                                                                                                                                                                | 通過 |
| 6   | 後端靜態檢查                              | `lint-imports`：11 kept、0 broken；`ruff check`：All checks passed；`ruff format --check`：203 files already formatted；`mypy --strict app`：66 files，no issues                                                                                                                                                                                         | 通過 |
| 7   | 後端契約漂移                              | `uv run python -m app.scripts.export_openapi` 之後，`git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json` exit 0，`git status` 乾淨。共 13 個 operation，新增的 `createPasswordResetRequest`（202）、`createPasswordLinkCheck`（200／400）、`createPasswordLinkRedemption`（200／400）與 `api-contract.md` §端點總覽相符 | 通過 |
| 8   | 前端全套與契約漂移                        | `pnpm --filter frontend lint && typecheck && test && build`：exit 0，**86 個測試檔、1219 tests passed**，build 成功。`pnpm --filter frontend api:generate` 之後，`frontend/src/api/generated` 沒有差異                                                                                                                                                   | 通過 |
| 9   | e2e 全套                                  | `pnpm --filter e2e test`（預設模式：自起後端、Vite 與收信替身）：exit 0，**173 passed**（含 setup 1 條；本次新增 10 條），0 failed、0 flaky。`pnpm --filter e2e test:static`：26 pass                                                                                                                                                                    | 通過 |
| 10  | `check:er`、`check:specs`、`test:scripts` | 三者都 exit 0；`test:scripts` 699 pass                                                                                                                                                                                                                                                                                                                   | 通過 |
| 11  | semgrep（CI 的三個步驟）                  | docker `semgrep/semgrep:1.186.0`：`semgrep --test .semgrep/` 7/7 passed；`semgrep scan --error --config .semgrep/label-suite.yml backend/ frontend/ e2e/` 2 rules、328 files、0 findings；`semgrep scan --error --x-ignore-semgrepignore-files --config .semgrep/test-boundaries.yml backend/` 5 rules、57 files、0 findings；三步都 exit 0              | 通過 |
| 12  | 後端與前端都能 build 並啟動               | 前端 build 見第 8 列；e2e 與 PROBE 實際起了後端、Vite 與收信替身                                                                                                                                                                                                                                                                                         | 通過 |
| 13  | 文件同步                                  | `endpoint-authorization.mdx`（三列與開頭段）、`error-codes.mdx`、`backend-modules.mdx`、`frontend-routes.mdx`、`data-table-dictionary.mdx`、`database-schema.er.json`、ADR-003 決策紀錄都已依實作校正，`check:specs` 與 `check:er` 通過。本機 NoteCraft 建置依 tasks 規定不在 worktree 跑，以 CI `docs-site` 為證據                                      | 通過 |

### 人工驗收步驟（留作紀錄）

1. **啟動**（Lite 層，**不要**設 `DATABASE_URL`；開三個終端機，都從 repo 根目錄開始）：
   - 收信替身（取代真的寄信服務，信不會寄出去）：`node e2e/shared/mail-stub/server.ts --host 127.0.0.1 --port 4319`。位址是 `http://127.0.0.1:4319`，`curl http://127.0.0.1:4319/health` 回 `{"status":"ok"}`。
   - 後端：`cd backend && uv run alembic upgrade head && CORS_ALLOWED_ORIGINS=http://localhost:5173 CELERY_TASK_ALWAYS_EAGER=true RESEND_API_KEY=local-placeholder MAIL_FROM='Label Suite <no-reply@example.com>' RESEND_API_BASE_URL=http://127.0.0.1:4319 PUBLIC_BASE_URL=http://localhost:5173 uv run uvicorn app.main:create_app --factory --host localhost --port 8000`。後端位址是 `http://localhost:8000`，`curl http://localhost:8000/api/v1/health` 的 `data.status` 是 `ok`。SQLite 在預設位置 `backend/data/label_suite.db`。
   - 前端：`VITE_API_BASE_URL=http://localhost:8000 pnpm --filter frontend dev --host localhost --port 5173`，網址是 `http://localhost:5173`。
2. **用什麼身分登入、怎麼產生連結**（以下指令都在 `backend/` 下執行，不設 `SQLITE_PATH`，這樣會和後端寫同一個預設資料庫）：
   - **訪客**：不登入，用乾淨的瀏覽器視窗或無痕視窗。
   - **一般帳號（有密碼）**：`PYTHONPATH=. uv run python ../e2e/shared/account_db.py add --email member@example.com --name 王小明`，然後從標準輸入打一組密碼（至少 8 字，含大寫、小寫與數字）。密碼不會寫進任何檔案。
   - **只用 Google 登入的帳號**：`… account_db.py add --email google@example.com --name 谷歌 --no-local-password --google-subject g-1`（不讀密碼）。
   - **停用／匿名化的帳號**：`add` 再加 `--inactive` 或 `--anonymized`。
   - **受邀者連結**：`PYTHONPATH=. uv run python ../e2e/shared/account_db.py invite --email invitee@example.com --name 受邀者`。輸出是 `{"email": …, "token": …}`；開 `http://localhost:5173/account/reset-password#token=<token>`。
   - **過期的連結**：`… account_db.py expire-link --email expired@example.com --name 過期 --purpose reset`（或 `--purpose invite`），開法同上。每次都要換一個新的 Email，因為這個指令會新建帳號。
   - **重設連結**：在申請頁送出 Email 之後讀信：`curl 'http://127.0.0.1:4319/messages?to=member@example.com'`。在 `text` 裡找 `http://localhost:5173/account/reset-password#token=…`（中文段與英文段是同一條），複製整條，在**新分頁**開啟。
3. **要點開的畫面**：
   - `http://localhost:5173/account/login` → 點「忘記密碼？」→ `/account/forgot-password`
   - 重設連結、受邀者連結、過期連結 → `/account/reset-password`
4. **每一步預期看到什麼**：
   - 申請頁：卡片標題「忘記密碼」，副標「輸入你的電子郵件，我們將寄送重設連結」，有 Email 欄、「寄送重設連結」，以及前面有左箭頭的「返回登入」。
   - 什麼都不填就送出：Email 欄下方出現「請輸入電子郵件」，網路面板沒有 `POST /api/v1/password-reset-requests`。
   - 用 `member@example.com` 送出：副標變成「請查看你的信箱」，綠色面板寫「若此電子郵件已註冊，重設連結已寄出，請查收信箱。」，畫面上**沒有**你填的 Email。改用沒註冊過的 Email，或停用、匿名化的帳號送出，畫面**一字不差**，但替身收不到信。
   - 信：主旨是「重設你的 Label Suite 密碼 / Reset your Label Suite password」，先中文後英文。沒有寫幾分鐘內有效，也沒有姓名。
   - 開重設連結：網址列的 `#token=…` 立刻消失。先短暫顯示骨架，再出現「新密碼」「確認新密碼」兩欄，新密碼下方常駐「至少 8 個字元，含大寫英文、小寫英文與數字」，按鈕是「更新密碼」。
   - 設定成功：副標「密碼已更新」，面板寫「密碼重設成功，請重新登入。」，下一行寫「所有裝置上的登入狀態都已失效，請用新密碼重新登入。」，再來是「前往登入」。如果另一個瀏覽器原本用這個帳號登入著，它下一次操作會被帶回登入頁。
   - 開受邀者連結：標題與按鈕都是「設定密碼」，副標「設定密碼以啟用你的帳號」。成功後寫「密碼設定完成，請登入。」，**沒有**所有裝置那一句。
5. **刻意要試的失敗路徑**：
   - 同一條連結開第二次（在新分頁開）、開過期的連結、開受邀者過期連結：都顯示同一個面板，卡片標題「重設密碼」、副標「連結無效」、紅色面板「連結無法使用，請重新申請」與「重新申請」，瀏覽器分頁標題是「Label Suite — 重設密碼」。畫面上**不會**說是過期還是用過，受邀者也**不會**看到「設定密碼」。點「重新申請」回到申請頁。
   - 同一個 Email 申請兩次，開**第一封**的連結：顯示失效面板；第二封的連結才能用。
   - 同一個 Email 一小時內申請 6 次：畫面每次都一樣，替身只收到 5 封。
   - 受邀者先在申請頁申請重設，再開原本的受邀者連結：顯示失效面板。用重設信的連結設定成功後，可以用新密碼登入。
   - 已登入時開申請頁或重設連結：直接到儀表板。登出後同一條重設連結仍然能用。
   - 密碼欄填 `Ab1cde` 送出：顯示「密碼至少需 8 個字元，含大寫英文、小寫英文與數字」，沒有送出請求。兩欄不同：只有確認欄顯示「密碼不一致」。
   - **重試狀態（Q10，待維護者確認 artifact）**：開連結**之前**，先在 DevTools › Network 勾「Offline」，然後開連結。預期看到：標題「重設密碼」、副標「連結尚未確認」，紅色橫幅寫「平台暫時沒有回應，請稍後再試。」，句子下方的同一個橫幅裡有前面帶循環箭頭圖示的「重試」。用受邀者連結試，標題也是「重設密碼」。取消 Offline 再按「重試」，會進表單；受邀者連結這時才變成「設定密碼」。如果在重試狀態按重新整理，會顯示失效面板、不會重送，但連結其實還能用（在新分頁重開就能用）。
   - 送出時斷線：用 Offline 送出申請或設定，橫幅寫「平台暫時沒有回應，請稍後再試。」，已填的內容都還在，可以再按送出。
   - 直接打 API：`curl -s -X POST http://localhost:8000/api/v1/password-reset-requests -H 'Content-Type: application/json' -d '{"email":"nobody@example.com"}'`，預期回 202，`data` 是 `{}`；換成有帳號的 Email，除了 `timestamp` 與 `traceId` 之外一字不差。
6. **收尾**：三個終端機都按 Ctrl-C。收信替身的信只存在記憶體裡，停掉就沒了。`account_db.py` 建的帳號都寫在 `backend/data/label_suite.db`；要清掉，就刪掉這個檔案再跑 `uv run alembic upgrade head`。這會清掉本機所有資料，**請先確認**。

### 缺陷

無產品缺陷。

需要維護者注意的事項（不是缺陷）：

1. **Q10 重試狀態待畫面核可**：tasks 9.1 沒勾，PR 在維護者確認 artifact 前不合併（見開頭）。
2. 第 50 列「只含一條連結」，我照 #723 驗證信的先例解讀為一條不同的連結，同一條在中英兩段各出現一次。如果維護者的本意是整封信只能出現一次，那要回到規格 01-03 第 12 條與 `system-design.md` §重設密碼信 修改，並同時影響 #723 的驗證信。

### 本次新增的 e2e

`7356eeaf`：`test: cover reset request states, D24 retry and CSRF in e2e (#724)`

- `e2e/account/forgot-password.spec.ts`，新增 5 條：
  - 只送一次申請，body 是去掉空白的 Email；沒有失敗請求，也沒有 JS 錯誤
  - 送出中凍結、只送一次；503 顯示我們的句子並保留 Email
  - 已登入的人開申請頁
  - 帶登入 cookie、沒有 CSRF 標頭時回 403、不寄信；沒有 cookie 時照常受理
  - 有帳號與沒有帳號，回應位元組相同
- `e2e/account/reset-password.spec.ts`，新增 5 條：
  - 受邀者連結的請求合約、連結值不留存、cookie 是 httpOnly、用過再開顯示失效面板
  - 檢查中與檢查沒有回應都用重設標題，重試後才換成受邀者文案（D24、Q10）
  - 重試仍連不上時留在重試狀態
  - 已登入的人點開重設連結
  - 受邀者經重設連結完成設定密碼，原本的受邀者連結作廢

## 維護者確認（2026-11-29）

維護者於 2026-11-29 確認 Q10 重試狀態的 artifact（https://claude.ai/artifact/6Hb2kG6X8mLkMKBUqF6jN4 的 R1、R2、R4）；tasks 9.1 已勾，合併閘門解除。

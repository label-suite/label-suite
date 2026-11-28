## 驗收：self-register

結論：**通過**

實作驗收在 `b61cf1eb`（`feat/self-register`），之後只多了 backend-developer 修正測試寫法的 `e35d2f6a`（只改 `backend/tests/integration/test_registration_verification_links.py`），另加本次補的 e2e（`e2e/account/register.spec.ts`、`e2e/account/verify-email.spec.ts`）。spec delta 的 191 個 Scenario、規格 01-02 §驗收標準的 71 列，以及 #719 移交的四組 01-01 Scenario，都已驗證通過，沒有產品缺陷。

有一項要先說明：CI 的 `semgrep` job 在 `b61cf1eb` 上沒過。原因是 `.semgrep/test-boundaries.yml` 擋下了 `backend/tests/integration/test_registration_verification_links.py:159` 用 monkeypatch 改 `UserRepository.get_by_email` 的寫法，這是測試寫法的問題，不是產品行為的問題。backend-developer 已在 `e35d2f6a` 修正。我在 `e35d2f6a` 加本次 e2e 的工作區上重跑了 CI 的三個 semgrep 步驟，也重跑了那個檔案的兩種資料庫測試，見 DoD 第 3、11 列。

### 證據來源與代號

| 代號       | 來源                                                                                                                                                                                  | 層                                  |
| :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------- |
| BE-sub     | `backend/tests/integration/test_registration_submit.py`                                                                                                                               | integration（真實路由、真 test DB） |
| BE-paths   | `backend/tests/integration/test_registration_submit_paths.py`                                                                                                                         | integration                         |
| BE-time    | `backend/tests/integration/test_registration_submit_timing.py`                                                                                                                        | integration                         |
| BE-ver     | `backend/tests/integration/test_registration_verification.py`                                                                                                                         | integration                         |
| BE-links   | `backend/tests/integration/test_registration_verification_links.py`                                                                                                                   | integration                         |
| BE-rules   | `backend/tests/integration/test_registration_verification_rules.py`                                                                                                                   | integration                         |
| BE-schema  | `backend/tests/integration/test_registration_request_schema.py`                                                                                                                       | integration（兩種資料庫）           |
| BE-startup | `backend/tests/integration/test_mail_settings_startup.py`                                                                                                                             | integration（真的起 uvicorn）       |
| BE-unit    | `backend/tests/unit/test_registration_{schemas,service,mail,policy,errors}.py`、`test_public_base_url.py`、`test_mail_transport.py`、`test_db_comments.py`、`test_session_service.py` | unit                                |
| FE-R       | `frontend/src/features/auth/register-view.test.tsx`                                                                                                                                   | integration（RTL 加 MSW）           |
| FE-V       | `frontend/src/features/auth/verify-email-view.test.tsx`                                                                                                                               | integration（RTL 加 MSW）           |
| FE-router  | `frontend/src/app/router.test.tsx`                                                                                                                                                    | integration                         |
| FE-i18n    | `frontend/src/lib/i18n/index.test.ts`、`locales.test.ts`                                                                                                                              | unit                                |
| E2E-R      | `e2e/account/register.spec.ts`（**＋** 表示本次驗收新增的旅程）                                                                                                                       | e2e（真前後端加收信替身）           |
| E2E-V      | `e2e/account/verify-email.spec.ts`（**＋** 同上）                                                                                                                                     | e2e                                 |
| E2E-L      | `e2e/account/login-page.spec.ts`                                                                                                                                                      | e2e                                 |
| E2E-G      | `e2e/account/session-guard.spec.ts`、`e2e/app-shell/sidebar.spec.ts`、`e2e/dashboard/dashboard.spec.ts`、`e2e/system-health/dev-pages.spec.ts`                                        | e2e                                 |
| E2E-static | `e2e/static/e2e-static-checks.test.mjs`、`mail-stub.test.mjs`                                                                                                                         | node test                           |
| CI-compose | `.github/workflows/ci.yml` 的 compose 靜態斷言（`jq` 檢查兩份編排檔），由 `scripts/tests/ci-workflow.test.mjs` 鎖住                                                                   | CI                                  |
| PROBE      | 本次驗收的黑箱 API 探測：對真實後端以 httpx 打 HTTP，走真的 `createSession` 登入，共 86 項檢查（見 §API 驗收）                                                                        | 手動（驗收者）                      |
| VIS        | 落地頁重試狀態的截圖與計算後樣式，對照維護者核可的 artifact（見 §重試狀態的畫面核對）                                                                                                 | e2e ＋ 目視                         |

### Scenario 結果

#### 規格 01-02 §驗收標準（71 列）

| #   | 規格書驗收標準（= spec delta Scenario 名稱） | 證據                                                                                                                                                                 | 結果 |
| :-- | :------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 1   | 註冊頁顯示四個欄位與返回登入                 | FE-R；E2E-L「點前往註冊」；E2E-R 三種寬度＋                                                                                                                          | 通過 |
| 2   | 語言切換鈕只顯示代號                         | FE-R                                                                                                                                                                 | 通過 |
| 3   | 任一欄沒填就送出                             | FE-R（it.each）；BE-unit `test_every_field_is_required`；PROBE V                                                                                                     | 通過 |
| 4   | 姓名只填空白字元                             | FE-R；BE-unit `test_a_name_of_only_spaces_counts_as_empty`；PROBE V                                                                                                  | 通過 |
| 5   | Email 格式不合法                             | FE-R；BE-unit `test_an_email_without_the_shape_is_refused_with_email_shape`；PROBE V                                                                                 | 通過 |
| 6   | Email 前後空白不影響檢查                     | FE-R；BE-unit `test_surrounding_spaces_do_not_affect_the_email_check`；PROBE A1（送出 `"  USER@… "`，回正規化值）                                                    | 通過 |
| 7   | 密碼不符組成規則                             | FE-R；BE-sub `test_a_password_without_the_composition_is_refused_by_the_backend`；PROBE V                                                                            | 通過 |
| 8   | 密碼長度夠但缺大寫                           | FE-R；BE-unit；PROBE V                                                                                                                                               | 通過 |
| 9   | 兩次密碼不一致                               | FE-R「兩次密碼不一致: marks the confirmation only」                                                                                                                  | 通過 |
| 10  | 多個欄位同時出錯                             | FE-R；BE-unit `test_several_fields_wrong_at_once_are_all_listed`                                                                                                     | 通過 |
| 11  | 密碼規則常駐顯示                             | FE-R；E2E-R 三種寬度＋（規則文字可見）                                                                                                                               | 通過 |
| 12  | 重新輸入就清掉錯誤                           | FE-R                                                                                                                                                                 | 通過 |
| 13  | 姓名超過一百字                               | FE-R；BE-unit `test_a_name_of_100_characters_is_accepted_and_101_is_refused`；PROBE V（101 → 422、100 → 202）                                                        | 通過 |
| 14  | 送出後沒有回應保留已填                       | FE-R；E2E-R「送出後平台沒有回應保留已填 (connection dropped)」＋                                                                                                     | 通過 |
| 15  | 送出成功顯示驗證信已寄出                     | FE-R；E2E-R「從登入頁前往註冊…」、「送出註冊只打一次端點…」＋（四欄停用、值保留）                                                                                    | 通過 |
| 16  | 已有帳號的 Email 看不出差別                  | FE-R；BE-paths `test_both_paths_answer_the_same_bytes_and_do_the_same_work`；BE-unit `test_every_email_path_makes_the_same_calls_in_the_same_order`；E2E-R；PROBE A2 | 通過 |
| 17  | 送出表單不建立帳號                           | BE-sub `test_submitting_twice_creates_no_account`；PROBE A1（送出後 `users` 沒有這一列）                                                                             | 通過 |
| 18  | 點驗證連結後帳號才建立                       | BE-ver `test_a_usable_link_creates_the_account_and_answers_201`；E2E-V；PROBE R（`role=user`、`is_active=1`）                                                        | 通過 |
| 19  | 點驗證連結後直接進儀表板                     | FE-V；E2E-V「從登入頁註冊、點信裡的連結進入儀表板…」                                                                                                                 | 通過 |
| 20  | 驗證連結不能用時的訊息                       | BE-ver `test_every_unusable_link_answers_the_same_bytes`、`test_the_unusable_message_follows_the_request_language`；FE-V；E2E-V；PROBE R                             | 通過 |
| 21  | 註冊頁沒有選角色的地方                       | FE-R；BE-sub `test_a_role_or_a_confirmation_password_is_refused`；PROBE V（`role` → 422）、R（建立的帳號 `role=user`）                                               | 通過 |
| 22  | 送出中按鈕停用                               | FE-R（連點只送一次、同一 tick 送兩次也只送一次）；E2E-R＋（真實旅程只有一次 `POST /registrations`）                                                                  | 通過 |
| 23  | 切換語言清掉所有錯誤                         | FE-R                                                                                                                                                                 | 通過 |
| 24  | 切換語言整頁即時更新                         | FE-R                                                                                                                                                                 | 通過 |
| 25  | 切換語言後回到登入頁仍是同一種語言           | FE-R；E2E-L「切換語言後到註冊頁仍是同一種語言 / 從註冊頁回到登入頁仍是同一種語言」                                                                                   | 通過 |
| 26  | 第一次來的訪客看到繁體中文                   | FE-R（en-US 瀏覽器）；E2E 預設 locale zh-TW 下全部旅程                                                                                                               | 通過 |
| 27  | 記住的語言值無效時用繁體中文                 | FE-R（`ja`）                                                                                                                                                         | 通過 |
| 28  | 密碼可切換顯示                               | FE-R                                                                                                                                                                 | 通過 |
| 29  | 兩個密碼欄各自獨立切換                       | FE-R                                                                                                                                                                 | 通過 |
| 30  | 密碼顯示中切換語言                           | FE-R                                                                                                                                                                 | 通過 |
| 31  | 點返回登入                                   | FE-R；E2E-L（從註冊頁點 `Sign in` 回登入頁）                                                                                                                         | 通過 |
| 32  | 送出後平台沒有回應                           | FE-R；E2E-R＋（連線中斷、503 兩種）                                                                                                                                  | 通過 |
| 33  | 兩人同時用同一個 Email 註冊                  | BE-links `test_two_tabs_posting_one_link_together_create_one_account`、`test_hitting_the_unique_email_at_insert_rolls_back_and_is_unusable`；BE-schema 唯一索引      | 通過 |
| 34  | 沒有設定寄信服務時註冊頁顯示說明卡           | FE-R；E2E-R「沒有設定寄信服務時註冊頁顯示說明卡…」＋                                                                                                                 | 通過 |
| 35  | 說明卡上沒有註冊表單                         | FE-R；E2E-R＋                                                                                                                                                        | 通過 |
| 36  | 說明卡點回到登入                             | FE-R；E2E-R＋                                                                                                                                                        | 通過 |
| 37  | 說明卡的文字隨語言切換                       | FE-R                                                                                                                                                                 | 通過 |
| 38  | 沒有設定寄信服務時繞過畫面的註冊被拒絕       | BE-sub `test_without_mail_every_parseable_submission_gets_409`；PROBE N（409、zh／en 訊息、DB 沒有任何列）                                                           | 通過 |
| 39  | 沒有設定寄信服務時已登入者開註冊頁前往儀表板 | FE-router；E2E-R＋                                                                                                                                                   | 通過 |
| 40  | 有設定寄信服務時註冊頁照舊                   | FE-R；E2E-L、E2E-R（真實後端有設定寄信服務）                                                                                                                         | 通過 |
| 41  | 寄信服務後來被拿掉時已寄出的連結仍可用       | BE-ver `test_a_mailed_link_still_works_after_the_mail_service_is_removed`；PROBE G（沒有寄信的部署，驗證端點回 400 不是 409）                                        | 通過 |
| 42  | 讀不到寄信設定時先顯示表單                   | FE-R；E2E-R「讀取設定中只顯示骨架，讀不到寄信設定時先顯示表單」＋                                                                                                    | 通過 |
| 43  | 讀不到寄信設定而部署沒有寄信服務時送出被拒   | FE-R；E2E-R＋                                                                                                                                                        | 通過 |
| 44  | 同一個 Email 每小時第六次不寄信              | BE-paths `test_the_sixth_submission_within_the_hour_is_answered_but_not_mailed`；BE-unit；PROBE L（第 6 次 202、信件數停在 5）                                       | 通過 |
| 45  | 超過上限時已有帳號的 Email 看不出差別        | BE-paths `test_over_the_limit_both_paths_still_look_the_same`；PROBE L                                                                                               | 通過 |
| 46  | 停用中的帳號也收到已有帳號的信               | BE-paths `test_an_inactive_or_google_only_account_gets_the_existing_account_mail`                                                                                    | 通過 |
| 47  | 只用 Google 登入的帳號也收到已有帳號的信     | 同上；BE-unit `test_the_inactive_and_the_google_only_account_get_the_same_mail`                                                                                      | 通過 |
| 48  | 驗證信同時有中文與英文                       | BE-paths `test_the_verification_mail_is_bilingual_whatever_the_page_language`；BE-unit；PROBE A4                                                                     | 通過 |
| 49  | 已有帳號的信同時有中文與英文                 | BE-paths；BE-unit；PROBE A4                                                                                                                                          | 通過 |
| 50  | 無法受理寄信時顯示平台沒有回應               | BE-paths `test_a_refused_queue_answers_503_and_keeps_no_row_on_both_paths`；FE-R；E2E-R「…(503 queue unavailable)」＋                                                | 通過 |
| 51  | 無法受理寄信時已有帳號的 Email 看不出差別    | BE-paths（兩條路一樣）；FE-R（畫面不看回應內容）                                                                                                                     | 通過 |
| 52  | 英文介面的平台沒有回應顯示英文那句           | FE-R                                                                                                                                                                 | 通過 |
| 53  | 信最後寄不到時不另外通知                     | BE-paths `test_a_mail_that_finally_fails_does_not_change_the_accepted_submission`；FE-R（受理後不再送任何請求）                                                      | 通過 |
| 54  | 驗證連結有效期三十分鐘                       | BE-rules `test_a_link_works_until_just_before_thirty_minutes`、`test_a_link_is_unusable_from_thirty_minutes_on`                                                      | 通過 |
| 55  | 同一個驗證連結點兩次                         | BE-links `test_a_second_post_of_the_same_link_is_unusable_and_replays_no_session`；E2E-V；PROBE R                                                                    | 通過 |
| 56  | 再送出讓先前的驗證連結作廢                   | BE-links `test_a_resubmission_leaves_only_the_newest_link_usable`；E2E-V「再送出讓先前的驗證連結作廢…」＋；PROBE L                                                   | 通過 |
| 57  | 帳號建立後同一個 Email 的其他連結都不能用    | BE-links `test_once_the_account_exists_no_other_link_for_the_email_works`                                                                                            | 通過 |
| 58  | 點連結時那個 Email 已經有帳號                | BE-ver `test_a_link_whose_email_got_an_account_meanwhile_is_unusable`                                                                                                | 通過 |
| 59  | 從失效面板重新註冊                           | FE-V；E2E-V＋（真的點「重新註冊」，到達註冊頁並看到表單）                                                                                                            | 通過 |
| 60  | 失效面板的按鈕隨語言切換                     | FE-V；E2E-V「落地頁沒有回應的文字隨語言切換…」＋（重新整理後 `Sign up again`）                                                                                       | 通過 |
| 61  | 已登入者點驗證連結照常建立帳號               | BE-links `test_a_new_account_replaces_this_devices_session_only`；E2E-V「已登入者點驗證連結照常建立帳號…」＋；PROBE R                                                | 通過 |
| 62  | 落地頁平台沒有回應時可以重試                 | FE-V；E2E-V「落地頁平台沒有回應時顯示重試狀態…」＋；VIS                                                                                                              | 通過 |
| 63  | 落地頁點重試再檢查一次                       | FE-V；E2E-V＋（第二次 POST 建立帳號並進儀表板，總共兩次 POST）                                                                                                       | 通過 |
| 64  | 重試中按鈕停用                               | FE-V `重試中按鈕停用`（停用、轉圈、焦點移到橫幅、只送一次）                                                                                                          | 通過 |
| 65  | 重試時連結已不能用                           | FE-V                                                                                                                                                                 | 通過 |
| 66  | 重試後平台仍沒有回應                         | FE-V                                                                                                                                                                 | 通過 |
| 67  | 重新整理不會重試                             | FE-V；E2E-V＋（重新整理後沒有任何 POST；之後在新分頁開同一條連結仍建立帳號，證明先前沒有建立）                                                                       | 通過 |
| 68  | 落地頁沒有回應的文字隨語言切換               | FE-V；E2E-V＋（`Link not yet confirmed`、`Try again`）                                                                                                               | 通過 |
| 69  | 桌機能完整操作註冊頁                         | E2E-R「註冊頁在三種寬度都能完整操作 (desktop 1280×800)」＋                                                                                                           | 通過 |
| 70  | 平板能完整操作註冊頁                         | E2E-R「… (tablet 768×1024)」＋                                                                                                                                       | 通過 |
| 71  | 手機能完整操作註冊頁                         | E2E-R「… (phone 375×667)」＋（沒有左右捲動、控制項都在卡片內、高度沒有被擠壓、trial click 沒有被遮擋）                                                               | 通過 |

（上表 71 列與規格表一一對應、順序相同；規格表每一列都有一條同名的 spec delta Scenario，名稱逐字相符，沒有脫節。）

#### #719 移交的四組 01-01 Scenario

| Scenario（01-01）                                     | 部署條件                                   | 證據                                                                                     | 結果 |
| :---------------------------------------------------- | :----------------------------------------- | :--------------------------------------------------------------------------------------- | :--- |
| 點前往註冊                                            | 真實後端，有設定 Google 與寄信服務，不攔截 | E2E-L「點前往註冊」：到達 `/account/register` 並看到四欄與「建立帳號」（不再是 partial） | 通過 |
| 切換語言後到註冊頁仍是同一種語言                      | 同上                                       | E2E-L「切換語言後到註冊頁仍是同一種語言 / 從註冊頁回到登入頁仍是同一種語言」             | 通過 |
| 從註冊頁回到登入頁仍是同一種語言                      | 同上                                       | 同上                                                                                     | 通過 |
| 桌機／平板／手機能完整操作登入頁（Google 與前往註冊） | 同上；1280×800、768×1024、375×667          | E2E-L「三種寬度都看得到並點得到 Google 與前往註冊」×3；「真實後端回報兩個開關都開」      | 通過 |

#### 其他 capability 的 spec delta Scenario

| capability         | Scenario                                                                                                                                   | 證據                                                                                                                                                                                                                        | 結果 |
| :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| auth-guard         | 已登入的人開登入頁直接進儀表板                                                                                                             | E2E-G `session-guard.spec.ts`                                                                                                                                                                                               | 通過 |
| auth-guard         | 已登入的人開註冊頁直接進儀表板                                                                                                             | FE-router；E2E-R＋                                                                                                                                                                                                          | 通過 |
| auth-guard         | 沒有設定寄信服務時已登入者開註冊頁前往儀表板                                                                                               | FE-router；E2E-R＋                                                                                                                                                                                                          | 通過 |
| auth-guard         | 已登入的人開驗證連結落地頁不被帶走                                                                                                         | FE-router；E2E-V＋（已登入的那一台開連結，落地頁照常送出驗證）                                                                                                                                                              | 通過 |
| auth-guard         | 未登入的人開驗證連結落地頁不被帶回登入頁                                                                                                   | FE-router；E2E-V                                                                                                                                                                                                            | 通過 |
| container-runtime  | 範例檔不含可用的 secret、允許來源涵蓋本機與前端容器、`.env` 不進版控也不進映像、列出 `FORWARDED_ALLOW_IPS`、說明 `AUTH_SECRET` 兩層        | 直接檢查：`.env.example` 有值的只有非 secret 的 8 個變數（`CORS_ALLOWED_ORIGINS=http://localhost:5173,http://localhost:8080` 等）；`.gitignore` 與 `backend/.dockerignore` 都排除 `.env`                                    | 通過 |
| container-runtime  | 範例檔說明寄信與佇列設定、說明信中連結的對外網址、說明寄信服務位址只供非正式層                                                             | 直接檢查 `.env.example` 的 `RESEND_API_KEY`／`MAIL_FROM`／`PUBLIC_BASE_URL`／`REDIS_URL`／`# RESEND_API_BASE_URL` 段落                                                                                                      | 通過 |
| csrf-protection    | 放行清單不需 CSRF 標頭；已登入時再送登入不被擋                                                                                             | 既有 `test_csrf.py`、`test_csrf_middleware.py`（放行清單改為五條）                                                                                                                                                          | 通過 |
| csrf-protection    | 已登入時點驗證連結不被 CSRF 擋下                                                                                                           | BE-links；PROBE R（帶登入 cookie、沒有 `X-CSRF-Token` → 201）；E2E-V＋                                                                                                                                                      | 通過 |
| csrf-protection    | 帶登入 cookie 送出註冊要帶 CSRF 標頭；沒有登入 cookie 不驗                                                                                 | BE-sub 兩個 CSRF 測試；PROBE S（沒帶標頭 → 403 `CSRF_FAILED`，帶了 → 202；失效的 cookie 也是 403）                                                                                                                          | 通過 |
| database-migration | 升到最新後有表且沒有資料；約束名稱兩種資料庫相同；同一 Email 只能一筆可用；權杖雜湊不得重複且姓名有長度限制；降回時只刪這張表              | BE-schema 九個測試（SQLite 與 PostgreSQL 兩輪都跑）；DoD 第 4、5 列 Alembic 來回                                                                                                                                            | 通過 |
| database-migration | 資料表集合為空、缺少已落地的表、有模型檔的模組沒登錄模型時失敗；新增資料表不必修改檢查                                                     | BE-unit `test_db_comments.py`（`test_an_empty_metadata_fails_the_load_guard`、`test_a_missing_landed_table_is_named`、`test_every_models_module_registers_a_mapper`、`test_models_are_loaded_and_cover_the_landed_tables`） | 通過 |
| e2e-testing        | e2e 自起的後端帶寄信、Google 與收信替身的設定；對準容器入口時不起收信替身；旅程檔依模組與頁面放置                                          | E2E-static（23 個斷言）                                                                                                                                                                                                     | 通過 |
| e2e-testing        | 真實後端回報兩個開關都開；三種寬度都看得到並點得到 Google 與前往註冊；點前往註冊到達註冊頁；語言在登入頁與註冊頁之間沿用                   | E2E-L                                                                                                                                                                                                                       | 通過 |
| e2e-testing        | 從登入頁註冊到進入儀表板；已有帳號的 Email 送出時畫面相同且信不帶連結                                                                      | E2E-V、E2E-R                                                                                                                                                                                                                | 通過 |
| frontend-i18n      | 兩份語言檔鍵集一致、缺鍵時失敗、開發頁語言檔不進正式建置、開發頁載入後才有文字、儀表板語言檔啟動時就在、註冊頁與落地頁文字在 `auth` 語言檔 | FE-i18n；前端 build                                                                                                                                                                                                         | 通過 |
| frontend-i18n      | 英文介面顯示後端回的英文訊息；註冊頁的錯誤橫幅不顯示後端訊息                                                                               | 既有登入頁測試；FE-R `CANARY-backend-message never reaches the screen`                                                                                                                                                      | 通過 |
| frontend-i18n      | 第一次來看到繁中、無效值用繁中、跨頁沿用、到註冊頁與回登入頁同語言、重新開啟沿用、開發頁沿用、第一次登入繁中、重新整理保持                 | FE-R；E2E-L；E2E-G（sidebar、dashboard、dev-pages）                                                                                                                                                                         | 通過 |
| frontend-routing   | 六頁的瀏覽器標題                                                                                                                           | FE-router；E2E-L；既有 dev-pages 測試                                                                                                                                                                                       | 通過 |
| frontend-routing   | 正式建置剪除開發頁、根路徑依登入狀態、開發頁路徑不顯示開發頁、含儀表板文字、含註冊頁與落地頁                                               | FE-router；前端 build；既有 `public-entry/` 旅程（只在 compose 模式跑，本次範圍沒有動到）                                                                                                                                   | 通過 |
| login-session      | 驗證成功回應的 cookie 屬性                                                                                                                 | BE-ver `test_verification_sets_the_same_three_cookies_as_signing_in`；PROBE R（三個 `__Host-` cookie；`at`／`rt` 是 HttpOnly、Secure、SameSite、Path=/，`csrf` 不是 HttpOnly）                                              | 通過 |
| login-session      | 驗證開始的登入狀態可以延續與登出                                                                                                           | BE-ver `test_the_session_it_starts_can_be_extended_and_signed_out`；E2E-V（登出再以同一組帳密登入）                                                                                                                         | 通過 |
| login-session      | 原本的登入狀態被取代；被新註冊的帳號取代不記成登出                                                                                         | BE-rules `test_verify_ends_the_replaced_session_without_a_logout`；E2E-V＋（`revokedAt` 有值、`loggedOutAt` 為 null）；PROBE（舊的 refresh 回 401 `ACCOUNT_SESSION_INVALID`，`account_session.logged_out_at` 為 NULL）      | 通過 |
| login-session      | 驗證失敗時原本的登入狀態不變                                                                                                               | BE-rules、BE-links；FE-V；PROBE（壞權杖 400 之後，舊的 refresh 仍回 201）                                                                                                                                                   | 通過 |
| login-session      | 登入狀態自然到期不記成登出；安全撤銷不記成登出                                                                                             | BE-unit `test_session_service.py`；E2E-G `session-guard.spec.ts`                                                                                                                                                            | 通過 |
| mail-delivery      | 設了替身位址時信送到替身；沒設時送到正式位址                                                                                               | BE-startup 兩個測試；BE-unit `test_mail_transport.py`；E2E 整套（信真的送到收信替身）                                                                                                                                       | 通過 |
| mail-delivery      | 寄信參數只有信件識別碼與內容欄位；寄信入口到不了測試集答案；不新增標記員能到達的端點                                                       | 既有 `test_mail_log_canary.py`、`test_entry_contracts.py`、`test_exported_document.py`；`lint-imports` 11 個 contract 全部成立                                                                                              | 通過 |
| runtime-config     | 有寄信卻沒設對外網址拒絕啟動；沒寄信可不設；對外網址不合格拒絕啟動；結尾斜線去掉；worker 不需要對外網址                                    | BE-unit `test_public_base_url.py`；BE-startup（真的起 uvicorn）；BE-paths `test_a_trailing_slash_on_the_public_address_is_dropped_in_the_link`                                                                              | 通過 |
| runtime-config     | 正式層覆寫寄信服務位址拒絕啟動；Lite 可以覆寫；位址不合格拒絕啟動；空字串用正式位址                                                        | BE-startup；BE-unit `test_worker_settings.py`、`test_mail_transport.py`                                                                                                                                                     | 通過 |
| runtime-config     | 兩個服務都帶佇列與寄信設定；`.env` 的寄信設定傳進兩個服務；對外網址只傳進後端；編排檔不傳寄信服務位址                                      | CI-compose；直接檢查兩份編排檔（`backend` 有 `PUBLIC_BASE_URL`，`worker` 沒有；兩者都沒有 `RESEND_API_BASE_URL`）                                                                                                           | 通過 |

`self-registration` capability 的其餘 Scenario 不在 01-02 表裡，都已驗證：

| Scenario                                                                                                      | 證據                                                                                                                                          | 結果 |
| :------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 讀取設定中只顯示骨架                                                                                          | FE-R；E2E-R＋                                                                                                                                 | 通過 |
| Email 超過 254 字視為格式不合法                                                                               | FE-R；BE-unit；PROBE V（255 → 422、254 → 202）                                                                                                | 通過 |
| 送出被擋時焦點移到第一個有錯誤的欄位；輸入時清掉錯誤橫幅                                                      | FE-R                                                                                                                                          | 通過 |
| 送出的 body 不含確認密碼                                                                                      | FE-R；E2E-R＋（真實請求的 body 鍵只有 `email`、`name`、`password`）                                                                           | 通過 |
| 驗證信已寄出時切換語言不消失；Email 以純文字呈現                                                              | FE-R                                                                                                                                          | 通過 |
| 後端欄位錯誤不轉述後端訊息                                                                                    | FE-R                                                                                                                                          | 通過 |
| 受理時只回正規化後的 Email；回應不含任何內部資料                                                              | BE-sub；PROBE A1、A2                                                                                                                          | 通過 |
| 密碼不合規則被後端擋下；姓名與 Email 的邊界；不能自己選角色也不能送確認密碼；非 JSON 的 body 被拒絕           | BE-sub；BE-unit；PROBE V（12 種輸入，含 `null`、`false`、1025 字密碼）                                                                        | 通過 |
| 沒有設定寄信服務時 body 能否解析決定 409 或 422                                                               | BE-sub `test_without_mail_only_an_unparseable_body_gets_422`；PROBE N                                                                         | 通過 |
| 兩條路徑的回應位元組相同                                                                                      | BE-paths；PROBE A2（status、code、message、header 集合都相同）                                                                                | 通過 |
| 信裡不寫有效期與帳號狀態；姓名在 HTML 內文中被跳脫                                                            | BE-unit `test_neither_mail_states_a_lifetime_…`、`test_the_name_is_escaped_in_the_html_body`；BE-paths；PROBE A4                              | 通過 |
| 一小時後恢復寄信；排不進佇列的那次不計次                                                                      | BE-time                                                                                                                                       | 通過 |
| 排不進佇列時回 503 且不留請求；排不進佇列時舊連結不復原                                                       | BE-paths；BE-links `test_a_refused_resubmission_leaves_the_older_link_unusable`                                                               | 通過 |
| 連結過期後再送出照常寄信                                                                                      | BE-time `test_after_the_link_expired_a_new_submission_is_mailed`                                                                              | 通過 |
| 驗證成功時設定三個登入 cookie                                                                                 | BE-ver；PROBE R                                                                                                                               | 通過 |
| 權杖的長度驗證                                                                                                | BE-ver；BE-unit；PROBE R（空字串、513 字、缺欄位、`null`、多欄位都回 422；512 字回 400）                                                      | 通過 |
| 連結不能用時不動這一台原本的登入狀態                                                                          | BE-links；FE-V；PROBE                                                                                                                         | 通過 |
| 讀到權杖後網址不再帶它；頁面掛載兩次也只送一次；網址沒有權杖時直接顯示連結無法使用；權杖超過 512 字元不送請求 | FE-V；E2E-V＋（確認中時網址的 fragment 已經是空的；第一次只有一個 POST）                                                                      | 通過 |
| 點前往儀表板立即前往；驗證回 422 時顯示連結無法使用                                                           | FE-V                                                                                                                                          | 通過 |
| 註冊的回應與信件只有帳號資料                                                                                  | BE-paths `test_a_submission_reads_and_writes_only_account_tables`；BE-links `test_a_verification_reads_and_writes_only_account_tables`；PROBE | 通過 |

#### 部分驗證

無。

#### spec 沒描述但實作出現的行為

1. 註冊頁與落地頁沿用 #719 的守門：未登入的訪客開頁時會打 `GET /current-session`（401），接著打一次 `POST /session-refreshes`（401），再顯示頁面。這是 `login-auth-guard` 已規定的行為，登入頁也是這樣，不是本次新增的。E2E-R＋ 把它列進允許的請求集合，並記錄原因。
2. 落地頁只在掛載時讀 fragment。同一個分頁裡只改 hash 開另一條連結（例如在網址列貼上），SPA 不會重新掛載，畫面會停在上一個結果。從信件點連結一定是新的頁面載入，所以不影響任何 Scenario；只記錄下來，不算缺陷。

### Decision Table

| 系統角色／登入狀態                 | 任務成員身分 | 動作                               | 資料狀態                                                | 輸入                                                                                                                                   | 預期                                                                  | 驗證方式                 | 結果 |
| :--------------------------------- | :----------- | :--------------------------------- | :------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------- | :----------------------- | :--- |
| 訪客（沒有 cookie）                | 不適用       | `createRegistration`               | 有設定寄信服務，Email 沒有帳號                          | 有效                                                                                                                                   | 202 `{email}`，寄驗證信，不建立帳號                                   | 自動（BE、E2E）＋PROBE   | 通過 |
| 訪客                               | 不適用       | `createRegistration`               | 有設定寄信服務，Email 有帳號（啟用／停用／只用 Google） | 有效                                                                                                                                   | 202，body 相同，寄「已有帳號」信，沒有連結                            | 自動＋PROBE              | 通過 |
| 訪客                               | 不適用       | `createRegistration`               | 有設定寄信服務                                          | 缺值、`null`、`false`、只有空白、101 字姓名、255 字 Email、6 字／全小寫／1025 字密碼、`role`、`confirmPassword`、form-encoded、壞 JSON | 422 `VALIDATION_FAILED`，不回顯密碼，不寫入                           | 自動＋PROBE              | 通過 |
| 訪客                               | 不適用       | `createRegistration`               | 有設定寄信服務                                          | 邊界：100 字姓名、254 字 Email、1024 字密碼                                                                                            | 202                                                                   | 自動＋PROBE              | 通過 |
| 訪客                               | 不適用       | `createRegistration`               | 同一個 Email 這一小時已送 5 次（兩條路）                | 有效                                                                                                                                   | 202、body 相同、不寄信                                                | 自動＋PROBE              | 通過 |
| 訪客                               | 不適用       | `createRegistration`               | 佇列無法使用                                            | 有效                                                                                                                                   | 503 `ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE`，不留列                  | 自動（BE、FE、E2E 攔截） | 通過 |
| 訪客                               | 不適用       | `createRegistration`               | 沒有設定寄信服務                                        | 有效／可解析但無效／壞 JSON                                                                                                            | 409／409／422，什麼都不寫                                             | 自動＋PROBE              | 通過 |
| 已登入（user／super_admin）        | 不適用       | `createRegistration`               | 有設定寄信服務                                          | 有效，沒帶／帶了 `X-CSRF-Token`                                                                                                        | 403 `CSRF_FAILED`／202（與訪客相同）                                  | 自動＋PROBE              | 通過 |
| 登入已失效（壞掉的 access cookie） | 不適用       | `createRegistration`               | 有設定寄信服務                                          | 有效，沒帶 CSRF                                                                                                                        | 403                                                                   | PROBE                    | 通過 |
| 訪客                               | 不適用       | `createRegistrationVerification`   | 連結可用                                                | 正確權杖                                                                                                                               | 201，三個 cookie，建立 `role=user`、啟用的帳號                        | 自動＋PROBE              | 通過 |
| 已登入（另一個帳號）               | 不適用       | `createRegistrationVerification`   | 連結可用                                                | 正確權杖，沒帶 CSRF                                                                                                                    | 201，舊的登入狀態被撤銷、不記登出                                     | 自動＋E2E＋＋PROBE       | 通過 |
| 任何人                             | 不適用       | `createRegistrationVerification`   | 過期、已用過、已作廢、Email 已有帳號、查不到            | 1–512 字權杖                                                                                                                           | 400 `ACCOUNT_LINK_UNUSABLE`，body 相同，不發 cookie，舊的登入狀態不變 | 自動＋PROBE              | 通過 |
| 任何人                             | 不適用       | `createRegistrationVerification`   | 任何                                                    | 空字串、513 字、缺欄位、`null`、多欄位                                                                                                 | 422                                                                   | 自動＋PROBE              | 通過 |
| 任何人                             | 不適用       | `createRegistrationVerification`   | 沒有設定寄信服務                                        | 權杖                                                                                                                                   | 照常判斷（400／201），不是 409                                        | 自動＋PROBE              | 通過 |
| 訪客                               | 不適用       | 開 `/account/register`             | 設定讀取中／讀不到（503）／有／沒有寄信服務             | —                                                                                                                                      | 骨架／表單／表單／說明卡                                              | 自動（FE、E2E＋）        | 通過 |
| 已登入                             | 不適用       | 開 `/account/register`             | 有／沒有寄信服務                                        | —                                                                                                                                      | 前往儀表板                                                            | 自動（FE、E2E＋）        | 通過 |
| 訪客／已登入                       | 不適用       | 開 `/account/verify-email#token=…` | 確認中／成功／不能用／沒有回應／重試中／重新整理        | —                                                                                                                                      | 骨架／成功面板／失效面板／重試橫幅／停用＋轉圈／失效面板              | 自動（FE、E2E＋）＋VIS   | 通過 |

這兩個端點不分任務成員身分（`endpoint-authorization.mdx` 兩列都寫「不檢查」），所以這一欄都是「不適用」。

### API 驗收（黑箱探測）

- 部署：兩個後端，都用本次的 `b61cf1eb`、SQLite、`CELERY_TASK_ALWAYS_EAGER=true`。一個有寄信服務（`RESEND_API_KEY`、`MAIL_FROM`、`RESEND_API_BASE_URL` 指向收信替身、`PUBLIC_BASE_URL`），另一個沒有。登入用的是 `create_seeder --password-stdin` 建立的 Seeder 帳號，走真的 `POST /api/v1/sessions`。**沒有用任何繞過認證的方式**。
- 結果：86 項檢查有 85 項通過。沒過的那一項是我自己的探測請求寫錯了（`POST /session-refreshes` 沒帶 `{}` body 與 CSRF 標頭，所以回 422）。改正後重跑：舊的 refresh 回 `401 ACCOUNT_SESSION_INVALID`，`account_session` 那一列 `revoked_at` 有值、`logged_out_at` 是 NULL；用壞權杖驗證之後，舊的 refresh 仍回 201。
- 遮蔽：兩個端點都沒有依角色遮蔽的欄位。我用一條正規表示式掃過所有回應：`hashed_password`、`token_hash`、`google_subject`、`credential_version`、`is_seeder`、`sid`、`mailId`、`requestId`、`answer`、`ground truth`、`gold`、`dataset`、`task_id` 都沒有出現。`createRegistrationVerification` 的 `data` 鍵剛好是 `user.{id,name,email,role}`。
- 端點授權與常駐文件一致：`endpoint-authorization.mdx` 的兩列都寫「系統角色不檢查、任務成員身分不檢查」，實測訪客、已登入、登入已失效三種身分的結果都和那兩列相同。
- 404 與 403：兩個端點都不是用識別碼讀資源。連結不能用時回 400，而且不分原因都是同一個 body，所以不會從 status 洩漏某個請求存在。
- 寫入後回讀：`createRegistrationVerification` 成功後，我拿新的 cookie 打 `GET /current-session`，`user.email` 是正規化後的 Email、`name` 是去掉前後空白後的「王小明」、`role=user`；在 DB 裡，`users.role='user'`、`is_active=1`。
- `audit_events`：本 repo 還沒有這張表（`account_*`、`users`、`admin_*`、`alembic_version` 之外沒有其他表），本 change 也沒有規定要寫稽核事件，所以不適用。

### 重試狀態的畫面核對（VIS）

E2E-V「落地頁平台沒有回應時顯示重試狀態（artifact 樣式）…」以 Chromium 取計算後的樣式，和 `ui-design.md` §畫面狀態「沒有回應（重試）」與 §元件與 design token 比對，斷言全部通過：

- 卡片標題是「完成註冊」，副標是「連結尚未確認」
- 錯誤橫幅（`role="alert"`）的底色是 `--color-error-bg`、框線是 `--color-error-border`；句子是「平台暫時沒有回應，請稍後再試。」
- 「重試」在**同一個橫幅裡面、句子下方**（按鈕的 top ≥ 句子的 bottom）
- 「重試」的底色是 `--color-white`、框線是 `--color-error-border`、文字是 `--color-error`
- 前置圖示是 `lucide-refresh-cw`，在文字前面
- 畫面上沒有「重新註冊」，不會被誤顯示成連結無法使用

截圖由測試寫進 Playwright 的輸出目錄（`verify-retry-state.png`），也附在 HTML report 裡。我目視比對過，與上面的描述相符。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 結果 |
| :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 本 change 只碰帳號模組，沒有任何任務類型的路徑，所以換 `input_type` 加 `outputs[]` 組合這一步不適用。我 grep 過本 change 改到的所有 `backend/app`、`frontend/src` 檔案，沒有 `input_type`、`task_type`、`outputs[` 之類的分支。BE-paths 與 BE-links 也斷言註冊與驗證只讀寫帳號相關的表                                                                                                                                                                                                                                                                    | 通過 |
| 6 測試集答案不外露 | 標記員在平台上就是 `role=user` 的已登入帳號。我用這個身分（以及訪客）打過這次所有標記員到得了的端點：`createRegistration`（202、409、422、403）、`createRegistrationVerification`（201、400、422）、`getAuthOptions`、`getCurrentSession`。兩種信的內文也掃過，都沒有答案、資料集或任務字樣。畫面方面，E2E-R＋ 確認瀏覽器端的 `localStorage`／`sessionStorage` 沒有 token 或密碼，E2E-V＋ 確認 `document.cookie` 讀不到 `__Host-ls_at`／`__Host-ls_rt`、網址沒有 `token=`。`lint-imports` 的 11 個 contract（含寄信入口不能 import 任務與答案模組）都成立 | 通過 |

### DoD

以下除了另外註明的，都是在 `b61cf1eb` 上跑的（`e35d2f6a` 只改一個測試檔，該檔另外在新 commit 上重跑），加上本次新增的兩份 e2e。工具版本：Python 3.12、uv、Node 26、pnpm、Playwright 1.65、PostgreSQL 16（docker `postgres:16`）、semgrep 1.186.0（docker）。

| #   | 項目                                                     | 指令與結果摘要                                                                                                                                                                                                                                                                                                                                                          | 結果 |
| :-- | :------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 1   | 每個 Scenario 都驗證通過                                 | 見 §Scenario 結果                                                                                                                                                                                                                                                                                                                                                       | 通過 |
| 2   | 後端 pytest（SQLite）                                    | `cd backend && uv run pytest`：exit 0，**1661 passed、5 skipped**。這 5 個是只在 PostgreSQL 跑的測試                                                                                                                                                                                                                                                                    | 通過 |
| 3   | 後端 pytest（PostgreSQL）                                | `TEST_DATABASE_URL=postgresql+asyncpg://…@127.0.0.1:55433/acc723_test uv run pytest -rs`：exit 0，**1666 passed、0 skipped**（`b61cf1eb`）；修正後的 `test_registration_verification_links.py` 在 `e35d2f6a` 上 SQLite 與 PostgreSQL 各 11 passed、0 skipped                                                                                                            | 通過 |
| 4   | Alembic 來回（SQLite）                                   | `uv run alembic upgrade head && uv run alembic downgrade base && uv run alembic upgrade head`：exit 0，最後停在 `35fe8f207552`                                                                                                                                                                                                                                          | 通過 |
| 5   | Alembic 來回（PostgreSQL）                               | 同上，加 `DATABASE_URL=postgresql+asyncpg://…/acc723_mig`：exit 0，`alembic current` 是 `35fe8f207552 (head)`                                                                                                                                                                                                                                                           | 通過 |
| 6   | 後端靜態檢查                                             | `lint-imports`：11 kept、0 broken；`ruff check`：All checks passed；`ruff format --check`：183 files already formatted；`mypy --strict app`：63 files，no issues                                                                                                                                                                                                        | 通過 |
| 7   | 後端契約漂移                                             | `uv run python -m app.scripts.export_openapi` 之後，`git diff --exit-code -- backend/openapi.json docs/diagrams/architecture/api.openapi.json` exit 0。十個 operation 與 `api-contract.md` §端點總覽相符（新增 `createRegistration` 202／409／422／503 與 `createRegistrationVerification` 201／400／422）                                                              | 通過 |
| 8   | 前端全套與契約漂移                                       | `pnpm --filter frontend lint && typecheck && test && build`：exit 0，**80 個測試檔、1049 tests passed**，build 成功；`pnpm --filter frontend api:generate` 之後 `frontend/src/api/generated` 沒有差異                                                                                                                                                                   | 通過 |
| 9   | e2e 全套                                                 | `pnpm --filter e2e test`（預設模式：自起後端、Vite 與收信替身）：exit 0，**151 passed**（本次新增 15 條），0 skipped、0 flaky；`pnpm --filter e2e test:static`：23 pass                                                                                                                                                                                                 | 通過 |
| 10  | `pnpm check:er`、`pnpm check:specs`、`pnpm test:scripts` | 三者都 exit 0；`test:scripts` 699 pass                                                                                                                                                                                                                                                                                                                                  | 通過 |
| 11  | semgrep（CI 的三個步驟）                                 | 在 `e35d2f6a` 加本次 e2e 上，用 docker `semgrep/semgrep:1.186.0` 跑：`semgrep --test .semgrep/` 7/7 passed；`semgrep scan --error --config .semgrep/label-suite.yml backend/ frontend/ e2e/` 2 rules、300 files、0 findings；`semgrep scan --error --x-ignore-semgrepignore-files --config .semgrep/test-boundaries.yml backend/` 5 rules、49 files、0 findings，exit 0 | 通過 |
| 12  | 後端與前端都能 build 並啟動                              | 前端 build 見第 8 列；e2e 與 PROBE 實際起了後端（有寄信與沒有寄信兩種設定）與 Vite                                                                                                                                                                                                                                                                                      | 通過 |
| 13  | 文件同步                                                 | `endpoint-authorization.mdx`、`error-codes.mdx`、`frontend-routes.mdx`、`backend-modules.mdx`、`data-table-dictionary.mdx`、`api-agent-rules.mdx` A1（202）都已依實作校正；`check:specs` 與 `check:er` 通過；本機 NoteCraft 建置依 tasks 規定不在 worktree 跑，以 CI `docs-site` 為證據                                                                                 | 通過 |

### 部署 BREAKING

**已經設定 `RESEND_API_KEY` 與 `MAIL_FROM` 的部署，升級前一定要在 `.env` 補上 `PUBLIC_BASE_URL`**，例如 `PUBLIC_BASE_URL=https://labels.example.com`。值是 `http://` 或 `https://` 加上使用者實際連進來的主機，可以帶埠與路徑前綴；不能有 query、fragment 或 `user:password@`，結尾的 `/` 會被去掉。

沒補的話，後端會**拒絕啟動**，錯誤訊息會點名 `PUBLIC_BASE_URL`，但不會印出它的值（BE-startup `test_mail_without_a_public_base_url_stops_uvicorn`）。沒有設定寄信服務的部署不受影響。worker 不讀這個變數；兩份編排檔都只把它傳給 `backend`。

另外，`RESEND_API_BASE_URL` 只有 Lite 層可以設，正式層（有 `DATABASE_URL`）設了會拒絕啟動。編排檔不傳這個變數。

### 人工驗收步驟（留作紀錄）

1. **啟動**（Lite 層，**不要**設 `DATABASE_URL`；開三個終端機，都從 repo 根目錄開始）：
   - 收信替身（取代真的寄信服務，信不會寄出去）：
     `node e2e/shared/mail-stub/server.ts --host 127.0.0.1 --port 4319`，位址是 `http://127.0.0.1:4319`（`GET /health` 回 `{"status":"ok"}`）。
   - 後端：
     `cd backend && uv run alembic upgrade head && CORS_ALLOWED_ORIGINS=http://localhost:5173 CELERY_TASK_ALWAYS_EAGER=true RESEND_API_KEY=local-placeholder MAIL_FROM='Label Suite <no-reply@example.com>' RESEND_API_BASE_URL=http://127.0.0.1:4319 PUBLIC_BASE_URL=http://localhost:5173 uv run uvicorn app.main:create_app --factory --port 8000`。
     後端位址是 `http://localhost:8000`，可用 `curl http://localhost:8000/api/v1/auth-options` 確認 `selfRegistrationEnabled: true`。
   - 前端：
     `VITE_API_BASE_URL=http://localhost:8000 pnpm --filter frontend dev`，網址是 `http://localhost:5173`。
   - 還需要一個已登入的帳號時，建立 Seeder：`cd backend && uv run python -m app.scripts.create_seeder --email admin@example.com --name 管理員 --password-stdin`，再從標準輸入打一組密碼（至少 8 字，含大寫、小寫與數字）。
2. **用什麼身分登入**：
   - 訪客：不登入，用一個乾淨的瀏覽器視窗或無痕視窗。
   - 已登入的人：上一步建立的 `admin@example.com`，密碼是你自己從標準輸入打的那一組，沒有寫在任何檔案裡。
   - 自行註冊的新帳號：註冊時自己填 Email 與密碼。
3. **要點開的畫面**：
   - `http://localhost:5173/account/login` → 點「前往註冊」→ `/account/register`。
   - 送出註冊後讀信：`curl 'http://127.0.0.1:4319/messages?to=<你填的 Email>'`，在 `text` 裡找 `http://localhost:5173/account/verify-email#token=…`，複製整條連結，在**新分頁**開啟。
   - 已登入的情境：用 Seeder 登入後，再開 `/account/register`，以及另一條還沒用過的驗證連結。
4. **每一步預期看到什麼**：
   - 註冊頁卡片標題是「建立帳號」，依序有姓名、電子郵件、密碼、確認密碼四欄，密碼欄下方常駐「至少 8 個字元，含大寫英文、小寫英文與數字」，底部是「已有帳號？ 返回登入」。畫面上沒有任何選角色的地方。
   - 什麼都不填就按「建立帳號」：每一欄旁邊都出現自己的說明，例如「請輸入姓名」，網路面板沒有 `POST /api/v1/registrations`。
   - 填妥送出：卡片換成「驗證信已寄出」，說明裡的 Email 是你填的值（小寫、去掉前後空白），四欄停用但值還在。替身收到一封信，同時有中文與英文，有一條驗證連結，沒有寫有效期。
   - 改用 `admin@example.com` 送出：畫面**一字不差**，也是「驗證信已寄出」。替身收到的信說明已有帳號，**沒有**驗證連結。
   - 開驗證連結：卡片標題是「完成註冊」，先短暫顯示骨架，再顯示「帳號已建立」，約 2 秒後進入 `/dashboard/dashboard`。網址列的 `#token=…` 已經消失。之後登出，再用剛註冊的 Email 與密碼登入，可以成功。
   - 已登入 Seeder 時開另一位註冊者的驗證連結：會以**新帳號**進入儀表板，Seeder 那一段登入狀態被取代。
   - 已登入時開 `/account/register`：直接到儀表板。
5. **刻意要試的失敗路徑**：
   - 同一條驗證連結開第二次（在新分頁開）：顯示「連結無法使用，請重新申請」、副標「連結無效」與「重新註冊」按鈕，點下去回到註冊頁。
   - 同一個 Email 送出兩次，開**第一封**信的連結：顯示連結無法使用；開第二封的連結才建立帳號。
   - 同一個 Email 一小時內送 6 次：畫面每次都是「驗證信已寄出」，但替身只收到 5 封。
   - **重試狀態**：開驗證連結之前，先在 DevTools › Network 勾「Offline」，然後開連結。預期：標題「完成註冊」、副標「連結尚未確認」，紅色錯誤橫幅寫「平台暫時沒有回應，請稍後再試。」，**同一個橫幅裡、句子下方**有一顆白底、紅框、紅字、前面有循環箭頭圖示的「重試」。切換語言成 EN 時，副標變成 `Link not yet confirmed`、按鈕變成 `Try again`。取消 Offline 再按「重試」，就會建立帳號並進儀表板。如果在重試狀態按重新整理，會顯示連結無法使用、不會重送，但這條連結其實還能用（在新分頁重開就能建立帳號）。
   - 送出註冊時斷線：同樣用 Offline 送出，橫幅寫「平台暫時沒有回應，請稍後再試。」，四欄的值都還在。
   - 沒有設定寄信服務：把後端停掉，不帶 `RESEND_API_KEY`、`MAIL_FROM`、`RESEND_API_BASE_URL`、`PUBLIC_BASE_URL` 重新啟動，再開 `/account/register`。預期看到說明卡「目前不開放自行註冊」、說明句、提示句與「回到登入」，**沒有**任何欄位。也可以直接打 API：`curl -X POST http://localhost:8000/api/v1/registrations -H 'Content-Type: application/json' -d '{"name":"a","email":"a@example.com","password":"Secret123a"}'`，預期回 `409`，`code` 是 `ACCOUNT_REGISTRATION_UNAVAILABLE`。
   - 部署 BREAKING：帶 `RESEND_API_KEY` 與 `MAIL_FROM`、但不帶 `PUBLIC_BASE_URL` 啟動後端，預期拒絕啟動，錯誤點名 `PUBLIC_BASE_URL`。
6. **收尾**：三個終端機都按 Ctrl-C。收信替身的信只存在記憶體裡，停掉就沒了。SQLite 資料在 `backend/data/label_suite.db`（預設位置）；要清掉這次驗收的帳號，就刪掉這個檔案再跑 `uv run alembic upgrade head`，這會清掉本機所有資料，**請先確認**。

### 缺陷

無產品缺陷。

以下兩點不是本 change 的產品缺陷，記錄下來供追蹤：

1. 驗收指示裡的 semgrep 指令只涵蓋 CI `semgrep` job 三個步驟中的一個，漏了 `semgrep --test .semgrep/` 與 `test-boundaries.yml` 那一步，而 `b61cf1eb` 上 CI 報錯的正是後者（`test_registration_verification_links.py:159` 的 monkeypatch）。backend-developer 已在 `e35d2f6a` 修正，三步都已重跑為 0 findings。之後驗收 semgrep 要照 `.github/workflows/ci.yml` 跑完三步。
2. 落地頁在同一個分頁只改 hash 時不會重新讀取權杖（見 §spec 沒描述但實作出現的行為 第 2 點）。沒有對應的 Scenario，也不影響從信件開連結的路徑。

### 本次新增的 e2e

- `e2e/account/register.spec.ts`，新增 11 條：
  - 請求、body、失敗請求、console 錯誤與瀏覽器儲存
  - 已登入開註冊頁
  - 沒有寄信服務時已登入開註冊頁
  - 說明卡與回到登入
  - 骨架與讀不到設定
  - 讀不到設定、送出時被拒而換成說明卡
  - 連線中斷與 503 各一條
  - 三種寬度各一條
- `e2e/account/verify-email.spec.ts`，新增 4 條：
  - 已登入者點驗證連結
  - 作廢的連結、重新註冊、最新的連結
  - 重試狀態（含 artifact 樣式）與重試成功
  - 重試狀態的語言切換、重新整理不重試

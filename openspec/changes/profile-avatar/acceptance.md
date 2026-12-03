## 驗收：profile-avatar

結論：通過。七項頭像情境、獨立畫面驗收、SQLite、PostgreSQL 與兩種 nginx 部署均有通過證據。

驗收範圍為 #866 的頭像選取、預覽、一次儲存／移除、可見的側欄同步及本人圖片存取。以 2026-12-03 的產品修補快照 `d7d1308f05c3a67de0d8ac871b3349123241cdeb` 做三角色真 HTTP 檢查。在同一工作樹加入焦點回歸後重驗鍵盤與頁面行為。GitHub Actions 依 DoD 表逐項核對執行的 commit。

### Scenario 結果

以下 78 個情境對照本 change 的八份 delta，保留既有 Scenario 名稱作為追溯鍵。逐情境證據所在的測試與 DoD 的實際執行範圍對應。

| Capability／Scenario                                              | 規格來源                               | 驗證證據                                                                                                                                    | 結果 |
| ----------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| `account-login`／登入成功進入儀表板                               | 01-01 §用 Email 與密碼登入             | `test_account_login.py` 201 五欄、三個 cookie；獨立真登入到儀表板                                                                           | 通過 |
| `account-login`／登入不檢查密碼組成規則                           | 01-01 §用 Email 與密碼登入             | `test_account_login.py` 登入接受既有密碼                                                                                                    | 通過 |
| `account-login`／用大寫寫自己的 Email 登入                        | 01-05 §Email 的識別規則                | `test_account_login.py` 大小寫正規化                                                                                                        | 通過 |
| `account-login`／已連結 Google 的帳號 Email 不同仍能登入          | 01-01 §用 Google 帳號登入              | `test_google_login.py` 已連結帳號及平台 Email                                                                                               | 通過 |
| `account-login`／Google 登入自動連結既有帳號                      | 01-01 §用 Google 帳號登入              | `test_google_login.py` 已驗證 Email 自動連結及原密碼失效                                                                                    | 通過 |
| `account-login`／自動連結讓這個帳號其他裝置的登入狀態失效         | 01-05 §四種改動讓所有裝置重新登入      | `test_google_login.py` 自動連結撤銷舊登入                                                                                                   | 通過 |
| `account-login`／停用的同 Email 帳號不會被自動連結                | 01-01 §用 Google 帳號登入              | `test_google_login.py` 停用帳號拒絕且保留原值                                                                                               | 通過 |
| `account-login`／Google 登入不建立帳號                            | 01-01 §用 Google 帳號登入              | `test_google_login.py` 拒絕與建立帳號的斷言                                                                                                 | 通過 |
| `account-login`／兩種登入取得同一張已儲存的頭像                   | 01-04-S11；01-01 §用 Google 帳號登入   | `test_google_login.py` 的本人版本與獨立雙登入 ASGI 測試，加上 `e2e/account/profile-avatar.spec.ts` 以密碼重新登入後讀回已儲存圖片           | 通過 |
| `account-profile`／個人資料的回應只含六個欄位                     | 01-04 §個人資料、§資料欄位             | `test_profile.py` 精確九欄；真 HTTP 三種角色白名單。情境名稱沿用，預期為九欄                                                                | 通過 |
| `account-profile`／Email 遮住本地部分                             | 01-04 §個人資料                        | `test_profile.py`、`test_mask_email.py`；真 HTTP 遮蔽目前 Email                                                                             | 通過 |
| `account-profile`／系統管理員讀到相同形狀的個人資料               | 01-04 §使用角色                        | `test_profile.py` 角色矩陣；真 HTTP 管理員、Seeder、成員九欄                                                                                | 通過 |
| `account-profile`／個人設定頁的 Email 只顯示遮蔽字串              | 01-04 §個人資料                        | `profile-page.test.tsx` 遮蔽 Email 唯讀且具可存取名稱；不顯示完整 Email                                                                     | 通過 |
| `account-profile`／讀取權限被關掉時回 403                         | 01-04 §使用角色                        | `test_profile.py` 關閉矩陣格，`profile-page.test.tsx` 拒絕畫面                                                                              | 通過 |
| `account-profile`／改姓名後側欄立刻更新                           | 01-04-S05                              | `test_profile.py`、`profile-page.test.tsx`；真 HTTP 核對姓名與登入狀態                                                                      | 通過 |
| `account-profile`／改聯絡方式                                     | 01-04-S07                              | `test_profile.py`、`profile-info-section.test.tsx`；真 HTTP PUT／PATCH 後讀回                                                               | 通過 |
| `account-profile`／聯絡方式可以留空                               | 01-04-S08                              | `test_profile.py`、`profile-info-section.test.tsx`；真 HTTP multipart 空字串                                                                | 通過 |
| `account-profile`／姓名去掉前後空白後存                           | 01-04 §個人資料                        | `test_profile.py` 和真 HTTP PATCH 保留聯絡方式空白                                                                                          | 通過 |
| `account-profile`／上傳頭像後側欄立刻更新                         | 01-04-S11                              | `e2e/account/profile-avatar.spec.ts` [01-04-S11]；預覽、頁面與側欄同步、重載與重新登入                                                      | 通過 |
| `account-profile`／頭像格式不支援                                 | 01-04-S12                              | `e2e/account/profile-avatar.spec.ts` [01-04-S12]；兩語、GIF、無請求、禁用儲存；獨立量測確認換選可恢復                                       | 通過 |
| `account-profile`／頭像超過大小上限                               | 01-04-S13                              | `e2e/account/profile-avatar.spec.ts` [01-04-S13]；6 MiB JPG 與真 HTTP 檔案多一 byte                                                         | 通過 |
| `account-profile`／頭像沒儲存就離開                               | 01-04-S14                              | `e2e/account/profile-avatar.spec.ts` [01-04-S14]；獨立切換工作頁籤前後均保留已存圖片                                                        | 通過 |
| `account-profile`／移除頭像後側欄立刻更新                         | 01-04-S15                              | `e2e/account/profile-avatar.spec.ts` [01-04-S15]；真 HTTP 移除後 session 為 null、舊網址 404                                                | 通過 |
| `account-profile`／移除頭像沒按儲存就離開                         | 01-04-S16                              | `e2e/account/profile-avatar.spec.ts` [01-04-S16]；獨立由側欄離開再返回仍是已存圖片                                                          | 通過 |
| `account-profile`／頭像不限尺寸                                   | 01-04-S62                              | `e2e/account/profile-avatar.spec.ts` [01-04-S62]；兩語及五種視窗中原圖與圓框等比裁切                                                        | 通過 |
| `account-profile`／部署入口接受剛好達上限的合格圖                 | 01-04 §頭像、S13                       | `e2e/public-entry/profile-avatar.spec.ts`；Lite 與正式版 nginx 各跑一次，200／422／413 與逐位元組檢查；獨立 API 同版本投影                  | 通過 |
| `account-profile`／圖檔內容或表單無效時整筆維持原值               | 01-04 §卡控機制、S12／S13              | `test_profile_avatar.py` 無效表單與實際內容；`profile-info-section.test.tsx` 欄位對應與草稿保留                                             | 通過 |
| `account-profile`／整份請求超額                                   | 01-04 §頭像、§卡控機制                 | `test_profile_avatar.py` 含無 Content-Length；Compose 入口、`mutator.test.ts` 代理 HTML                                                     | 通過 |
| `account-profile`／並行儲存或結果未確認                           | 01-04 §邊界情況、Q9／Q40               | `test_profile_avatar_transactions.py` 雙資料庫，鎖定、409、回復、新舊檔與未知提交；`profile-info-section.test.tsx` 暫時失敗保留草稿         | 通過 |
| `account-profile`／切換登入狀態不能改到下一個帳號                 | 01-04 §改個人資料；01-05 §延續登入狀態 | `e2e/account/profile-avatar.spec.ts` 真後端寫入重試；`session-refresh.test.ts` 原登入狀態的寫入驗證                                         | 通過 |
| `account-profile`／換帳號或登出時忽略延遲結果                     | 01-04 §頭像；07-01 §使用者區           | `profile-page.test.tsx`、`app-shell-layout.test.tsx` 延遲讀寫、取消與本人快取                                                               | 通過 |
| `account-profile`／相符或省略標頭均可依本人權限讀寫               | 01-04 §使用角色                        | `test_profile_expected_account.py`、真 HTTP 有標頭與舊客戶端、寫入 CSRF                                                                     | 通過 |
| `account-profile`／帳號條件不符或格式無效時拒絕請求               | 01-04 §使用角色                        | `test_profile_expected_account.py` 403／422 與不存取資料、不先解析檔案                                                                      | 通過 |
| `account-profile`／舊網址或他人版本讀不到圖片                     | 01-04-S11／S15；澄清 Q1                | `test_profile_avatar.py` 200 的原始資料、替換／移除／他人 404；獨立 HTTP 驗證圖片 Content-Type、Cache-Control 與 nosniff                    | 通過 |
| `account-profile`／讀寫權限與特殊身分                             | 01-04 §使用角色                        | `test_profile_avatar.py` 真認證、矩陣拒絕、CSRF；獨立 HTTP 三種角色的九欄及錯誤外層                                                         | 通過 |
| `app-shell-sidebar`／桌機能完整導覽                               | 07-01-S71                              | `e2e/app-shell/sidebar.spec.ts` 1280px 品牌、頁籤、導覽與登出                                                                               | 通過 |
| `app-shell-sidebar`／平板能完整導覽                               | 07-01-S72                              | `e2e/app-shell/sidebar.spec.ts` 820px 桌面側欄與工作頁籤                                                                                    | 通過 |
| `app-shell-sidebar`／手機能完整導覽                               | 07-01-S73；07-02-S67                   | `e2e/app-shell/sidebar.spec.ts` 375px 完整主導覽與工具                                                                                      | 通過 |
| `app-shell-sidebar`／手機底部導覽不遮擋主要操作                   | 07-01 §不同螢幕寬度的呈現              | `e2e/app-shell/sidebar.spec.ts` 手機捲到底，也量測 profile 手機的可視儲存控制項                                                             | 通過 |
| `app-shell-sidebar`／側欄只在展開的桌面使用者區顯示已存頭像       | 01-04-S11／S15；07-01 §使用者區        | `e2e/account/profile-avatar.spec.ts`、`e2e/dashboard/dashboard.spec.ts`、`app-shell-layout.test.tsx` 桌面展開共用、失敗縮寫、收合與手機互斥 | 通過 |
| `auth-guard`／平台成員查到自己的身分                              | 01-05 §登入狀態                        | `test_current_session.py`、真 HTTP 平台成員五欄                                                                                             | 通過 |
| `auth-guard`／Seeder 管理員的角色是系統管理員                     | 01-05 §登入狀態                        | `test_current_session.py`、真 HTTP Seeder 角色及五欄                                                                                        | 通過 |
| `auth-guard`／只認 cookie 不認 Authorization 標頭                 | 01-05 §登入狀態                        | `test_current_session.py` 無 cookie 時不採 Authorization                                                                                    | 通過 |
| `auth-guard`／登入身分只提供自己當前的頭像網址                    | 01-04-S11／S15                         | `test_current_session.py` 與真 HTTP 三種角色當前版本、移除後目前版本為 null                                                                 | 通過 |
| `dashboard`／儀表板不出現標準答案                                 | 02-01 §這一頁看不到標準答案            | `e2e/dashboard/dashboard.spec.ts` 兩角色，網路、回應、畫面文字與連結白名單                                                                  | 通過 |
| `dashboard`／骨架與錯誤畫面不帶任何資料                           | 02-01 §這一頁看不到標準答案            | `dashboard-page.test.tsx` 骨架、錯誤、重試及各變體欄位                                                                                      | 通過 |
| `dashboard`／首頁只在顯示本人自訂頭像時讀圖片                     | 01-04-S11；02-01 §這一頁要用的資料     | `e2e/dashboard/dashboard.spec.ts` 有圖／無圖、展開／收合／手機分支與實際請求數                                                              | 通過 |
| `frontend-api-client`／健康檢查請求帶憑證與語言偏好且不帶內容型別 | API A6                                 | `mutator.test.ts` 健康檢查憑證／語言／內容型別                                                                                              | 通過 |
| `frontend-api-client`／介面語言為英文時請求語言為英文             | API A6／A8                             | `mutator.test.ts` 語言切換                                                                                                                  | 通過 |
| `frontend-api-client`／帶 body 的請求帶 JSON 內容型別             | API A6                                 | `mutator.test.ts` JSON 與內容型別                                                                                                           | 通過 |
| `frontend-api-client`／基底網址為空時以同源相對路徑送出           | API A6                                 | `mutator.test.ts` 同源相對位置                                                                                                              | 通過 |
| `frontend-api-client`／寫入請求帶 CSRF 標頭                       | API A6／A7                             | `mutator.test.ts` 寫入取得原 CSRF；真瀏覽器 PUT 有憑證                                                                                      | 通過 |
| `frontend-api-client`／沒有 CSRF cookie 時不帶標頭                | API A6／A7                             | `mutator.test.ts` 無 cookie、GET 不帶 CSRF                                                                                                  | 通過 |
| `frontend-api-client`／檔案表單使用相符的分隔字串                 | API A6；01-04-S11                      | `session-refresh.test.ts` 真 FormData 及 boundary；獨立測量 Chromium 請求                                                                   | 通過 |
| `frontend-api-client`／唯一出口成功時回傳資料與追蹤資訊           | API A7                                 | `mutator.test.ts` 回資料與 traceId、timestamp                                                                                               | 通過 |
| `frontend-api-client`／204 回應不丟錯誤                           | API A7                                 | `mutator.test.ts` 204 成功                                                                                                                  | 通過 |
| `frontend-api-client`／本人圖片讀寫經同一個出口                   | API A6；01-04-S11                      | `mutator.test.ts`、`generated-contract.test.ts`、`e2e/account/profile-avatar.spec.ts`，私有下載成功為 Blob 且使用授權 mutator               | 通過 |
| `frontend-api-client`／唯一出口把非外層回應轉成單一錯誤型別       | API A7                                 | `mutator.test.ts` 非 JSON 回應統一錯誤                                                                                                      | 通過 |
| `frontend-api-client`／非外層回應帶追蹤編號標頭時保留追蹤編號     | API A7                                 | `mutator.test.ts` 502 correlation ID                                                                                                        | 通過 |
| `frontend-api-client`／形狀不符的 JSON 不算成功                   | API A7                                 | `mutator.test.ts` 拒絕格式錯誤成功外層                                                                                                      | 通過 |
| `frontend-api-client`／代理未回 JSON 或圖片回應格式不合           | API A7；01-04-S13                      | `mutator.test.ts` 413 HTML、無效圖片 MIME、保留狀態且不露內容                                                                               | 通過 |
| `frontend-api-client`／延續成功後重送原請求一次                   | 01-05 §多個分頁同時延續登入狀態        | `session-refresh.test.ts` 延續後一次重送                                                                                                    | 通過 |
| `frontend-api-client`／延續失敗時不再重送                         | 01-05 §多個分頁同時延續登入狀態        | `session-refresh.test.ts` 延續失敗不重送                                                                                                    | 通過 |
| `frontend-api-client`／延續衝突時等候後重送一次                   | 01-05 §多個分頁同時延續登入狀態        | `session-refresh.test.ts` 409 等待重送                                                                                                      | 通過 |
| `frontend-api-client`／衝突後重送仍不通時再延續一次               | 01-05 §多個分頁同時延續登入狀態        | `session-refresh.test.ts` 衝突後允許第二次延續                                                                                              | 通過 |
| `frontend-api-client`／延續最多兩次                               | 01-05 §多個分頁同時延續登入狀態        | `session-refresh.test.ts` 至多兩次，不延續第三次                                                                                            | 通過 |
| `frontend-api-client`／多個請求同時遇到 401 只延續一次            | 01-05 §多個分頁同時延續登入狀態        | `session-refresh.test.ts` 共用延續                                                                                                          | 通過 |
| `frontend-api-client`／同一登入狀態續期仍能重送寫入               | 01-05 §多個分頁同時延續登入狀態        | `session-refresh.test.ts` PATCH／PUT 同登入狀態保留原資料、原標頭與憑證                                                                     | 通過 |
| `frontend-api-client`／不得將已發起的寫入重送到另一段登入         | 01-04 §改個人資料；01-05 §登入狀態     | `session-refresh.test.ts` 取消不重送與三種重試路徑；`e2e/account/profile-avatar.spec.ts` 雙帳號真後端保留已存資料                           | 通過 |
| `login-session`／延續成功                                         | 01-05 §登入狀態能撐多久                | `test_session_refresh.py` 旋轉且保留 session，真 HTTP 延續 201、目前圖片版本不變                                                            | 通過 |
| `login-session`／停用的帳號不能延續                               | 01-05 §停用與失效                      | `test_session_refresh.py` 停用拒絕                                                                                                          | 通過 |
| `login-session`／延續的 body 只收空物件                           | 01-05 §延續登入狀態                    | `test_session_refresh.py` body 只收空物件                                                                                                   | 通過 |
| `login-session`／沒有 refresh cookie 時延續回 AUTH_REQUIRED       | 01-05 §延續登入狀態                    | `test_session_refresh.py` 缺 refresh cookie 為 401                                                                                          | 通過 |
| `login-session`／延續登入狀態失敗不計次                           | 01-05 §延續登入狀態                    | `test_session_refresh.py` 無效 token 不累計鎖定                                                                                             | 通過 |
| `self-registration`／點驗證連結後帳號才建立                       | 01-02 §用驗證連結完成註冊              | `test_registration_verification.py` 201 後才建立帳號及五欄（avatarUrl 為 null）；`verify-email.spec.ts` 真前後端                            | 通過 |
| `self-registration`／驗證成功時設定三個登入 cookie                | 01-02 §註冊成功                        | `test_registration_verification.py` 三個 cookie 與新的登入                                                                                  | 通過 |
| `self-registration`／寄信服務後來被拿掉時已寄出的連結仍可用       | 01-02 §用驗證連結完成註冊              | `test_registration_verification.py` 移除寄信服務後仍能完成已寄出的驗證                                                                      | 通過 |
| `self-registration`／註冊的回應與信件只有帳號資料                 | 01-02 §資料欄位及測試集隔離            | `test_registration_verification.py`、`test_registration_verification_links.py`，精確鍵及資料表讀寫範圍                                      | 通過 |

### 規格頁驗收標準覆蓋

01-04 原頁 135 列均有去處。本次交付 S11–S16、S62，來源是 #867 歸檔驗收和 `scenario-ledger.json` 的七筆移交。歷史驗收承接 #872、#879、#890 的紀錄。S89 仍是 #728 的原有移交，保留原 ledger 與規格索引註記。[個人設定驗收 #872](https://github.com/label-suite/label-suite/blob/d708e5315a78795c247d0c6aed79268e078c247a/openspec/changes/archive/2026-12-01-profile-settings/acceptance.md#規格頁驗收標準覆蓋)、[換 Email 驗收 #879](https://github.com/label-suite/label-suite/blob/d708e5315a78795c247d0c6aed79268e078c247a/openspec/changes/archive/2026-12-02-email-change/acceptance.md#規格頁驗收標準覆蓋)

| 原規格頁 | 驗收標準                                        | 去處                | 證據及移交來源                                                           |
| -------- | ----------------------------------------------- | ------------------- | ------------------------------------------------------------------------ |
| 01-04    | S01 頁面依序顯示五個區塊                        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S02 未登入的人被帶到登入頁                      | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S03 資料載入中顯示骨架                          | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S04 這一頁沒有改自己角色或停用自己的操作        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S05 改姓名後側欄立刻更新                        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S06 姓名清空不送出                              | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S07 改聯絡方式                                  | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S08 聯絡方式可以留空                            | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S09 聯絡方式顯示字數                            | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S10 聯絡方式超過上限                            | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S11 上傳頭像後側欄立刻更新                      | 已驗證              | #867 → #866，`e2e/account/profile-avatar.spec.ts` `[01-04-S11]`。        |
| 01-04    | S12 頭像格式不支援                              | 已驗證              | #867 → #866，`e2e/account/profile-avatar.spec.ts` `[01-04-S12]`。        |
| 01-04    | S13 頭像超過大小上限                            | 已驗證              | #867 → #866，`e2e/account/profile-avatar.spec.ts` `[01-04-S13]`。        |
| 01-04    | S14 頭像沒儲存就離開                            | 已驗證              | #867 → #866，`e2e/account/profile-avatar.spec.ts` `[01-04-S14]`。        |
| 01-04    | S15 移除頭像後側欄立刻更新                      | 已驗證              | #867 → #866，`e2e/account/profile-avatar.spec.ts` `[01-04-S15]`。        |
| 01-04    | S16 移除頭像沒按儲存就離開                      | 已驗證              | #867 → #866，`e2e/account/profile-avatar.spec.ts` `[01-04-S16]`。        |
| 01-04    | S17 進入換 Email 的狀態                         | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S18 格式不合法時下一步不能點                    | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S19 換 Email 寄出驗證信                         | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S20 新 Email 已被使用                           | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S21 驗證前舊 Email 仍可登入                     | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S22 驗證前新 Email 登不進來                     | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S23 驗證成功後只有新 Email 能登入               | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S24 驗證成功後所有裝置都要重新登入              | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S25 冷卻時間內重新寄送                          | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S26 沒有設定寄信服務時變更不可點                | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S27 沒有設定寄信服務時繞過畫面送出              | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S28 寄信服務拿掉後已寄出的連結照常可用          | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S29 寄不出驗證信時可以重試                      | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S30 冷卻結束後可以重新寄送                      | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S31 送出第二個新 Email                          | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S32 被蓋掉的舊連結失效                          | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S33 驗證連結過期                                | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S34 失效連結不分原因同一句                      | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S35 已登入時失效連結的按鈕                      | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S36 未登入時失效連結的按鈕                      | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S37 改密碼成功只踢掉其他裝置                    | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S38 現有密碼錯誤                                | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S39 現有密碼連錯不鎖定                          | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S40 兩次新密碼不一致                            | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S41 新密碼不合組成規則                          | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S42 Google 帳號不顯示現有密碼欄                 | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S43 Google 帳號設定密碼                         | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S44 密碼欄預設都遮住                            | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S45 切換單一密碼欄的顯示                        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S46 選外觀模式立刻生效                          | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S47 外觀模式重新整理後保持                      | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S48 外觀模式換裝置要重選                        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S49 通知設定預設全開                            | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S50 通知設定顯示六個事件                        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S51 儲存通知設定                                | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S52 換裝置看到同一份通知設定                    | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S53 通知設定不提供另一頁的入口                  | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S54 切換語言整頁即時更新                        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S55 切換語言後換頁再回來仍一致                  | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S56 桌機能完整操作                              | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S57 手機單欄堆疊                                | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S58 手機的提示不被截斷                          | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S59 送出後平台沒有回應                          | 已驗證              | 既有已交付。另見通知重試修正 #890 及 Scenario 標記校正的歸檔驗收。       |
| 01-04    | S60 姓名超過一百字                              | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S61 跟隨系統依作業系統呈現                      | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S62 頭像不限尺寸                                | 已驗證              | #867 → #866，`e2e/account/profile-avatar.spec.ts` `[01-04-S62]`。        |
| 01-04    | S63 連結 Google 帳號後所有裝置重新登入          | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S64 沒有解除連結的入口                          | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S65 Google 那一側取消後回到個人設定             | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S66 Google 驗證不通過後回到個人設定             | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S67 Google 連結失敗不影響登入狀態               | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S68 沒有設定 Google 登入時不顯示連結區塊        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S69 Google 帳號已連在另一個帳號                 | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S70 Google 的 Email 不同或未驗證仍可連結        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S71 用 Google 登入後顯示的 Email 跟著更新       | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S72 還沒記下 Google 帳號的 Email 時只顯示已連結 | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S73 英文介面的失效面板按鈕                      | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S74 再點連結入口時收起沒有連結的說明            | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S75 離開再回來不再顯示沒有連結的說明            | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S76 換 Email 驗證成功後這一台回到登入頁         | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S77 連結 Google 成功後這一台回到登入頁          | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S78 點連結時新 Email 已被別的帳號使用           | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S79 點連結時帳號已停用或已匿名化                | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S80 重新寄送讓前一封的連結失效                  | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S81 重新寄送的連結從新的那封起算                | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S82 沒有設定寄信服務時不能重新寄送              | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S83 送出另一個新 Email 不受冷卻限制             | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S84 新 Email 與目前的相同                       | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S85 改密碼讓沒用過的一次性連結失效              | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S86 第一次設密碼讓沒用過的一次性連結失效        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S87 換 Email 讓沒用過的一次性連結失效           | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S88 連結 Google 不讓一次性連結失效              | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S89 系統管理員改 Email 後待驗證的連結失效       | 既有部分驗證 → #728 | #879 驗證本人點連結失效。管理員變更 Email 的端到端既有移交由 #728 接手。 |
| 01-04    | S90 沒有寄信服務時電子郵件的通知開關照常        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S91 換 Email 驗證信的寫法                       | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S92 連結 Google 前要先輸入現有密碼              | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S93 現有密碼正確才前往 Google                   | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S94 連結前現有密碼錯誤                          | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S95 取消連結前的密碼確認                        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S96 英文介面的連結前確認                        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S97 現有密碼合計輸錯十次被擋下                  | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S98 被擋下時連結 Google 也擋                    | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S99 被擋下不影響其他裝置                        | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S100 重新登入後不受擋下影響                     | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S101 輸對一次就歸零                             | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S102 擋下三十分鐘後重新計算                     | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S103 英文介面被擋下                             | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S104 同時送出造成的寫入失敗                     | 已驗證              | 既有已交付。個人設定驗收 #872                                            |
| 01-04    | S105 新 Email 已被使用的說明字面                | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S106 英文介面的已被使用說明                     | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S107 冷卻中重新寄送按鈕顯示倒數                 | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S108 倒數結束後按鈕恢復                         | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S109 英文介面的冷卻按鈕                         | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S110 換 Email 驗證連結落地頁的標題              | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S111 開著頁面時寄信服務被拿掉                   | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S112 換 Email 前要先輸入現有密碼                | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S113 英文介面的換 Email 現有密碼欄              | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S114 換 Email 時現有密碼錯誤                    | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S115 換 Email 的輸錯次數與改密碼合計            | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S116 沒有本地密碼時換 Email 不問現有密碼        | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S117 待驗證的變更顯示在 Email 列下方            | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S118 英文介面的待驗證提示                       | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S119 待驗證的變更過期後不再顯示                 | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S120 每小時第六次送出新 Email 被擋              | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S121 每小時第六次重新寄送被擋                   | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S122 英文介面的次數過多                         | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S123 改密碼取消待驗證的換 Email                 | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S124 第一次設密碼取消待驗證的換 Email           | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S125 連結 Google 取消待驗證的換 Email           | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S126 取消後不再顯示待驗證提示                   | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S127 換 Email 落地頁平台沒有回應時可以重試      | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S128 換 Email 落地頁點重試再檢查一次            | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S129 換 Email 落地頁重試中按鈕停用              | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S130 換 Email 落地頁重試後仍沒有回應            | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S131 換 Email 落地頁重新整理不會重試            | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S132 在另一個帳號登入的瀏覽器點驗證連結         | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S133 別的帳號待驗證中的 Email 不算已被使用      | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S134 還沒完成註冊的 Email 不算已被使用          | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |
| 01-04    | S135 兩個帳號換成同一個 Email 時先點的換成      | 已驗證              | 既有已交付。換 Email 驗收 #879                                           |

### Decision Table

平台成員包含標記員在系統層的身分。這次的本人端點對任務成員身分皆為「不檢查」，實測的三種身分為平台成員、系統管理員及 Seeder 管理員。

| 系統／任務身分           | 請求與資料狀態                   | 輸入或動作                                                    | 預期                                                         | 驗證                                                                         |
| ------------------------ | -------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 三種／不檢查             | 本人 profile 可讀                | 原本有圖或無圖，提供相符 UUID 或省略                          | 200、九欄、圖片為相對網址或 null、Email 遮蔽、禁用 HTTP 快取 | 真 HTTP、`test_profile.py`、`test_profile_expected_account.py`               |
| 三種／不檢查             | 本人文字 PATCH                   | 合法名稱與 0–255 字元聯絡方式                                 | 200，只去除姓名首尾空白，保留當前頭像                        | 真 HTTP、`test_profile.py`                                                   |
| 三種／不檢查             | 本人文字 PATCH                   | 缺欄、null、false、空白或過長的姓名、改角色／頭像的額外欄位   | 422，DB 欄位維持原值                                         | `test_profile.py`                                                            |
| 三種／不檢查             | 本人 multipart PUT               | replace，合法 JPEG／PNG／WebP、長條圖、PNG 到 5,242,880 bytes | 200，三欄一次提交，兩個投影的版本一致，讀回原檔              | 真 HTTP 三種角色、兩種 nginx 部署、`test_profile_avatar.py`                  |
| 三種／不檢查             | 本人 multipart PUT               | remove，無圖檔，原頭像可有可無                                | 200、頭像為 null、舊版 404                                   | 真 HTTP、`test_profile_avatar.py`、E2E S15                                   |
| 本人／不檢查             | multipart PUT                    | 缺少檔案、額外欄位、重複 part、格式或內容不合、檔案多一 byte  | 422，無資料變更                                              | 真 HTTP、`test_profile_avatar.py`、S12／S13                                  |
| 本人／不檢查             | multipart PUT                    | 整包大於 6,291,456 bytes，有或沒有預告長度                    | 413，兩種代理可先回非 JSON                                   | 真 HTTP、`test_profile_avatar.py`、兩種 nginx 部署、`mutator.test.ts`        |
| 本人／不檢查             | PUT／PATCH                       | 未帶有效 CSRF，或缺少相應權限格                               | 403，無資料變更                                              | 真 HTTP、`test_profile_avatar.py`、`test_profile.py`                         |
| 本人／不檢查             | GET／PATCH／PUT                  | 可驗證登入但預期帳號不符，或非 UUID                           | 403 或 422，空資料與既有欄位原值                             | `test_profile_expected_account.py`                                           |
| 本人／不檢查             | 圖片 GET                         | 當前版本、他人或舊版本、無效參數                              | 200 原檔／404／422；圖片 200 有私有快取與 nosniff            | 真 HTTP、`test_profile_avatar.py`                                            |
| 未登入／已登出／登入失效 | 讀本人資料或讀圖                 | GET 與有效格式的圖片版本                                      | 401，既有登入守門去登入頁                                    | 真 HTTP、`test_profile_avatar.py`、`test_current_session.py`、既有瀏覽器守門 |
| 本人／不檢查             | 並行更新與儲存故障               | 鎖衝突、已確認未提交、提交結果未知                            | 依交易證據確認結果，409 或 500，保留可重試草稿               | `test_profile_avatar_transactions.py`、`profile-info-section.test.tsx`       |
| 本人／不檢查             | 成功儲存時已有舊讀取，或登入切換 | 同一帳號的舊回應、已失效的表單、延遲讀圖                      | 新資料保持，其他帳號與已儲存值保持                           | `profile-page.test.tsx`、`app-shell-layout.test.tsx`、真後端瀏覽器           |

### 畫面對照

以 Chromium 在每個寬度同時開啟實作與 `/pages/account/profile.html`。原型選擇相同 PNG、各用本地儲存狀態比較，無效與成功裁定另開 Ready gate 核可稿核對。繁體中文與英文各跑 1470、768、767、600、390 px，共十組。所有尺寸均使用同一組選檔、重整與移除步驟。

| 區塊                 | 原型視圖                                                                       | 寬度／狀態                      | 預期                                            | 實作／原型量測                                                                                                                                    | 結果               |
| -------------------- | ------------------------------------------------------------------------------ | ------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| 個人資料頭像         | `account/profile#state-default`、`account/profile#state-avatar-preview`        | 1470、768；選取／移除           | 72px 圓形在姓名欄正上方、移除在限制說明上       | 各 72×72px，圓形左緣與姓名欄差 0px，限制在圓右緣 16px、兩者底部差 0px；移除至提示相距 4px／4px，名稱欄在下方 44px／53.4px                         | 相符               |
| 頭像選取操作         | `account/profile#state-avatar-preview`                                         | 1470；鍵盤與滑鼠                | 可見焦點外框、懸停遮罩、Enter 開啟選檔          | 實作 Tab 後 `solid 2px`、offset 3px，懸停 opacity 1、Enter 檔案選擇器；原型 `avatarWrap` 有可見焦點樣式。缺陷與重驗見下                           | 相符               |
| 頭像與文字排列       | `account/profile#state-default`、`account/profile#state-avatar-preview`        | 767、600、390；初始、選取及移除 | 圓形仍 72px，文字在右，無水平捲動               | 兩邊圓形皆 72×72px，左緣差 0px、右欄間隔 16px、溢出 0px。選取長條圖的 `object-fit` 皆為 `cover`、置中；移除後兩邊均收起移除控制，實作焦點回選取鈕 | 相符               |
| 無效檔與桌面儲存位置 | `account/profile#state-avatar-preview`、核可稿                                 | 1470、768；兩語無效檔           | 錯誤在限制下方，儲存靠右且停用                  | 實作／原型的錯誤上緣與限制底緣差 0px／5px，兩者儲存鈕右緣與姓名欄右緣差 0px。實作的按鈕停用且 Enter 沒有寫入請求                                  | 相符，已核可例外一 |
| 無效檔與手機儲存位置 | 同上                                                                           | 767、600、390；兩語無效檔       | 錯誤在右欄限制下方，底部儲存全寬及停用          | 實作／原型的儲存鈕與姓名欄寬度差 0px；兩邊右緣距卡片 17px。錯誤位在提示之下，實作按鈕停用                                                         | 相符，已核可例外一 |
| 儲存成功與重新讀取   | `account/profile#toast-saved`、核可稿                                          | 全五寬；兩語成功、重整          | 成功後有既有提示，正式圖重整後仍在              | 實作 PUT 200，繁中「儲存成功」及英文「Saved」，實作重新整理後原 PNG 寬度仍相同；原型顯示成功提示，精確 5 MiB 的正式行為見雙入口 CI                | 相符，已核可例外二 |
| 桌面側欄             | `shared/app-shell#state-user-chip`、`shared/app-shell#state-sidebar-collapsed` | 1470、768；展開、收合、儲存     | 40px 圖在姓名與角色左方，未存保留舊版，收合隱藏 | 兩邊展開圖 40×40px，圖右緣到角色文字差 10px，登出在右。實作收合無使用者區，展開後為新版本；移除後恢復縮寫                                         | 相符               |
| 手機外殼             | `shared/app-shell#state-mobile`                                                | 767、600、390；已登入、儲存     | 保有上方品牌與底部導覽，無桌面頭像              | 兩邊桌面使用者圖不可見，實作品牌列貼頂，底部導覽下緣在 900px；桌面 768、1470px 可見 40×40px 的已存圖                                              | 相符               |

量測可用現有 `e2e/account/profile-avatar.spec.ts` 的 S11、S62 作起點。對原型的 `#avatarWrap`、`#avatarHintText`、`#avatarRemoveBtn`、`#fieldName`、`#saveProfileBtn`、`#userAvatar` 與其實作對應元件呼叫 `boundingBox()`。以 x + width、y + height 分別取右緣與下緣。用 `scrollWidth - clientWidth` 核對溢出，用 `getComputedStyle()` 核對圖的等比裁切、Tab 後的外框與懸停透明度。正式 PUT 請求的 cookie、CSRF、帳號標頭及 multipart boundary 由 `request.allHeaders()` 確認，各送出一次。兩語的十組正常操作均未出現未處理 JS 錯誤或取消以外的網路失敗。

獨立 Chromium 以真實登入開啟個人設定。透過 `page.route()` 延後 GET 時只呈現骨架，資料回來後無自訂圖只顯示縮寫。GET 回 500 或 403 均顯示「平台暫時沒有回應，請稍後再試。」與「重試」，沒有可寫入表單。解除攔截後重試可恢復回應。同頁兩處需讀同一張圖，注入圖片 500 時觀察到一個完成的圖片讀取，兩處仍顯示縮寫，側欄的姓名、角色與連結可見。另有一個開發模式的取消請求。

### Hard Rule 必驗項

| 規則               | 證據                                                                                                                                                                                                                                                                                                                                                                     | 結果 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- |
| 5 任務設定驅動     | 在真 HTTP 以三種系統身分從登入、個人設定、私有圖到 session 延續均完成。對照各新增／改動的 endpoint 授權矩陣、本人資料庫欄位與儀表板的實際網路請求，這些帳號操作無任務輸入或輸出設定，亦無任務類型岔路。                                                                                                                                                                  | 通過 |
| 6 測試集答案不外露 | 以平台成員對本次受影響的 profile GET、PATCH、頭像 GET、PUT、帳密登入、目前登入、延續與登出驗證精確白名單；Google 與註冊驗證走正式應用 API 整合測試，檢查相同白名單與工作資料表邊界。儀表板的請求、回應、畫面與 href 都有獨立 E2E；檢查建置後 JavaScript 沒有 groundTruth、referenceAnswer、isTestSet 及底線形式。下載直接比對上傳的測試 PNG，失敗回外層的 data 為 null。 | 通過 |

### DoD

工具為 Python 3.12、Node 26、pnpm 10.18.3、Playwright 1.65.1、PostgreSQL 16。GitHub Actions 證據先以產品後端與雙部署未再變動的 `d7d1308f` 記錄，鍵盤焦點修補另用 `ca4cf2d5` 的 Chromium 真實回歸記錄。CI 連結附於各列。

| 檢查                            | 指令或證據                                                                                                                                      | 實際結果                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 七項產品情境與驗收去處          | `pnpm check:scenarios --page 01-04`，主規格與兩份歸檔驗收，`e2e/account/profile-avatar.spec.ts`                                                 | 135 列中 134 已覆蓋，1 既有部分驗證（S89）                                                                                                                                                                                                                                                                                                                                                                                  |
| SQLite 後端全套                 | CI `uv run pytest -m "not redis" --cov=app --cov-branch`                                                                                        | 2708 passed、7 個只對 PostgreSQL 生效的測試 skipped、12 個 Redis 測試 deselected，退出 0。[backend-sqlite](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921100005)                                                                                                                                                                                                                            |
| PostgreSQL 後端全套             | CI `TEST_DATABASE_URL=… uv run pytest -m "not redis" --cov=app --cov-branch`                                                                    | 2715 passed、0 skipped、12 個 Redis 測試 deselected，退出 0。九項本人帳號條件測試全部通過。[backend-postgres](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921099992)                                                                                                                                                                                                                         |
| Redis 會話與速率相關            | CI `uv run pytest -m redis`                                                                                                                     | 12 passed、2715 deselected、0 skipped，退出 0。[backend-redis](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921099888)                                                                                                                                                                                                                                                                        |
| SQLite 逐步遷移                 | 獨立資料庫 `alembic upgrade head` → `alembic downgrade base` → `alembic upgrade head`，`alembic current`                                        | 三段退出 0，`4b4000eee523 (head)`。CI 的 `tests/integration/test_migrations.py` 14 項通過。[backend-sqlite](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921100005)                                                                                                                                                                                                                           |
| PostgreSQL 逐步遷移             | CI `backend-postgres` 內的 `test_migrations_upgrade_downgrade_and_upgrade_again`                                                                | `tests/integration/test_migrations.py` 14 項通過，包含升級、降到 base 再升級，退出 0。[backend-postgres](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921099992)                                                                                                                                                                                                                              |
| 前端完整測試、建置、lint 與型別 | CI `pnpm --filter frontend test:coverage`、`build`、`lint`、`typecheck`                                                                         | 123 檔、1843 passed，建置、lint 與型別均退出 0。[frontend](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921100004)                                                                                                                                                                                                                                                                            |
| 真實 Chromium E2E、焦點重驗     | CI `pnpm --filter e2e test`，`pnpm --filter e2e test account/profile-avatar.spec.ts --workers=2`，以及同一份獨立 Tab 量測                       | d7d1308f 的 CI 為 258 passed，S11–S16、S62 各通過，退出 0；ca4cf2d5 的真後端頭像回歸 12 passed（25.9s），含 S11 的 Tab 焦點，退出 0。獨立量測見「缺陷」。[e2e](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921100162)                                                                                                                                                                        |
| 八個 delta、OpenAPI、生成驗證   | `pnpm exec openspec validate profile-avatar --strict`、CI 匯出 Python OpenAPI 與 Orval 產物                                                     | 嚴格檢查退出 0，兩份 OpenAPI 逐位元組一致，生成無差異。[api-contract](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921100138)                                                                                                                                                                                                                                                                 |
| Lite 公開入口                   | `E2E_TARGET=compose E2E_BASE_URL=http://localhost:8080 pnpm --filter e2e test public-entry/profile-avatar.spec.ts`                              | 通過，5,242,880 bytes 原檔、422 與 413，舊圖內容保存。[compose](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921100303)                                                                                                                                                                                                                                                                       |
| 正式版公開入口                  | `docker compose -f docker-compose.prod.yml up --build --wait` 後 `E2E_TARGET=compose E2E_BASE_URL=http://localhost:8080 pnpm --filter e2e test` | 通過，5,242,880 bytes 原檔、422 與 413，舊圖內容保存。[compose](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921100303)                                                                                                                                                                                                                                                                       |
| 文件、格式與規格                | `pnpm check:specs`、`pnpm test:scripts`、`pnpm exec notecraftapp build docs --rebuild`、`git diff --check`                                      | 檢查／建置成功，腳本 837/837。[specs](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921006920)、[scripts-tests](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921100141)、[docs-site](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921099942)                                                                                       |
| 覆蓋率與靜態檢查                | CI 合併後端三份資料，檢查不退步與 90% 關鍵分支；`semgrep`                                                                                       | 後端 96.0%（基線 95.4%），前端 statements 97.1%（97.0%）、branches 94.5%（93.0%）。認證分支後端 95.7%（337/352）、前端 98.8%（479/485）。授權分支後端 97.9%（47/48）、前端 100.0%（12/12）。門檻及靜態掃描都通過，退出 0。[coverage](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143929359951)、[semgrep](https://github.com/label-suite/label-suite/actions/runs/47008812676/job/143921006986) |
| 文件索引與主規格                | `endpoint-authorization.mdx`、`api-contract.md`、`frontend-routes.mdx`、規格覆蓋表                                                              | 行為與契約一致，Ops 依本報告同步八個 capability、更新 `docs/specs/01-account/index.mdx` 的 01-04 實作進度，保留 S89                                                                                                                                                                                                                                                                                                         |

### 人工驗收步驟

1. 以專用測試資料庫啟動。Lite 不設定 `DATABASE_URL`，將 `SQLITE_PATH`、`UPLOAD_STORAGE_ROOT` 指到私人暫存目錄；正式版令 `DATABASE_URL` 指向一次性的 PostgreSQL 測試庫。從 `backend/` 依序執行 `uv sync --locked` 與 `uv run alembic upgrade head`。從同處執行 `uv run uvicorn app.main:create_app --factory --host localhost --port 8000`，並令 `CORS_ALLOWED_ORIGINS=http://localhost:5173` 與 `PUBLIC_BASE_URL=http://localhost:5173`。
2. 從 `backend/` 執行 `uv run python -m app.scripts.create_seeder --email avatar-seeder-qa@example.com --name "驗收 Seeder"` 建立 Seeder，依提示給一次性密碼。以 `uv run python ../e2e/shared/account_db.py add --email avatar-qa@example.com --name "驗收成員"` 建立成員，另用同一指令把 Email 換成 `avatar-admin-qa@example.com`、姓名換成「驗收管理員」並加 `--role super_admin`。兩個測試帳號各從標準輸入給一次性密碼。從 repo 根以 `VITE_API_BASE_URL=http://localhost:8000 pnpm --filter frontend dev --host localhost --port 5173` 開前端。
3. 用各測試身分開 `http://localhost:5173/account/login` 登入，從儀表板點側欄「前往個人設定」。核對唯讀的遮蔽 Email。聚焦「上傳大頭照」確認可見外框，再按 Enter 或 Space 選 JPG、PNG、WebP。選完先看個人資料卡的預覽，展開側欄應維持已儲存的頭像。另改姓名及聯絡方式，按儲存應留在本頁，兩處一起換圖；重新整理與重新登入仍見新圖。
4. 再選另一張圖或點移除，直接用側欄前往儀表板、切換工作頁籤或重新整理。返回應仍讀到上次已存的圖。再點移除並儲存，兩處立即換為姓名縮寫。用開發工具確認新版圖片只在需要顯示時讀取，舊網址只回 404。
5. 用 GIF、6 MiB JPG 或比 5,242,880 bytes 大一個 byte 的圖驗證錯誤。錯誤應在提示下，儲存停用，Enter 不送請求，已存的頭像不變。再選合格長條圖，確認兩語、1470／768／767／600／390 px 的控制與圓形等比裁切。依 `pnpm prototype` 的 `http://localhost:4331/pages/account/profile.html` 核對相同版面。
6. 驗收結束停止自己啟動的服務，清理本次一次性資料庫、測試圖片及帳號憑證。正式部署的儲存檔案依澄清 Q1 已提交的裁定交 #916 安全回收。

### 缺陷

1. Tab 聚焦上傳鈕時沒有外框。Chromium 實測 `:focus-visible` 為 true，原 `outline-style` 是 `none` 且 box-shadow 是 `none`。對應 `ui-design.md` 的桌面頭像控制項。前端修正後，以相同 Tab／Shift+Tab 順序重驗為 `solid 2px`、offset `3px`、色彩 `rgb(99, 102, 241)`。既有 S11 加入相同 CSS 斷言。

### 觀察

S89 既有移交已核對 #728 仍開啟。實體舊檔回收依 Q1 由 #916 追蹤，替換或移除的使用者可見結果已以 HTTP 驗證。

### 待處理

無。

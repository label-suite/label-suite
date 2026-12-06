# Proposal

## Why

後端每個錯誤回應都已帶追蹤碼（`traceId`／`X-Correlation-ID`），前端錯誤物件也拿得到，但目前沒有任何業務畫面把它顯示出來：使用者遇到「平台暫時沒有回應」時，沒有東西可以交給系統管理員，管理員也就無從在伺服器紀錄裡找到那一次失敗。api-agent-rules A7 要求這類錯誤附上追蹤碼，維護者 2026-12-06 裁定追蹤碼不算系統內部資訊並核可全站做法（規格 07-01 Q25、Q26），本 change 依這兩項把 23 處通用錯誤補上追蹤碼那一行。

## What Changes

- **通用錯誤附上追蹤碼**：畫面顯示「平台暫時沒有回應」這類通用錯誤，而這次失敗帶有追蹤碼時，說明下方多一行次要文字色的「追蹤碼：{traceId}」（英文 `Trace ID: {traceId}`），追蹤碼完整顯示、不截短（07-01-S74；system-design §設計結論；ui-design §元件樹 › 共用元件 `TraceIdLine`）
- **觸發條件不限 5xx**：只看「畫面顯示的是原規格的通用句子」且「這次失敗帶有追蹤碼」，不以狀態碼判斷；欄位錯誤、帳號或密碼錯誤、太頻繁、Email 已存在等原規格自己的句子不加這一行（主 session 依常設授權決定 T1；system-design §23 處的傳遞路徑）
- **沒有追蹤碼時整行不出現**：斷線、逾時，或代理自己回的錯誤頁沒有追蹤碼時，只有說明句，不留空白列（07-01-S75）
- **複製追蹤碼**：那一行旁邊有一個只有文字的小型外框按鈕「複製」（英文 `Copy`），無障礙名稱「複製追蹤碼」（英文 `Copy trace ID`）；按下後按鈕字變「已複製」（英文 `Copied`）約 2 秒再變回（07-01-S76、S82；ui-design §元件樹）
- **剪貼簿不允許寫入**：改為選取追蹤碼文字，按鈕字維持「複製」；不另外對螢幕閱讀器朗讀任何訊息，追蹤碼本身仍是可讀文字（07-01 §邊界情況、S77；主 session 決定 T2 與朗讀處理）
- **四種錯誤呈現共用同一行**：表單錯誤橫幅（第 1–10 處）、區塊載入失敗與區塊提示（第 11、18–21 處）、區段內錯誤訊息（第 12–17 處）、錯誤提示（第 22、23 處），共 23 處（07-01-S78～S81；system-analysis §範圍）。第 23 處「設定密碼信寄送失敗」的提示屬維護者核可的 23 處，照樣附上
- **同一畫面兩個請求一起失敗時只顯示一個**：個人設定頁整頁載入失敗時只顯示個人資料那一個請求的追蹤碼（主 session 決定 T3）
- **跨畫面帶過去的追蹤碼先驗證**：檢查登入狀態失敗後被帶回登入頁（第 3 處）、從 Google 回到登入頁或個人設定頁（第 4、19 處），追蹤碼跟著說明一起帶到下一個畫面；讀的一側比對 `^[A-Za-z0-9-]{8,64}$`，不合格當作沒有（Hard Rule 9；system-design §前端的斷點與補法）
- **改寫與追蹤碼相反的既有條文**：`app-shell-sidebar` 禁止被帶回的登入頁顯示追蹤碼的條文，改成通用錯誤附追蹤碼那一行（維護者裁定 D1）；`dashboard` 的「畫面上沒有任何錯誤代碼或追蹤識別碼」與 `features/dashboard/dashboard-load-error.tsx` 的對應註解，改寫為「接上真的資料來源後改用共用的追蹤碼那一行」，儀表板這次不顯示追蹤碼（維護者裁定 D3）
- **元件展示頁新增「追蹤碼」一節**：錯誤橫幅、區塊載入失敗、區段錯誤訊息、錯誤提示與 64 字元長追蹤碼五個樣本（ui-design §元件展示頁）
- **不做**：後端任何異動（端點、欄位、錯誤碼、`openapi.json` 都不變，api-contract §端點總覽）；通用句子的字面、出現與消失時機、「重試」行為；儀表板顯示追蹤碼（接上資料來源的那一張再做）；開發用健康檢查頁；無權限與找不到畫面（403／404 不顯示追蹤碼的條文維持）；使用者拿到追蹤碼後要交給誰（system-analysis §需求矛盾 4，沒有規格定義）
- 沒有破壞性變更。api-contract §不能被改掉的行為列出的三點（錯誤外層必有 `traceId`、與 `X-Correlation-ID` 同值且符合格式、CORS 公開該標頭），是後續 change 改動時才算 **BREAKING**，本次不改

## Capabilities

### New Capabilities

- `error-trace-display`：畫面上的通用錯誤怎麼附追蹤碼。涵蓋觸發條件（通用句子且有追蹤碼，不限 5xx）、那一行的字面與樣式、沒有追蹤碼時不出現、複製與「已複製」、剪貼簿不允許時選取文字、按鈕的無障礙名稱、四種錯誤呈現共用同一行、同一畫面只顯示一個追蹤碼、跨畫面帶過去的值先驗證，以及套用的 23 處清單。各頁的通用句子仍由原本的 capability 定義，本 capability 只規定「通用句子出現時多一行」，所以擁有那 23 處畫面的 capability（`account-login`、`auth-guard`、`self-registration`、`password-reset`、`account-email-change`、`account-profile`、`notification-preferences`、`account-password-change`、`google-account-link`、`user-management`、`audit-log`）的既有 Requirement 不必改寫，也已核對沒有與這一行相衝突的條文

### Modified Capabilities

- `app-shell-sidebar`：Requirement「側欄不顯示系統內部資訊」拿掉「追蹤識別碼」；Scenario「錯誤訊息不出現系統內部資訊」改成被帶回的登入頁在通用說明下方顯示追蹤碼那一行，錯誤代碼與 API 路徑仍不出現（07-01 Q25、S74；維護者裁定 D1）
- `dashboard`：Requirement「讀取任務角色失敗時顯示錯誤與重試」的 Scenario「讀取失敗顯示錯誤與重試」不再寫「沒有任何錯誤代碼或追蹤識別碼」，改寫為目前沒有真的資料來源、不顯示追蹤碼那一行，接上資料來源後改用共用的追蹤碼那一行；畫面行為不變（維護者裁定 D3）
- `component-gallery`：新增「展示頁展示追蹤碼那一行的樣本」一條 Requirement（錨點 `#trace-id`、五個樣本），與既有「展示頁展示無權限與找不到的樣本」同一種寫法（ui-design §元件展示頁）

## 需求來源

| 來源                                                     | 章節                                                                                                                                                                                                                                                                                         |
| :------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 規格 07-01 `docs/specs/07-shared/01-sidebar.mdx`         | §卡控機制「系統要向使用者顯示錯誤」「畫面顯示『平台暫時沒有回應』這類通用錯誤，而這次失敗帶有追蹤碼」「通用錯誤的這次失敗沒有追蹤碼」；§邊界情況「按『複製』時瀏覽器不允許寫入剪貼簿」；§驗收標準 07-01-S74～S82；§已確認決議 Q25、Q26（PR #947，分支 `docs/error-trace-id-spec`，尚未合併） |
| 規格 01-01 `docs/specs/01-account/01-login.mdx`          | §規格 › 用 Email 與密碼登入 第 16 條、§用 Google 帳號登入；§已確認決議 Q13；驗收 01-01-S43（第 1–4 處的通用句子，字面不變）                                                                                                                                                                  |
| 規格 01-02 `docs/specs/01-account/02-register.mdx`       | 驗收 01-02-S14、S32、S51、S62、S66、S68（第 5、6 處；S51 兩種情況的追蹤碼各自隨機，不構成差別）                                                                                                                                                                                              |
| 規格 01-03 `docs/specs/01-account/03-reset-password.mdx` | §規格 › 申請重設 第 7、8 條；§已確認決議 Q5；驗收 01-03-S31、S32（第 8–10 處；寄不出信時是成功那一句，不附追蹤碼）                                                                                                                                                                           |
| 規格 01-04 `docs/specs/01-account/04-profile.mdx`        | §已確認決議 Q9；驗收 01-04-S03、S29、S59、S104、S127、S128、S130（第 7、11–19 處）                                                                                                                                                                                                           |
| 規格 01-05 `docs/specs/01-account/05-login-state.mdx`    | §業務流程（被帶回登入頁，第 3 處）                                                                                                                                                                                                                                                           |
| 規格 06-01 `docs/specs/06-admin/01-user-management.mdx`  | §規格 › 邀請新帳號、§異動紀錄；驗收 06-01-S27、S47（第 20–23 處）                                                                                                                                                                                                                            |
| 規格 02-01 `docs/specs/02-dashboard/01-dashboard.mdx`    | §這一頁顯示哪一種版面 第 13–15 條（儀表板排除，只改說明）                                                                                                                                                                                                                                    |
| `docs/specs/00-prd.mdx`                                  | §使用者角色、§權限矩陣（角色與權限上限不變）                                                                                                                                                                                                                                                 |
| 規則文件                                                 | api-agent-rules A7 §正例「`5xx`」、A7 附註「A7 的 single-flight 與 correlation id」、A7 §禁止、A8 §禁止；frontend-agent-rules F1、F3、F5                                                                                                                                                     |
| Issue #941                                               | §背景、§工作項；2026-12-06 檢查點留言（維護者核可的字面、位置、複製按鈕、23 處範圍、儀表板與健康檢查頁排除）                                                                                                                                                                                 |
| 本 change 的上游產出                                     | system-analysis §已定的決議、§範圍、待決問題 1–6；system-design §23 處的傳遞路徑、§技術待決問題；ui-design §元件樹、§畫面狀態、§待決問題 1–3；api-contract §前端依賴的既有欄位                                                                                                               |

system-analysis 待決問題 1–6 的處理：1、5、6 由維護者裁定 D1、D2、D3；2、3、4 由主 session 依常設授權決定 T1、T2、T3。ui-design 待決 1（剪貼簿不允許時的朗讀）決定為不加朗讀；待決 2（第 23 處）決定為依核可範圍納入；待決 3（按鈕外觀）確認為只有文字的小型外框按鈕，與核可的提案一致。以上都記在本 proposal，clarification 不再重問。

## 待決問題

本 proposal 沒有需要維護者重新決定的需求問題。以下兩點要在後續步驟處理：

1. **規格依據尚未合併**：07-01 的 Q25、Q26 與 S74～S82 在 PR #947，尚未進 `main`。本 change 的 delta 全部追溯到這幾條；本 change 的 PR 合併前，PR #947 必須先合併，否則 `main` 上的 openspec 會指向不存在的規格條文
2. **上游產出只引用到 S77**：system-design 與 ui-design 的依據只寫 07-01-S74～S77，沒有引用 S78（表單錯誤）、S79（區塊載入失敗）、S80（區段錯誤訊息）、S81（錯誤提示）、S82（螢幕閱讀器讀出按鈕名稱）。這五條的行為兩份文件其實都已涵蓋（四種呈現與無障礙名稱），屬引用缺漏；specs 撰寫時直接以 S78～S82 為對應 Scenario 的來源，不影響設計內容

## Impact

- **後端**：無。不改端點、模組、資料表、錯誤碼與 `app/core/`；`backend/openapi.json` 與 Orval 產物不變（api-contract §端點總覽）
- **前端共用**：新檔 `frontend/src/components/trace-id-line.tsx`（`TraceIdLine`）；`frontend/src/api/api-error.ts` 新增 `isTraceId`、`traceIdOf`；`frontend/src/components/ui/toast.tsx` 多一個追蹤碼插槽；`frontend/src/components/app-shell/shell-main.tsx` 把 `TraceIdLine` 放進插槽；`common` 命名空間新增四句中英文案
- **前端各處**：`frontend/src/features/auth/`（`form-error-banner.tsx`、`one-time-link-retry-panel.tsx`、`session-query.ts`、通知導覽 state、`google-callback-handler.tsx`、登入、註冊、驗證連結、忘記密碼與設定新密碼的 controller）、`frontend/src/features/account-profile/`（`field-message.tsx`、`use-profile-data.ts`、各區段表單 hook 與區段元件、Google 連結）、`frontend/src/pages/account-profile/profile-page.tsx`、`frontend/src/features/admin/`（`user-error-notice.ts`、`use-user-actions.ts`、`user-list-load-error.tsx`、`audit-log-sheet.tsx`）、`frontend/src/features/dashboard/dashboard-load-error.tsx`（只改註解）；逐處對照見 system-design §23 處的傳遞路徑
- **元件展示頁**：新檔 `frontend/src/pages/dev-gallery/trace-id-section.tsx`，`variant-catalog.ts` 新增 `traceIdSampleValues`
- **測試**：`TraceIdLine` 元件測試要自行 stub 剪貼簿（成功與拒絕）並用假時鐘驗約 2 秒；各處整合測試沿用 `frontend/src/test/*-fixtures.ts` 已有的 `traceId`，另補斷線或逾時的案例；登入狀態 fixture 補 `signedOut.traceId`
- **常駐文件**：`docs/diagrams/architecture/frontend-routes.mdx` 的「單一 HTTP 邊界」「元件展示頁」兩段與決策紀錄，ui-ux 已在本分支改好（ui-design §常駐文件異動），實作完成後由寫那段程式的前端 task 依實作校正；`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、資料表字典與 ER 不變
- **規格實作進度**：受影響的規格頁為 07-01、01-01～01-05、06-01；由 acceptance 與 ops 依規格實作進度流程處理 `docs/specs/` 各模組 index 的「實作進度」欄
- **相依**：無新套件。進行中的 `pytest-xdist` change 與本 change 沒有重疊的檔案或行為；#728／PR #940 使用者管理頁「先不顯示」的部分由本 change 接手；儀表板的套用留給接上資料來源的那一張

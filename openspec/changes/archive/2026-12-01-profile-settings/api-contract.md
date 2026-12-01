# API Contract

本份是 change `profile-settings`（Issue #867，規格 01-04 個人設定的個人資料、密碼設定、通知設定與連結 Google 帳號，加上從 #727 移交的 `01-05-S13`、`S14`、`S19`、`S21`）的前後端交接依據：七個新端點與一個改了行為的既有端點的路徑、operationId、request 與 response 欄位、錯誤碼、角色、欄位遮蔽與測試集答案隔離。分層、交易與序列見 `system-design.md`，本份不重畫。換 Email（#868）與頭像（#866）不在本份。

全部端點掛在 `/api/v1`，成功回應包一層 envelope `{ success, code, message, data, timestamp, traceId }`，下面各段的 Response 只寫 `data` 那一層。本次有兩個 envelope 例外，都是 `204` 無 body，理由寫在該端點的段落：`updateCurrentPassword`、`createGoogleLink`。

Issue #867 規劃審閱後的檢查點（維護者 2026-12-01）另加三項，本份已併入：開始連結 Google 要先驗現有密碼（`createGoogleLinkAuthorization` 收 `currentPassword`）；改密碼與開始連結共用一個以登入狀態為範圍的現有密碼嘗試次數（`429 ACCOUNT_REAUTH_LIMITED`）；同時送出造成的寫入失敗回 `409 ACCOUNT_UPDATE_CONFLICT`，前端顯示「平台暫時沒有回應，請稍後再試。」。設計見 `system-design.md` D10–D12。

本份定案 `system-design.md` 的 T1（`state` 的 `link.` 前綴與回程頁的分流）、T3（Email 遮蔽規則）與 T6（通知事件鍵），並定下 `ui-design.md` 待決 3（一支 `getCurrentProfile` 全給）的契約面；待決 2 的路由面（回程頁移出 `PublicOnlyRoute`）仍歸 ui-design，本份只定它要依什麼分流。

## 端點總覽

| Method  | Path                                 | operationId                     | 模組（tag） | 角色                                                     | 異動                                                                                         |
| :------ | :----------------------------------- | :------------------------------ | :---------- | :------------------------------------------------------- | :------------------------------------------------------------------------------------------- |
| `GET`   | `/api/v1/current-profile`            | `getCurrentProfile`             | `account`   | 平台成員、系統管理員（含 Seeder 管理員），只限自己的帳號 | 新增                                                                                         |
| `PATCH` | `/api/v1/current-profile`            | `updateCurrentProfile`          | `account`   | 同上                                                     | 新增                                                                                         |
| `PUT`   | `/api/v1/current-password`           | `updateCurrentPassword`         | `account`   | 同上                                                     | 新增（`204`）                                                                                |
| `GET`   | `/api/v1/notification-preferences`   | `getNotificationPreferences`    | `account`   | 同上                                                     | 新增                                                                                         |
| `PUT`   | `/api/v1/notification-preferences`   | `updateNotificationPreferences` | `account`   | 同上                                                     | 新增                                                                                         |
| `POST`  | `/api/v1/google-link-authorizations` | `createGoogleLinkAuthorization` | `account`   | 同上                                                     | 新增：**開始**連結 Google                                                                    |
| `POST`  | `/api/v1/google-links`               | `createGoogleLink`              | `account`   | 同上                                                     | 新增（`204`）：**完成**連結 Google                                                           |
| `POST`  | `/api/v1/google-sessions`            | `createGoogleSession`           | `account`   | 不檢查（不變）                                           | **修改行為，不改形狀**：拒收連結用途的流程 cookie；已連結帳號登入時更新顯示用的 Google Email |
| `GET`   | `/api/v1/google-authorization`       | `getGoogleAuthorization`        | `account`   | 不檢查（不變）                                           | **不改**：登入流程的 `state` 維持不帶前綴；流程 cookie 多帶用途 `login`，對前端不可見        |
| `GET`   | `/api/v1/auth-options`               | `getAuthOptions`                | `account`   | 不檢查（不變）                                           | **不改**：個人設定沿用它的 `googleEnabled` 決定要不要顯示第五個區塊（`01-04-S68`）           |
| `GET`   | `/api/v1/current-session`            | `getCurrentSession`             | `account`   | 已登入（不變）                                           | **不改**：改姓名成功後前端 invalidate 它，側欄讀到新的 `name`（`01-04-S05`）                 |

operationId 由 `generate_operation_id`（`app/core/openapi.py`）依「method 加 `/api/v1` 之後最後一個非參數路徑段」算出，不手寫：

- `current-profile` → `CurrentProfile`（不以 `s` 結尾，不變）→ `getCurrentProfile`、`updateCurrentProfile`；`current-password` 的 `password` 以 `ss` 結尾，依規則不變 → `updateCurrentPassword`；`google-link-authorizations` → `createGoogleLinkAuthorization`；`google-links` → `createGoogleLink`
- **`notification-preferences` 要在 `_IRREGULAR_SINGULARS` 加一筆 `"preferences": "preferences"`**，算出 `getNotificationPreferences`、`updateNotificationPreferences`。不加的話會算成 `getNotificationPreference`。理由同既有的 `"options": "options"`（`getAuthOptions`）：這個資源是「一整份偏好」，不是集合裡的一筆；`backend-modules.mdx` 與 `ui-design.md` 都已用複數名稱。這是改產生器的字表，不是逐個覆寫 operationId；之後任何以 `preferences` 結尾的路徑都會照這筆算
- **命名**：`createGoogleLinkAuthorization` 是**開始**（建立一次連結授權，回 Google 的授權網址），`createGoogleLink` 是**完成**（建立連結本身）。`ui-design.md` §API 對應 表把開始寫成 `createGoogleLink`、完成寫成「待決 2」，以本份為準
- 七個都不與既有的十三個（`getHealth`、`getAuthOptions`、`createSession`、`getCurrentSession`、`createSessionRefresh`、`deleteCurrentSession`、`getGoogleAuthorization`、`createGoogleSession`、`createRegistration`、`createRegistrationVerification`、`createPasswordResetRequest`、`createPasswordLinkCheck`、`createPasswordLinkRedemption`）重複；`createGoogleLink` 與 `createGoogleSession`、`getGoogleAuthorization` 都不同名
- 路徑用 `current-` 前綴表達「呼叫者自己的」單一資源，與既有 `current-session` 同一個寫法；路徑與 body 都沒有帳號識別碼
- `google-link-authorizations` 是命令資源（「一次連結授權」），沿用既有 `password-link-checks` 的寫法用 `POST` 加複數名詞，不用動詞式路徑
- OpenAPI component 名稱：`ProfileData`（外層 `ProfileDataResponse`）、`ProfileUpdateRequest`、`PasswordUpdateRequest`、`NotificationPreferencesData`（外層 `NotificationPreferencesDataResponse`）、`NotificationPreferenceItem`、`NotificationPreferencesUpdateRequest`、`NotificationEventKey`（enum）、`GoogleLinkAuthorizationRequest`、`GoogleLinkRequest`；開始連結的回應**沿用**既有的 `GoogleAuthorizationData`（外層 `GoogleAuthorizationDataResponse`），不另開一個同形狀的 component

**BREAKING**：無。七個端點都是新增；`createGoogleSession` 的 request、response 與錯誤碼都不變，只多一種回 `400 ACCOUNT_GOOGLE_FLOW_INVALID` 的情況（流程 cookie 是連結用途），正常的登入流程碰不到；`getGoogleAuthorization` 不變。`account` 的 router 與 schemas 拆成套件不改任何路徑、operationId 或 component 名稱。

### 共用約定

**權限與帳號來源**：七個端點都掛 `require_permission`（`app/core/authz.py`）：讀（兩個 `GET`）用 `account.profile.view`，寫（其餘五個）用 `account.profile.edit`。帳號一律取自 `grant.principal.user_id`，開始與完成連結另用 `grant.principal.session_id`；**路徑、query 與 body 都沒有帳號識別碼**，所以沒有讀或改別人帳號的入口（`(o)`）。沒有路徑參數，`require_permission` 不會因轉換失敗回 `404`。

**拒絕順序**（寫入端點）：`403 CSRF_FAILED`（middleware，路由之前）→ `401 AUTH_REQUIRED` → `403 PERMISSION_DENIED` → `422 VALIDATION_FAILED`（body）→ 業務錯誤。讀取端點沒有 CSRF 與 body，從 `401` 開始。

**CSRF**：五個寫入端點**都不在** `CSRF_EXEMPT_OPERATIONS`，照預設驗 `X-CSRF-Token`（前端 mutator 自動帶）；放行清單維持七條不改。沒有 access cookie 的請求不驗 CSRF，直接在授權第 1 步回 `401`。

**只收 JSON、未知欄位**：寫入端點的 body 一律 `Content-Type: application/json`，繼承 `RequestModel`：只收 camelCase、未宣告的欄位回 `422`（`errors[].code` 為 `extra_forbidden`）。所以送 `email`、`role`、`isActive` 之類想改帳號其他欄位的 body 一律 `422`、什麼都不改（`01-04-S04` 的後端面）。七個端點都沒有 query 參數，送了會被忽略。

**語系**：錯誤外層的 `message` 依 `Accept-Language`；本份引用的中文句子是 zh-TW 的值。前端依 `status` 與 `code` 對到自己語言檔的鍵（沿用 `use-reset-password-controller.ts` 對 `ACCOUNT_LINK_UNUSABLE` 的做法），不顯示也不翻譯後端的 `message`；各端點段落的「前端對應」寫出鍵名，字面以 `ui-design.md` §語言檔鍵 為準。

**沒有回應**：`5xx`、逾時與網路錯誤，各段的前端一律顯示 `profile.error.unavailable`「平台暫時沒有回應，請稍後再試。」（規格 01-04 Q9），不另寫。

**同時寫入衝突**：`updateCurrentPassword` 與 `createGoogleLink` 的寫入是條件式 `UPDATE`；同一個帳號另一個請求先寫入（例如兩台同時改密碼，或改密碼與連結 Google 同時送出），後到的一方受影響列數為 0，rollback 後回 `409 ACCOUNT_UPDATE_CONFLICT`（`account.update_conflict`），什麼都不寫。訊息 zh-TW 為「平台暫時沒有回應，請稍後再試。」，英文為 `The platform is not responding. Please try again later.`（與 `ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE` 同一句）。前端對到 `profile.error.unavailable`，表單內容保留，使用者重送即可。不另借既有碼：`ACCOUNT_REFRESH_CONFLICT` 專指 refresh token 重放，`503` 的兩個碼專指資料庫與寄信佇列。`409` 不觸發 A6 的延續。

**現有密碼的嘗試次數**：`updateCurrentPassword`（帳號有本地密碼時）與 `createGoogleLinkAuthorization`（帳號有本地密碼時）共用一個計數，範圍是**這一段登入狀態**（`principal.session_id`）。兩處合計輸錯 10 次之後，同一段登入狀態在 30 分鐘內兩支都回 `429 ACCOUNT_REAUTH_LIMITED`（`account.reauth_limited`），**連正確的密碼也一樣**、不驗密碼、這一次不計入也不延長；不帶 `Retry-After`、body 不帶次數或剩餘時間。訊息 zh-TW 為「嘗試次數過多，請 30 分鐘後再試」，英文為 `Too many attempts. Try again in 30 minutes.`。輸對一次歸零。不鎖帳號、不經過登入失敗鎖定：其他裝置的登入狀態、重新登入之後的新登入狀態、`createSession` 都不受影響（規格 01-04 Q15）。沒有本地密碼的帳號補設密碼不計數。計數服務連不上時放行（照常驗密碼），不回 `429`。前端對到 `profile.reauth.limited`（鍵名建議，字面以 `ui-design.md` §語言檔鍵 為準），顯示在送出那個區塊的現有密碼欄下，與 `profile.password.wrongCurrent` 同一個位置；不清表單、不重試、不帶到登入頁。

**通用錯誤**：每個端點另外可能回父 router 宣告的 `404`、`405`、`406`、`500`，下面各段不重列。`401 AUTH_REQUIRED` 由 A6 那一層先試一次延續，延續失敗才清前端登入狀態並帶到登入頁（`01-04-S02`），各段不重寫。

**測試集答案隔離**：標記員能到達這七個端點（標記員是平台成員）。它們只讀寫呼叫者自己的 `users` 欄位、自己的登入狀態、自己的一次性連結與自己的通知偏好；`account` 模組不 import 任何任務、資料集或答案的表。七段的「測試集答案隔離」都是「無」，理由同此。

## 常駐文件異動

規劃階段已改好，內容以常駐文件為準；這裡只摘要。

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                   | 異動                           | 摘要                                                                                                                                                                                                                                                                                                                                  |
| :--------------------------- | :------------------- | :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `error-codes.mdx`            | 模組專屬碼 › account | 新增兩列、修改三處             | 新增 `ACCOUNT_CURRENT_PASSWORD_INVALID`（`400`）、`ACCOUNT_GOOGLE_LINK_FAILED`（`400`）；`ACCOUNT_GOOGLE_UNAVAILABLE` 的產生位置改成 `GoogleOidcFlow`、端點欄加 `createGoogleLinkAuthorization`；`ACCOUNT_GOOGLE_FLOW_INVALID` 的產生位置改成 `GoogleOidcFlow.identify`、觸發條件加「流程 cookie 是連結用途」；開頭的錯誤數改成十三個 |
| `error-codes.mdx`            | 通用碼               | 修改四格、收合區塊一條         | `VALIDATION_FAILED`、`CSRF_FAILED` 的端點欄加五個寫入端點；`AUTH_REQUIRED`、`PERMISSION_DENIED` 的端點欄加七個端點（`PERMISSION_DENIED` 不再是「目前沒有」）；`AUTH_REQUIRED` 的產生位置改指 `router/auth.py`；收合區塊的「目前沒有端點掛 `require_permission`」改寫                                                                  |
| `error-codes.mdx`            | 模組專屬碼 › account | 審閱後追加：新增兩列、修改一列 | 新增 `ACCOUNT_REAUTH_LIMITED`（`429`）、`ACCOUNT_UPDATE_CONFLICT`（`409`）；`ACCOUNT_CURRENT_PASSWORD_INVALID` 的產生位置改成 `ReauthLimitService.verify_current_password`、端點欄加 `createGoogleLinkAuthorization`；開頭的錯誤數改成十五個                                                                                          |
| `error-codes.mdx`            | 決策紀錄             | 新增兩列                       | 依據本 change（規劃，待實作後校正）；審閱後追加的兩個碼一列                                                                                                                                                                                                                                                                           |
| `endpoint-authorization.mdx` | 端點                 | 新增七列，修改開頭段           | 七列都是：系統角色「平台成員、系統管理員（含 Seeder 管理員）」、任務成員身分「不檢查」、PRD 權限矩陣「依系統角色：01 帳號，`R (o)` 或 `E (o)`」、遮蔽欄見下面各段；開頭段的端點數改成二十、handler 位置改成 `router/` 套件；既有十二列的出處 `router.py` 改成 `router/auth.py`                                                        |
| `endpoint-authorization.mdx` | 已知限制             | 修改一列                       | 「目前沒有任何端點掛它」改成「平台層只有個人設定的七個端點掛它；任務範圍沒有」                                                                                                                                                                                                                                                        |
| `endpoint-authorization.mdx` | 端點                 | 審閱後追加：修改兩列           | `updateCurrentPassword`、`createGoogleLinkAuthorization` 的附加條件加「有本地密碼時要現有密碼，且這一段登入狀態的嘗試次數未滿」；角色與 PRD 格不變                                                                                                                                                                                    |
| `endpoint-authorization.mdx` | 決策紀錄             | 新增兩列                       | 依據本 change（規劃，待實作後校正）；審閱後追加的現有密碼條件一列                                                                                                                                                                                                                                                                     |

`endpoint-authorization.mdx` 新增的七列都**沒有超出** PRD §權限矩陣：「01 帳號（自己的帳號與個人設定）」平台成員與系統管理員都是 `R/E (o)`，七個端點讀或改的都只是呼叫者自己的帳號，沒有放寬任何一格。

## getCurrentProfile

- **Method / Path**：`GET /api/v1/current-profile`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；`require_permission(account.profile.view)`；只讀自己的帳號
- **CSRF**：不適用（`GET`）
- **Cookie**：不設也不清
- **服務的 Scenario**：`01-04-S01`、`S02`、`S04`、`S42` 與 `S43`（`hasPassword` 決定顯示幾個密碼欄）、`S64`、`S71`、`S72`；`S68` 不靠它（靠 `getAuthOptions.googleEnabled`）

### Request

沒有 path、query 或 body。

| 位置   | 欄位              | 型別   | 必填 | 驗證                           |
| :----- | :---------------- | :----- | :--- | :----------------------------- |
| cookie | `__Host-ls_at`    | string | 是   | access token；缺或無效回 `401` |
| header | `Accept-Language` | string | 否   | 只決定錯誤訊息的語言           |

### Response

`200`，`data` 是 `ProfileData`：

| 欄位           | 型別    | nullable | 說明                                                                                                                                                      |
| :------------- | :------ | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`         | string  | 否       | 姓名（存的是去前後空白後的值）                                                                                                                            |
| `contactInfo`  | string  | 否       | 聯絡方式，照存的原樣；沒填是空字串 `""`，不是 `null`                                                                                                      |
| `maskedEmail`  | string  | 否       | 遮住一部分的 Email，規則見下方「Email 遮蔽規則」；**完整 Email 不在這個回應裡**                                                                           |
| `hasPassword`  | boolean | 否       | 帳號有沒有本地密碼；`false` 時前端不顯示現有密碼欄、按鈕改「設定密碼」（`S42`）                                                                           |
| `googleLinked` | boolean | 否       | 帳號有沒有連結 Google 帳號                                                                                                                                |
| `googleEmail`  | string  | 是       | 連結的 Google 帳號的 Email（正規化後的值）；`googleLinked` 為 `false` 時一律 `null`；為 `true` 但平台還沒記下時也是 `null`，前端只顯示「已連結」（`S72`） |

不回的欄位：完整 `email`、`hashed_password`、`google_subject`、`credential_version`、`is_seeder`、`role`、`is_active`、`anonymized_at`、帳號識別碼與登入狀態識別碼。完整 Email 本人可從 `getCurrentSession` 取得，本頁不需要。

**Email 遮蔽規則（T3 定案）**：`users.email` 存的是正規化後的值（必有一個 `@`）。以最後一個 `@` 分成本地部分與網域：

1. 本地部分的字元數（以 Unicode code point 計）**大於 3**：留前 3 個字元
2. 否則（1 到 3 個字元）：只留第 1 個字元
3. 後面一律接固定的 `***`（不論藏了幾個字元，不洩漏長度），再接 `@` 與**完整的網域**

| `users.email`       | `maskedEmail`        |
| :------------------ | :------------------- |
| `ms.chen@gmail.com` | `ms.***@gmail.com`   |
| `abcd@example.org`  | `abc***@example.org` |
| `abc@example.org`   | `a***@example.org`   |
| `a@example.org`     | `a***@example.org`   |

第一列對上 prototype 的唯一例子。結果一定不含完整的本地部分。實作是 `ProfileService` 旁的純函式 `mask_email`，有單元測試覆蓋上表四列。

範例：

```json
{
  "name": "陳小明",
  "contactInfo": "LINE: ming0101",
  "maskedEmail": "ms.***@gmail.com",
  "hasPassword": false,
  "googleLinked": true,
  "googleEmail": "ming.chen@gmail.com"
}
```

### 欄位遮蔽

| 欄位              | 誰看不到                             | 遮蔽後的值                               |
| :---------------- | :----------------------------------- | :--------------------------------------- |
| `email`           | 所有人（含本人）在這個回應裡         | 不回；改回 `maskedEmail`                 |
| `hashed_password` | 所有人                               | 不回；只以 `hasPassword` 的真假回給本人  |
| `google_subject`  | 所有人                               | 不回；只以 `googleLinked` 的真假回給本人 |
| `google_email`    | 本人以外的所有人（本端點只回本人的） | 本人看得到 `googleEmail`；沒有別人的入口 |

沒有依角色而不同的遮蔽：平台成員與系統管理員讀自己時拿到的欄位相同。

### 測試集答案隔離

無（見共用約定）。

### 錯誤

| HTTP  | `code`              | 觸發條件                                                         | 前端對應                                                                                    |
| :---- | :------------------ | :--------------------------------------------------------------- | :------------------------------------------------------------------------------------------ |
| `401` | `AUTH_REQUIRED`     | 沒有 access cookie、token 驗不過或過期、登入狀態已撤銷、帳號停用 | 延續一次；仍失敗則帶到登入頁（`S02`）                                                       |
| `403` | `PERMISSION_DENIED` | 矩陣把呼叫者系統角色的 `account.profile.view` 關掉               | 頁面顯示無權限狀態，不重試（A7）                                                            |
| `404` | —                   | 不適用：路徑沒有資源識別碼，帳號一定是呼叫者自己                 | —                                                                                           |
| `5xx` | `INTERNAL_ERROR` 等 | 伺服器錯誤                                                       | 頁首下方錯誤橫幅 `profile.error.unavailable` 加「重試」，已載入的資料保留（`ui-design.md`） |

## updateCurrentProfile

- **Method / Path**：`PATCH /api/v1/current-profile`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；`require_permission(account.profile.edit)`；只改自己的帳號
- **CSRF**：要
- **Cookie**：不設也不清
- **服務的 Scenario**：`01-04-S04`、`S05`、`S06`、`S07`、`S08`、`S10`、`S60`

用 `PATCH`：它只改個人資料裡兩個可編輯的欄位，Email、`hasPassword`、Google 連結都不能經由它改；兩個欄位**都必填**，因為畫面的「儲存」一次送出整張表單。

### Request

| 位置 | 欄位          | 型別   | 必填 | 驗證                                                                                                                                                                          |
| :--- | :------------ | :----- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| body | `name`        | string | 是   | 共用型別 `DisplayName`（與 `createRegistration` 的 `name` 同一份）：去掉前後空白後 **1–100 字元**，存去空白後的值。空白或只有空白回 `422`（`S06`），101 字元回 `422`（`S60`） |
| body | `contactInfo` | string | 是   | **0–255 字元**，照原樣存，不去空白、不檢查格式（規格 01-04 Q4）；空字串 `""` 合法（`S08`）；256 字元回 `422`（`S10`）                                                         |

```json
{ "name": "陳小明", "contactInfo": "" }
```

### Response

`200`，`data` 是更新後的 `ProfileData`（欄位與遮蔽同 `getCurrentProfile`）。前端用它 `setQueryData` 更新 `getCurrentProfile`，並 invalidate `getCurrentSession`，側欄的名稱與縮寫跟著變（`S05`）。

### 欄位遮蔽

同 `getCurrentProfile`。

### 測試集答案隔離

無（見共用約定）。

### 錯誤

| HTTP  | `code`              | 觸發條件                                                                                                  | 前端對應                                                                                                                                                                                                                                           |
| :---- | :------------------ | :-------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `401` | `AUTH_REQUIRED`     | 同 `getCurrentProfile`                                                                                    | 同上                                                                                                                                                                                                                                               |
| `403` | `CSRF_FAILED`       | 帶著 access cookie 但 `X-CSRF-Token` 缺或不符                                                             | 通用錯誤（mutator 處理）                                                                                                                                                                                                                           |
| `403` | `PERMISSION_DENIED` | 矩陣把 `account.profile.edit` 關掉                                                                        | 無權限狀態，不重試                                                                                                                                                                                                                                 |
| `422` | `VALIDATION_FAILED` | `name` 缺、空白或超過 100 字元；`contactInfo` 缺或超過 255 字元；未宣告的欄位；body 不是 JSON。什麼都不寫 | 前端送出前已擋下（`S06`、`S10`、`S60` 都是「沒有送出」），`422` 只是保底：依 `errors[].field` 顯示在 `name` 或 `contactInfo` 欄下（姓名空：「姓名為必填欄位」；聯絡方式：「聯絡方式不能超過 255 個字元」；姓名超長的字面待 `ui-design.md` 落差 2） |

## updateCurrentPassword

- **Method / Path**：`PUT /api/v1/current-password`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；`require_permission(account.profile.edit)`；只改自己的密碼
- **CSRF**：要
- **Cookie**：**不設也不清**。這一台的 access token 照常可用（`credential_version` 不變，`system-design.md` D1）
- **服務的 Scenario**：`01-04-S37`、`S38`、`S39`、`S41`、`S43`、`S85`、`S86`；`01-05-S13`、`S14`、`S21`。`S40`（兩次不一致）只在前端比

同一個端點處理「改密碼」與「第一次補設密碼」，差別只在帳號有沒有本地密碼。

### Request

| 位置 | 欄位              | 型別             | 必填 | 驗證                                                                                                                                                                                                          |
| :--- | :---------------- | :--------------- | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| body | `currentPassword` | string 或 `null` | 否   | 省略或 `null` 皆可；有值時 **1–1024 字元**，照原樣比對、不去空白。帳號**有**本地密碼時必須給且正確，否則回 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`（省略也是這個碼，不是 `422`）；帳號**沒有**本地密碼時不看它 |
| body | `newPassword`     | string           | 是   | **8–1024 字元**，含大寫英文、小寫英文與數字（與註冊、`createPasswordLinkRedemption` 同一個規則）；照原樣存、不去空白。不符回 `422`，`errors[].code` 為 `password_policy`（`S41`）                             |

不收確認密碼：兩次一致只在前端比（`S40`），送 `confirmPassword` 會因未宣告欄位回 `422`。

```json
{ "currentPassword": "OldPass123", "newPassword": "NewPass456" }
```

第一次補設（帳號沒有本地密碼）：

```json
{ "newPassword": "NewPass456" }
```

### Response

**`204`，無 body（envelope 例外）**。理由：改密碼沒有任何資料要回，也沒有新的憑證要發（這一台的 token 照常可用）；回 `200` 帶空物件只是多一層沒有內容的外層。成功時同一筆交易：換密碼雜湊、作廢這個帳號還沒用過的一次性連結（`S85`、`S86`）、撤銷**這一段以外**的所有登入狀態（`S37`、`01-05-S13`、`S14`）；任何一步失敗全部還原（`01-05-S21`）。

前端：清空三欄、toast（改密碼 `profile.password.changed`，補設 `profile.password.setDone`）；補設成功後 invalidate `getCurrentProfile`（`hasPassword` 變成 `true`）；**不** invalidate `getCurrentSession`、不清快取。

### 欄位遮蔽

無：沒有回應 body；錯誤訊息不帶密碼、雜湊或帳號資料。

### 測試集答案隔離

無（見共用約定）。

### 錯誤

| HTTP  | `code`                             | 觸發條件                                                                                                                                                                                                                   | 前端對應                                                                                                                                   |
| :---- | :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| `400` | `ACCOUNT_CURRENT_PASSWORD_INVALID` | 帳號有本地密碼，而 `currentPassword` 省略、`null` 或不相符。什麼都不寫、不作廢連結、不撤銷登入狀態；**不經過登入失敗鎖定**、不鎖帳號，前 10 次都是同一個回應（`S38`、`S39`，規格 01-04 Q15）；計入這一段登入狀態的嘗試次數 | 現有密碼欄下 `profile.password.wrongCurrent`「現有密碼錯誤」，不清其他欄（`ui-design.md` §區塊狀態）                                       |
| `401` | `AUTH_REQUIRED`                    | 同 `getCurrentProfile`；也是**其他裝置**在別台改密碼之後的下一個請求（`01-05-S13`）                                                                                                                                        | 延續一次；被撤銷的那一段延續回 `401 ACCOUNT_SESSION_INVALID`，帶到登入頁（`01-05-S14`）                                                    |
| `403` | `CSRF_FAILED`                      | 同 `updateCurrentProfile`                                                                                                                                                                                                  | 通用錯誤                                                                                                                                   |
| `403` | `PERMISSION_DENIED`                | 同 `updateCurrentProfile`                                                                                                                                                                                                  | 無權限狀態                                                                                                                                 |
| `409` | `ACCOUNT_UPDATE_CONFLICT`          | 現有密碼驗過之後、寫入之前，同一個帳號的密碼或 `credential_version` 被另一個請求改掉（見共用約定）。什麼都不寫                                                                                                             | `profile.error.unavailable`，三欄保留                                                                                                      |
| `422` | `VALIDATION_FAILED`                | `newPassword` 缺、不到 8 或超過 1024 字元、組成不符（`password_policy`）；`currentPassword` 是空字串或超過 1024 字元；未宣告的欄位                                                                                         | 依 `errors[].field`：`newPassword` → 新密碼欄下 `profile.password.weak`（前端送出前已擋，`S41`）；其他當成 `profile.password.failed` toast |
| `429` | `ACCOUNT_REAUTH_LIMITED`           | 帳號有本地密碼，而這一段登入狀態在改密碼與開始連結合計已輸錯 10 次、未滿 30 分鐘（見共用約定）。不驗、不寫；補設密碼不會回它                                                                                               | 現有密碼欄下 `profile.reauth.limited`「嘗試次數過多，請 30 分鐘後再試」，三欄保留                                                          |

用 `400` 而不是 `401`：`401` 會讓 A6 那一層誤當成登入狀態失效去延續、再把人帶到登入頁。拒絕順序在共用約定的 `422` 之後是：`429` → `400` → `409`。

## getNotificationPreferences

- **Method / Path**：`GET /api/v1/notification-preferences`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；`require_permission(account.profile.view)`；只讀自己的偏好
- **CSRF**：不適用
- **Cookie**：不設也不清
- **服務的 Scenario**：`01-04-S49`、`S50`、`S52`、`S90`（讀回）

### Request

沒有 path、query 或 body（cookie 與 `Accept-Language` 同 `getCurrentProfile`）。

### Response

`200`，`data` 是 `NotificationPreferencesData`：

| 欄位                    | 型別                                  | nullable | 說明                                                                             |
| :---------------------- | :------------------------------------ | :------- | :------------------------------------------------------------------------------- |
| `events`                | `NotificationPreferenceItem[]`        | 否       | 每個**可設定**事件恰好一列，順序就是畫面的列順序（設定登錄的順序）；目前固定六列 |
| `events[].eventKey`     | `NotificationEventKey`（string enum） | 否       | 事件鍵，見下方「通知事件鍵」                                                     |
| `events[].inAppEnabled` | boolean                               | 否       | 站內通知開或關                                                                   |
| `events[].emailEnabled` | boolean                               | 否       | 電子郵件開或關；不看部署有沒有設定寄信服務（`S90`）                              |

從來沒存過（資料庫沒有這個帳號的列）：六列的兩個值都是 `true`（`S49`），讀取不寫任何列。

**通知事件鍵（T6 定案）**：鍵由 `app/core/notification_events.py` 的設定登錄提供，依規格 07-04 事件清單第 1 到 6 列的順序，全部 `configurable=True`：

| 順序 | `eventKey`                    | 規格 01-04 §通知設定 的事件 |
| :--- | :---------------------------- | :-------------------------- |
| 1    | `annotation_completed`        | 標記員完成標記作業          |
| 2    | `review_completed`            | 審核員完成審核              |
| 3    | `trial_completed`             | 試標完成                    |
| 4    | `formal_annotation_completed` | 正式標記全員完成            |
| 5    | `annotation_list_assigned`    | 你被分配標記清單            |
| 6    | `review_list_assigned`        | 你被分配審核清單            |

- 鍵是小寫底線、長度 ≤ 64（`account_notification_preference.event_key` 是 `varchar(64)`）
- **前端不寫死事件清單**（Hard Rule 5）：列數與順序取自回應的 `events`；事件名稱與觸發說明以 `eventKey` 當語言檔的鍵（`profile.notif.events.<eventKey>.name`、`.trigger`）
- `NotificationEventKey` 在 OpenAPI 是**只含可設定事件**的 string enum。之後 #740 加第 7、8 列（匯出完成、IAA 待確認）時標 `configurable=False`，它們不進這個 enum、也不進回應，這張表維持六列（規格 01-04 §通知設定 說明）。之後加一個可設定事件會讓 enum 多一個值、`PUT` 要求的列數跟著變，屆時是 **BREAKING**，要照 A10 處理

```json
{
  "events": [
    { "eventKey": "annotation_completed", "inAppEnabled": true, "emailEnabled": true },
    { "eventKey": "review_completed", "inAppEnabled": true, "emailEnabled": false },
    { "eventKey": "trial_completed", "inAppEnabled": true, "emailEnabled": true },
    { "eventKey": "formal_annotation_completed", "inAppEnabled": false, "emailEnabled": true },
    { "eventKey": "annotation_list_assigned", "inAppEnabled": true, "emailEnabled": true },
    { "eventKey": "review_list_assigned", "inAppEnabled": true, "emailEnabled": true }
  ]
}
```

### 欄位遮蔽

無：回應只有事件鍵與兩個布林，沒有帳號識別碼。

### 測試集答案隔離

無（見共用約定）。事件鍵只是事件種類，不帶任何任務、資料集或答案的識別資訊。

### 錯誤

| HTTP  | `code`              | 觸發條件               | 前端對應                                      |
| :---- | :------------------ | :--------------------- | :-------------------------------------------- |
| `401` | `AUTH_REQUIRED`     | 同 `getCurrentProfile` | 同上                                          |
| `403` | `PERMISSION_DENIED` | 同 `getCurrentProfile` | 無權限狀態                                    |
| `5xx` | `INTERNAL_ERROR` 等 | 伺服器錯誤             | 區塊內 `profile.error.unavailable` 加「重試」 |

## updateNotificationPreferences

- **Method / Path**：`PUT /api/v1/notification-preferences`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；`require_permission(account.profile.edit)`；只改自己的偏好
- **CSRF**：要
- **Cookie**：不設也不清
- **服務的 Scenario**：`01-04-S51`、`S52`、`S90`

用 `PUT`：整份覆寫（規格的「儲存設定」是整張表一次存），存過一次之後每個可設定事件都有列。

### Request

| 位置 | 欄位                    | 型別                           | 必填 | 驗證                                                                                                                                                                                                     |
| :--- | :---------------------- | :----------------------------- | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| body | `events`                | `NotificationPreferenceItem[]` | 是   | **每個可設定事件恰好一列**：不得缺漏、重複或出現 enum 以外的鍵；順序不限。檢查在 request schema 的 model validator，不符回 `422`，`errors[].field` 為 `events`、`errors[].code` 為 `notification_events` |
| body | `events[].eventKey`     | `NotificationEventKey`         | 是   | enum 以外的值回 `422`（`enum`）                                                                                                                                                                          |
| body | `events[].inAppEnabled` | boolean                        | 是   | 宣告為 `StrictBool`：只收 JSON 布林，`"true"`、`1` 之類回 `422`（`bool_type`）                                                                                                                           |
| body | `events[].emailEnabled` | boolean                        | 是   | 同上；不看部署有沒有設定寄信服務（`S90`）                                                                                                                                                                |

body 範例與 `getNotificationPreferences` 的 `data` 同形狀。

### Response

`200`，`data` 是儲存後的 `NotificationPreferencesData`（依登錄順序）。前端 `setQueryData` 寫回並顯示 toast `profile.notif.saved`（`S51`）。另一台或重新登入後 `GET` 讀到同一份（`S52`）。

### 欄位遮蔽

無。

### 測試集答案隔離

無（見共用約定）。

### 錯誤

| HTTP  | `code`              | 觸發條件                                                                                                    | 前端對應                                                                                                   |
| :---- | :------------------ | :---------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| `401` | `AUTH_REQUIRED`     | 同 `getCurrentProfile`                                                                                      | 同上                                                                                                       |
| `403` | `CSRF_FAILED`       | 同 `updateCurrentProfile`                                                                                   | 通用錯誤                                                                                                   |
| `403` | `PERMISSION_DENIED` | 同 `updateCurrentProfile`                                                                                   | 無權限狀態                                                                                                 |
| `422` | `VALIDATION_FAILED` | `events` 缺、列數或鍵的集合不對（`notification_events`）、鍵不在 enum、值不是布林、未宣告的欄位。什麼都不寫 | 前端只送回它讀到的那六列，正常操作碰不到；碰到時當成 `profile.error.unavailable`，開關維持使用者切過的狀態 |
| `500` | `INTERNAL_ERROR`    | PostgreSQL 上兩個並發的儲存撞主鍵、重做一次仍撞到                                                           | `profile.error.unavailable`                                                                                |

## createGoogleLinkAuthorization

- **Method / Path**：`POST /api/v1/google-link-authorizations`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；`require_permission(account.profile.edit)`；只為自己的帳號開始連結
- **CSRF**：要（用 `POST` 正是為了讓 CSRF 照預設檢查，跨站頁面不能替使用者開一個連結流程，`system-design.md` D9）
- **Cookie**：成功時設 `__Host-ls_oidc`（HttpOnly、Secure、`Path=/`、`Max-Age=600`，經 `SessionCookies.set_oidc_flow`）；同一台若有尚未完成的登入流程 cookie 會被蓋掉。錯誤時不設（現有密碼錯誤與嘗試次數已滿也不設）
- **服務的 Scenario**：`01-04-S63`（開始）、`S65` 與 `S66`（`state` 的前綴讓回程頁分流）、`S74`（再點一次入口就重新開始）；規格新增的「連結前確認現有密碼」與「嘗試次數過多」兩類驗收列（名稱以規格落地後為準）

### Request

| 位置 | 欄位              | 型別             | 必填 | 驗證                                                                                                                                                                                                                                                                                     |
| :--- | :---------------- | :--------------- | :--- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| body | `currentPassword` | string 或 `null` | 否   | 省略或 `null` 皆可；有值時 **1–1024 字元**，照原樣比對、不去空白（與 `PasswordUpdateRequest.currentPassword` 同一個型別）。帳號**有**本地密碼時必須給且正確，否則回 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`（省略也是這個碼）；帳號**沒有**本地密碼時不看它、不計數。未宣告的欄位回 `422` |

body 是 `GoogleLinkAuthorizationRequest`：

```json
{ "currentPassword": "OldPass123" }
```

**判斷順序**（`system-design.md` D11）：部署沒有設定 Google → `409`；帳號已連結 → `400 ACCOUNT_GOOGLE_LINK_FAILED`；帳號有本地密碼 → 嘗試次數已滿 `429`、不相符 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`；都通過才建立流程、設 cookie、回授權網址。前兩項先於驗密碼，不會為了必定失敗的請求消耗嘗試次數。

**沒有本地密碼的帳號**：只用 Google 的帳號一定已連結，實務上走到第二步就回 `400 ACCOUNT_GOOGLE_LINK_FAILED`、碰不到驗密碼。若真有沒有本地密碼又沒連結的帳號，照補設密碼的裁定不另加驗證：不看 `currentPassword`、不計數，直接建立流程。

### Response

`200`，`data` 沿用既有的 `GoogleAuthorizationData`：

| 欄位               | 型別   | nullable | 說明                                                                                                                             |
| :----------------- | :----- | :------- | :------------------------------------------------------------------------------------------------------------------------------- |
| `authorizationUrl` | string | 否       | Google 的授權網址，含 `state`、`nonce`、S256 的 PKCE challenge 與 `redirect_uri`（同一個 `GOOGLE_REDIRECT_URI`）；前端整頁導向它 |

回 `200` 而不是 `201`：它不建立任何可以 `GET` 回來的資源，沒有 `Location` 可給（同既有 `createPasswordLinkCheck` 的 `200`）；流程狀態只在 httpOnly cookie。

**`state` 的形狀（T1 定案）**：開始連結時 `state` 是 **`link.` 加上 43 字元的隨機值**（`new_opaque_token()`，字元集 `A-Z a-z 0-9 - _`，不含 `.`），共 48 字元，在 `GoogleSessionRequest`／`GoogleLinkRequest` 的 512 字元上限內；登入（`getGoogleAuthorization`）的 `state` 維持不帶前綴。前綴不是祕密：完成時後端拿**整個** `state` 與簽章過的流程 cookie 比對，cookie 另帶用途 `link` 與這一段登入狀態的綁定，竄改前綴或把別人的回程網址丟給受害者都會不符而失敗。

範例：

```json
{
  "authorizationUrl": "https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=...&redirect_uri=...&scope=openid+email&state=link.Q2xVZk1...&nonce=...&code_challenge=...&code_challenge_method=S256"
}
```

### 回程頁的分流（T1 定案，前端契約）

Google 一律帶回同一個回程頁（`ui-design.md` 的 `/account/google/callback`，要移出 `PublicOnlyRoute`，見 ui-design 待決 2）。回程頁依 query 的 `state`：

| `state`         | query                    | 前端做什麼                                                                                                                                                                                                                                                                                                                                                                                     |
| :-------------- | :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 以 `link.` 開頭 | 有 `code`                | `createGoogleLink({ code, state })`：`204` → `queryClient.clear()`，`replace` 到 `/account/login`、不顯示任何說明（`S77`）；`400`、`422` → `replace` 到 `/account/profile` 並帶一次性的失敗標記（`S66`、`S69`）；`409`、`5xx`、網路錯誤 → `replace` 到 `/account/profile` 並帶一次性的 `unavailable` 標記（Google 區塊最上方 `profile.error.unavailable`）；`401` → 照 A6 延續，失敗就到登入頁 |
| 以 `link.` 開頭 | 有 `error` 或沒有 `code` | **不呼叫後端**，直接 `replace` 到 `/account/profile` 並帶一次性的失敗標記（`S65`）；流程 cookie 留著，10 分鐘後自然過期，下一次開始會蓋掉                                                                                                                                                                                                                                                      |
| 其他            | —                        | 既有的 Google 登入流程（`createGoogleSession`），行為不變                                                                                                                                                                                                                                                                                                                                      |

個人設定頁看到失敗標記時，在 Google 區塊最上方顯示 `profile.google.failed`「沒有連結 Google 帳號，請再試一次」；標記只用一次，離開再回來不再顯示（`S74`、`S75`）。

### 欄位遮蔽

無：回應只有授權網址；PKCE verifier、nonce 與綁定的帳號、登入狀態識別碼只在簽章過的 httpOnly cookie，不在回應裡。`currentPassword` 不寫進任何 log、cookie 或錯誤訊息。

### 測試集答案隔離

無（見共用約定）。

### 錯誤

| HTTP  | `code`                             | 觸發條件                                                                                                                  | 前端對應                                                                                                            |
| :---- | :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------ |
| `400` | `ACCOUNT_CURRENT_PASSWORD_INVALID` | 帳號有本地密碼，而 `currentPassword` 省略、`null` 或不相符。不建立流程、不設 cookie、不連結；計入這一段登入狀態的嘗試次數 | Google 區塊內的現有密碼欄下 `profile.password.wrongCurrent`「現有密碼錯誤」，停在確認步驟、欄位保留                 |
| `400` | `ACCOUNT_GOOGLE_LINK_FAILED`       | 帳號已經連結 Google（這一版不提供解除或換連結）                                                                           | Google 區塊最上方 `profile.google.failed`；正常畫面不會發生（已連結時沒有連結入口）                                 |
| `401` | `AUTH_REQUIRED`                    | 同 `getCurrentProfile`                                                                                                    | 同上                                                                                                                |
| `403` | `CSRF_FAILED`                      | 同 `updateCurrentProfile`                                                                                                 | 通用錯誤                                                                                                            |
| `403` | `PERMISSION_DENIED`                | 同 `updateCurrentProfile`                                                                                                 | 無權限狀態                                                                                                          |
| `409` | `ACCOUNT_GOOGLE_UNAVAILABLE`       | 部署沒有設定 Google（既有碼）                                                                                             | 正常畫面不會發生（`googleEnabled` 為 `false` 時整個區塊不渲染，`S68`）；碰到時同 `400` 顯示 `profile.google.failed` |
| `422` | `VALIDATION_FAILED`                | `currentPassword` 是空字串或超過 1024 字元；未宣告的欄位；body 不是 JSON                                                  | 前端送出前已擋空白；碰到時當成 `profile.google.failed`                                                              |
| `429` | `ACCOUNT_REAUTH_LIMITED`           | 帳號有本地密碼，而這一段登入狀態在改密碼與開始連結合計已輸錯 10 次、未滿 30 分鐘（見共用約定）。不驗、不設 cookie         | Google 區塊內的現有密碼欄下 `profile.reauth.limited`「嘗試次數過多，請 30 分鐘後再試」，停在確認步驟                |

## createGoogleLink

- **Method / Path**：`POST /api/v1/google-links`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；`require_permission(account.profile.edit)`；而且流程 cookie 綁定的帳號與登入狀態必須是呼叫者這一段
- **CSRF**：要（不加進放行清單：回程頁是已登入的同源頁面，mutator 帶得到 `X-CSRF-Token`）
- **Cookie**：成功時清 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf` 與 `__Host-ls_oidc`（`SessionCookies.clear` 加 `clear_oidc_flow`），這一台立刻變成未登入。`400` 與 `409` 時**只清** `__Host-ls_oidc`，登入 cookie 不動。`401`、`403`、`422` 不動任何 cookie
- **服務的 Scenario**：`01-04-S63`、`S66`、`S67`、`S69`、`S70`、`S77`、`S88`；`01-05-S19`

### Request

| 位置   | 欄位             | 型別   | 必填 | 驗證                                                                                    |
| :----- | :--------------- | :----- | :--- | :-------------------------------------------------------------------------------------- |
| cookie | `__Host-ls_oidc` | string | 否   | 開始連結時設的流程 cookie；缺、簽章不對、過期、用途不是 `link` 或綁定不是呼叫者 → `400` |
| body   | `code`           | string | 是   | **1–2048 字元**，照 Google 回傳的原樣（與 `GoogleSessionRequest.code` 相同）            |
| body   | `state`          | string | 是   | **1–512 字元**，必須等於流程 cookie 裡的 `state`（含 `link.` 前綴）                     |

```json
{ "code": "4/0AeaYSHB...", "state": "link.Q2xVZk1..." }
```

### Response

**`204`，無 body（envelope 例外）**。理由：連結成功的後果是撤銷這個帳號**所有**的登入狀態（含這一台，`01-05-S19`、`S63`），回應同時清掉這一台的登入 cookie；之後沒有任何已登入的狀態可以使用回應裡的資料，前端也只做一件事（回登入頁、不顯示說明，`S77`）。沒有資料要回，所以不包外層；不回 `201`，因為連結不是可以 `GET` 回來的獨立資源（連結狀態由 `getCurrentProfile` 的 `googleLinked` 表達），也沒有 `Location` 可給。

成功時同一筆交易：寫入 `google_subject` 與 `google_email`、清掉本地密碼、`credential_version` 加一、撤銷全部登入狀態；**不**作廢一次性連結（`S88`）；不看 Google 的 Email 是否與平台相同或是否已驗證（`S70`）。

### 欄位遮蔽

無：沒有回應 body。錯誤回應不說明原因，也不透露那個 Google 帳號已連到誰（`S69`）；Google 那一側的 `sub`、Email 與 `email_verified` 一律不回。

### 測試集答案隔離

無（見共用約定）。

### 錯誤

| HTTP  | `code`                       | 觸發條件                                                                                                                                                                                                                                                                                                                                             | 前端對應                                                                                                       |
| :---- | :--------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- |
| `400` | `ACCOUNT_GOOGLE_LINK_FAILED` | **任何原因一律同一個碼**：流程 cookie 缺、偽造、過期或用途是 `login`；`state` 不符；綁定的帳號或登入狀態不是呼叫者這一段；部署在途中拿掉了 Google 設定；Google 換 token 或驗 ID token 失敗（`S66`）；那個 Google 帳號已連到別的帳號，含寫入時撞到唯一限制（`S69`）；呼叫者已經連結。rollback，兩個帳號與所有登入狀態都不變（`S67`）；只清流程 cookie | `replace` 到 `/account/profile`，Google 區塊最上方 `profile.google.failed`                                     |
| `401` | `AUTH_REQUIRED`              | 同 `getCurrentProfile`                                                                                                                                                                                                                                                                                                                               | 延續一次；仍失敗則帶到登入頁                                                                                   |
| `403` | `CSRF_FAILED`                | 同 `updateCurrentProfile`                                                                                                                                                                                                                                                                                                                            | 通用錯誤                                                                                                       |
| `403` | `PERMISSION_DENIED`          | 同 `updateCurrentProfile`                                                                                                                                                                                                                                                                                                                            | 無權限狀態                                                                                                     |
| `409` | `ACCOUNT_UPDATE_CONFLICT`    | 開始連結之後，同一個帳號被另一個請求先連結，或 `credential_version` 被改（條件式 `UPDATE` 受影響列數 0，見共用約定）。rollback，帳號與登入狀態都不變；只清流程 cookie                                                                                                                                                                                | `replace` 到 `/account/profile` 並帶一次性的 `unavailable` 標記，Google 區塊最上方 `profile.error.unavailable` |
| `422` | `VALIDATION_FAILED`          | `code` 或 `state` 缺、空或超長；未宣告的欄位；body 不是 JSON                                                                                                                                                                                                                                                                                         | 同 `400`：回個人設定並顯示 `profile.google.failed`                                                             |

部署沒有設定 Google 時，完成連結回的是 `400 ACCOUNT_GOOGLE_LINK_FAILED` 而不是 `409 ACCOUNT_GOOGLE_UNAVAILABLE`：規格的連結失敗不分原因（規格 01-04 Q20），回程頁只需要分「成功」與「失敗」兩種。`GoogleLinkService.complete` 把 `GoogleOidcFlow` 丟的「沒有設定」也轉成這個碼。

## createGoogleSession（修改行為）

- **Method / Path**：`POST /api/v1/google-sessions`（不變）
- **模組（tag）**：`account`
- **角色**：不檢查（不變）
- **服務的 Scenario**：`01-04-S71`

request、response（`201`，`SessionData`）、cookie 與既有錯誤碼都不變。兩處行為改變：

1. 流程 cookie 的用途是 `link`（拿個人設定開始的連結流程來登入）→ `400 ACCOUNT_GOOGLE_FLOW_INVALID`，清流程 cookie；回程頁依 `state` 前綴分流，正常操作碰不到。部署當下仍在 10 分鐘內、沒有用途欄的舊流程 cookie 當成 `login`
2. 帳號已連結時，把 `users.google_email` 更新成這次 Google 回報、正規化後的 Email（超過 254 字元存 `null`）；依既有規則自動連結時一併寫入。回應不帶它，之後 `getCurrentProfile` 讀得到（`S71`）

欄位遮蔽與測試集答案隔離：不變（無）。

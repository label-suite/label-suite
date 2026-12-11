# API Contract

本次**沒有新端點，沒有新的 request／response 欄位，也沒有新的錯誤碼**。變的是三個既有端點在「授權之後、寫入之前」帳號被改動時回的結果：兩個端點改成回它們已宣告的 `401 AUTH_REQUIRED`，一個端點拿掉碰不到的 `409 ACCOUNT_UPDATE_CONFLICT`。路徑編號（#7、#10、#12、#16）沿用 `system-analysis.md` §寫入路徑盤點；依據與後端做法見 `system-design.md` §四個缺口的修法 與 §點換 Email 連結拿掉的 409。

## 端點總覽

| Method | Path                                 | operationId                     | 模組（tag） | 角色                                                                        | 異動                                                                                                         |
| :----- | :----------------------------------- | :------------------------------ | :---------- | :-------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| PUT    | `/api/v1/notification-preferences`   | `updateNotificationPreferences` | `account`   | 平台成員、系統管理員（含 Seeder 管理員），`account.profile.view`            | 語意：授權之後、寫入之前帳號被停用或刪除時回 `401 AUTH_REQUIRED`、不寫（#7）                                 |
| POST   | `/api/v1/email-change-resends`       | `createEmailChangeResend`       | `account`   | 平台成員、系統管理員（含 Seeder 管理員），`account.profile.view` 與 `.edit` | 語意：讀過待驗證變更之後帳號被停用或刪除時回 `401 AUTH_REQUIRED`，不再是 `404` 或 `429`；不寄、不計次（#10） |
| POST   | `/api/v1/email-change-verifications` | `createEmailChangeVerification` | `account`   | 不檢查；持有換 Email 驗證連結權杖的人                                       | 宣告：`responses` 拿掉 `409`；行為：`409 ACCOUNT_UPDATE_CONFLICT` 的分支刪除（#12，決議 10）                 |

三個 operationId 已與 `backend/openapi.json` 核對，都由既有的 `generate_unique_id_function` 產生，本次不新增、不改名。

其餘經入口的端點（登入、延續、改個人資料與頭像、改密碼、送出新 Email、連結與更換 Google、申請重設與用連結設定密碼、使用者管理的編輯、停用、啟用、刪除、新增與重發）**回應、錯誤碼與觸發條件都不變**，不列成異動。#16 用連結設定密碼（`createPasswordLinkRedemption`）改了鎖的順序與 `credential_version` 的算法，但回應與錯誤碼不變；#11 寄不出驗證信時的還原（`createEmailChange`、`createEmailChangeResend` 的寄送失敗）回原本的 `503 ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE` 或 `409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`，不變。

**BREAKING**：否。

- `updateNotificationPreferences` 與 `createEmailChangeResend` 的 `401 AUTH_REQUIRED` 本來就在 `openapi.json` 宣告，也是同一個帳號在讀取時就已停用的結果；前端共用 client（`frontend/src/api/mutator.ts`、`session-refresh.ts`）對 `401 AUTH_REQUIRED` 先延續一次登入狀態再重送；帳號已停用或刪除時延續回 `401 ACCOUNT_SESSION_INVALID`，不重送、回登入頁，不需要改。
- `createEmailChangeVerification` 拿掉的是一個實際碰不到的結果（system-design §點換 Email 連結拿掉的 409）。前端 `frontend/src/features/auth/email-verification/use-verify-email-change-controller.ts` 的 `outcomeForError` 把 `409` 與 `5xx` 一樣當成「連結尚未確認、可重試」，保留不會出錯；要不要刪掉那一句與 `verify-email-change-view.test.tsx` 的 `409` 案例由 tasks 決定。

### `openapi.json` 的異動

只有一處：`paths./api/v1/email-change-verifications.post.responses` 刪掉 `"409"`（`ErrorResponse`，`description: "Conflict"`）。來源是 `backend/app/modules/account/router/auth.py` 的 `create_email_change_verification` 把 `responses={400: _ERROR, 409: _ERROR}` 改成 `responses={400: _ERROR}`。其餘宣告（`204`、`400`、`422`，以及 `API_V1_ERROR_RESPONSES` 給每個操作的 `404`、`405`、`406`、`500`）不變。

`updateNotificationPreferences` 與 `createEmailChangeResend` 的宣告不變（兩者都已宣告 `401`）。實作以 `pnpm api:sync` 重新匯出，diff 只能是上面那一處；前端生成檔 `frontend/src/api/generated/label-suite.ts` 預期不變（orval 不依狀態碼產生錯誤型別），有變時以生成結果為準並在 PR 說明。

### 共用約定（沿用）

- 前綴 `/api/v1`；成功回應包一層 envelope，下面的 Response 寫 `data` 裡的欄位。`createEmailChangeVerification` 的 `204` 無 body 是 envelope 的明文例外（成功不必回任何資料，只依情況清這一台的登入 cookie），不是本次新增
- **語言**：依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。成功外層的 `message` 固定 `Success`、`Content-Language: en`；錯誤外層的 `message` 依 `Accept-Language` 選 `en` 或 `zh-TW`，`Content-Language` 標實際選用的語言
- 錯誤碼沒有新增，訊息鍵與句子都不變；錯誤訊息不帶帳號識別碼、入口回報的失敗原因（`missing`、`deleted`、`inactive` 等）或堆疊

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`

| 文件              | 節                                 | 異動                   | 摘要                                                                                                                                                                                                     |
| :---------------- | :--------------------------------- | :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx` | §通用碼 `AUTH_REQUIRED`            | 修改                   | 產生位置加 `NotificationPreferenceService.replace`、`EmailChangeService.resend` 在入口重查到帳號已停用、已刪除或不存在時；端點欄的 `updateNotificationPreferences`、`createEmailChangeResend` 加這個情況 |
| `error-codes.mdx` | §account `ACCOUNT_UPDATE_CONFLICT` | 修改                   | 產生位置拿掉 `EmailChangeVerificationService.verify`，端點欄拿掉 `createEmailChangeVerification` 那一句                                                                                                  |
| `error-codes.mdx` | §決策紀錄                          | 新增一列（2026-12-11） | 規劃列，待實作後依程式校正；其餘 `account` 碼產生位置提到的舊鎖法（`lock_for_sign_in`、`lock_if_credentials_unchanged` 等）也在實作時校正                                                                |

`endpoint-authorization.mdx` 不改：三個端點放行的系統角色、任務成員身分、對到的 PRD 權限矩陣格與遮蔽的欄位都不變，入口不讀角色或矩陣。

## updateNotificationPreferences

- **Method / Path**：`PUT /api/v1/notification-preferences`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；以資料庫當下的角色判定，再看矩陣的 `account.profile.view`（01 帳號 `R (o)`、07 個人偏好 `R/E (o)`）。不檢查任務成員身分。不變

### Request

不變。

| 位置 | 欄位                    | 型別                             | 必填 | 驗證                                                                                                               |
| :--- | :---------------------- | :------------------------------- | :--- | :----------------------------------------------------------------------------------------------------------------- |
| body | `events`                | array of object                  | 是   | 每個可設定事件恰好一列，順序不拘；缺、重複或未知的 `eventKey` 回 `422`（`errors[].code` 為 `notification_events`） |
| body | `events[].eventKey`     | string（`NotificationEventKey`） | 是   | 登錄表裡可設定的事件鍵                                                                                             |
| body | `events[].inAppEnabled` | boolean                          | 是   | 只收 JSON 布林                                                                                                     |
| body | `events[].emailEnabled` | boolean                          | 是   | 只收 JSON 布林，不論這個部署有沒有寄信服務                                                                         |

未知欄位：拒絕（`additionalProperties: false`，`422`）。

### Response

`200`，不變。

| 欄位                    | 型別            | nullable | 說明                             |
| :---------------------- | :-------------- | :------- | :------------------------------- |
| `events`                | array of object | 否       | 每個可設定事件一列，依登錄表順序 |
| `events[].eventKey`     | string          | 否       |                                  |
| `events[].inAppEnabled` | boolean         | 否       |                                  |
| `events[].emailEnabled` | boolean         | 否       |                                  |

### 欄位遮蔽

無依角色的遮蔽；回應沒有帳號識別碼。不變。

**測試集答案隔離**：無。只讀寫呼叫者自己的通知設定，不碰任務、資料集或標準答案。

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                              |
| :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`：沒有可通行的登入狀態（不變）；**新增的觸發條件**：授權通過之後、寫入之前帳號被停用或刪除（入口重查到 `inactive`、`deleted` 或 `missing`），rollback，什麼都不寫。原本回 `200` 並寫入 |
| 403  | `CSRF_FAILED`、`PERMISSION_DENIED`（`account.profile.view` 關掉），不變                                                                                                                               |
| 422  | `VALIDATION_FAILED`，不變                                                                                                                                                                             |

## createEmailChangeResend

- **Method / Path**：`POST /api/v1/email-change-resends`
- **模組（tag）**：`account`
- **角色**：同 `createEmailChange`：平台成員、系統管理員（含 Seeder 管理員）；`account.profile.view` 與 `account.profile.edit` 兩格都要開（01 帳號 `E (o)`）。只作用在呼叫者自己的帳號。不變

### Request

不變。

| 位置 | 欄位 | 型別 | 必填 | 驗證                           |
| :--- | :--- | :--- | :--- | :----------------------------- |
| body | —    | `{}` | 是   | 一律空物件；有任何欄位回 `422` |

### Response

`201`，不變。

| 欄位                       | 型別    | nullable | 說明                                       |
| :------------------------- | :------ | :------- | :----------------------------------------- |
| `email`                    | string  | 否       | 待驗證的新 Email（正規化後），只會是自己的 |
| `resendAvailableInSeconds` | integer | 否       | 0 到 60，距可再次重新寄送的整秒數          |

### 欄位遮蔽

無依角色的遮蔽；權杖、權杖雜湊與到期時間都不回。不變。

**測試集答案隔離**：無。只碰呼叫者自己的待驗證 Email 變更。

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                                                                                                                                        |
| :--- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`：沒有可通行的登入狀態（不變）；**新增的觸發條件**：讀過待驗證變更之後、輪替之前帳號被停用或刪除（入口重查到 `inactive`、`deleted` 或 `missing`），rollback，不寄、不計次。原本因變更已被取消而回 `404 ACCOUNT_EMAIL_CHANGE_NOT_FOUND`，或因條件式輪替落空回 `429 ACCOUNT_EMAIL_CHANGE_COOLDOWN` |
| 403  | `CSRF_FAILED`、`PERMISSION_DENIED`，不變                                                                                                                                                                                                                                                                        |
| 404  | `ACCOUNT_EMAIL_CHANGE_NOT_FOUND`：自己沒有還沒過期的待驗證變更，不變                                                                                                                                                                                                                                            |
| 409  | `ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`：沒有寄信服務，不變                                                                                                                                                                                                                                                          |
| 422  | `VALIDATION_FAILED`，不變                                                                                                                                                                                                                                                                                       |
| 429  | `ACCOUNT_EMAIL_CHANGE_COOLDOWN`、`ACCOUNT_EMAIL_CHANGE_LIMITED`，不變                                                                                                                                                                                                                                           |
| 503  | `ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE`：寄不出；還原那筆交易先經入口（#11），結果不變                                                                                                                                                                                                                         |

## createEmailChangeVerification

- **Method / Path**：`POST /api/v1/email-change-verifications`
- **模組（tag）**：`account`
- **角色**：不檢查；持有換 Email 驗證連結權杖的人，已登入（任何帳號）與未登入都可以。點連結當下，權杖所屬帳號的系統角色在 `account.profile.edit` 那一格關掉時回 `400`，照舊以鎖內讀到的角色判斷。不變

### Request

不變。

| 位置 | 欄位    | 型別   | 必填 | 驗證                        |
| :--- | :------ | :----- | :--- | :-------------------------- |
| body | `token` | string | 是   | 1 到 512 字元；不檢查字元集 |

未知欄位：拒絕（`additionalProperties: false`，`422`）。

### Response

`204` 無 body，不變（envelope 的明文例外，理由見 §共用約定）。只有這一台的登入屬於那個帳號時才清三個登入 cookie。

### 欄位遮蔽

無；`204` 沒有 body，新舊 Email 與帳號的任何資料都不回；連結不能用時不說明原因。不變。

**測試集答案隔離**：無。只改權杖所屬帳號的 Email，不讀任務、資料集或答案。

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                                                     |
| :--- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `ACCOUNT_LINK_UNUSABLE`：權杖查不到、已過期、被蓋掉、已取消、已用過，帳號不能登入，新 Email 等於目前的或已被占用，或編輯格關掉；不分原因。不變。另一筆改動在讀連結與入口之間先 commit 時，驗證等它結束，依結果回這個碼或完成 |
| 409  | **刪除**：`ACCOUNT_UPDATE_CONFLICT`（讀到帳號之後、寫入之前 Email 或 `credential_version` 被改）。鎖住帳號之後才讀，這個情況不會發生；`openapi.json` 也不再宣告 `409`                                                        |
| 422  | `VALIDATION_FAILED`：`token` 缺、空或超過 512 字元，不變                                                                                                                                                                     |
| 500  | `INTERNAL_ERROR`：含 SQLite 等寫鎖超過 busy timeout 的寫入衝突；這條路徑本來就不以 `is_write_conflict` 轉碼，不變                                                                                                            |

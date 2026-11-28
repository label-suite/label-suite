# API Contract

本份是 change `self-register`（Issue #723，規格 01-02 註冊）的前後端交接依據：兩個新端點的路徑、operationId、request 與 response 欄位、錯誤碼、角色、欄位遮蔽與測試集答案隔離。分層、交易與序列見 `system-design.md`，本份不重畫。

全部端點掛在 `/api/v1`，成功回應包一層 envelope `{ success, code, message, data, timestamp, traceId }`，下面各段的 Response 只寫 `data` 那一層。本次**沒有** envelope 例外（沒有 `204`、檔案或串流）；`202` 也不是例外——它是 `api-agent-rules` A1 成功碼清單裡的一列（clarification Q12，tasks 補寫），照樣包 envelope。

system-analysis 的待決問題與本份的技術待決**已全部決議或定案**（`clarification.md` Q1–Q14、D1–D16，2026-11-28；規格決議回寫到 01-02 的 Q11–Q21）。受影響的地方仍標「待決 #N」，寫的是 `system-design.md` §待決問題怎麼落在設計上 的**定案值**。

## 端點總覽

| Method | Path                                 | operationId                      | 模組（tag） | 角色                                                           | 異動                                                                                                  |
| :----- | :----------------------------------- | :------------------------------- | :---------- | :------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- |
| `POST` | `/api/v1/registrations`              | `createRegistration`             | `account`   | 不檢查（未登入的訪客送出註冊；部署沒有設定寄信服務時一律拒絕） | 新增                                                                                                  |
| `POST` | `/api/v1/registration-verifications` | `createRegistrationVerification` | `account`   | 不檢查（持有驗證連結權杖的人）                                 | 新增                                                                                                  |
| `GET`  | `/api/v1/auth-options`               | `getAuthOptions`                 | `account`   | 不檢查                                                         | **不改**：註冊頁沿用它的 `selfRegistrationEnabled` 決定顯示表單或說明卡（規格 01-02 §註冊頁 第 7 條） |
| `GET`  | `/api/v1/current-session`            | `getCurrentSession`              | `account`   | 已登入                                                         | **不改**：註冊頁與落地頁的路由守衛沿用它判斷已登入（規格 01-02 §使用角色）                            |

operationId 由 `generate_operation_id` 依「method 加 `/api/v1` 之後最後一個非參數路徑段」算出，不手寫：

- `registrations` → 單數 `registration` → `createRegistration`；`registration-verifications` → `RegistrationVerification` → `createRegistrationVerification`。兩個字都走預設的去 `s` 規則，不必加進 `_IRREGULAR_SINGULARS`
- 與既有的八個（`getHealth`、`getAuthOptions`、`createSession`、`getCurrentSession`、`createSessionRefresh`、`deleteCurrentSession`、`getGoogleAuthorization`、`createGoogleSession`）都不重複
- 路徑不插模組段（api-agent-rules A1）；兩個都是命令資源（「一次註冊送出」「一次驗證」），所以用 `POST` 加複數名詞，不用動詞式路徑
- OpenAPI component 名稱：`RegistrationRequest`、`RegistrationAcceptedData`（外層 `RegistrationAcceptedDataResponse`）、`RegistrationVerificationRequest`；點連結的回應沿用既有的 `SessionDataResponse`

**BREAKING**：無。兩個端點都是新增；既有端點的路徑、欄位與 operationId 都不變。

### 共用約定

**只收 JSON**：兩個 `POST` 的 body 一律 `Content-Type: application/json`，讓跨站表單送不出、`fetch` 必定觸發 CORS 預檢；其他 Content-Type 回 `422 VALIDATION_FAILED`（`errors` 一筆 `location: "body"`）。

**未知欄位**：request body 繼承 `RequestModel`，只收 camelCase、未宣告的欄位回 `422`（`extra_forbidden`）。所以**前端不得送 `confirmPassword`**：確認密碼只在前端比對（字典 §`account` 組不進表的推導值：確認密碼是暫時輸入）；也不得送 `role`（規格 01-02 Q9）。兩個端點都沒有 query 參數，送了會被忽略，不支援。

**CSRF**：`createRegistration` 照預設——請求帶著 access cookie 時要帶 `X-CSRF-Token`（前端 mutator 自動帶），沒有 access cookie 的訪客不驗。`createRegistrationVerification` 加進 `CsrfMiddleware` 的放行清單（`system-design.md` 技術待決 T5）：理由與 `createSession` 相同——只收 JSON、需要只有收信人才有的權杖，而且瀏覽器裡可能留著過期或屬於另一段登入狀態的 cookie，不放行會讓落地頁拿到 `403`。

**語系**：錯誤外層的 `message` 依 `Accept-Language`，字串在 `app/i18n/<locale>/messages.json`；下面引用的中文句子是 zh-TW 的值。`createRegistration` 寄出的兩種信一律**中英雙語**（待決 #1），不看 `Accept-Language`，也沒有語言欄位。

**通用錯誤**：每個端點另外可能回父 router 宣告的 `404`、`405`、`406`、`500`，下面各段不重列。

**驗證連結**：信中連結的格式是 `{PUBLIC_BASE_URL}/account/verify-email#token=<token>`。權杖在 **fragment**，前端落地頁讀出後呼叫 `createRegistrationVerification`，並把 fragment 從網址清掉；路由路徑以 `ui-design.md` 為準（`system-design.md` 技術待決 T4）。`PUBLIC_BASE_URL` 是本次新增的環境變數，不是 API 欄位。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                   | 異動                   | 摘要                                                                                                                                                                                                                                    |
| :--------------------------- | :------------------- | :--------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | 模組專屬碼 › account | 新增三列，修改開頭一句 | `ACCOUNT_REGISTRATION_UNAVAILABLE`（409）、`ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE`（503）、`ACCOUNT_LINK_UNUSABLE`（400）；開頭「七個錯誤」改成十個                                                                                    |
| `error-codes.mdx`            | 通用碼               | 修改兩格               | `VALIDATION_FAILED` 的端點欄加 `createRegistration`、`createRegistrationVerification`；`CSRF_FAILED` 的端點欄由「目前沒有」改成 `createRegistration`（帶 access cookie 而 CSRF 驗不過），並把「本次的四個寫入端點都在放行清單」改成五個 |
| `error-codes.mdx`            | 決策紀錄             | 新增一列               | 依據本 change（規劃，待實作後校正）                                                                                                                                                                                                     |
| `endpoint-authorization.mdx` | 端點                 | 新增兩列，修改開頭段   | 兩列都是：系統角色「不檢查」、任務成員身分「不檢查」、PRD 權限矩陣「無對應的格：登入前的訪客對不到任何一列（規格 01-02 §使用角色）」、遮蔽欄見下面各段；開頭段的「八個端點」改成十個、放行清單改成五個                                  |
| `endpoint-authorization.mdx` | 決策紀錄             | 新增一列               | 依據本 change（規劃，待實作後校正）                                                                                                                                                                                                     |

`endpoint-authorization.mdx` 新增的兩列都**沒有超出** PRD §權限矩陣：矩陣管的是登入之後的功能，這兩個端點沒有放寬任何一格（規格 01-02 §使用角色 的「PRD §權限矩陣的上限」欄）。

## createRegistration

- **Method / Path**：`POST /api/v1/registrations`
- **模組（tag）**：`account`
- **角色**：不檢查；未登入的訪客送出一次註冊。**不讀登入身分**：已登入的人繞過畫面送出，結果與訪客相同（畫面上已登入的人到不了這一頁，規格 01-02 §使用角色）。部署沒有設定寄信服務時，任何人送出都回 `409`
- **用途**：送出註冊表單（規格 01-02 §業務流程 `送出註冊表單`、§填寫與送出、§驗證信已寄出）。**不建立帳號**：只記一筆待驗證的請求並寄信；Email 尚無帳號時寄驗證連結，已有帳號時寄說明信，回應完全相同

### Request

| 位置   | 欄位              | 型別   | 必填 | 驗證                                                                                                                                                                                                                     |
| :----- | :---------------- | :----- | :--- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| header | `Accept-Language` | string | 否   | 沿用 `LocaleMiddleware` 的解析（`zh-TW`、`en`，fallback `zh-TW`）；只決定錯誤訊息的語言。寄出的信一律中英雙語（待決 #1）                                                                                                 |
| body   | `name`            | string | 是   | 去掉前後空白後 **1–100 字元**（規格 01-02 Q4）；只有空白視為沒填。存的是去空白後的值                                                                                                                                     |
| body   | `email`           | string | 是   | 去掉前後空白後 1–320 字元，且符合 `[^@\s]+@[^@\s]+`（有 `@`、兩側非空、沒有空白；與 Seeder 同一條，`system-design.md` 技術待決 T12）；後端正規化（NFKC、casefold，01-05 §Email 的識別規則）後**超過 254 字元**也回 `422` |
| body   | `password`        | string | 是   | **8–1024 字元**，含大寫英文、小寫英文與數字（規格 01-02 Q5）；**不去空白**（01-02 §卡控機制）。只存 argon2id 雜湊                                                                                                        |

`422` 的 `errors[].code` 值：`missing`、`string_too_short`、`string_too_long`（Pydantic 內建），以及本端點自訂的 `email_shape`、`email_too_long`、`password_policy`。前端在送出前已用同一套規則擋下（規格 01-02 §填寫與送出），這一層是給繞過畫面的請求。

範例：

```json
{ "name": "王小明", "email": " User@Example.com ", "password": "Secret123" }
```

### Response

`202 Accepted`，不帶 `Location`、不設定任何 cookie。`202` 是 `api-agent-rules` A1 成功碼清單的一列（非同步受理、回應不揭露結果；clarification Q12，A1 由本 change 的 tasks 補寫），**不是例外**。選它而不是 `201` 的理由：回應不得確認「建立了什麼」——Email 已有帳號時不會有可用的連結，`201` 加 `Location` 會指向一個呼叫者讀不到的資源，也暗示那個 Email 原本沒有帳號；而信件是送出之後才在背景寄出（`system-design.md` 技術待決 T1）。

| 欄位    | 型別   | nullable | 說明                                                                                                 |
| :------ | :----- | :------- | :--------------------------------------------------------------------------------------------------- |
| `email` | string | 否       | 正規化之後的 Email；畫面「我們已經寄了一封信到 `{email}`」可以用它。**兩條路的值與整個 body 都相同** |

```json
{ "email": "user@example.com" }
```

### 欄位遮蔽

無依角色的遮蔽。回應只明列 `email`，而且是呼叫者自己剛送出的值（正規化後）。以下一律**不在**回應裡：那個 Email 是否已有帳號、帳號狀態（停用、只連 Google）、待驗證請求的識別碼、連結權杖（原文或雜湊）、密碼雜湊、`mailId`。

### 測試集答案隔離

無風險：不讀任務、資料集、標記或答案；寄出的信只含姓名、連結或「已有帳號」的說明。

### 錯誤

| HTTP | `code`                                   | 觸發條件                                                                                                                                                                                                                                                                                                                                                                                                          |
| :--- | :--------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 409  | `ACCOUNT_REGISTRATION_UNAVAILABLE`       | 這個部署沒有設定寄信服務（`RESEND_API_KEY` 與 `MAIL_FROM` 沒有都設；與 `getAuthOptions` 的 `selfRegistrationEnabled: false` 同一個判斷）。**body 是可解析的 JSON 時先回 `409`；JSON 解析失敗仍是 `422`，同樣什麼都不寫**、不寄（規格 01-02 §註冊頁 第 9 條、Q10 第 3 條）。訊息「目前不開放自行註冊」，英文「Self-registration is closed」（與 `ui-design.md` 說明卡標題同字）。說的是部署狀態，與任何 Email 無關 |
| 422  | `VALIDATION_FAILED`                      | body 不是 JSON、缺欄位、有未宣告的欄位（含 `confirmPassword`、`role`），或上表任一條驗證不過；`errors` 逐欄位                                                                                                                                                                                                                                                                                                     |
| 503  | `ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE` | 寄信佇列收不下這封信（Redis 連不上或逾時）。剛記下的請求同時刪掉（不算進送出次數）。**已有帳號與沒有帳號兩條路失敗得一模一樣**；畫面當成「平台沒有回應」，顯示可重試的說明、四欄保留（規格 01-02 §填寫與送出 第 12 條、待決 #6 已決議）。訊息「平台暫時沒有回應，請稍後再試。」，英文「The platform is not responding. Please try again later.」（全站統一的那一句，clarification Q8／01-02 Q18）                 |
| 403  | `CSRF_FAILED`                            | 只在請求帶著 access cookie、而 `X-CSRF-Token` 缺少或不符時（由 `CsrfMiddleware` 在路由之前回）；正常的訪客沒有 access cookie，不會遇到                                                                                                                                                                                                                                                                            |

**沒有** `409 Email 已被使用` 這種錯誤，也不會因為 Email 已有帳號而回任何不同的狀態或 body（規格 01-02 §卡控機制、01-05 Q14）。**送出次數上限**（待決 #8 已決議：同一個 Email 一小時 5 次，clarification Q4／01-02 Q14）：超過時**照樣回 `202`、body 相同**，只是不記請求、不寄信；沒有對應的錯誤碼，畫面也看不出被擋。

## createRegistrationVerification

- **Method / Path**：`POST /api/v1/registration-verifications`
- **模組（tag）**：`account`
- **角色**：不檢查；持有驗證連結權杖的人（只有收到驗證信的人拿得到）。**不讀登入身分，也不檢查部署有沒有設定寄信服務**：寄信服務後來被拿掉時，已寄出的連結照常可用（規格 01-02 Q10 第 4 條）。已登入的人點連結照常處理（待決 #9）：成功時後端撤銷這一台原本那段登入狀態（不記登出），回應的三個 cookie 蓋掉舊的；連結不能用時這一台原本的登入狀態與 cookie 都不動
- **用途**：用驗證連結完成註冊（規格 01-02 §業務流程 `用驗證連結完成註冊`、§註冊成功）：連結可用時**在這一刻建立帳號**（系統角色一律平台成員、啟用、有本地密碼），並直接開始一段登入狀態（01-02 Q2）

### Request

| 位置 | 欄位    | 型別   | 必填 | 驗證                                                                                                                    |
| :--- | :------ | :----- | :--- | :---------------------------------------------------------------------------------------------------------------------- |
| body | `token` | string | 是   | 1–512 字元；**不檢查字元集**。形狀不對、查不到的權杖一律當成連結不能用（`400`），不回 `422`，讓被改壞的連結也顯示同一句 |

範例：

```json
{ "token": "q3Zt0b6m2y8Hc1kX4pV9aR7sLwE5uJdN0fGiTxYoBQc" }
```

### Response

`201`，`Location: /api/v1/current-session`，並設定 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf` 三個 cookie（屬性與存活時間同 `createSession`，見已歸檔 `login-auth-guard` 的 `api-contract.md` §共用約定）。`data` 的形狀與 `createSession` 相同（`SessionData`）。

| 欄位         | 型別           | nullable | 說明                                                              |
| :----------- | :------------- | :------- | :---------------------------------------------------------------- |
| `user.id`    | string（UUID） | 否       | 剛建立的帳號的識別碼                                              |
| `user.name`  | string         | 否       | 送出時填的姓名（去空白後）                                        |
| `user.email` | string         | 否       | 正規化之後的 Email                                                |
| `user.role`  | string：`user` | 否       | 一律 `user`（平台成員），**只供顯示**；授權以後端每次讀到的值為準 |

```json
{
  "user": {
    "id": "0f6b2c8e-3a41-4d0e-9b7a-6c5d4e3f2a10",
    "name": "王小明",
    "email": "user@example.com",
    "role": "user"
  }
}
```

### 欄位遮蔽

無依角色的遮蔽。回應只明列 `user.id`、`user.name`、`user.email`、`user.role`，都是剛建立的帳號自己的資料（與 `createSession` 相同的 allowlist）。`hashed_password`、`google_subject`、`credential_version`、`is_seeder`、登入狀態的 `sid`、待驗證請求的識別碼與權杖雜湊一律不在回應裡。連結不能用時**不說明原因**（過期、已用過、已作廢、Email 已有帳號都同一個碼）。

### 測試集答案隔離

無風險：不讀任務、資料集、標記或答案。

### 錯誤

| HTTP | `code`                  | 觸發條件                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| :--- | :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `ACCOUNT_LINK_UNUSABLE` | 權杖查不到、已過期、已用過、已被作廢（同一個 Email 再送出或帳號已建立，待決 #4），或點的當下那個 Email 已經有帳號（另一條連結先被點、或期間被邀請，待決 #5）；兩條連結同時被點時晚到的那一個也是這個碼。不分原因、不建帳號、不發 cookie、不動既有的 cookie。訊息「連結無法使用，請重新申請」，英文「This link can no longer be used. Please request a new one.」（規格 01-03 §連結無法使用 說明；01-02 §註冊成功 說明：共用同一句，按鈕回註冊頁）。碼的名字不帶「註冊」，#724（01-03）的一次性連結沿用同一個碼 |
| 422  | `VALIDATION_FAILED`     | body 不是 JSON、缺 `token`、`token` 為空字串或超過 512 字元、有未宣告的欄位                                                                                                                                                                                                                                                                                                                                                                                                                                    |

**重複的 POST 與落地頁重試**（clarification Q11／01-02 Q21）：落地頁在平台沒有回應時，按「重試」會以記憶體裡同一個權杖再 POST 一次。若第一次其實已在後端處理完、只是回應遺失，重試時 `used_at` 已寫，回 `400 ACCOUNT_LINK_UNUSABLE`，畫面進「連結無法使用」面板——這是規格明定可接受的結果；端點不做冪等、不重放第一次的登入狀態。若第一次根本沒到後端，重試照常 `201`。序列圖見 `system-design.md` §落地頁重試。

用 `400` 而不是 `404`：權杖不是呼叫者「看不到的資源」的識別碼，而是一次性的憑證；不論原因都同一個碼與訊息，所以不洩漏任何請求是否存在（api-agent-rules A7：`400` 是應用規則錯誤）。用 `400` 而不是 `410`：`410` 只能涵蓋過期與已用過，涵蓋不了「從未存在」，分成兩個碼就等於說明原因。

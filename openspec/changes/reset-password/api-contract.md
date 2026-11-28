# API Contract

本份是 change `reset-password`（Issue #724，規格 01-03 用一次性連結設定密碼）的前後端交接依據：三個新端點的路徑、operationId、request 與 response 欄位、錯誤碼、角色、欄位遮蔽與測試集答案隔離。分層、交易與序列見 `system-design.md`，本份不重畫。

全部端點掛在 `/api/v1`，成功回應包一層 envelope `{ success, code, message, data, timestamp, traceId }`，下面各段的 Response 只寫 `data` 那一層。本次**沒有** envelope 例外（沒有 `204`、檔案或串流）；`202` 是 `api-agent-rules` A1 成功碼清單裡的一列，照樣包 envelope。

system-analysis 的待決 #1–#20 還沒經過 clarification，受影響的地方標「SA #N 暫用值」，寫的是 SA 的建議；本份的技術待決是 `system-design.md` 的 T1–T16。`ui-design.md` 用的暫名已對齊為下表的 operationId，它的 UQ-1 與 UQ-8 在這裡定下（T7、T3）。

## 端點總覽

| Method | Path                                | operationId                    | 模組（tag） | 角色                                         | 異動                                                                          |
| :----- | :---------------------------------- | :----------------------------- | :---------- | :------------------------------------------- | :---------------------------------------------------------------------------- |
| `POST` | `/api/v1/password-reset-requests`   | `createPasswordResetRequest`   | `account`   | 不檢查（未登入的訪客送出一次重設申請）       | 新增                                                                          |
| `POST` | `/api/v1/password-link-checks`      | `createPasswordLinkCheck`      | `account`   | 不檢查（持有重設連結或設定密碼連結權杖的人） | 新增                                                                          |
| `POST` | `/api/v1/password-link-redemptions` | `createPasswordLinkRedemption` | `account`   | 不檢查（持有重設連結或設定密碼連結權杖的人） | 新增                                                                          |
| `GET`  | `/api/v1/current-session`           | `getCurrentSession`            | `account`   | 已登入                                       | **不改**：兩頁的路由守衛沿用它判斷已登入，已登入就前往儀表板（SA #18 暫用值） |

operationId 由 `generate_operation_id` 依「method 加 `/api/v1` 之後最後一個非參數路徑段」算出，不手寫：

- `password-reset-requests` → `PasswordResetRequest` → `createPasswordResetRequest`；`password-link-checks` → `createPasswordLinkCheck`；`password-link-redemptions` → `createPasswordLinkRedemption`。三個字都走預設的去 `s` 規則，不必加進 `_IRREGULAR_SINGULARS`
- 與既有的十個（`getHealth`、`getAuthOptions`、`createSession`、`getCurrentSession`、`createSessionRefresh`、`deleteCurrentSession`、`getGoogleAuthorization`、`createGoogleSession`、`createRegistration`、`createRegistrationVerification`）都不重複
- 三個都是命令資源（「一次重設申請」「一次連結檢查」「一次連結兌換」），所以用 `POST` 加複數名詞，不用動詞式路徑。檢查不改任何東西卻用 `POST`：連結值必須放 body，放在 `GET` 的 query 會進反向代理與伺服器的存取紀錄（T6）
- 名稱用 `PasswordLink` 而不是 `PasswordReset`：檢查與兌換同時服務重設與受邀兩種連結（規格 01-03 Q6）
- OpenAPI component 名稱：`PasswordResetRequest`、`PasswordResetAcceptedData`（外層 `PasswordResetAcceptedDataResponse`）、`PasswordLinkCheckRequest`、`PasswordLinkCheckData`（外層 `PasswordLinkCheckDataResponse`）、`PasswordLinkRedemptionRequest`、`PasswordLinkRedemptionData`（外層 `PasswordLinkRedemptionDataResponse`）

**BREAKING**：無。三個端點都是新增；既有端點的路徑、欄位與 operationId 都不變。

### 共用約定

**只收 JSON**：三個 `POST` 的 body 一律 `Content-Type: application/json`，讓跨站表單送不出、`fetch` 必定觸發 CORS 預檢；其他 Content-Type 回 `422 VALIDATION_FAILED`。

**未知欄位**：request body 繼承 `RequestModel`，只收 camelCase、未宣告的欄位回 `422`（`extra_forbidden`）。**前端不得送 `confirmPassword`**：確認密碼只在前端比對（字典 §`account` 組不進表的推導值）；也不得送用途標記 `purpose`。三個端點都沒有 query 參數，送了會被忽略，不支援。

**CSRF**：`createPasswordResetRequest` 照預設——請求帶著 access cookie 時要帶 `X-CSRF-Token`（前端 mutator 自動帶），沒有 access cookie 的訪客不驗。`createPasswordLinkCheck`、`createPasswordLinkRedemption` 加進 `CsrfMiddleware` 的放行清單（T5），理由同 `createRegistrationVerification`。

**不讀登入身分**：三個端點都不掛 `get_current_principal`，也不讀、不發、不清任何 session cookie。已登入的人被前端守門擋在兩頁之外（SA #18 暫用值）；繞過畫面時結果與訪客相同。

**語系**：錯誤外層的 `message` 依 `Accept-Language`；下面引用的中文句子是 zh-TW 的值。重設密碼信一律**中英雙語**（SA #8 暫用值），不看 `Accept-Language`。

**通用錯誤**：每個端點另外可能回父 router 宣告的 `404`、`405`、`406`、`500`，下面各段不重列。

**信中連結與用途標記（UQ-1、T7）**：

- 重設連結：`{PUBLIC_BASE_URL}/account/reset-password#token=<token>`
- 受邀者的設定密碼連結（由 #728 產生）：`{PUBLIC_BASE_URL}/account/reset-password#token=<token>&purpose=invite`
- 沒有標記或值不認得時當成重設。標記與權杖一起從片段讀出、一起從網址清掉；**標記不送後端、後端也不讀**。連結能用時以 `createPasswordLinkCheck` 回的 `purpose` 為準；標記只在連結不能用、或檢查沒有回應時決定畫面標題，被竄改也只會換一組文案
- 沒有設定寄信服務的部署，連結經伺服器的專用紀錄管道交給部署者；`PUBLIC_BASE_URL` 沒設時只有路徑加片段（SA #12 暫用值）。`PUBLIC_BASE_URL` 是環境變數，不是 API 欄位
- 路由路徑 `/account/reset-password` 以 `ui-design.md` 為準

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                   | 異動                 | 摘要                                                                                                                                                                                         |
| :--------------------------- | :------------------- | :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | 模組專屬碼 › account | 修改一列             | `ACCOUNT_LINK_UNUSABLE` 的產生位置加 `PasswordLinkService.check`、`redeem`，端點欄加 `createPasswordLinkCheck`、`createPasswordLinkRedemption` 與它們的觸發條件；**沒有新增錯誤碼**          |
| `error-codes.mdx`            | 通用碼               | 修改兩格             | `VALIDATION_FAILED` 的端點欄加三個新端點與申請頁的驗證範圍；`CSRF_FAILED` 的端點欄加 `createPasswordResetRequest`，放行清單改成七條                                                          |
| `error-codes.mdx`            | 決策紀錄             | 新增一列             | 依據本 change（規劃，待實作後校正）                                                                                                                                                          |
| `endpoint-authorization.mdx` | 端點                 | 新增三列，修改開頭段 | 三列都是：系統角色「不檢查」、任務成員身分「不檢查」、PRD 權限矩陣「無對應的格：登入前的訪客對不到任何一列（規格 01-03 §使用角色）」、遮蔽欄見下面各段；開頭段的端點數改十三、放行清單改七條 |
| `endpoint-authorization.mdx` | 決策紀錄             | 新增一列             | 依據本 change（規劃，待實作後校正）                                                                                                                                                          |

`endpoint-authorization.mdx` 新增的三列都**沒有超出** PRD §權限矩陣：矩陣管的是登入之後的功能，這三個端點沒有放寬任何一格（規格 01-03 §使用角色 的「PRD §權限矩陣的上限」欄）；用連結改的只是權杖所屬那一個帳號的密碼，與「01 帳號」`E (o)` 同一個範圍。

## createPasswordResetRequest

- **Method / Path**：`POST /api/v1/password-reset-requests`
- **模組（tag）**：`account`
- **角色**：不檢查；未登入的訪客送出一次重設申請（規格 01-03 §使用角色 `C`）。不讀登入身分
- **用途**：申請重設連結（規格 01-03 §業務流程 `申請重設`、§申請重設密碼）。Email 有可用帳號時寄出重設密碼信，其餘情況不寄；**回應完全相同**

### Request

| 位置   | 欄位              | 型別   | 必填 | 驗證                                                                                                                                                                                  |
| :----- | :---------------- | :----- | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| header | `Accept-Language` | string | 否   | 沿用 `LocaleMiddleware`；只決定錯誤訊息的語言                                                                                                                                         |
| body   | `email`           | string | 是   | 去掉前後空白後 **1–1024 字元**；**不檢查形狀**（規格 01-03 §申請重設密碼 說明、§Q&A）。後端正規化（01-05 §Email 的識別規則）；正規化後超過 254 字元**不回錯**，照樣 `202`（T3、UQ-8） |

`422` 只剩三種情況：缺 `email`、去空白後是空字串、超過 1024 字元（加上 body 不是 JSON、有未宣告的欄位）。前端在送出前已擋下空值並送出去空白後的值，所以正常操作不會遇到 `422`（`ui-design.md` UQ-8：萬一遇到當成「平台沒有回應」）。

範例：

```json
{ "email": "user@example.com" }
```

### Response

`202 Accepted`，不帶 `Location`、不設定任何 cookie。選 `202`：回應不得確認建立了什麼，信在回應送出之後才排入（T1、T4）。

`data` 是**空物件**，沒有任何欄位。

```json
{}
```

**下列情況全部回這個相同的 `202`，body 位元組相同**（時間戳與 `traceId` 除外）：

| 情況                                                                              | 後端實際做了什麼                                                                           |
| :-------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| Email 有帳號，啟用且未匿名化（含只用 Google、尚未設定密碼的受邀者；SA #2 暫用值） | 記一次申請、作廢這個帳號所有可用的連結、產生一條 30 分鐘的重設連結；回應之後排入重設密碼信 |
| Email 沒有帳號                                                                    | 記一次申請，不寄信                                                                         |
| 帳號停用或已匿名化（SA #2 暫用值）                                                | 記一次申請，不產生連結、不寄信                                                             |
| 同一個 Email 一小時內已被受理 5 次（SA #6、#7 暫用值）                            | 什麼都不記、不寄                                                                           |
| 正規化後超過 254 字元                                                             | 什麼都不記、不寄                                                                           |
| 寄信佇列收不下、寄送最終失敗（SA #11 暫用值、01-03 Q5）                           | 連結已產生、信沒寄出；不回報                                                               |
| 部署沒有設定寄信服務（01-03 Q5、SA #12）                                          | 連結已產生，交給伺服器的專用紀錄管道                                                       |

### 欄位遮蔽

無依角色的遮蔽。`data` 不含任何欄位，所以以下一律不在回應裡：那個 Email 是否有帳號、帳號狀態、是否被次數上限擋下、寄信成敗、連結權杖（原文或雜湊）、申請紀錄或連結的識別碼、`mailId`、正規化後的 Email。

### 測試集答案隔離

無風險：不讀任務、資料集、標記或答案；信裡只有連結。

### 錯誤

| HTTP | `code`              | 觸發條件                                                                                                                                                                                  |
| :--- | :------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 422  | `VALIDATION_FAILED` | body 不是 JSON、缺 `email`、`email` 去空白後為空或超過 1024 字元、有未宣告的欄位；`errors` 逐欄位（`errors[].code`：`missing`、`string_too_short`、`string_too_long`、`extra_forbidden`） |
| 403  | `CSRF_FAILED`       | 只在請求帶著 access cookie、而 `X-CSRF-Token` 缺少或不符時（`CsrfMiddleware` 在路由之前回）；正常的訪客沒有 access cookie，不會遇到                                                       |

**沒有**「帳號不存在」「寄信失敗」「申請太頻繁」這類錯誤碼，也沒有 `503`：佇列狀況不影響回應（T1）。「平台沒有回應」只留給前端連不到後端或收到 `5xx` 的情況。

## createPasswordLinkCheck

- **Method / Path**：`POST /api/v1/password-link-checks`
- **模組（tag）**：`account`
- **角色**：不檢查；持有連結權杖的人（只有收到信、或從部署者拿到連結的人拿得到）。不讀登入身分、不檢查有沒有設定寄信服務
- **用途**：開啟設定密碼頁時判斷連結能不能用（規格 01-03 §業務流程 `用連結設定新密碼` 第 1 步；SA #19 暫用值）。**不消耗連結、不寫任何東西**；重設與受邀兩種連結共用

### Request

| 位置 | 欄位    | 型別   | 必填 | 驗證                                                                                                                        |
| :--- | :------ | :----- | :--- | :-------------------------------------------------------------------------------------------------------------------------- |
| body | `token` | string | 是   | 1–512 字元；**不檢查字元集**。形狀不對、查不到的權杖一律當成連結不能用（`400`），不回 `422`，讓被改壞的連結也顯示同一個面板 |

範例：

```json
{ "token": "q3Zt0b6m2y8Hc1kX4pV9aR7sLwE5uJdN0fGiTxYoBQc" }
```

### Response

`200`，不設定任何 cookie。

| 欄位      | 型別                        | nullable | 說明                                                                                                 |
| :-------- | :-------------------------- | :------- | :--------------------------------------------------------------------------------------------------- |
| `purpose` | string：`reset` \| `invite` | 否       | 連結的用途，取自資料庫；前端以它決定卡片標題、按鈕與成功面板的文案（SA #3 暫用值）。只在連結能用時回 |

```json
{ "purpose": "reset" }
```

能用的條件：權杖查得到、沒用過、沒被作廢、沒過期（重設 30 分鐘、受邀 24 小時，各自寫在連結上），**而且**所屬帳號啟用且未匿名化（SA #17 暫用值）。同一條連結可以檢查任意次；檢查之後連結仍可用。

### 欄位遮蔽

無依角色的遮蔽。回應只有 `purpose`。所屬帳號的任何資料（姓名、Email、是否已有本地密碼、是否連結 Google；規格 01-03 §資料欄位 說明「連使用者自己的姓名都不顯示」）、連結的識別碼、有效期或到期時間、權杖雜湊一律不在回應裡。連結不能用時**不說明原因，也不帶用途**（01-03 Q2）。

### 測試集答案隔離

無風險：不讀任務、資料集、標記或答案。

### 錯誤

| HTTP | `code`                  | 觸發條件                                                                                                                                                                                                                                                                                                                  |
| :--- | :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 400  | `ACCOUNT_LINK_UNUSABLE` | 權杖查不到、已過期、已用過、已被作廢（同一個帳號又申請了一次、其他連結已成功設定密碼、#728 的重發），或所屬帳號停用或已匿名化；重設與受邀、所有原因都同一個碼。不寫任何東西。訊息「連結無法使用，請重新申請」，英文「This link can no longer be used. Please request a new one.」（規格 01-03 §連結無法使用 第 3 條說明） |
| 422  | `VALIDATION_FAILED`     | body 不是 JSON、缺 `token`、`token` 為空字串或超過 512 字元、有未宣告的欄位。前端在網址沒有可送的連結值、值為空或超過 512 字元時不送請求，直接顯示失效面板                                                                                                                                                                |

用 `400` 而不是 `404`：權杖不是呼叫者「看不到的資源」的識別碼，而是一次性憑證；不論原因都同一個碼與訊息，不洩漏任何連結是否存在（與 `createRegistrationVerification` 同一個理由，api-agent-rules A7）。

## createPasswordLinkRedemption

- **Method / Path**：`POST /api/v1/password-link-redemptions`
- **模組（tag）**：`account`
- **角色**：不檢查；持有連結權杖的人。只能改**權杖所屬那一個帳號**的密碼（01-03 `E (o)`）。不讀登入身分、不檢查有沒有設定寄信服務（寄信服務拿掉後，已寄出的連結照常可用）
- **用途**：用連結設定新密碼（規格 01-03 §業務流程 `用連結設定新密碼`、§設定新密碼）；重設與受邀兩種連結走同一段。成功時一筆交易內：標記連結已使用、寫入新的密碼雜湊、作廢這個帳號其餘可用的連結（SA #15 暫用值）、**撤銷這個帳號全部的登入狀態**（01-05 §四種改動讓所有裝置重新登入；受邀者也撤銷，SA #4 暫用值）。任何一步失敗，整件事回到原狀

### Request

| 位置 | 欄位       | 型別   | 必填 | 驗證                                                                                                                                 |
| :--- | :--------- | :----- | :--- | :----------------------------------------------------------------------------------------------------------------------------------- |
| body | `token`    | string | 是   | 1–512 字元；不檢查字元集，查不到一律 `400`                                                                                           |
| body | `password` | string | 是   | **8–1024 字元**，含大寫英文、小寫英文與數字（規格 01-03 Q3，與註冊同一條 `password_meets_policy`）；**不去空白**。只存 argon2id 雜湊 |

`422` 的 `errors[].code` 值：`missing`、`string_too_short`、`string_too_long`、`extra_forbidden`（Pydantic 內建），以及 `password_policy`（缺大寫、小寫或數字）。前端送出前已用同一套規則擋下，這一層是給繞過畫面的請求。**欄位驗證先於連結判斷**：密碼不合規時回 `422`，連結不被使用、仍然可用。

範例：

```json
{ "token": "q3Zt0b6m2y8Hc1kX4pV9aR7sLwE5uJdN0fGiTxYoBQc", "password": "NewSecret123" }
```

### Response

`200`，不帶 `Location`，**不發也不清任何 cookie**（T9）：使用者照成功面板回登入頁，用新密碼登入（01-03 §設定新密碼 第 6 條）。選 `200`：這是更新既有帳號的密碼，沒有可讀的新資源（T4）。

| 欄位      | 型別                        | nullable | 說明                                                                                                         |
| :-------- | :-------------------------- | :------- | :----------------------------------------------------------------------------------------------------------- |
| `purpose` | string：`reset` \| `invite` | 否       | 剛用掉的連結的用途；前端以它選成功面板的文案（重設那一版有「所有裝置都要重新登入」那一句，SA #4、#5 暫用值） |

```json
{ "purpose": "reset" }
```

成功之後：這條連結與這個帳號其餘的連結都不能再用；這個帳號在每一台裝置的 access token 從下一個請求起失效（`credential_version` 已加一）、refresh token 不能延續，各裝置回到登入頁；失效不記成登出（01-05 Q9）。

### 欄位遮蔽

無依角色的遮蔽。回應只有 `purpose`。`hashed_password`、`credential_version`、帳號的任何資料、被撤銷的登入狀態數量、連結的識別碼與權杖雜湊一律不在回應裡。連結不能用時**不說明原因**，也不顯示成成功（01-03 Q10）。

### 測試集答案隔離

無風險：不讀任務、資料集、標記或答案。

### 錯誤

| HTTP | `code`                  | 觸發條件                                                                                                                                                                                                                                                                                   |
| :--- | :---------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `ACCOUNT_LINK_UNUSABLE` | 權杖查不到、已過期、已用過、已被作廢，或所屬帳號停用或已匿名化；開啟時檢查通過、送出前才失效（另一個分頁先設定成功、又申請了一次）也是它；兩個分頁同時送出時晚到的那一個也是它；已成功的請求再送一次同一個權杖也是它，不重放。密碼、連結與登入狀態都不變。訊息同 `createPasswordLinkCheck` |
| 422  | `VALIDATION_FAILED`     | body 不是 JSON、缺欄位、有未宣告的欄位（含 `confirmPassword`、`purpose`）、`token` 長度不對，或 `password` 不符長度與組成規則；`errors` 逐欄位                                                                                                                                             |

**重複的 POST 與重試**：頁面在平台沒有回應時保留已填內容讓使用者重送（01-03 §申請重設密碼 第 8 條的同一個做法）。若第一次其實已在後端處理完、只是回應遺失，重送時連結已用過，回 `400 ACCOUNT_LINK_UNUSABLE`，畫面進失效面板；新密碼其實已生效，使用者可以直接登入或重新申請。端點不做冪等：重放會讓一個外洩的權杖多一次改密碼的機會（與 `createRegistrationVerification` 同一個取捨）。

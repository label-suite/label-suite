# API Contract

## 端點總覽

| Method | Path                                 | operationId                      | 模組（tag） | 角色                   | 異動                                            |
| :----- | :----------------------------------- | :------------------------------- | :---------- | :--------------------- | :---------------------------------------------- |
| PUT    | `/api/v1/current-profile-avatar`     | `updateCurrentProfileAvatar`     | account     | 本人，E (o)            | 新增。以一次 multipart 儲存個人資料與頭像異動。 |
| GET    | `/api/v1/current-profile-avatar`     | `getCurrentProfileAvatar`        | account     | 本人，R (o)            | 新增。以回傳的版本網址讀本人目前的圖片。        |
| GET    | `/api/v1/current-profile`            | `getCurrentProfile`              | account     | 本人，R (o)            | `ProfileData` 增加 `avatarUrl`。                |
| PATCH  | `/api/v1/current-profile`            | `updateCurrentProfile`           | account     | 本人，E (o)            | 既有 JSON 文字更新。回傳擴充的 `ProfileData`。  |
| GET    | `/api/v1/current-session`            | `getCurrentSession`              | account     | 已登入本人             | 本人 `SessionData.user` 增加 `avatarUrl`。      |
| POST   | `/api/v1/sessions`                   | `createSession`                  | account     | 成功通過密碼驗證者     | 同上。                                          |
| POST   | `/api/v1/session-refreshes`          | `createSessionRefresh`           | account     | 成功延續自己登入狀態者 | 同上。                                          |
| POST   | `/api/v1/google-sessions`            | `createGoogleSession`            | account     | 成功通過 Google 登入者 | 同上。                                          |
| POST   | `/api/v1/registration-verifications` | `createRegistrationVerification` | account     | 成功使用註冊驗證連結者 | 同上；剛建立的帳號回 null。                     |

路由的動詞與最後一段資源名由既有 `generate_operation_id` 產生這兩個新 ID；上述九個操作均歸 `account`。正常選圖及移除不發請求，點儲存後若有頭像異動只呼叫 PUT 一次，沒有異動只呼叫 PATCH 一次。

## 常駐文件異動

| 文件                                                    | 節              | 異動                                                 | 摘要                                                                            |
| :------------------------------------------------------ | :-------------- | :--------------------------------------------------- | :------------------------------------------------------------------------------ |
| `docs/diagrams/architecture/error-codes.mdx`            | 通用碼、account | 新增直接 API 的頭像請求 413 碼，補上回傳既有碼的端點 | 區別格式或圖檔大小的 422、權限的 403、不可見的 404、交易的 409 與整份請求超限。 |
| `docs/diagrams/architecture/endpoint-authorization.mdx` | 端點            | 新增兩列、校正本人回應欄位                           | 兩種系統角色皆限自己；所有登入狀態投影同一個本人網址。                          |

## 回應外層與授權

JSON 成功依 `ApiResponse` 回 `success`、`code="OK"`、`message="Success"`、`data`、`timestamp`、`traceId`，並固定送出 `Content-Language: en`。錯誤外層的訊息與 `Content-Language` 依 A8 進行語言協商。[API 規則 A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)

下列欄位屬於 `data`。API 錯誤均是 `ErrorResponse`，`success=false`、`data=null`；422 的 `errors` 非空，每列為 `{location, field, code, message}`，其他狀態的 `errors=null`。沿用共用 404 路由不存在、405 方法不允許、406 語言不接受與 500 內部錯誤。錯誤不帶原值、圖檔、檔名、參照、路徑、帳號識別或堆疊。

個人設定讀寫從 httpOnly access cookie 驗證登入及啟用狀態，再以 DB 系統角色、平台層權限矩陣及 `grant.principal.user_id` 判定。平台成員、系統管理員與 Seeder 管理員的回應欄位相同，皆無任務身分條件。寫入沿用 access cookie、CSRF cookie 與 `X-CSRF-Token`；僅簽章／CSRF 無效可在進入操作之前被拒。profile GET/PUT/PATCH 都不接受目標帳號、角色、檔案路徑或儲存鍵。所有 profile 與 session 操作均無任務、答案、測試集或其辨識資訊。

### 個人資料表單的帳號標頭

`getCurrentProfile`、`updateCurrentProfile`、`updateCurrentProfileAvatar` 各在 OpenAPI 宣告 `X-Expected-Account-Id`（`in: header`、`required: false`、`type: string`、`format: uuid`）。省略時沿用 cookie 與既有權限。若有提供，通過登入與權限判定後，只與已驗證的 `grant.principal.user_id` 比對。相符才可讀寫個人資料或開始解析 multipart；不符即回 `403 PERMISSION_DENIED`，UUID 格式無效回標準 `422 VALIDATION_FAILED`（`errors[].location="header"`）。資源帳號一律取自 grant。上述錯誤沿用 A8，不回帳號值。圖片 GET 以本人與版本核對，不使用這項標頭。

瀏覽器須從已驗證的 `SessionData.user.id` 取得表單所有者，個人資料查詢、首次寫入與每次重送都使用同一個所有者值。個人資料 query key 包含所有者 ID。Orval 的 `output.headers` 產生上述三個操作的標頭型別，由 A6 單一 mutator 原樣傳送；重送時沿用原請求標頭。CORS 在既有允許標頭清單只加 `X-Expected-Account-Id`，沿用原本的 origins 與 credentials 設定。

### 個人設定的回應

| 欄位                          | JSON 型別 | nullable | 說明                                                                                                         |
| :---------------------------- | :-------- | :------- | :----------------------------------------------------------------------------------------------------------- |
| `name`                        | string    | 否       | 去頭尾空白後的本人姓名。                                                                                     |
| `contactInfo`                 | string    | 否       | 本人的聯絡方式，空字串合法。                                                                                 |
| `maskedEmail`                 | string    | 否       | 保留完整網域；本地部分長於三字元保留前三字元，否則保留第一字元，再加 `***`。                                 |
| `hasPassword`、`googleLinked` | boolean   | 否       | 只表示本人憑證或連結是否存在。                                                                               |
| `googleEmail`                 | string    | 是       | 已連結且已取得的 Google Email；否則 null。                                                                   |
| `pendingEmailChange`          | object    | 是       | 只回本人的未過期待驗證變更，含 `email: string` 與 `resendAvailableInSeconds: integer`（0–60）；沒有時 null。 |
| `emailChangeAvailable`        | boolean   | 否       | 部署是否提供自行換 Email。                                                                                   |
| `avatarUrl`                   | string    | 是       | 本人當前已提交圖片的 API 相對網址；沒有可辨識的參照時為 null。                                               |

三個回傳 `ProfileData` 的操作都必須回齊九欄。外層不帶帳號或 session ID；現有 Email 只回遮蔽字串。Google 主體識別碼、憑證版本、密碼雜湊與驗證權杖均不可見。所有角色只取得伺服器產生的版本網址，不回 `UploadScope`、`StoredUpload.object_key` 或原始圖檔元資料。

### 登入狀態的回應

`data` 恰含一個 `user` 物件，恰含五欄：

| 欄位                      | JSON 型別 | nullable | 說明                                                   |
| :------------------------ | :-------- | :------- | :----------------------------------------------------- |
| `user.id`                 | string    | 否       | 自己的帳號 UUID。                                      |
| `user.name`、`user.email` | string    | 否       | 既有的本人姓名與完整登入 Email。                       |
| `user.role`               | string    | 否       | DB 取得的 `user` 或 `super_admin`，供顯示。            |
| `user.avatarUrl`          | string    | 是       | 與同時刻 `ProfileData.avatarUrl` 相同，沒有時為 null。 |

以下五個 session 操作皆使用此投影；不回密碼雜湊、Google 主體、憑證版本、Seeder 旗標、session 識別、access/refresh/OIDC 權杖或儲存鍵。既有 cookie 的寫入／清除僅在 headers；業務授權不使用 `role` 的前端副本。

### 版本網址與用戶端同步

網址範例為 `/api/v1/current-profile-avatar?v=6d17d357ebf027fc4527274bab6993b1fdd43f18de210e9e6eb56eaecd4a4365`，必須視為不透明的 API 相對位置。持有網址仍須通過本人的當次讀取授權與版本核對。替換成功發新網址；移除成功後兩種投影都回 null，舊網址立即無法繼續取圖。依 2026-12-02 的 Q1 裁定，已解除引用的圖片暫留私有儲存，後續由獨立工作安全回收。[#916](https://github.com/label-suite/label-suite/issues/916)

個人資料查詢從發起時即依表單所有者區隔；送出儲存使用相同所有者。只有同一帳號仍登入且此次操作仍有效時，才以成功回應更新 profile 快取與 session 快取的 `user.name`、`user.avatarUrl`，保留 `id/email/role`，之後重新驗證 session。登出或換帳號即取消舊身分的讀取，隔離／清除其個人資料及圖片快取、預覽與 object URL；若讀取或寫入已送出，忽略遲到的結果，兩個快取都不寫。逾時、取消、格式不合、衝突或故障時，仍在同一身分的表單保留草稿，側欄維持最近一次確認的結果。

圖片依目前帳號與已儲存版本建立 query key。畫面以 Orval 的 `getCurrentProfileAvatar` 讀取版本，所有 I/O 經單一 `apiFetch` mutator。mutator 使用設定的 API base、`credentials: include`、`Accept-Language`、呼叫者的 AbortSignal、既有 timeout、必要時的 session refresh 及統一的 `ApiError`；GET 不加寫入用 CSRF header。僅當操作宣告 binary、回應成功且 Content-Type 為契約中的圖片格式時回 `Blob`，錯誤仍依狀態解析 JSON 錯誤及 correlation ID。元件把 Blob 轉成 object URL 交給圖片元素；切換圖片、卸載及登出時撤銷對應的 object URL。

## updateCurrentProfileAvatar

**PUT `/api/v1/current-profile-avatar`，account**。本人，`account.profile.edit`。不接受 path/query 選擇資源。只接受 `multipart/form-data`；表單欄位名大小寫固定，每個欄位最多一次。

| 位置   | 欄位           | 型別        | 必填                    | 驗證                                                                                                                                          |
| :----- | :------------- | :---------- | :---------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| form   | `name`         | string      | 是                      | 去頭尾空白後 1–100 字元；重用既有姓名型別。                                                                                                   |
| form   | `contactInfo`  | string      | 是                      | 0–255 字元，依原值保存；空字串是有提供欄位。                                                                                                  |
| form   | `avatarAction` | string enum | 是                      | `replace` 或 `remove`。                                                                                                                       |
| form   | `avatar`       | binary      | `replace` 時必填        | `remove` 時不得附檔；JPG（.jpg/.jpeg）、PNG、WebP，最多 5,242,880 bytes（含）。驗證檔名及實際內容與格式，忽略用戶端宣告的 MIME 作為信任依據。 |
| header | `X-CSRF-Token` | string      | 帶 access cookie 時必填 | 沿用既有登入狀態與 CSRF 驗證。                                                                                                                |

本操作接受「個人資料表單的帳號標頭」，先核對再解析 multipart。Orval 的寫入操作透過相同 mutator 傳遞原生 `FormData` 與既有 CSRF header，由瀏覽器填寫 multipart boundary；文字 PATCH 仍序列化 JSON。

例如四個 part 為 `name=王小明`、`contactInfo=`、`avatarAction=replace` 與 `avatar` 的 JPG 檔案位元組；移除時只送前三個文字 part 並改為 `avatarAction=remove`。未知或重複 part、以文字假冒檔案、相反的檔案／動作組合皆拒絕。整份請求上限為 6,291,456 bytes（含），適用於有或沒有 Content-Length 的傳輸。圖片沒有像素尺寸或長寬比門檻。

**成功與遮蔽。** 回 200，`data` 依「個人設定的回應」。檔案、姓名與聯絡方式同一次提交。移除原已為 null 的頭像仍可儲存，回 null。兩角色只得到本人投影，測試集內容無。

| HTTP / code                             | 觸發條件與前端處理                                                                                                                                                                                                                                                          |
| :-------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401 `AUTH_REQUIRED`                     | 目前無可用登入身分，或授權後帳號已不存在。                                                                                                                                                                                                                                  |
| 403 `CSRF_FAILED` / `PERMISSION_DENIED` | 寫入 CSRF 驗證失敗／本人系統角色的編輯格關閉或預期帳號不符。                                                                                                                                                                                                                |
| 409 `ACCOUNT_UPDATE_CONFLICT`           | DB 明確拒絕未寫入的並行更新，任何欄位均未變更；依 Q9/Q40 顯示可重試提示。                                                                                                                                                                                                   |
| 413 `ACCOUNT_AVATAR_REQUEST_TOO_LARGE`  | 直接到達 API 的整份 multipart 超過 6 MiB。nginx 若在轉交 API 前先回 413，屬代理錯誤，前端不得依賴代理有 JSON 或 `traceId`。                                                                                                                                                 |
| 422 `VALIDATION_FAILED`                 | 預期帳號 UUID 格式錯誤、必填、欄位限制、動作／檔案組合、未知或重複 part、無法解析的 multipart、檔名或實際圖片不合法、圖檔超過 5 MiB。欄位錯誤指向表單使用的 camelCase 名稱；圖片內容或大小對應 `errors[].location="body"`、`field="avatar"`，讓畫面沿用核可的檔案限制文案。 |
| 500 `INTERNAL_ERROR`                    | 私有儲存故障、提交結果不明或非預期操作失敗；不向前端推定已回復，保留既有可重試提示。                                                                                                                                                                                        |

## getCurrentProfileAvatar

**GET `/api/v1/current-profile-avatar`，account**。本人，`account.profile.view`。無 body、無 path 參數。唯一支援的 query 為必填 `v: string`，恰好 64 個小寫十六進位字元；未宣告 query 依 A2 忽略，無法用它選帳號或路徑。Cookie 驗證後以登入者的 DB 引用核對版本。

**成功與遮蔽。** 回 200，body 是本人目前已提交圖片的原位元組。OpenAPI 的成功 media types 為 `image/jpeg`、`image/png`、`image/webp`，皆為 `type: string, format: binary`；header 有 `Cache-Control: private, no-store` 及 `X-Content-Type-Options: nosniff`。A1 允許此檔案成功回應直接傳位元組；前端遵循 A6，經 Orval mutator 取得 Blob，再以 object URL 顯示。錯誤仍用 JSON envelope。所有角色都無法以版本、檔名或舊 URL 讀其他人的資料；測試集內容無。

| HTTP / code             | 觸發條件                                                                                           |
| :---------------------- | :------------------------------------------------------------------------------------------------- |
| 401 `AUTH_REQUIRED`     | 登入失效或缺漏。                                                                                   |
| 403 `PERMISSION_DENIED` | 本人系統角色的讀取權限格關閉。                                                                     |
| 404 `NOT_FOUND`         | 本人無目前圖片、版本已更換／移除、他人版本、引用無效或檔案不存在／不安全。所有情況的公開錯誤相同。 |
| 422 `VALIDATION_FAILED` | 缺少 `v` 或格式不合；`errors[].location="query"`、`field="v"`。                                    |
| 500 `INTERNAL_ERROR`    | 儲存 I/O 或其他非預期錯誤。                                                                        |

## getCurrentProfile

**GET `/api/v1/current-profile`，account**。本人，`account.profile.view`。無 path/query 參數或 body。選用帳號標頭及其 403、422 行為依「個人資料表單的帳號標頭」。成功為 200 的九欄 `ProfileData`，一律送出 `Cache-Control: private, no-store`。遮蔽與測試集隔離依「個人設定的回應」。無登入為 `401 AUTH_REQUIRED`、矩陣拒絕為 `403 PERMISSION_DENIED`。沒有自訂頭像仍是 200、`avatarUrl=null`。

## updateCurrentProfile

**PATCH `/api/v1/current-profile`，account**。本人，`account.profile.edit`。無 path/query 參數。選用帳號標頭及其 403、422 行為依「個人資料表單的帳號標頭」。沿用 `application/json`、CSRF 與嚴格 `ProfileUpdateRequest`，必填且僅收 `name`、`contactInfo`，驗證同 PUT。範例 `{"name":"王小明","contactInfo":""}`；省略頭像的老客戶端保留原圖。傳 `avatarUrl`、`avatarAction` 或其他未定義 keys 為 422。

成功為 200 的九欄 `ProfileData`，遮蔽與測試集隔離依「個人設定的回應」。沿用 `401 AUTH_REQUIRED`、`403 CSRF_FAILED/PERMISSION_DENIED`、`422 VALIDATION_FAILED`；若共用更新流程遇到明確未提交的並行衝突，回 `409 ACCOUNT_UPDATE_CONFLICT`。

## 五個共用 SessionData 的既有操作

所有列均歸 `account`，無 path/query 參數。POST 的 JSON body 只收下表欄位，拒絕額外欄位與長度不符（`422 VALIDATION_FAILED`）。其餘參數、既有錯誤碼、登入狀態及 cookies 的生命週期照舊，四個 POST 均在既有 CSRF 放行清單。每列成功回應、欄位遮蔽及測試集隔離依「登入狀態的回應」，只屬成功登入或延續的本人。201 一律有 `Location: /api/v1/current-session` 與既有 Set-Cookie。

| operationId                      | Request、角色與驗證                                                                                  | Response、錯誤與效果                                                                                                                                                            |
| :------------------------------- | :--------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `getCurrentSession`              | GET，無 body，由有效 access cookie 取得平台成員／管理員。                                            | 200，`data.user.avatarUrl` 為 DB 當前值。失效回 `401 AUTH_REQUIRED`。                                                                                                           |
| `createSession`                  | POST。訪客送 `email: string`（trim 後 1–320）、`password: string`（1–1024，照原值）；均必填。        | 201，本次登入帳號的頭像。憑證無效 `401 ACCOUNT_INVALID_CREDENTIALS`；登入嘗試鎖定 `429 ACCOUNT_LOGIN_LOCKED`。                                                                  |
| `createSessionRefresh`           | POST。已啟用帳號的 refresh cookie；body 必須為空物件 `{}`。                                          | 201，旋轉登入憑證時仍只回本人頭像。缺 cookie `401 AUTH_REQUIRED`，已到期／無效 `401 ACCOUNT_SESSION_EXPIRED/ACCOUNT_SESSION_INVALID`，延續競爭 `409 ACCOUNT_REFRESH_CONFLICT`。 |
| `createGoogleSession`            | POST。Google 流程 cookie 與必填 `code: string`（1–2048）、`state: string`（1–512），由既有流程驗證。 | 201，回這次登入帳號的頭像。流程不符 `400 ACCOUNT_GOOGLE_FLOW_INVALID`、身分不受理 `401 ACCOUNT_GOOGLE_REJECTED`、部署未啟用 `409 ACCOUNT_GOOGLE_UNAVAILABLE`。                  |
| `createRegistrationVerification` | POST。持驗證連結者送必填 `token: string`（1–512），refresh cookie 只供既有成功流程撤銷本機舊狀態。   | 201，新帳號的 `avatarUrl=null`。驗證連結不可用 `400 ACCOUNT_LINK_UNUSABLE`，失敗無頭像資訊。                                                                                    |

## 相容性與規格白名單

現有 HTTP 呼叫的路徑、method、operationId、JSON body、授權、cookie 與既有欄位意義均保留。專案現有的共用 HTTP 用戶端依 envelope 與已使用欄位取值，能讀擴充後的成功回應。與舊版共存時，既有頁面可以繼續送文字 PATCH；本次介面讀舊測試資料或舊客戶端快取缺少的 `avatarUrl` 時顯示預設頭像。建立新 account 或 DB 欄位為 NULL 時，伺服器一律回傳明確的 JSON null。

**BREAKING（嚴格驗證舊回應白名單的用戶端）。** 以下是有意更新的精確鍵集合。沿用舊版 `additionalProperties: false` Schema 驗證回應的客戶端須更新該 response schema；專案內檢查恰好 N 欄的 spec、snapshot、fixture 與測試也要同步。PRD 與業務規格 01-01、01-02、01-04、01-05、02-01、07-01 未規定 HTTP 欄位數；其本人與資料隔離限制全部保留。沒有額外列名的第三方協定。

| 資料投影          | 原有鍵集合與來源                                                               | 此次差異與檢查                                                                                                                                                                                |
| :---------------- | :----------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ProfileData`     | `account-profile`「個人資料只回本人可見且遮蔽過的欄位」規範恰好八欄。          | 八欄只加 `avatarUrl`，GET/PATCH/PUT 三者回應皆照九欄表，逐一檢查無其他鍵。                                                                                                                    |
| 密碼、Google 登入 | `account-login` 的成功預期限定 `id/name/email/role`，Google 成功共用同一投影。 | 只加 `user.avatarUrl`，現有身分判定與資料隔離不變。                                                                                                                                           |
| 當前身分、首頁    | `auth-guard`、`dashboard` 的成功預期限定同四欄。                               | 身分查詢仍只有原有的一筆 GET（既有 401 延續例外照舊）。有自訂頭像且桌面使用者區可見時，允許外殼按當前版本額外讀取本人圖片；無圖或該區隱藏時不發此圖片請求。首頁不另讀 profile、任務或資料集。 |
| 續期              | `login-session` 的延續成功預期限定同四欄。                                     | 只多第五欄，不新增 token 欄位。                                                                                                                                                               |
| 註冊驗證          | `self-registration` 的建立、驗證成功與資料隔離白名單限定同四欄。               | 驗證成功只多第五欄 null；註冊受理時的 202 資料、信件與錯誤外層均不帶頭像。                                                                                                                    |

實作時比對兩份 OpenAPI 匯出與 Orval 產物、新舊路徑及原 operationId 的快照；雙角色檢查 profile/session 白名單，兩個帳號交換版本網址與同一帳號替換後的舊網址均回相同 404。

契約測試逐一涵蓋三個操作：省略標頭沿用原有本人呼叫；相符 UUID 通過既有授權；不同 UUID 回 403 且無資料異動，無效 UUID 回 422。以服務與 multipart parser 的測試替身確認帳號不符時均未呼叫。瀏覽器測試檢查初讀、初次寫入與重送均保留表單所有者、換帳號後遲到的結果不會進入新帳號的個人資料或 session 快取。

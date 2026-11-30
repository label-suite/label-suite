# API Contract

本 change 只改一個既有端點：`POST /api/v1/sessions`（`createSession`）多一種錯誤回應 `429 ACCOUNT_LOGIN_LOCKED`（登入失敗鎖定，01-05-S45、01-05-S48、01-01-S46、01-01-S52、01-01-S53）。request、成功回應、operationId、tag、角色與 CSRF 放行都不變。

- **沒有其他端點異動**：`createSessionRefresh`、`createGoogleSession`、`getGoogleAuthorization`、`getCurrentSession`、`deleteCurrentSession` 與註冊、重設密碼的端點都不接鎖定，回應不變（Google 登入不受影響是裁定；延續失敗不計次是 01-05-S47）
- **每日清除沒有 HTTP 介面**：`purge_login_sessions`、`purge_refresh_tokens`、`purge_registration_requests`、`purge_password_reset_requests` 四支是 Celery 每日工作，由 scheduler 送進佇列，或由部署者在主機上以 `run_daily_jobs` 手動觸發；沒有端點能觸發、查詢或回報它們，任何角色都看不到它們的結果
- **沒有 BREAKING**：只在既有端點加一個錯誤狀態，成功回應與 request 形狀不變；但前端在同一個 PR 要把新碼對到鎖定文案（見 [§前端對應](#前端對應)），否則被擋住時會顯示「平台暫時沒有回應」

## 端點總覽

| Method | Path               | operationId     | 模組（tag） | 角色                   | 異動                                                    |
| :----- | :----------------- | :-------------- | :---------- | :--------------------- | :------------------------------------------------------ |
| `POST` | `/api/v1/sessions` | `createSession` | `account`   | 不檢查（未登入的訪客） | 修改：多回 `429 ACCOUNT_LOGIN_LOCKED`；operationId 不變 |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`

| 文件              | 節               | 異動 | 摘要                                                                                                                                                         |
| :---------------- | :--------------- | :--- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx` | §account 開頭    | 修改 | 錯誤數由十個改成十一個；拿掉「登入失敗鎖定還沒有，所以沒有它的碼」那一句                                                                                     |
| `error-codes.mdx` | §account 表      | 新增 | `ACCOUNT_LOGIN_LOCKED`／`429`／`account.login_locked`，產生在 `LoginLockoutService.admit`，只有 `createSession` 回；寫出觸發條件、回應一致性與兩種語言的訊息 |
| `error-codes.mdx` | §account 表      | 修改 | `ACCOUNT_INVALID_CREDENTIALS` 那一列補一句：被擋住的期間回 `ACCOUNT_LOGIN_LOCKED`，不回它                                                                    |
| `error-codes.mdx` | 頁首 `updatedAt` | 修改 | 改成 `2026-11-30`                                                                                                                                            |
| `error-codes.mdx` | §決策紀錄        | 新增 | 一列：`account` 新增 `ACCOUNT_LOGIN_LOCKED`（規劃，待實作後校正）                                                                                            |

`endpoint-authorization.mdx` 不改：`createSession` 的角色（不檢查）、PRD 權限矩陣的格（無對應）、遮蔽欄位與 CSRF 放行都沒有變。

## createSession

- **Method / Path**：`POST /api/v1/sessions`
- **模組（tag）**：`account`
- **operationId**：`createSession`（既有，由 `generate_unique_id_function` 算出，不變）
- **角色**：不檢查登入，也不掛授權依賴；未登入的訪客送出登入。PRD 權限矩陣管的是登入之後的功能，這個端點對不到任何一格，鎖定沒有新增角色或權限鍵，沒有超出 §權限矩陣
- **CSRF**：仍在 `CSRF_EXEMPT_OPERATIONS` 放行清單，不變
- **成功狀態**：`201`，包 envelope、設三個 session cookie，不變

### Request

不變。body 是 `LoginRequest`，未宣告的欄位回 `422`（`additionalProperties: false`）。

| 位置 | 欄位       | 型別     | 必填 | 驗證                                                                                          |
| :--- | :--------- | :------- | :--- | :-------------------------------------------------------------------------------------------- |
| body | `email`    | `string` | 是   | 去掉前後空白後 1–320 字；不檢查形狀。鎖定的計數鍵用它的正規化值（NFKC 加 casefold），不截長度 |
| body | `password` | `string` | 是   | 1–1024 字，原樣使用、不去空白、不檢查組成規則                                                 |

範例：

```json
{ "email": "ann@example.com", "password": "correct horse battery staple" }
```

`422` 的 body 驗證在進 service 之前就失敗，**不計入**失敗次數，也不受鎖定影響（被鎖住的人送出缺欄位的 body 仍得到 `422`）。

### Response

`201` 不變：envelope 的 `data` 是 `SessionData`。

| 欄位         | 型別     | nullable | 說明                              |
| :----------- | :------- | :------- | :-------------------------------- |
| `user.id`    | `string` | 否       | 帳號 UUID 的字串                  |
| `user.name`  | `string` | 否       | 顯示名稱                          |
| `user.email` | `string` | 否       | 儲存的正規化 Email                |
| `user.role`  | `string` | 否       | `user` 或 `super_admin`，只供顯示 |

被鎖定時的 `429` 是錯誤外層（`ErrorResponse`），不是 envelope 例外：

```json
{
  "success": false,
  "code": "ACCOUNT_LOGIN_LOCKED",
  "message": "登入嘗試次數過多，請 30 分鐘後再試",
  "data": null,
  "errors": null,
  "timestamp": "2026-11-30T08:15:00.123Z",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

| 項目          | 值                                                                                                                                                                                   |
| :------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP 狀態     | `429 Too Many Requests`                                                                                                                                                              |
| `code`        | `ACCOUNT_LOGIN_LOCKED`                                                                                                                                                               |
| 訊息鍵        | `account.login_locked`，不帶參數。zh-TW「登入嘗試次數過多，請 30 分鐘後再試」，en `Too many sign-in attempts. Try again in 30 minutes.`；依 `Accept-Language` 選語系，與其他錯誤相同 |
| `Retry-After` | **不送**（理由見下）                                                                                                                                                                 |
| cookie        | 不設、不清：這一台原本有的 session cookie 照舊，不發新的                                                                                                                             |
| 其他 header   | 與其他錯誤外層相同，不另加                                                                                                                                                           |

**不送 `Retry-After` 的理由。** `Retry-After` 對 `429` 是選用的。剩餘秒數取決於這個計數鍵（正規化 Email 加來源位址）第 10 次嘗試的時刻，每個鍵都不同；送出精確值等於告訴呼叫端「這組 Email 加位址的第 10 次失敗發生在幾點幾分」，在共用出口位址（NAT、公司網路）的情況下會洩漏別人的登入活動時間，也讓回應多一個隨鍵變動、得另外證明與帳號無關的欄位。畫面上的文案已固定寫「30 分鐘」，規格也不顯示剩餘時間或解鎖時間（01-01 §規格 第 15 條、ui-design 的鎖定狀態），沒有消費者需要這個值。送固定的 `1800` 又會在鎖定快結束時誤導自動重試的工具，所以整個不送。

**回應一致性（不透露帳號存不存在）。** 鎖定判斷在查帳號、驗密碼之前，計數鍵只由正規化 Email 與來源位址組成；所以下列情況在同樣的嘗試次數之後，得到的 HTTP 狀態、header 與 body（`timestamp`、`traceId` 每次請求本來就不同，除此之外逐字相同）完全一樣：

- Email 有帳號，送的是正確密碼或錯的密碼
- Email 沒有帳號
- 帳號沒有本地密碼（只用 Google 登入）
- 帳號已停用或已匿名化
- Email 正規化後超過 254 字

被擋住的請求不查資料庫、不驗密碼，回應時間也與上列情況無關。

**計數規則摘要**（行為定義在 system-design §為什麼這樣設計，這裡只列契約看得到的部分）：

- 同一個正規化 Email 加同一個來源位址，第 1 到第 10 次嘗試照常驗證（回 `201` 或 `401 ACCOUNT_INVALID_CREDENTIALS`）；第 10 次起開始 30 分鐘，第 11 次起回 `429`，**正確密碼也一樣**
- 被擋住的那一次不計入、不延長 30 分鐘；30 分鐘過後從 0 重算
- 成功登入一次就歸零；未滿 10 次的計數 30 天沒有再嘗試就歸零
- 計數服務（Redis）連不上時放行、不計數，照常回 `201` 或 `401`，**不**回 `429` 也不回 `5xx`
- 換一個來源位址或改用 Google 登入不受這個鍵影響

### 欄位遮蔽

| 欄位           | 誰看不到 | 遮蔽後的值                                                                                                                                                                                    |
| :------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 無依角色的遮蔽 | —        | `201` 的回應只明列 `user.id`、`user.name`、`user.email`、`user.role`，都是登入者自己的資料，不變。`429` 的 `data` 為 `null`，不帶失敗次數、剩餘時間、解鎖時刻、來源位址、計數鍵或任何帳號資訊 |

**測試集答案隔離**：無。這個端點不讀任務、資料集或答案表；`429` 只有錯誤外層，沒有標準答案或測試集辨識資訊。

### 錯誤

| HTTP  | `code`                        | 觸發條件                                                                                                                                  | 本次 |
| :---- | :---------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| `401` | `ACCOUNT_INVALID_CREDENTIALS` | 未被擋住，且帳號不存在、密碼不符、停用、已匿名化、沒有本地密碼或 Email 正規化後超過 254 字，全部同一個碼                                  | 不變 |
| `404` | `NOT_FOUND`                   | 只有路由層（例如路徑打錯）；端點本身不回                                                                                                  | 不變 |
| `405` | `METHOD_NOT_ALLOWED`          | 用 `POST` 以外的 method                                                                                                                   | 不變 |
| `406` | `NOT_ACCEPTABLE`              | `Accept` 不接受 JSON；在路由之前就回，不計入                                                                                              | 不變 |
| `422` | `VALIDATION_FAILED`           | body 缺欄位、超過長度、有未宣告的欄位或不是 JSON；不計入                                                                                  | 不變 |
| `429` | `ACCOUNT_LOGIN_LOCKED`        | 同一個正規化 Email 加同一個來源位址已累計 10 次嘗試，且距第 10 次未滿 30 分鐘；不論密碼對不對、Email 有沒有帳號、有沒有本地密碼、是否停用 | 新增 |
| `500` | `INTERNAL_ERROR`              | 未預期的錯誤（例如 commit 失敗）；這一次已計入，不補償                                                                                    | 不變 |

沒有 `400`、`403`、`409`：端點不檢查登入與權限，CSRF 放行；鎖定不是「狀態不允許」的 `409`，而是嘗試次數的限制，用 `429`。錯誤訊息都不含帳號、位址、鍵或堆疊。

OpenAPI 宣告：`app/modules/account/router.py` 的 `create_session` 把 `responses={401: _ERROR}` 改成 `responses={401: _ERROR, 429: _ERROR}`；`backend/openapi.json` 的 `createSession` 多一個 `429`（`ErrorResponse`），重新匯出 `openapi.json`、文件站副本與 Orval 產物，三者與本契約同一個 commit（api-agent-rules A5）。

### 前端對應

- `frontend/src/features/auth/notice.ts` 的 `noticeForSignInError`：`code === "ACCOUNT_LOGIN_LOCKED"` 對到新的 notice `locked`，顯示 `login.error.locked`（ui-design §文案）；依 `code` 判斷，不依 HTTP 狀態或訊息字串（A7）
- 前端不顯示後端的 `message`，文案由前端 i18n 負責；不顯示剩餘時間
- 不自動重試 `429`：被擋住時重試只會得到同一句；TanStack Query 的 mutation 預設不重試，不必另設

## 決策

| #   | 項目                                       | 結論                                                                                                                                               |
| :-- | :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| T2  | 鎖定回應的 HTTP 狀態與是否帶 `Retry-After` | 已決：`429`、`ACCOUNT_LOGIN_LOCKED`、`account.login_locked`；不送 `Retry-After`；五種帳號情況回應一致。system-design §技術待決問題 T2 同步標為已決 |

本文沒有新的待決問題。

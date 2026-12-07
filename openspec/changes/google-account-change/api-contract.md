# API Contract

規格 01-04 §連結 Google 帳號 第 11–17 條的更換連結的 Google 帳號：兩個新端點（開始與完成更換），以及既有兩個 Google 端點的行為異動（第一次連結與登入時自動連結都寫稽核紀錄，回應形狀不變）。全部屬於 `account` 模組（ADR-003 D14），路徑前綴 `/api/v1`。設計、交易順序與權限檢查點見 `system-design.md`；本份是前後端的交接依據。引用的 D1～D10 是 `system-design.md` §技術決定 的 sd 提案，本份照它們寫。

## 端點總覽

| Method | Path                                        | operationId                           | 模組（tag） | 角色                                           | 異動                                                               |
| :----- | :------------------------------------------ | :------------------------------------ | :---------- | :--------------------------------------------- | :----------------------------------------------------------------- |
| `POST` | `/api/v1/google-link-change-authorizations` | `createGoogleLinkChangeAuthorization` | `account`   | 平台成員、系統管理員（`account.profile.edit`） | 新增                                                               |
| `POST` | `/api/v1/google-link-changes`               | `createGoogleLinkChange`              | `account`   | 平台成員、系統管理員（`account.profile.edit`） | 新增                                                               |
| `POST` | `/api/v1/google-links`                      | `createGoogleLink`                    | `account`   | 平台成員、系統管理員（`account.profile.edit`） | 修改（行為：成功時寫稽核紀錄；request、response 與錯誤都不變）     |
| `POST` | `/api/v1/google-sessions`                   | `createGoogleSession`                 | `account`   | 不檢查（登入前）                               | 修改（行為：自動連結時寫稽核紀錄；request、response 與錯誤都不變） |

- **operationId**：兩個新名稱由 `app/core/openapi.py` 的 `generate_operation_id` 從 `POST` 與路徑最後一段算出（`create` 加 `singularize("google-link-change-authorizations")`、`singularize("google-link-changes")`），不手寫；與既有的三十三個不重複。既有兩個沿用原名
- **路徑**：更換是命令資源（A1）：開始更換建立一個「更換授權」（Google 的授權網址與流程 cookie），完成更換建立一次「更換」；與既有的 `google-link-authorizations`、`google-links` 同一種命名。不用 `PUT /google-links`：更換要經過 Google 驗證，兩步之間的狀態在 cookie，沒有可以整筆取代的資源（D1）
- **envelope 例外**：`createGoogleLinkChange` 成功回 `204` 沒有 body：所有裝置的登入狀態都已失效，這一台的登入 cookie 在同一個回應被清掉，沒有任何資料可回（同既有 `createGoogleLink`）。錯誤照常回錯誤外層
- **BREAKING**：無。既有端點的路徑、operationId、request、response 與錯誤碼都不變；`getCurrentProfile` 的 `ProfileData` 不加欄位，前端用既有的 `hasPassword`、`googleLinked`、`googleEmail` 決定要不要顯示「更換 Google 帳號」或沒有本地密碼時的提示。既有兩個 Google 連結的 handler 從 `router/profile.py` 搬到 `router/google_link.py`，不影響契約（D7）

### 共用約定

- **認證與 CSRF**：身分只來自 httpOnly cookie；兩個新端點都不在 CSRF 放行清單，帶 access cookie 的 `POST` 要帶 `X-CSRF-Token`。用 `POST` 開始更換，是為了讓 CSRF 照預設檢查，跨站頁面不能替使用者開一個更換流程
- **授權**：依序 `401 AUTH_REQUIRED` → `403 PERMISSION_DENIED`（矩陣把 `account.profile.edit` 關掉時）→ 端點本身的附加條件。帳號一律取自 `grant.principal`，路徑與 body 都沒有帳號識別碼，不能替別人更換
- **流程 cookie**：`__Host-ls_oidc`（HttpOnly、Secure、`Path=/`、`Max-Age=600`），登入、連結與更換共用同一個名稱；cookie 帶用途（`change`）與綁定的帳號、登入狀態，開始一個新的流程會蓋掉同一台尚未完成的流程
- **`state` 的形狀**：開始更換時 `state` 是 **`change.` 加上 43 字元的隨機值**（`new_opaque_token()`，字元集 `A-Z a-z 0-9 - _`，不含 `.`），共 50 字元，在 `GoogleLinkChangeRequest.state` 的 512 字元上限內；連結維持 `link.`，登入不帶前綴。前綴不是祕密：完成時後端拿**整個** `state` 與簽章過的流程 cookie 比對，cookie 另帶用途與綁定，竄改前綴會不符而失敗
- **語言**：依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)：成功外層的 `message` 固定 `Success`、`Content-Language: en`；`204` 沒有 body。錯誤外層的 `message` 依 `Accept-Language` 選 `en` 或 `zh-TW`，`Content-Language` 標實際選用的語言；標頭缺少或空白時預設 `en`。前端直接顯示錯誤 `message`、以 `code` 判斷，不改寫文字
- **新錯誤碼的訊息**：兩個新碼寫進 `backend/app/i18n/{zh-TW,en}/messages.json`，每個碼一個訊息鍵；字面取自規格 01-04 第 15、16 條，不造新句。`error-codes.mdx` §account 的訊息欄與下表同字

  | `code`                             | HTTP  | 訊息鍵                             | zh-TW                                        | en                                                                                |
  | :--------------------------------- | :---- | :--------------------------------- | :------------------------------------------- | :-------------------------------------------------------------------------------- |
  | `ACCOUNT_GOOGLE_CHANGE_FAILED`     | `400` | `account.google_change_failed`     | 沒有更換 Google 帳號，請再試一次             | Your Google account was not changed. Please try again.                            |
  | `ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED` | `409` | `account.google_account_unchanged` | 沒有更換 Google 帳號，你選的是目前連結的帳號 | Your Google account was not changed. You chose the account that's already linked. |

- **未知欄位**：body 一律 `extra="forbid"`，未宣告的欄位回 `422`；兩個新端點沒有 query 參數
- **測試集答案隔離**：四個端點只碰帳號、登入狀態、待驗證的 Email 變更與稽核紀錄，不讀任務、資料集、標記或答案；標記員也是平台成員，能到達兩個新端點，但回應只有授權網址或沒有 body。兩種新稽核動作的欄位只有 Google Email，名稱不含答案或測試集的字詞，任何端點都不回這兩種紀錄。各端點的「測試集答案隔離」因此都是「無」
- **稽核紀錄**（不經任何端點讀出）：

  | 動作                  | 什麼時候寫                                                  | 操作者                             | 對象            | `details`                                                                                                                       |
  | :-------------------- | :---------------------------------------------------------- | :--------------------------------- | :-------------- | :------------------------------------------------------------------------------------------------------------------------------ |
  | `user.google_linked`  | `createGoogleLink` 成功；`createGoogleSession` 自動連結成功 | 這個帳號自己，角色是當下的系統角色 | `user`、帳號 ID | `previous_google_email` 為 `null`；`new_google_email` 是 Google 這次回報的 Email                                                |
  | `user.google_changed` | `createGoogleLinkChange` 成功                               | 同上                               | 同上            | `previous_google_email` 是更換前記下的 Google Email，沒有記下時為 `null`；`new_google_email` 是新的 Google 帳號這次回報的 Email |

  兩個欄位是 `payload_summary.details` 的鍵（資料庫內部的形狀，不是 API 欄位）；兩欄都標個資，值存在 `pii_values`、13 個月後或帳號刪除時清除。`new_google_email` 一定有值：Google 回報的 Email 正規化後超過 254 字、平台不記進 `googleEmail` 時，改存摺疊後的原值、截到 1024 字（D4）。沒有成功、選到目前連結的那一個，都不寫。使用者管理的 `listAccountChanges` 不列這兩種動作

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節        | 異動           | 摘要                                                                                                                                                                                                                                                                                                                                                                                                                           |
| :--------------------------- | :-------- | :------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | §account  | 新增兩列       | `ACCOUNT_GOOGLE_CHANGE_FAILED`（`400`）、`ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED`（`409`），產生位置與兩語訊息                                                                                                                                                                                                                                                                                                                       |
| `error-codes.mdx`            | §account  | 修改           | `ACCOUNT_GOOGLE_UNAVAILABLE`、`ACCOUNT_CURRENT_PASSWORD_INVALID`、`ACCOUNT_REAUTH_LIMITED` 加 `createGoogleLinkChangeAuthorization`（現有密碼的合計改成四處）；`ACCOUNT_UPDATE_CONFLICT` 加 `createGoogleLinkChange` 與 `GoogleAccountChangeService.complete` 的鎖列；`ACCOUNT_GOOGLE_FLOW_INVALID`、`ACCOUNT_GOOGLE_LINK_FAILED` 的流程用途加上更換；`ACCOUNT_GOOGLE_REJECTED` 註明換掉之後用原本的 Google 帳號登入原本的帳號 |
| `error-codes.mdx`            | §通用碼   | 修改           | `VALIDATION_FAILED`、`AUTH_REQUIRED`、`CSRF_FAILED`、`PERMISSION_DENIED` 的端點欄加兩個新端點；`PERMISSION_DENIED` 個人設定十一個 → 十三個                                                                                                                                                                                                                                                                                     |
| `error-codes.mdx`            | §決策紀錄 | 新增一列       | 2026-12-07 更換連結的 Google 帳號（規劃，待實作後校正）                                                                                                                                                                                                                                                                                                                                                                        |
| `endpoint-authorization.mdx` | §端點     | 新增兩列、修改 | 兩個新端點：`account.profile.edit`、PRD「01 帳號」`E (o)`、附加條件與遮蔽；開頭段落的端點數三十三 → 三十五、個人設定的寫入端點八 → 十；`createGoogleLinkAuthorization`、`createGoogleLink` 的出處改成 `router/google_link.py`                                                                                                                                                                                                  |
| `endpoint-authorization.mdx` | §決策紀錄 | 新增一列       | 2026-12-07 新增兩個端點，沒有超出 PRD 權限矩陣                                                                                                                                                                                                                                                                                                                                                                                 |

## createGoogleLinkChangeAuthorization

- **Method / Path**：`POST /api/v1/google-link-change-authorizations`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；`require_permission(account.profile.edit)`，PRD「01 帳號」`E (o)`；只為自己的帳號開始更換。附加條件：帳號已連結 Google 而且有本地密碼、現有密碼正確、這一段登入狀態的現有密碼嘗試次數未滿
- **CSRF**：要
- **Cookie**：成功時設 `__Host-ls_oidc`（用途 `change`）；錯誤時不設
- **測試集答案隔離**：無
- **服務的 Scenario**：`01-04-S136`、`S140`、`S142`、`S143`、`S167`（開始更換與它的拒絕）

### Request

| 位置   | 欄位              | 型別   | 必填                    | 驗證                                                                                                                                                                                               |
| :----- | :---------------- | :----- | :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| body   | `currentPassword` | string | 是                      | **1–1024 字元**，照原樣比對、不去空白（與 `PasswordUpdateRequest.currentPassword` 同一個型別 `CurrentPassword`）；缺、`null`、空字串或超過 1024 字元回 `422`。更換只開給有本地密碼的帳號，所以必填 |
| header | `X-CSRF-Token`    | string | 帶 access cookie 時必填 | 驗不過 `403 CSRF_FAILED`                                                                                                                                                                           |

body 是 `GoogleLinkChangeAuthorizationRequest`：

```json
{ "currentPassword": "OldPass123" }
```

**判斷順序**：部署沒有設定 Google → `409 ACCOUNT_GOOGLE_UNAVAILABLE`；帳號沒有連結 Google，或沒有本地密碼 → `400 ACCOUNT_GOOGLE_CHANGE_FAILED`（不計嘗試次數，S140）；嘗試次數已滿 → `429 ACCOUNT_REAUTH_LIMITED`（連正確的密碼也擋，S143）；不相符 → `400 ACCOUNT_CURRENT_PASSWORD_INVALID`（計入次數，S142）；都通過才建立流程、設 cookie、回授權網址。嘗試次數與改密碼、連結 Google、換 Email 合計（同一個以登入狀態為範圍的計數）。

### Response

`200`，`data` 沿用既有的 `GoogleAuthorizationData`：

| 欄位               | 型別   | nullable | 說明                                                                                                                                               |
| :----------------- | :----- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| `authorizationUrl` | string | 否       | Google 的授權網址，含 `state`（`change.` 開頭）、`nonce`、S256 的 PKCE challenge 與 `redirect_uri`（同一個 `GOOGLE_REDIRECT_URI`）；前端整頁導向它 |

回 `200` 而不是 `201`：它不建立任何可以 `GET` 回來的資源，沒有 `Location` 可給（同既有 `createGoogleLinkAuthorization`）；流程狀態只在 httpOnly cookie。

範例：

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "authorizationUrl": "https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=...&redirect_uri=...&scope=openid+email&state=change.Q2xVZk1...&nonce=...&code_challenge=...&code_challenge_method=S256"
  },
  "timestamp": "2026-12-07T06:05:30.123Z",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

回應標頭 `Content-Language: en`、`Set-Cookie: __Host-ls_oidc=...; HttpOnly; Secure; Path=/; Max-Age=600; SameSite=Lax`。

### 回程頁的分流（前端契約）

Google 一律帶回同一個回程頁。回程頁依 query 的 `state` 前綴分流，`link.` 與其他前綴的行為不變，新增 `change.` 一列：

| `state`           | query                    | 前端做什麼                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| :---------------- | :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 以 `change.` 開頭 | 有 `code`                | `createGoogleLinkChange({ code, state })`：`204` → 清掉快取、`replace` 到登入頁、不顯示任何說明（S147）；`400`、`422` → `replace` 到個人設定並帶一次性的 router state `googleChangeFailed: true`（Google 區塊最上方錯誤橫幅「沒有更換 Google 帳號，請再試一次」，S157、S158）；`409 ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED` → 帶一次性的 router state `googleChangeSame: true`（提示橫幅「沒有更換 Google 帳號，你選的是目前連結的帳號」，S154）；其他 `409`、`5xx`、網路錯誤 → 帶既有的一次性 `googleLinkUnavailable`（附 trace id）；`401` → 照 A6 延續，失敗就到登入頁 |
| 以 `change.` 開頭 | 有 `error` 或沒有 `code` | **不呼叫後端**，直接 `replace` 到個人設定並帶 `googleChangeFailed: true`（S156、S159、S160）；流程 cookie 留著，10 分鐘後自然過期                                                                                                                                                                                                                                                                                                                                                                                                                                   |

router state 的鍵名沿用 `ui-design.md` 的暫定名稱；兩句說明的畫面行為（何時收起、離開再回來不再顯示）屬 `ui-design.md`。

### 欄位遮蔽

| 欄位                                             | 誰看不到 | 遮蔽後的值                               |
| :----------------------------------------------- | :------- | :--------------------------------------- |
| PKCE verifier、nonce、綁定的帳號與登入狀態識別碼 | 所有角色 | 不在回應裡，只在簽章過的 httpOnly cookie |
| `currentPassword`                                | 所有角色 | 不寫進任何 log、cookie 或錯誤訊息        |

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                                                                                        |
| :--- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `ACCOUNT_GOOGLE_CHANGE_FAILED`：帳號沒有連結 Google，或沒有本地密碼（繞過畫面，S140）；不驗密碼、不計數、不建立流程、不設 cookie，連結不變。`ACCOUNT_CURRENT_PASSWORD_INVALID`：`currentPassword` 不相符；計入這一段登入狀態的嘗試次數，不建立流程、不設 cookie |
| 401  | `AUTH_REQUIRED`：沒有可通行的登入狀態，或帳號在授權之後消失；不動 cookie                                                                                                                                                                                        |
| 403  | `PERMISSION_DENIED`：矩陣把呼叫者系統角色的 `account.profile.edit` 關掉；`CSRF_FAILED`：帶 access cookie 而 CSRF 驗不過                                                                                                                                         |
| 409  | `ACCOUNT_GOOGLE_UNAVAILABLE`：部署沒有設定 Google（正常畫面不會發生，沒有設定時整個區塊不渲染）                                                                                                                                                                 |
| 422  | `VALIDATION_FAILED`：`currentPassword` 缺、`null`、空字串或超過 1024 字元；未宣告的欄位；body 不是 JSON                                                                                                                                                         |
| 429  | `ACCOUNT_REAUTH_LIMITED`：同一段登入狀態在改密碼、連結或更換 Google、換 Email 合計已輸錯 10 次、距第 10 次未滿 30 分鐘；不驗密碼、不設 cookie、不帶 `Retry-After`                                                                                               |

## createGoogleLinkChange

- **Method / Path**：`POST /api/v1/google-link-changes`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；`require_permission(account.profile.edit)`，PRD「01 帳號」`E (o)`；只更換自己的帳號。附加條件：流程 cookie 的用途是 `change`、綁定的帳號與登入狀態就是呼叫者這一段；帳號仍連結 Google 而且有本地密碼
- **CSRF**：要
- **Cookie**：成功時清三個登入 cookie 與流程 cookie；三種失敗（`400`、兩種 `409`）只清流程 cookie；`401`、`403`、`422` 不動 cookie
- **測試集答案隔離**：無
- **服務的 Scenario**：`01-04-S145`～`S158`、`S163`、`S165`、`S166`、`01-05-S57`

### Request

| 位置   | 欄位             | 型別   | 必填                    | 驗證                                                                                               |
| :----- | :--------------- | :----- | :---------------------- | :------------------------------------------------------------------------------------------------- |
| body   | `code`           | string | 是                      | 1–2048 字元，照收到的原樣轉交 Google                                                               |
| body   | `state`          | string | 是                      | 1–512 字元；必須等於流程 cookie 裡的 `state`，含 `change.` 前綴                                    |
| cookie | `__Host-ls_oidc` | string | 是                      | 開始更換時設的流程 cookie；缺、偽造、過期或用途不是 `change` 回 `400 ACCOUNT_GOOGLE_CHANGE_FAILED` |
| header | `X-CSRF-Token`   | string | 帶 access cookie 時必填 | 驗不過 `403 CSRF_FAILED`                                                                           |

body 是 `GoogleLinkChangeRequest`：

```json
{ "code": "4/0AeanS0...", "state": "change.Q2xVZk1..." }
```

### Response

`204`，沒有 body，不帶 `Location`；清三個登入 cookie 與流程 cookie。理由見 §端點總覽 的 envelope 例外。

成功時在同一筆交易：帳號改連新的 Google 帳號（記下新的 Google Email，正規化後超過 254 字時記成空值，個人設定只顯示「已連結」）、**本地密碼保留**、憑證版本加一、所有裝置的登入狀態失效（含這一台）、待驗證的 Email 變更取消、寫一筆 `user.google_changed`；這個帳號還沒用過的設定密碼連結照常可用。舊的 Google 帳號之後不再連到任何帳號：用它登入原本的帳號回 `createGoogleSession` 的 `401 ACCOUNT_GOOGLE_REJECTED`（S145）；它的 Email 剛好是另一個還沒連結 Google 的帳號 Email、且 Google 回報已驗證時，照登入的一般規則自動連結那個帳號。不看新的 Google 帳號 Email 是否與平台相同或已驗證（S163）。

回應送出之後，有設定寄信服務時排一封通知信到**平台登入用的 Email**（不寄到 Google 帳號），排進既有寄信佇列一次；沒有寄信服務時不寄（S152），排不進佇列或之後寄不出都不影響這次更換，也不另外補寄（S153）。通知信內容（中英雙語、中文在前、附純文字版本、不放連結）：

| 部分                        | 中文                                                                                                                         | 英文                                                                                                                                    |
| :-------------------------- | :--------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| 主旨（一行，`中文 / 英文`） | 你的 Label Suite 帳號已更換連結的 Google 帳號                                                                                | The Google account linked to your Label Suite account was changed                                                                       |
| 內文                        | 你的 Label Suite 帳號在 `2026-12-07 14:05（UTC+8）` 更換了連結的 Google 帳號，現在連結的是 `{遮住一部分的新 Google Email}`。 | The Google account linked to your Label Suite account was changed at `2026-12-07 14:05 (UTC+8)`. It is now `{masked new Google email}`. |
| 提醒                        | 如果不是你本人操作，請立即重設密碼並聯絡系統管理員。                                                                         | If this wasn't you, reset your password right away and contact your system administrator.                                               |

時間是更換的時刻換算成 UTC+8、寫到分鐘（秒數捨去）；新的 Google Email 以與 `ProfileData.maskedEmail` 相同的規則遮住（本地部分超過三個字保留前三個，否則保留第一個，接固定的 `***`，網域完整），例 `new***@gmail.com`。

### 欄位遮蔽

| 欄位                                     | 誰看不到   | 遮蔽後的值                                                   |
| :--------------------------------------- | :--------- | :----------------------------------------------------------- |
| 新的 Google 帳號屬於哪個平台帳號         | 所有角色   | 已連到別的帳號與取消、驗證不通過同一個碼與訊息，不回帳號資料 |
| Google 的 `sub`、Email、`email_verified` | 所有角色   | 不在回應裡（成功沒有 body，錯誤外層的 `data` 為 `null`）     |
| 稽核紀錄的前後 Google Email              | 所有角色   | 不經任何端點回出                                             |
| 通知信裡的新 Google Email                | 收信的本人 | 遮住一部分，例 `new***@gmail.com`                            |

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                                                                                                                                                                                                                                                         |
| :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `ACCOUNT_GOOGLE_CHANGE_FAILED`：流程 cookie 不在、偽造、過期或用途不是更換；`state` 不符；綁定的帳號或登入狀態不是呼叫者這一段；部署在途中拿掉 Google 設定；換 token 或驗 `id_token` 失敗（S157）；帳號重讀時已不能登入、沒有連結或沒有本地密碼；新的 Google 帳號已連到別的帳號，含同時有別的帳號連上而撞到唯一限制（S158）。不分原因同一個碼與訊息；兩個帳號與所有登入狀態都不變，不寫稽核紀錄、不寄信（S166），只清流程 cookie |
| 401  | `AUTH_REQUIRED`：沒有可通行的登入狀態（例：另一台裝置剛更換成功，這一段已被撤銷）；不動 cookie                                                                                                                                                                                                                                                                                                                                   |
| 403  | `PERMISSION_DENIED`：矩陣把呼叫者系統角色的 `account.profile.edit` 關掉；`CSRF_FAILED`：帶 access cookie 而 CSRF 驗不過                                                                                                                                                                                                                                                                                                          |
| 409  | `ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED`：Google 驗證通過的就是目前連結的那一個（S154、S155）；什麼都不寫（連結、本地密碼、登入狀態與待驗證的 Email 變更都不變），不寫稽核紀錄、不寄信，只清流程 cookie。`ACCOUNT_UPDATE_CONFLICT`：重讀帳號之後、鎖列之前，帳號的憑證版本、本地密碼或 Google 連結被另一個請求改掉，或帳號被停用、刪除；什麼都不寫，只清流程 cookie                                                                    |
| 422  | `VALIDATION_FAILED`：`code` 或 `state` 缺、空或超長；未宣告的欄位；body 不是 JSON                                                                                                                                                                                                                                                                                                                                                |
| 500  | `INTERNAL_ERROR`：稽核紀錄寫不進去或其他伺服器故障；整筆 rollback，連結不變                                                                                                                                                                                                                                                                                                                                                      |

錯誤範例（`Accept-Language: zh-TW`）：

```json
{
  "success": false,
  "code": "ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED",
  "message": "沒有更換 Google 帳號，你選的是目前連結的帳號",
  "data": null,
  "errors": null,
  "timestamp": "2026-12-07T06:06:02.481Z",
  "traceId": "0af7651916cd43dd8448eb211c80319c"
}
```

回應標頭 `Content-Language: zh-TW`，並以 `Set-Cookie` 清掉 `__Host-ls_oidc`；`Accept-Language: en` 時 `message` 為 `Your Google account was not changed. You chose the account that's already linked.`、`Content-Language: en`。

## createGoogleLink（修改行為）

- **Method / Path**：`POST /api/v1/google-links`
- **模組（tag）**：`account`
- **角色**：不變；平台成員、系統管理員（含 Seeder 管理員），`account.profile.edit`，PRD「01 帳號」`E (o)`
- **測試集答案隔離**：無
- **服務的 Scenario**：`01-04-S164`、`01-05-S20`

### Request

不變：body `GoogleLinkRequest`（`code`、`state`，`state` 以 `link.` 開頭）。用途是 `change` 的流程 cookie 對這個端點不成立，回 `400 ACCOUNT_GOOGLE_LINK_FAILED`。

### Response

不變：`204` 沒有 body，清三個登入 cookie 與流程 cookie。唯一的異動是成功時在同一筆交易多寫一筆 `user.google_linked`（`previous_google_email` 為 `null`、`new_google_email` 是 Google 這次回報的 Email）；第一次連結照舊清掉本地密碼（S20）。

### 欄位遮蔽

不變：無；稽核紀錄的 Google Email 不經任何端點回出。

### 錯誤

不變：`400 ACCOUNT_GOOGLE_LINK_FAILED`、`401 AUTH_REQUIRED`、`403 PERMISSION_DENIED`／`CSRF_FAILED`、`409 ACCOUNT_UPDATE_CONFLICT`、`422 VALIDATION_FAILED`；任何錯誤都不寫稽核紀錄。稽核紀錄寫不進去時整筆 rollback，回 `500 INTERNAL_ERROR`。

## createGoogleSession（修改行為）

- **Method / Path**：`POST /api/v1/google-sessions`
- **模組（tag）**：`account`
- **角色**：不變；不檢查（登入前），在 CSRF 放行清單
- **測試集答案隔離**：無
- **服務的 Scenario**：`01-01-S26`、`S54`、`S55`、`01-04-S145`

### Request

不變：body `GoogleSessionRequest`（`code`、`state`）。用途是連結或更換的流程 cookie 對這個端點不成立，回 `400 ACCOUNT_GOOGLE_FLOW_INVALID`。

### Response

不變：`201`，`data` 是 `SessionData`，設三個登入 cookie。唯一的異動是自動連結成功時（Google 帳號沒有連到任何帳號、Email 已驗證、Email 相同的帳號能登入而且**還沒連結任何 Google 帳號**）在同一筆交易多寫一筆 `user.google_linked`，操作者是被連結的帳號自己（S55）；回應不提示連結發生過（S26）。已連結帳號的一般登入不寫紀錄。

### 欄位遮蔽

不變：`SessionData` 不帶 Google 的 `sub`、Google Email 或連結紀錄。

### 錯誤

不變：`401 ACCOUNT_GOOGLE_REJECTED` 涵蓋 Email 相同的帳號已連結另一個 Google 帳號（S54：那個帳號的連結、本地密碼與登入狀態都不變，不寫稽核紀錄），以及更換之後用原本的 Google 帳號登入原本的帳號（S145），訊息與「沒有對應帳號」同一句；其餘 `400 ACCOUNT_GOOGLE_FLOW_INVALID`、`409 ACCOUNT_GOOGLE_UNAVAILABLE`、`422 VALIDATION_FAILED` 不變。

# Spec Delta

## REMOVED Requirements

### Requirement: 通知偏好只限已登入的本人

**Reason**: 它的 Scenario「編輯權限被關掉時不能存通知偏好」與規格 01-04 §權限設定收窄這一頁時 第 9 條、Q62 及 `01-04-S185` 相反：「編輯個人資料與密碼」被關掉時，通知設定照常可以儲存。OpenSpec 不允許 MODIFIED 區塊丟掉主規格現有的 Scenario，而移除與新增又不能用同一個名稱，所以移除後以「通知偏好只限已登入、看得到個人設定的本人」重新加入：401 與 CSRF 的規則不變，儲存改看「檢視個人設定頁」那一格。

**Migration**: 見同一份 delta 的新增區塊「通知偏好只限已登入、看得到個人設定的本人」。

## ADDED Requirements

### Requirement: 通知偏好只限已登入、看得到個人設定的本人

通知偏好的讀寫 SHALL 只作用在呼叫者自己的帳號：沒有可通行登入狀態時回 `401 AUTH_REQUIRED`；儲存時帶著登入 cookie 卻沒有正確的 `X-CSRF-Token` 回 `403 CSRF_FAILED`；呼叫者系統角色的「檢視個人設定頁」被關掉時，讀與寫都回 `403 PERMISSION_DENIED`。「編輯個人資料與密碼」被關掉 MUST NOT 影響通知偏好的讀寫。

來源：PRD §權限矩陣「01 帳號」`R (o)`、「07 共用介面」`R/E (o)`；規格 01-04 §權限設定收窄這一頁時 第 3、5、9 條、Q62、Q64；`api-contract.md` §共用約定、§getNotificationPreferences 錯誤；本 change `api-contract.md` §updateNotificationPreferences；security-agent-rules S3；Scenario 01-04-S185、S195 的儲存部分。

#### Scenario: 未登入讀取通知偏好回 401

- **WHEN** 沒有任何 cookie 的呼叫端送出 `GET /api/v1/notification-preferences`
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`

#### Scenario: 儲存通知偏好沒帶 CSRF 標頭被拒

- **WHEN** 已登入的呼叫端帶著登入 cookie、不帶 `X-CSRF-Token`，以合法的六列送出 `PUT /api/v1/notification-preferences`
- **THEN** 系統回覆 `403`，`code` 為 `"CSRF_FAILED"`，偏好沒有改變

#### Scenario: 編輯權限關掉時照常儲存通知設定

- **WHEN** 權限設定把平台成員的 `account.profile.edit` 關掉、`account.profile.view` 開著，使用者在個人設定頁關掉「審核員完成審核」的電子郵件開關並點「儲存設定」
- **THEN** `PUT /api/v1/notification-preferences` 回覆 `200`，`data.events` 中 `review_completed` 那列 `emailEnabled` 為 `false`；畫面顯示與 Scenario「儲存通知設定」相同的儲存成功提示
- **AND** 重新開啟個人設定頁時，「審核員完成審核」的電子郵件開關仍是關閉的

#### Scenario: 檢視權限關掉時不能存通知偏好

- **WHEN** 權限設定把平台成員的 `account.profile.view` 關掉、`account.profile.edit` 開著，平台成員以合法的六列送出 `PUT /api/v1/notification-preferences`
- **THEN** 系統回覆 `403`，`code` 為 `"PERMISSION_DENIED"`，`data` 為 `null`，偏好沒有改變

#### Scenario: 讀取權限被關掉時不能讀通知偏好

- **WHEN** 角色權限設定把平台成員的 `account.profile.view` 關掉，平台成員送出 `GET /api/v1/notification-preferences`
- **THEN** 系統回覆 `403`，`code` 為 `"PERMISSION_DENIED"`，`data` 為 `null`

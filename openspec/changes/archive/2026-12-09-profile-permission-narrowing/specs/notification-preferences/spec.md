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

## MODIFIED Requirements

### Requirement: 儲存通知偏好且跨裝置一致

`PUT /api/v1/notification-preferences` SHALL 以 body 的 `events` 整份取代呼叫者自己的通知偏好並回 `200`，`data` 是存好的偏好（依事件清單順序）。之後在任何裝置、重新登入後讀到的都 MUST 是最後存的那一份。是否設定寄信服務 MUST NOT 影響電子郵件欄的顯示、切換與儲存。畫面儲存成功時顯示「設定已儲存」，不跳頁。

來源：規格 01-04 §通知設定 第 5、6、8 條與說明、§邊界情況「換一台裝置開這一頁」「這個部署沒有設定寄信服務時開通知設定」、§已確認決議 Q16、Q35；Scenario「儲存通知設定」（01-04-S51）、「換裝置看到同一份通知設定」（01-04-S52）、「沒有寄信服務時電子郵件的通知開關照常」（01-04-S90）；`api-contract.md` §updateNotificationPreferences；提示字面照 01-04-S51、S90、S185 逐字（PR #1009 的 `2957fbe5` 修正）。

#### Scenario: 儲存通知設定

- **WHEN** 使用者關掉「審核員完成審核」的電子郵件開關，點「儲存設定」
- **THEN** `PUT /api/v1/notification-preferences` 回覆 `200`，`data.events` 中 `review_completed` 那列 `emailEnabled` 為 `false`、其餘值為 `true`
- **AND** 畫面顯示「設定已儲存」，網址仍是 `/account/profile`，該開關維持關閉

#### Scenario: 換裝置看到同一份通知設定

- **WHEN** 使用者在裝置 A 存好通知設定（`formal_annotation_completed` 的 `inAppEnabled` 為 `false`），之後在裝置 B 登入並開啟 `/account/profile`
- **THEN** 裝置 B 送出 `GET /api/v1/notification-preferences` 讀到與 A 存的完全相同的六列，畫面上「正式標記全員完成」的站內通知開關是關閉的
- **AND** 使用者從 A 登出再重新登入後讀到的也是同一份

#### Scenario: 沒有寄信服務時電子郵件的通知開關照常

- **WHEN** 這個部署沒有設定寄信服務，使用者關掉「試標完成」的電子郵件開關並點「儲存設定」，之後重新開啟 `/account/profile`
- **THEN** 畫面顯示「設定已儲存」；重新開啟後電子郵件那一欄照常顯示，「試標完成」的電子郵件開關是關閉的，其他開關可以切換

#### Scenario: 一個帳號存的偏好不影響另一個帳號

- **WHEN** 帳號 A 存了全部關閉的通知偏好，從來沒存過的帳號 B 送出 `GET /api/v1/notification-preferences`
- **THEN** B 讀到的六列兩個值都為 `true`

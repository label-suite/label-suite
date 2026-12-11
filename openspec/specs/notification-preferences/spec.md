# notification-preferences Specification

## Purpose

定義已登入者在個人設定的通知設定區塊讀取與儲存自己通知偏好的可觀察行為：可設定的事件來自平台的事件清單（不寫死在畫面），每個事件分別開關站內通知與電子郵件，偏好存在帳號上、跨裝置；不含通知的產生與送達。

## Requirements

### Requirement: 通知設定的事件來自平台的事件清單

`GET /api/v1/notification-preferences` 的 `data.events` SHALL 依平台事件清單的順序，對每個可設定事件恰好回一列；目前依序是 `annotation_completed`、`review_completed`、`trial_completed`、`formal_annotation_completed`、`annotation_list_assigned`、`review_list_assigned`。畫面 SHALL 依回應的列數與順序畫表格，每列顯示事件名稱、觸發說明與站內通知、電子郵件兩個開關。

來源：規格 01-04 §通知設定 第 1–3 條與說明、§已確認決議 Q17；Scenario「通知設定顯示六個事件」（01-04-S50）；規格 07-04 §規格 第 4 條、事件清單第 1–6 列、§已確認決議 Q4；Hard Rule 5；`api-contract.md` §getNotificationPreferences 通知事件鍵。

#### Scenario: 通知設定顯示六個事件

- **WHEN** 介面語言為繁體中文，已登入的使用者在 `/account/profile` 捲到通知設定
- **THEN** 區塊標題為「通知設定」、副標題為「為每個事件選擇接收通知的方式」，表格欄首為「事件」「站內通知」「電子郵件」
- **AND** 表格依序有六列：「標記員完成標記作業」「審核員完成審核」「試標完成」「正式標記全員完成」「你被分配標記清單」「你被分配審核清單」，每列有各自的觸發說明與兩個開關

#### Scenario: 讀取回每個可設定事件一列

- **WHEN** 已登入的平台成員送出 `GET /api/v1/notification-preferences`
- **THEN** 系統回覆 `200`，`data` 只有 `events` 一個鍵，`events` 有 6 列，各列的 `eventKey` 依序是 `annotation_completed`、`review_completed`、`trial_completed`、`formal_annotation_completed`、`annotation_list_assigned`、`review_list_assigned`
- **AND** 每列恰好含 `eventKey`、`inAppEnabled`、`emailEnabled` 三個鍵，回應中沒有任何帳號識別碼、任務、資料集或標準答案的資料

#### Scenario: 開關的可存取名稱帶出事件與方式

- **WHEN** 使用者以輔助科技瀏覽第一列的兩個開關
- **THEN** 兩個開關的可存取名稱分別是「標記員完成標記作業 — 站內通知」與「標記員完成標記作業 — 電子郵件」

### Requirement: 從來沒存過時通知偏好全部開啟

帳號從來沒存過通知偏好時，讀取 SHALL 回每個可設定事件的 `inAppEnabled` 與 `emailEnabled` 都為 `true`，畫面的開關全部顯示開啟；讀取本身 MUST NOT 替帳號存下任何偏好。

來源：規格 01-04 §通知設定 第 4 條、§邊界情況「從來沒存過通知設定就開這一頁」、§已確認決議 Q16；Scenario「通知設定預設全開」（01-04-S49）；`api-contract.md` §getNotificationPreferences Response。

#### Scenario: 通知設定預設全開

- **WHEN** 從來沒存過通知設定的使用者第一次開啟 `/account/profile`
- **THEN** 通知設定表格的十二個開關都顯示開啟
- **AND** `GET /api/v1/notification-preferences` 的六列 `inAppEnabled` 與 `emailEnabled` 都為 `true`，讀取之後資料庫沒有這個帳號的通知偏好紀錄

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

### Requirement: 通知偏好的內容必須恰好涵蓋每個可設定事件

`PUT /api/v1/notification-preferences` 的 `events` SHALL 恰好列出每個可設定事件各一次，順序不限，每個值都是 JSON 布林；缺漏、重複、事件清單以外的鍵、非布林的值或未宣告的欄位時 SHALL 回 `422 VALIDATION_FAILED`，什麼都不存。

來源：規格 01-04 §通知設定 第 3 條；規格 07-04 §已確認決議 Q4（第 7、8 列不進這張表）；`api-contract.md` §updateNotificationPreferences Request、錯誤。

#### Scenario: 列數或鍵不對時不存

- **WHEN** 呼叫端分別以只有五列、六列但有一個鍵重複、多一列 `export_completed`、某列 `inAppEnabled` 為 `"true"` 字串送出 `PUT /api/v1/notification-preferences`
- **THEN** 四次都回覆 `422`，`code` 為 `"VALIDATION_FAILED"`；前兩次的 `errors[].field` 為 `"events"`
- **AND** 之後 `GET /api/v1/notification-preferences` 讀到的與送出前相同

#### Scenario: 順序不同的完整六列可以存

- **WHEN** 呼叫端以六個可設定事件各一次、順序與讀取相反的 `events` 送出 `PUT /api/v1/notification-preferences`
- **THEN** 系統回覆 `200`，`data.events` 依事件清單的順序回傳

### Requirement: 通知設定不提供另一頁的入口

通知設定區塊在所有狀態 MUST NOT 有前往另一個「通知設定」頁的連結或按鈕。

來源：規格 01-04 §通知設定 第 7 條與說明；Scenario「通知設定不提供另一頁的入口」（01-04-S53）；規格 07-01 §通知。

#### Scenario: 通知設定不提供另一頁的入口

- **WHEN** 已登入的使用者在通知偏好讀取成功後查看整個通知設定區塊
- **THEN** 區塊內沒有任何連結，按鈕只有「儲存設定」

### Requirement: 在通知設定區塊重試讀取並保留其他表單草稿

個人設定頁已進入可編輯狀態時，系統 SHALL 將通知偏好讀取失敗後的重試限制在通知設定區塊，並保留其他表單的操作狀態與未送出草稿。

來源：規格 01-04 §通知設定、Scenario「資料載入中顯示骨架」（01-04-S03）與「通知設定顯示六個事件」（01-04-S50）界定首次載入及成功畫面。局部重試依 [#886 核可紀錄](https://github.com/label-suite/label-suite/issues/886#issuecomment-7332488647) 與已歸檔 `profile-settings/ui-design.md` §畫面狀態「通知設定」。草稿保留依 frontend-agent-rules F4。

#### Scenario: 通知偏好讀取失敗後重試保留其他表單草稿

- **WHEN** 已登入且可編輯自身設定的使用者開啟 `/account/profile`，首次通知偏好讀取回 `503`，其他區塊已可操作
- **THEN** 通知設定保留既有標題與說明，在區塊內顯示既有的暫時無法讀取訊息與「重試」，開關與儲存按鈕暫不顯示
- **WHEN** 使用者在個人資料輸入未儲存的聯絡方式，並點通知區塊的「重試」
- **THEN** 回應前只在通知區塊內呈現忙碌狀態與六列骨架，暫時隱藏錯誤與重試操作。其他區塊保持可操作，聯絡方式仍為已輸入的值，整頁骨架不出現
- **AND** 若重試回 `200`，同一區塊顯示回應中的六列事件、每列兩個開關與既有「儲存設定」；其他區塊保留已輸入的值
- **AND** 若重試再次回 `503`，同一區塊恢復既有錯誤訊息與可操作的「重試」；其他區塊保留已輸入的值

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

### Requirement: 儲存通知偏好時帳號剛被停用或刪除就不寫入

`PUT /api/v1/notification-preferences` 授權通過之後、寫入之前，呼叫者的帳號被停用或刪除（含帳號列已不存在）時，系統 SHALL 回 `401 AUTH_REQUIRED`，MUST NOT 寫入任何一列通知偏好；帳號之前存的偏好維持原樣。結果與請求開始時帳號就已停用相同。

來源：規格 01-05 §卡控機制「帳號已停用 → 拒絕任何操作」、§每一次操作都用最新的身分判定；規格 06-01 §刪除帳號、Q18（刪除時通知開關照留）；issue #1017 §預期調整；維護者決議 1、2、5（clarification Q1、Q2、Q5）；本 change `api-contract.md` §updateNotificationPreferences 錯誤 `401`；backend-agent-rules B16（新）。

#### Scenario: 停用與儲存通知設定同時發生時不寫入停用的帳號

- **WHEN** 平台成員以合法的六列送出 `PUT /api/v1/notification-preferences`，授權已通過，寫入之前系統管理員停用這個帳號並完成
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，`data` 為 `null`
- **AND** 這個帳號的通知偏好沒有任何一列被寫入或改動：之前從沒存過時仍沒有任何一列，之前存過時仍是那一份

#### Scenario: 刪除與儲存通知設定同時發生時不寫入

- **WHEN** 平台成員以合法的六列送出 `PUT /api/v1/notification-preferences`，授權已通過，寫入之前系統管理員刪除這個帳號並完成
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，`data` 為 `null`，這個帳號的通知偏好沒有任何一列被寫入或改動

#### Scenario: 儲存通知設定時帳號仍可用就照常寫入

- **WHEN** 平台成員以合法的六列送出 `PUT /api/v1/notification-preferences`，同時有另一筆只改這個帳號姓名的請求先完成
- **THEN** 系統回覆 `200`，`data.events` 是這次送出的六列

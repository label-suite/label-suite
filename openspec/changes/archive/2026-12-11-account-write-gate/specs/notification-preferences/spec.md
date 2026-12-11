# Spec Delta

## ADDED Requirements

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

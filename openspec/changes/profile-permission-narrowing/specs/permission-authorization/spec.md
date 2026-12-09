# Spec Delta

## ADDED Requirements

### Requirement: 回報呼叫者自己平台層的格時與授權同一套判定且不拒絕

系統回報呼叫者自己的系統角色在某個平台層權限格是否開著時（個人資料的 `canEdit`、儀表板入口的兩個布林、點換 Email 驗證連結時看的編輯格），SHALL 與授權判斷用同一套規則：格為開才回報開；格為關、那一列缺漏、矩陣版本不存在、鍵不在白名單或尚未啟用時一律回報關。回報本身 MUST NOT 讓請求被拒絕，也 MUST NOT 帶出其他格、角色或矩陣版本。讀矩陣失敗時 MUST NOT 回報為關，整個請求以伺服器錯誤失敗。

來源：規格 06-02 §授權判斷的順序 第 3、5 條、§適用格 第 6 條；規格 01-04 §權限設定收窄這一頁時 第 6、11 條；規格 02-01 §還沒有任務角色的人看到什麼 第 9 條；ADR-004 D6；security-agent-rules S3；本 change `system-design.md` §給使用者的介面說明。

#### Scenario: 用到的格缺列時回報為關而不拒絕

- **WHEN** 平台成員 × `task.create` 那一列被刪除後，沒有任務角色的平台成員送出 `GET /api/v1/dashboard-entry-access`
- **THEN** 系統回覆 `200`，`data` 恰好是 `{"canCreateTask": false, "canViewTaskList": true}`

#### Scenario: 編輯格缺列時個人資料回報不能編輯

- **WHEN** 平台成員 × `account.profile.edit` 那一列被刪除後，平台成員送出 `GET /api/v1/current-profile`，再以合法的 body 送出 `PATCH /api/v1/current-profile`
- **THEN** 讀取回覆 `200`，`data.canEdit` 為 `false`；儲存回覆 `403`，`code` 為 `"PERMISSION_DENIED"`

#### Scenario: 矩陣版本不存在時驗證連結當成那一格關掉

- **WHEN** 帳號有一筆沒過期的待驗證 Email 變更，矩陣版本的那一列被刪除後，有人點開那封驗證信的連結
- **THEN** `POST /api/v1/email-change-verifications` 回覆 `400 ACCOUNT_LINK_UNUSABLE`，帳號的 Email 沒有換掉，那筆待驗證的變更仍在

#### Scenario: 讀不到矩陣時請求失敗而不是回報為關

- **WHEN** 平台成員送出 `GET /api/v1/current-profile`，檢視格通過之後，讀編輯格的那一次矩陣讀取因資料庫錯誤失敗
- **THEN** 回應是 `5xx` 的錯誤外層，`data` 為 `null`；沒有回覆帶 `canEdit: false` 的 `200`

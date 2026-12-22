# Spec Delta

## MODIFIED Requirements

### Requirement: 讀取任務詳情只回任務的識別、狀態、回合與呼叫者自己的權限

`GET /api/v1/tasks/{taskId}` 成功時 SHALL 回 `200`，帶 `Cache-Control: private, no-store`，`data` 恰有 `id`、`name`、`status`、`annotationStage`、`currentRoundNo`、`totalItemCount`、`viewer`；`currentRoundNo` 是目前這一輪的最新回合編號，沒有時是 `null`；`totalItemCount` 是綁定的資料集版本的總筆數，沒有資料集時是 `null`；`viewer` 恰有呼叫者在這個任務的生效角色 `roles`（依專案負責人、審核員、標記員的順序、不重複）與 `canEditSettings`、`canManageMembers`、`canManageLifecycle` 三個布林；前兩個依那一格對生效角色取聯集、在 PRD 上限內，最後一個是生效角色是否含專案負責人。

來源：規格 03-03 §誰進得來 第 5、6 條、§資料欄位、§基本資料 第 2 條；規格 06-02 Scenario 06-02-S44；規格 06-02 §五個已登錄、待啟用的鍵 第 4 條；#1146 裁定。

#### Scenario: 專案負責人看得到六個分頁

- **WHEN** 專案負責人以 `GET /api/v1/tasks/{T}` 讀取草稿任務 T「客服對話意圖標記」，它綁定 1,198 筆的資料集，矩陣是初始值
- **THEN** 回 `200`，`data` 是 `{"id": T, "name": "客服對話意圖標記", "status": "draft", "annotationStage": null, "currentRoundNo": null, "totalItemCount": 1198, "viewer": {"roles": ["project_leader"], "canEditSettings": true, "canManageMembers": true, "canManageLifecycle": true}}`，沒有其他欄位
- **AND** 回應標頭有 `Cache-Control: private, no-store`

#### Scenario: 審核員看不到成員管理

- **WHEN** 在任務 T 只有審核員角色的人讀取 T，T 的狀態是 `waiting_iaa_confirmation`、最新回合是 R2
- **THEN** 回 `200`，`data.annotationStage` 是 `"dry_run"`，`data.currentRoundNo` 是 2，`data.viewer` 是 `{"roles": ["reviewer"], "canEditSettings": false, "canManageMembers": false, "canManageLifecycle": false}`，欄位集合與專案負責人拿到的相同

#### Scenario: 同一人有多個角色取聯集

- **WHEN** 某人在任務 T 同時是專案負責人與審核員，讀取 T
- **THEN** `data.viewer.roles` 是 `["project_leader", "reviewer"]`，`canEditSettings`、`canManageMembers` 與 `canManageLifecycle` 都是 `true`

#### Scenario: 任務頁面取聯集

- **WHEN** 某人在任務 T 同時是專案負責人與審核員，系統管理員把專案負責人的「檢視任務詳情」那一格關掉，他讀取 T
- **THEN** 回 `200`，因為審核員那一格仍開著；`viewer.roles` 仍含兩個角色

#### Scenario: 推進的布林看是不是專案負責人

- **WHEN** 專案負責人分別讀取草稿、試標中與正式標記中的任務；同一批任務再由只有審核員角色的人讀取
- **THEN** 專案負責人三次的 `viewer.canManageLifecycle` 都是 `true`，審核員三次都是 `false`；「推進任務生命週期」那一格沒有啟用不影響結果

#### Scenario: 專案負責人那幾格被關掉時布林回否

- **WHEN** 系統管理員把專案負責人的「編輯任務設定」與「管理任務成員與任務角色」兩格關掉，專案負責人讀取任務 T
- **THEN** 回 `200`，`viewer.roles` 是 `["project_leader"]`，`canEditSettings` 與 `canManageMembers` 都是 `false`

#### Scenario: 讀取任務詳情的回應碰不到答案

- **WHEN** 某人在任務 T 同時是標記員與審核員，T 的審核員說明、設定裡的標籤名稱與上傳的說明附件檔名都含 `GOLD-CANARY-6610`，他讀取 T
- **THEN** 回 `200`，回應本文找不到 `GOLD-CANARY-6610`，`data` 沒有建立者、成員名單、設定、指引、抽樣、資料隔離、樣本、測試集或受保護欄位的筆數、計算狀態或任何標記內容的欄位

#### Scenario: 沒有資料集時總筆數是空值

- **WHEN** 專案負責人讀取由舊表單建立、當時宣告 100 筆的任務
- **THEN** `data.totalItemCount` 是 `null`

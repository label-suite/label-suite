# Spec Delta

<!--
只改步驟名稱、行為沒有變的 Requirement（審查可以略過）：
- 任務詳情是一種以完整檢視狀態去重的工作頁籤
-->

## MODIFIED Requirements

### Requirement: 讀取任務詳情只回任務的識別、狀態、回合與呼叫者自己的權限

`GET /api/v1/tasks/{taskId}` 成功時 SHALL 回 `200`，帶 `Cache-Control: private, no-store`，`data` 恰有 `id`、`name`、`status`、`annotationStage`、`currentRoundNo`、`totalItemCount`、`viewer`；`currentRoundNo` 是目前這一輪的最新回合編號，沒有時是 `null`；`totalItemCount` 是綁定的資料集版本的總筆數，沒有資料集時是 `null`；`viewer` 恰有呼叫者在這個任務的生效角色 `roles`（依專案負責人、審核員、標記員的順序、不重複）與 `canEditSettings`、`canManageMembers`、`canManageLifecycle`、`canViewDataset`、`canReplaceDataset` 五個布林；`canManageLifecycle` 是生效角色是否含專案負責人，`canViewDataset` 要編輯任務設定與看資料集兩格都開，`canReplaceDataset` 另外要匯入資料集那一格，其餘依那一格對生效角色取聯集、在 PRD 上限內。

來源：規格 03-03 §誰進得來 第 5、6 條、§資料欄位、§基本資料 第 2 條；規格 06-02 Scenario 06-02-S44；規格 06-02 §五個已登錄、待啟用的鍵 第 4 條；#1146 裁定；#1200 決定第 14 題；api-contract §getTask。

#### Scenario: 專案負責人看得到六個分頁

- **WHEN** 專案負責人以 `GET /api/v1/tasks/{T}` 讀取草稿任務 T「客服對話意圖標記」，它綁定 1,198 筆的資料集，矩陣是初始值
- **THEN** 回 `200`，`data` 是 `{"id": T, "name": "客服對話意圖標記", "status": "draft", "annotationStage": null, "currentRoundNo": null, "totalItemCount": 1198, "viewer": {"roles": ["project_leader"], "canEditSettings": true, "canManageMembers": true, "canManageLifecycle": true, "canViewDataset": true, "canReplaceDataset": true}}`，沒有其他欄位
- **AND** 回應標頭有 `Cache-Control: private, no-store`

#### Scenario: 審核員看不到成員管理

- **WHEN** 在任務 T 只有審核員角色的人讀取 T，T 的狀態是 `waiting_iaa_confirmation`、最新回合是 R2
- **THEN** 回 `200`，`data.annotationStage` 是 `"dry_run"`，`data.currentRoundNo` 是 2，`data.viewer` 是 `{"roles": ["reviewer"], "canEditSettings": false, "canManageMembers": false, "canManageLifecycle": false, "canViewDataset": false, "canReplaceDataset": false}`，欄位集合與專案負責人拿到的相同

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

- **WHEN** 專案負責人讀取還沒有資料集的草稿
- **THEN** `data.totalItemCount` 是 `null`

#### Scenario: 資料集的兩個布林

- **WHEN** 系統管理員分別只關掉專案負責人的「匯入資料並建立版本」、只關掉「看資料匯入與版本」、只關掉「編輯任務設定」那一格，專案負責人讀取草稿與試標中的任務；審核員也讀取
- **THEN** `canViewDataset` 依序是 `true`、`false`、`false`，`canReplaceDataset` 都是 `false`；兩種任務狀態的值相同；審核員兩個都是 `false`

### Requirement: 任務詳情是一種以完整檢視狀態去重的工作頁籤

任務詳情 SHALL 是一種工作頁籤：側欄目前位置是「任務管理」；小標籤依網址的 `ap_stage`，`r<n>` 為「試標 R`n`」、`official` 為「正式」、沒有或無效為「詳情」；名稱依序取讀到的任務名稱、頁籤上記下的名稱、任務編號；同一性為完整檢視狀態；瀏覽器標題固定「Label Suite — 任務詳情」。

來源：規格 07-01 §目前位置 第 2 條；規格 07-02 §頁籤的標題 第 4、6 條、§開啟頁籤與去重；規格 03-03 §網址 第 10 條、Q62；Scenario 07-01-S11、03-01-S50、S51、03-02-S203；clarification P2、P3、Q13。

#### Scenario: 在任務詳情頁時任務管理是目前位置

- **WHEN** 專案負責人停在任務 T 的任務詳情
- **THEN** 側欄的目前位置是「任務管理」，且只有這一項

#### Scenario: 點任務列進入任務詳情

- **WHEN** 使用者在任務列表點一列他看得了詳情的任務「客服對話意圖標記」
- **THEN** 到達那個任務的任務詳情，h1 是「客服對話意圖標記」，作用中頁籤的標題是「詳情 客服對話意圖標記」

#### Scenario: 點編輯進入任務詳情

- **WHEN** 使用者在任務列表點那一列的「編輯」
- **THEN** 到達同一個任務的任務詳情；再從任務列表點同一列時切回那個頁籤，頁籤數不變

#### Scenario: 建立成功後前往任務詳情

- **WHEN** 使用者完成新增任務的五個步驟並建立成功，回應的任務是 T
- **THEN** 到達 T 的任務詳情，h1 是他填的任務名稱，作用中頁籤是 T 的任務詳情頁籤，沒有新增任務頁籤

#### Scenario: 階段小標跟著網址的階段

- **WHEN** 使用者依序打開同一個任務的任務詳情，網址的 `ap_stage` 分別是 `official`、`r2`、沒有
- **THEN** 三個頁籤的小標籤分別是「正式」「試標 R2」「詳情」，名稱都是任務名稱，三者是不同的頁籤

#### Scenario: 切回頁籤時依網址還原分頁

- **WHEN** 專案負責人在任務 T 的任務詳情切到標記結果，再切到「儀表板」頁籤，然後切回任務詳情頁籤
- **THEN** 網址帶 `tab=annotation-results`，選中的分頁是標記結果，並重新讀取了一次任務詳情

#### Scenario: 名稱讀不到時退回任務編號

- **WHEN** 第一次打開任務 T 的任務詳情，讀取還沒回來
- **THEN** 頁籤名稱是 T 的任務編號，不是空白；讀到之後換成任務名稱

#### Scenario: 任務詳情的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，專案負責人打開任務 T 的任務詳情，再切換為英文
- **THEN** 瀏覽器標題依序是「Label Suite — 任務詳情」與「Label Suite — Task Detail」，不含任務名稱

#### Scenario: 登出後下一位從空白開始

- **WHEN** 使用者開過任務「客服對話意圖標記」的任務詳情頁籤後登出，下一位使用者在同一個瀏覽器分頁登入
- **THEN** 頁籤列空白，頁面與總覽選單找不到「客服對話意圖標記」；「重開剛關閉的」不能點

#### Scenario: 登入狀態失效後頁籤清空

- **WHEN** 使用者開著任務「客服對話意圖標記」的任務詳情頁籤，登入狀態被動失效後重新登入
- **THEN** 頁籤列空白，找不到「客服對話意圖標記」；「重開剛關閉的」不能點

# Spec Delta

<!--
只改步驟名稱、行為沒有變的 Requirement（審查可以略過）：
- 讀取成員管理一次回成員清單、審核指派與邀請可用與否
-->

## MODIFIED Requirements

### Requirement: 讀取成員管理一次回成員清單、審核指派與邀請可用與否

讀取成員管理 SHALL 回 `200`，`data` 恰有 `members`（`items`、`total`、`limit`、`offset`、`hasMore`）、`reviewAssignments`、`invitationAvailable`、`searchMinLength`（2）、`searchLimit`（20）。`members.items` 合併未移除的成員資格與還沒接受的邀請，每列的欄位見 Scenario「成員清單的欄位與排序」；專案負責人在前、其餘依加入時間與識別碼。`limit` 1 到 100、`offset` 至少 0，範圍外回 `422`。

來源：規格 03-03 §成員管理 第 12–18、28 條；Scenario 03-03-S168、S172、S324、03-02-S199；api-contract §getTaskMemberOverview；clarification Q11。

#### Scenario: 成員清單的欄位與排序

- **WHEN** 任務有專案負責人 L（建立者）、之後加入的審核員 R 與一筆以標記員身分寄出、還沒接受的邀請，L 讀取成員管理
- **THEN** 回 `200`，每一列的鍵恰為 `kind`、`id`、`name`、`deletedCode`、`email`、`taskRole`、`status`、`reviewLoad`、`joinedAt`、`lastActivityAt`、`lastActiveLeader`；`members.items` 依序是 L、R、邀請那一列；L 那一列 `kind` 是 `membership`、`taskRole` 是 `project_leader`、`status` 是 `active`、`reviewLoad` 是 `null`、`lastActiveLeader` 是 `true`
- **AND** R 那一列的 `reviewLoad` 是 `{ "assigned": 0, "pending": 0, "completed": 0 }`；邀請那一列 `kind` 是 `invitation`、`name` 是 `null`、`email` 是受邀的 Email、`status` 是 `invited`、`joinedAt` 是寄出邀請的時間
- **AND** 每一列的 `lastActivityAt` 都是 `null`，回應標頭帶 `Cache-Control: private, no-store`

#### Scenario: 建立成功後成為專案負責人

- **WHEN** 平台成員完成新增任務的五個步驟並建立成功，接著在那個任務的成員管理查看清單
- **THEN** 清單恰有一列：建立者、任務角色「專案負責人」、狀態「啟用」

#### Scenario: 已刪除的帳號只回短碼

- **WHEN** 審核員 R 的帳號已刪除，專案負責人讀取成員管理
- **THEN** R 那一列是 `"name": null`、`"email": null`、`deletedCode` 是 6 字元短碼，沒有帳號識別碼

#### Scenario: 每頁筆數超出範圍

- **WHEN** 專案負責人以 `limit=0`、`limit=101`、`offset=-1` 各讀一次成員管理
- **THEN** 三次都回 `422`，`errors` 沒有送出的值

#### Scenario: 頁次超出時照實回總數

- **WHEN** 任務有 3 位成員，專案負責人以 `limit=20&offset=40` 讀取成員管理
- **THEN** 回 `200`，`members.items` 是空陣列、`members.total` 是 3

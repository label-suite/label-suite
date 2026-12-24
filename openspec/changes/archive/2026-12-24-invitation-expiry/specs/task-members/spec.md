# task-members

<!-- 基底：#1385 歸檔後的主規格（分支 fix/session-expired，2f887efc6）的 openspec/specs/task-members/spec.md -->

## REMOVED Requirements

### Requirement: 成員管理分頁由上而下是加入成員、目前成員清單與審核指派

**Reason**: 還沒接受的邀請多一種狀態與「重寄邀請」，Scenario「邀請中的人只能移除」跟著規格 03-03-S176 改名。

**Migration**: 見「成員管理分頁由上而下是加入成員、成員清單與審核指派」，其他 Scenario 不變。

## ADDED Requirements

### Requirement: 成員管理分頁由上而下是加入成員、成員清單與審核指派

專案負責人的成員管理分頁 SHALL 由上而下顯示「加入成員」「目前成員清單」「審核指派」。「加入成員」只有「搜尋平台成員」與「電子郵件邀請」兩個入口，MUST NOT 有可瀏覽全部候選成員的名單。成員清單的表頭見 Scenario；同一人兩個角色各自一列；還沒接受的邀請那一列姓名欄一律顯示受邀的 Email，狀態是「邀請中」或「邀請已過期」，兩種標籤同一種中性樣式；審核負荷只有審核員有值，其餘與沒有值的最後活動寫 `—`。任務角色唯讀，MUST NOT 有改角色的入口。操作欄左「移除」右「停用」或「啟用」；還沒接受的邀請左「移除」右「重寄邀請」。

來源：規格 03-03 §成員管理 第 1、2、12–18、21–23 條、§卡控機制；Scenario 03-03-S161、S168、S172、S173、S175、S176、S177、S324、S403；ui-design §元件樹、§文案；clarification Q11；規格 03-03 §成員管理 第 15、19、29 條、Q111、Q116。

#### Scenario: 加入成員只有兩個入口

- **WHEN** 專案負責人開啟成員管理
- **THEN** 「加入成員」卡片只有「搜尋平台成員」與「電子郵件邀請」兩個入口，畫面上沒有任何候選成員名單

#### Scenario: 成員清單欄位

- **WHEN** 專案負責人在成員管理查看成員清單表頭
- **THEN** 依序是姓名、電子郵件、任務角色、審核負荷、狀態、加入時間、最後活動、操作

#### Scenario: 審核負荷對標記員顯示破折號

- **WHEN** 清單裡有一位標記員與一位審核員
- **THEN** 標記員的審核負荷是 `—`；審核員的審核負荷是「0 筆 · 0 待審」；兩人的最後活動都是 `—`

#### Scenario: 既有成員的角色改不了

- **WHEN** 專案負責人在成員清單找改角色的入口
- **THEN** 任務角色那一欄是文字標籤，整張清單沒有任何可以改角色的選單或按鈕

#### Scenario: 邀請中的人只能重寄或移除

- **WHEN** 清單裡有一位「邀請中」與一位「邀請已過期」的人，介面分中文與英文
- **THEN** 兩人的操作欄左右依序都是「移除」與「重寄邀請」（英文 `Remove` 與 `Resend invite`），沒有「停用」或「啟用」；姓名欄顯示受邀的 Email
- **AND** 狀態依序是「邀請中」「邀請已過期」（英文 `Invited`、`Invitation expired`），標籤的底色、框與字色相同

#### Scenario: 操作欄的順序固定

- **WHEN** 清單裡有一位啟用中的標記員
- **THEN** 他的操作欄依序是「移除」與「停用」

#### Scenario: 同一人兩個角色各一列

- **WHEN** 某人同時被加成本任務的審核員與標記員，專案負責人查看成員清單
- **THEN** 他有兩列，各自有任務角色、狀態與「移除」「停用」

### Requirement: 成員的狀態已經改變時以警告通知

移除、停用、啟用、重寄邀請或停用與移除前的試算收到那一列的 `404 NOT_FOUND` 時，畫面 SHALL 重讀成員清單，並以警告的通知顯示「這位成員的狀態已經改變，清單已更新。」（英文 `This member's status has changed. The list has been refreshed.`），MUST NOT 用錯誤的樣式。

來源：規格 03-03 §邀請的期限與重寄 第 7 條；ui-design §按下「重寄邀請」；invitation-expiry clarification Q17。

#### Scenario: 移除一筆剛被接受的邀請

- **WHEN** 成員清單開著，某人已接受邀請，專案負責人在他那一列按「移除」並確認，平台回 `404 NOT_FOUND`
- **THEN** 出現警告樣式的那一句，清單重讀後他是「啟用」，焦點在清單標題

## MODIFIED Requirements

### Requirement: 讀取成員管理一次回成員清單、審核指派與邀請可用與否

讀取成員管理 SHALL 回 `200`，`data` 恰有 `members`（`items`、`total`、`limit`、`offset`、`hasMore`）、`reviewAssignments`、`invitationAvailable`、`searchMinLength`（2）、`searchLimit`（20）。`members.items` 合併未移除的成員資格與還沒接受的邀請，每列的欄位見 Scenario「成員清單的欄位與排序」；專案負責人在前、其餘依加入時間與識別碼。`status` SHALL 是 `active`、`disabled`、`invited` 或 `invitation_expired`；後兩者是還沒接受的邀請，以最近一次寄出有沒有滿 7 天分辨，由平台讀取的那一刻決定，兩種都計入 `total`。`limit` 1 到 100、`offset` 至少 0，範圍外回 `422`。

來源：規格 03-03 §成員管理 第 12–18、28 條；Scenario 03-03-S168、S172、S324、03-02-S199；api-contract §getTaskMemberOverview；clarification Q11；規格 03-03 §邀請的期限與重寄 第 1 條；Scenario 03-03-S403。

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

#### Scenario: 已過期的邀請仍在清單與總筆數裡

- **WHEN** 清單有 4 位成員與一筆 8 天前寄出、沒有重寄的邀請，專案負責人以 `limit=2` 逐頁讀完
- **THEN** 每一頁的 `members.total` 都是 5，五列各出現一次；邀請那一列的 `status` 是 `invitation_expired`、`joinedAt` 是第一次寄出的時間、`name` 是 `null`，沒有到期時間，也沒有說那個 Email 有沒有帳號

### Requirement: 不算成員異動的事不寫稽核事件

下列情況 SHALL NOT 寫成員異動的稽核事件：寄出邀請；重寄邀請；邀請滿 7 天過期；移除一筆還沒接受的邀請；在停用或移除的確認視窗按取消；繞過畫面對已經停用的成員再停用一次、對已啟用的再啟用、對已移除的再移除（`404`）；最後一位專案負責人被擋下（`409 TASK_LAST_LEADER`）。

來源：規格 03-03 §成員異動的稽核 第 4 條；Scenario 03-03-S411；clarification P2。

#### Scenario: 不算成員異動的事不寫稽核事件

- **WHEN** 分六種，各做一個操作或等時間過去：(1) 專案負責人寄出邀請；(2) 重寄邀請；(3) 邀請滿 7 天過期，之後讀取成員管理並以那個連結接受一次；(4) 專案負責人移除一筆還沒接受的邀請；(5) 專案負責人按「停用」後在確認視窗取消；(6) 繞過畫面，對已經停用的成員再停用一次
- **THEN** 從資料庫查核，六種都沒有多出成員異動的稽核事件；(6) 回 `200` 與那一列、狀態仍是 `disabled`

#### Scenario: 其他不成立的異動也沒有事件

- **WHEN** 專案負責人對已啟用的成員再啟用一次、對已移除的列再移除一次、對任務唯一的專案負責人停用與移除各一次
- **THEN** 分別回 `200`、`404 NOT_FOUND`、`409 TASK_LAST_LEADER`、`409 TASK_LAST_LEADER`，沒有多出任何事件

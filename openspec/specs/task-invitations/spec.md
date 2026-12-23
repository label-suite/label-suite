# task-invitations Specification

## Purpose

專案負責人以電子郵件邀請還沒有帳號或尚未加入的人成為任務成員；規範邀請的寄出、撤銷、接受（含登入頁的邀請代碼處理）與沒有寄信服務時的降級，讓受邀者經信中連結登入後加入任務。

## Requirements

### Requirement: 寄出電子郵件邀請要先寄出才記下

寄出邀請 SHALL 以 `email` 與 `taskRole`（`reviewer` 或 `annotator`）寄出一封邀請信，寄出之後才記下邀請，回 `201` 與成員清單的一列（`kind: "invitation"`、`status: "invited"`、`name: null`、正規化之後的 `email`）。部署沒有寄信服務 SHALL 回 `409 TASK_MEMBER_INVITATION_UNAVAILABLE`；寄信失敗、逾時或連不上（只試一次）SHALL 回 `503 TASK_MEMBER_INVITATION_NOT_SENT`；兩者都 MUST NOT 記下邀請。邀請不會過期。

來源：規格 03-03 §成員管理 第 9–11 條、Q77；Scenario 03-03-S168、S348；api-contract §createTaskMemberInvitation；clarification Q6。

#### Scenario: 邀請成功顯示邀請中

- **WHEN** 專案負責人以標記員身分邀請 `new.annotator@example.com`
- **THEN** 回 `201`，`data` 是 `kind: "invitation"`、`status: "invited"`、`name: null`、`email: "new.annotator@example.com"`、`taskRole: "annotator"`
- **AND** 寄信替身收到一封寄給 `new.annotator@example.com` 的信；成員清單多一列邀請中

#### Scenario: 沒有寄信服務時寄不出邀請

- **WHEN** 部署沒有設定寄信服務，專案負責人寄出邀請
- **THEN** 回 `409 TASK_MEMBER_INVITATION_UNAVAILABLE`，沒有記下邀請；讀成員管理時 `invitationAvailable` 是 `false`

#### Scenario: 寄信失敗時什麼都不記

- **WHEN** 寄信替身對這封邀請回失敗
- **THEN** 回 `503 TASK_MEMBER_INVITATION_NOT_SENT`，成員清單沒有多一列；以同一個 Email 與角色再寄一次不會被判成重複

### Requirement: 邀請的 Email 格式與重複在寄出前擋下

Email 正規化後不符合形狀或超過 254 字 SHALL 回 `400 TASK_MEMBER_INVALID`（`errors` 只有 `field: email`、`code: invalid_email`，MUST NOT 回送值）；同一個 Email、同一個角色已有還沒接受的邀請，或那個 Email 的帳號已在這個任務持有這個角色，SHALL 回 `409 TASK_MEMBER_DUPLICATE`。兩者都不寄信、不記下。持有別的角色不算重複；停用的帳號照樣可以被邀請。

來源：規格 03-03 §成員管理 第 9、10 條、§卡控機制「同一任務、同一 Email、同一角色重複邀請」；Scenario 03-03-S166、S167；api-contract §createTaskMemberInvitation；clarification Q6。

#### Scenario: Email 格式不對擋下

- **WHEN** 專案負責人以 `not-an-email` 寄出審核員邀請
- **THEN** 回 `400 TASK_MEMBER_INVALID`，`errors` 恰有一項 `{ "location": "body", "field": "email", "code": "invalid_email" }` 與固定英文的 `message`，回應本文找不到 `not-an-email`
- **AND** 寄信替身沒有收到任何信，成員清單沒有多一列

#### Scenario: 重複邀請同角色擋下

- **WHEN** `rev@example.com` 已以審核員身分被邀請，專案負責人再以審核員身分邀請 `REV@example.com`
- **THEN** 回 `409 TASK_MEMBER_DUPLICATE`，寄信替身沒有收到第二封信

#### Scenario: 已持有角色的帳號不能再以同角色邀請

- **WHEN** `ming@example.com` 的帳號已是本任務的標記員，專案負責人以標記員身分邀請 `ming@example.com`，再以審核員身分邀請
- **THEN** 第一次回 `409 TASK_MEMBER_DUPLICATE`；第二次回 `201`

#### Scenario: 停用的帳號照樣可以被邀請

- **WHEN** `off@example.com` 的帳號已停用，專案負責人以審核員身分邀請它
- **THEN** 回 `201`，成員清單多一列邀請中

### Requirement: 邀請信只帶任務名稱、角色與連結

邀請信 SHALL 以中英並列寫出任務名稱（經跳脫）、受邀的任務角色與一個連結 `/account/login?taskInvitation=<代碼>`；信件參數、寄信紀錄與任何 API 回應 MUST NOT 含標記內容、資料集內容、指引內容或標準答案。連結的代碼 MUST NOT 出現在任何 API 回應。

來源：規格 03-03 §成員管理 第 11 條；PRD §系統情境 Resend 那一列；`AGENTS.md` Hard Rule 6、Hard Rule 9；ui-design §文案「邀請信」；api-contract §createTaskMemberInvitation §測試集答案隔離；clarification Q6、Q11、P13。

#### Scenario: 邀請信的內容

- **WHEN** 任務名稱是 `意圖分類 <b>v2</b>`，專案負責人以審核員身分邀請 `rev@example.com`
- **THEN** 寄信替身收到的信主旨含「邀請你加入任務「意圖分類 &lt;b&gt;v2&lt;/b&gt;」」，內文含「審核員」與一個指向 `/account/login?taskInvitation=` 的連結
- **AND** HTML 內文沒有未跳脫的 `<b>`

#### Scenario: 邀請信與回應不含答案或代碼

- **WHEN** 任務的審核員說明文字與標籤名稱含 `GOLD-CANARY-6610`，專案負責人寄出一封邀請
- **THEN** 信件主旨、內文與寄信紀錄都找不到 `GOLD-CANARY-6610`；寄出邀請與讀取成員管理的回應本文都找不到信裡連結的代碼

### Requirement: 電子郵件邀請的畫面

「電子郵件邀請」SHALL 有電子郵件欄、角色選單（審核員、標記員）與「寄送邀請」。按下前先檢查格式，不合就在欄下說明且不送出；送出中按鈕不能再按。重複與寄送失敗的說明放在欄下並保留已填內容；成功時通知、清空電子郵件欄、清單多一列「邀請中」。成員管理讀到 `invitationAvailable: false` 時三個控制項都停用並在下方說明原因，搜尋照常可用。錯誤文字 MUST 依錯誤代碼取自語言檔，MUST NOT 顯示後端的 `message`。

來源：規格 03-03 §成員管理 第 9–11 條、Q77；Scenario 03-03-S166、S167、S168、S348；ui-design §成員操作的狀態、W6；clarification Q11。

#### Scenario: 格式不對在畫面上就擋下

- **WHEN** 專案負責人在電子郵件欄填 `abc` 並按「寄送邀請」
- **THEN** 欄下顯示「請輸入有效的電子郵件」，欄位 `aria-invalid="true"` 並以 `aria-describedby` 指向那一行，沒有送出邀請的請求

#### Scenario: 重複邀請在欄下說明

- **WHEN** 專案負責人以審核員身分邀請一個已以審核員受邀的 Email，平台回 `409 TASK_MEMBER_DUPLICATE`，`message` 是 `CANARY-duplicate`
- **THEN** 欄下顯示「這個電子郵件已經以審核員受邀或加入，不能重複邀請。」，畫面找不到 `CANARY-duplicate`

#### Scenario: 寄送失敗保留內容

- **WHEN** 寄出邀請回 `503 TASK_MEMBER_INVITATION_NOT_SENT`
- **THEN** 欄下顯示「邀請沒有寄出，請稍後再試。」，電子郵件欄仍是原本填的值

#### Scenario: 邀請成功顯示邀請中

- **WHEN** 專案負責人寄出一封標記員邀請且成功
- **THEN** 通知「邀請已寄出，等待對方接受後加入任務」，電子郵件欄清空，成員清單多一列：姓名欄是受邀的 Email、任務角色「標記員」、狀態「邀請中」；他另一個角色的列狀態不變

#### Scenario: 沒有寄信服務時停用電子郵件邀請

- **WHEN** 部署沒有設定寄信服務，專案負責人查看「加入成員」
- **THEN** 電子郵件欄、角色選單與「寄送邀請」都停用，下方寫「這個平台沒有設定寄信服務，無法寄送邀請。請改用搜尋加入已有帳號的成員。」；搜尋框可以輸入、搜尋結果的「加入任務」可以按

### Requirement: 移除邀請之後連結就失效

`DELETE /api/v1/tasks/{taskId}/task-member-invitations/{invitationId}` SHALL 刪除那一筆還沒接受的邀請、回 `204` 無 body；之後信裡的連結接受不了。`invitationId` 不是 UUID、不在這個任務、已被接受或已移除時回 `404 NOT_FOUND`。畫面上邀請中的列只有「移除」，確認後那一列消失。

來源：規格 03-03 §成員管理 第 21 條、§卡控機制「想停用或啟用「邀請中」的人」、§邊界情況「邀請寄出但對方一直沒接受」；Scenario 03-03-S176；api-contract §deleteTaskMemberInvitation；clarification Q6。

#### Scenario: 移除邀請

- **WHEN** 專案負責人移除 `new@example.com` 的邀請中那一列並確認
- **THEN** 平台回 `204`，那一列不在成員清單；受邀者之後以 `new@example.com` 帶那封信的連結登入，在這個任務沒有任何角色

#### Scenario: 已被接受的邀請移除不了

- **WHEN** 受邀者已接受邀請，專案負責人以原本的邀請識別碼呼叫移除邀請
- **THEN** 回 `404 NOT_FOUND`，受邀者的成員資格仍是啟用

### Requirement: 接受邀請只認登入者目前的 Email 且不透露任務

`POST /api/v1/task-invitation-acceptances` SHALL 只要求登入，以 body 的 `token`（1 到 128 字）找邀請。登入者目前的 Email 等於受邀的 Email、邀請還在、任務未封存時，成員資格變啟用、邀請結清，回 `200` 與 `{ "accepted": true }`；其餘情況回 `200` 與 `{ "accepted": false }`，MUST NOT 改變任何資料。回應 MUST NOT 含任務識別碼、名稱或角色。他已持有那個角色時不另加一列。真的新增成員時 SHALL 在同一個交易寫一筆 `member.added`（操作者是受邀者自己，不是寄出邀請的人）；其餘每一種 `{ "accepted": false }` 與他已持有那個角色的情況 MUST NOT 寫事件；事件寫不進去時整筆不成立，回既有的 `500 INTERNAL_ERROR`，邀請仍是邀請中。任何登入方式都算。

來源：規格 03-03 §成員管理 第 11、29 條、§卡控機制「用不是受邀 Email 的帳號登入」、Q50、Q51；Scenario 03-03-S170、S171、S347；api-contract §createTaskInvitationAcceptance；規格 03-03 §成員異動的稽核 第 1、4 條、Q105；Scenario 03-03-S410；clarification Q6。

#### Scenario: 用受邀的 Email 接受

- **WHEN** `new@example.com` 在任務 T 以標記員身分是邀請中，以 `new@example.com` 登入的人帶那封信的代碼呼叫接受邀請
- **THEN** 回 `200`，`data` 恰為 `{ "accepted": true }`；專案負責人的成員清單上那一列變成 `kind: "membership"`、`status: "active"`、`taskRole: "annotator"`

#### Scenario: 用別的 Email 登入不算接受邀請

- **WHEN** 以 `other@example.com` 登入的人帶 `new@example.com` 那封信的代碼呼叫接受邀請
- **THEN** 回 `200`，`data` 恰為 `{ "accepted": false }`；他在任務 T 沒有任何角色，那一筆邀請仍是邀請中

#### Scenario: 代碼不對或任務已封存

- **WHEN** 登入者帶一個不存在的代碼呼叫接受邀請；另一次，受邀的任務已封存，受邀者帶正確的代碼呼叫
- **THEN** 兩次都回 `200`、`{ "accepted": false }`，回應本文沒有任務識別碼、名稱或角色

#### Scenario: 沒有登入不能接受

- **WHEN** 沒有登入的人呼叫接受邀請
- **THEN** 回 `401 AUTH_REQUIRED`，邀請仍是邀請中

#### Scenario: 代碼太長

- **WHEN** 登入者以 129 個字的 `token` 呼叫接受邀請
- **THEN** 回 `422`，`errors` 沒有送出的值

#### Scenario: 受邀者接受邀請寫一筆稽核事件

- **WHEN** 李小美的 Email 是任務 T 以審核員身分寄出的邀請的受邀 Email，陳小華是寄出邀請的專案負責人；李小美登入並帶那封信的代碼接受邀請
- **THEN** 從資料庫查核，恰好多一筆 `member.added`，`actor_user_id` 是李小美、`actor_role` 是 `user`，`task_id` 是 T，`target_type` 是 `task_membership`，`target_id` 是新成員資格的識別碼，`details` 恰為 `{"user_id": <李小美的識別碼>, "task_role": "reviewer"}`；陳小華的識別碼不出現在事件裡
- **AND** 事件與請求期間的記錄沒有姓名與 Email；回應仍是 `{ "accepted": true }`，不含任務識別碼、名稱或角色

#### Scenario: 沒有新增成員就沒有事件

- **WHEN** 分四種各接受一次：(1) 用別的 Email 登入；(2) 邀請已被專案負責人移除；(3) 邀請所屬的任務已封存；(4) 受邀者已先被搜尋加入、本來就有那個角色
- **THEN** 都回 `200`；(1) 至 (3) 是 `{ "accepted": false }`，(4) 是 `{ "accepted": true }` 但沒有新成員列；四種都沒有多出 `member.added`

#### Scenario: 受邀者接受時稽核事件寫不成

- **WHEN** 受邀者以正確的 Email 接受邀請，這一次稽核事件寫不進去
- **THEN** 回 `500 INTERNAL_ERROR`；沒有新的成員資格，邀請仍是邀請中，沒有事件；事件寫入恢復後，同一個人再接受一次成功並寫一筆

#### Scenario: 同時接受與搜尋加入同一個人只有一筆事件

- **WHEN** 受邀者接受邀請與專案負責人以搜尋把同一個人加為同一個角色同時送出，兩種先後各做一次
- **THEN** 搜尋加入先成立時，接受回 `{ "accepted": false }`；接受先成立時，搜尋加入回 `409 TASK_MEMBER_DUPLICATE`
- **AND** 兩種先後都只有一列成員資格、恰好一筆 `member.added`

### Requirement: 受邀者點信裡的連結從登入頁接受邀請

信裡的連結 SHALL 落在 `/account/login` 並帶 `taskInvitation` 參數。沒有登入的人照常在登入頁以 Email 或 Google 登入；登入成功後 SHALL 先送出接受邀請，再照規格 01-01 §登入頁 第 8 條進儀表板。已經登入的人打開這個連結時 SHALL 在前往儀表板之前送出接受邀請，MUST NOT 看到登入頁。不論 `accepted` 真假或接受的請求失敗，都照原落點前往，登入頁與儀表板 MUST NOT 顯示任何與邀請有關的說明。還沒有帳號的人可以從登入頁前往註冊。接受之後任務角色來源重新讀取。

來源：規格 03-03 §成員管理 第 11、29 條、Q50、Q51；規格 01-01 §登入頁 第 8、9 條；Scenario 03-03-S169、S170、S171、S347；ui-design §進入、離開與返回「受邀者點信裡的連結」；clarification Q6。

#### Scenario: 邀請信的連結落在登入頁

- **WHEN** 沒有登入的人打開信裡的連結
- **THEN** 網址是 `/account/login?taskInvitation=<代碼>`，畫面是登入卡，有前往註冊的連結，沒有任何邀請相關的文字

#### Scenario: 受邀者登入後成員資格變啟用

- **WHEN** 承上，他以受邀的 Email 與密碼登入成功
- **THEN** 送出了一次接受邀請，接著進入 `/dashboard/dashboard`；專案負責人的成員清單上他那一列的狀態變成「啟用」

#### Scenario: 已登入的受邀者點連結就變啟用

- **WHEN** 已經以受邀的 Email 登入的人打開信裡的連結
- **THEN** 送出了一次接受邀請，直接進入 `/dashboard/dashboard`，沒有畫出登入卡；專案負責人的成員清單上他那一列的狀態變成「啟用」

#### Scenario: 用 Google 登入也算接受

- **WHEN** 受邀的 Email 已連結 Google 帳號，他打開信裡的連結後以 Google 登入成功
- **THEN** 回到平台後送出了一次接受邀請，進入 `/dashboard/dashboard`；他那一列的狀態變成「啟用」

#### Scenario: 用別的 Email 登入的人照常進儀表板

- **WHEN** 分兩種，各做一個操作：(1) 收到連結的人在登入頁用另一個 Email 的帳號登入；(2) 已經用另一個 Email 登入的人點連結
- **THEN** 兩種都進入 `/dashboard/dashboard`，畫面沒有任何邀請說明；他在這個任務沒有因此得到任何角色，那一筆邀請仍然是「邀請中」

#### Scenario: 接受的請求失敗也照原落點

- **WHEN** 已登入的受邀者打開連結，接受邀請的請求回 `500`
- **THEN** 進入 `/dashboard/dashboard`，畫面沒有錯誤或邀請相關的說明，他仍是登入狀態
